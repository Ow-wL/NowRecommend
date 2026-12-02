"""New Korean songs from the MusicBrainz core dump (CC0), for app/new_songs.py.

  python -m app.cli.new_songs extract DUMP_DIR [--since 2025-12-01] [--out data/new_songs.json]
  python -m app.cli.new_songs load [--file data/new_songs.json]

`extract` runs on a developer's machine. DUMP_DIR holds the `mbdump/` folder of mbdump.tar.bz2
(https://data.metabrainz.org/pub/musicbrainz/data/fullexport/, check SHA256SUMS; about 8 GB) with the tables in TABLES:

  tar -xjf mbdump.tar.bz2 mbdump/artist mbdump/artist_credit_name ...   (python -m app.cli.new_songs tables prints the command)

Only the core tables are used. Tags, genres and ratings are in other dumps under a non-commercial licence: never read them here.
`load` runs in the seed job: it adds and corrects songs, and never touches what an admin chose (state, tags).

What counts: an official single, EP or album first released since --since, credited to one artist from South Korea (or a place in
it, or with a Hangul name and no area), with a date down to the day. One song stands for a release: the single's first track, or
the track an EP or album is named after. An EP or album without one is left out, because the data does not say which of its
songs is the lead. A title in Japanese or Chinese is left out too. The song's date is the earliest of every release its
recording is on: an old recording on a new album is not new.
"""
import argparse
import json
import re
import sys
from collections import defaultdict
from collections.abc import Iterator
from datetime import date, timedelta
from pathlib import Path

TABLES = ("area", "artist", "artist_credit", "artist_credit_name", "iso_3166_1", "l_area_area", "medium", "release", "release_country", "release_group",
          "release_group_primary_type", "release_group_secondary_type_join", "release_status", "release_unknown_country", "track")
OUT = Path(__file__).resolve().parents[2] / "data" / "new_songs.json"
ESTABLISHED = 3  # release groups before this one: an artist people may know, or at least one who keeps going
VERSION = re.compile(r"\b(live|remix|mix|acoustic|karaoke|instrumental|inst|ver|version|sped|slowed|demo|edit|cover|mr|skit|intro|outro|interlude)\b|라이브|리믹스|버전|반주", re.I)
HANGUL = re.compile(r"[가-힣]")
KANA, HANJA = re.compile(r"[぀-ヿ]"), re.compile(r"[一-鿿]")


def rows(folder: Path, table: str) -> Iterator[list[str]]:
    """The table's lines as columns (PostgreSQL COPY text; \\N is null, backslash escapes are undone)."""
    with open(folder / table, encoding="utf-8", newline="\n") as file:
        for line in file:
            yield [c if "\\" not in c or c == "\\N" else re.sub(r"\\(.)", lambda m: {"t": "\t", "n": "\n", "r": "\r"}.get(m.group(1), m.group(1)), c)
                   for c in line.rstrip("\n").split("\t")]


def bare(text: str) -> str:
    return re.sub(r"[\W_]+", "", re.sub(r"\s*[\(\[].*?[\)\]]", "", text).casefold())


def abroad(title: str) -> bool:
    """A Japanese or Chinese song by a Korean artist, as its title tells: not what "한국 최신곡" asks for. "ON(百)" is a Korean one."""
    return bool(KANA.search(title) or "版" in title or (HANJA.search(re.sub(r"[\(\[].*?[\)\]]", "", title)) and not HANGUL.search(title)))


def latest(y: str, m: str, d: str) -> date | None:
    """The last day a date known only in part can mean; None when even the year is missing."""
    if y == "\\N":
        return None
    if m == "\\N":
        return date(int(y), 12, 31)
    return date(int(y) + int(m) // 12, int(m) % 12 + 1, 1) - timedelta(days=1)


def day(y: str, m: str, d: str) -> date | None:
    try:
        return date(int(y), int(m), int(d))
    except ValueError:  # \N, or a date the data only has in part
        return None


def extract(folder: Path, since: date) -> list[dict]:
    korea = next(a[0] for a in rows(folder, "iso_3166_1") if a[1] == "KR")
    official = next(s[0] for s in rows(folder, "release_status") if s[1] == "Official")
    types = {t[0]: t[1] for t in rows(folder, "release_group_primary_type") if t[1] in ("Single", "EP", "Album")}
    other = {j[0] for j in rows(folder, "release_group_secondary_type_join")}  # live, compilation, remix, soundtrack, demo…
    inside: dict[str, list[str]] = defaultdict(list)
    for link in rows(folder, "l_area_area"):  # entity0 contains entity1
        inside[link[2]].append(link[3])
    places, queue = {korea}, [korea]
    while queue:
        for place in inside[queue.pop()]:
            if place not in places:
                places.add(place)
                queue.append(place)
    korean = {a[0] for a in rows(folder, "artist") if a[11] in places or (a[11] == "\\N" and HANGUL.search(a[2]))}
    members: dict[str, list[str]] = defaultdict(list)
    for c in rows(folder, "artist_credit_name"):
        members[c[0]].append(c[2])
    # One Korean artist alone: "A & B" and "Various Artists" are left out, so the name is one a person would search for.
    credit = {c[0]: c[1] for c in rows(folder, "artist_credit") if len(members[c[0]]) == 1 and members[c[0]][0] in korean}
    groups = {g[0]: g for g in rows(folder, "release_group") if g[3] in credit and g[4] in types and g[0] not in other}

    releases = {r[0]: r for r in rows(folder, "release") if r[4] in groups}
    first: dict[str, date] = {}      # by release group, over every official release of it: a reissue keeps its first date
    vague: set[str] = set()          # a release of it has an earlier, partial date: when it first came out is not known
    exact: dict[str, date] = {}      # by release
    parts: dict[str, list[tuple]] = defaultdict(list)
    for table, at in (("release_country", 2), ("release_unknown_country", 1)):
        for r in rows(folder, table):
            if r[0] in releases:
                parts[r[0]].append((r[at], r[at + 1], r[at + 2]))
    for release, dates in parts.items():
        group = releases[release][4]
        for y, m, d in dates:
            if (when := day(y, m, d)) and releases[release][5] == official:
                first[group] = min(first.get(group, when), when)
                exact[release] = min(exact.get(release, when), when)
            elif not when and releases[release][5] == official and (end := latest(y, m, d)) and end < since:
                vague.add(group)
    history: dict[str, list[date]] = defaultdict(list)
    for group, when in first.items():
        history[members[groups[group][3]][0]].append(when)

    fresh = {g for g, when in first.items() if when >= since and g not in vague}
    # The release that came out first (an official one) tells the group's songs.
    chosen: dict[str, str] = {}
    for release, r in releases.items():
        if r[4] in fresh and r[5] == official and release in exact and (r[4] not in chosen or (exact[release], int(release)) < (exact[chosen[r[4]]], int(chosen[r[4]]))):
            chosen[r[4]] = release
    wanted = set(chosen.values())
    medium = {m[0]: (m[1], int(m[2])) for m in rows(folder, "medium") if m[1] in wanted}
    tracks: dict[str, list[tuple]] = defaultdict(list)
    for t in rows(folder, "track"):
        if t[3] in medium:
            release, disc = medium[t[3]]
            tracks[release].append((disc, int(t[4]), t[2], t[6], t[7]))

    lead: dict[str, tuple] = {}
    for group, release in chosen.items():
        g = groups[group]
        listed = [t for t in sorted(tracks[release]) if not VERSION.search(t[3]) and not abroad(t[3]) and t[4] in credit]
        named = [t for t in listed if bare(t[3]) and bare(t[3]) == bare(g[2])]
        song = (named or (listed if types[g[4]] == "Single" else []))[:1]
        if song and not VERSION.search(g[2]):
            lead[group] = song[0]
    earliest, partly = earliest_of(folder, {t[2] for t in lead.values()}, official)

    out: dict[tuple[str, str], dict] = {}
    for group, song in lead.items():
        g, when = groups[group], min(first[group], earliest.get(song[2], first[group]))
        if when < since or partly.get(song[2], when) < when:  # the second: out before that day, and nobody wrote which day
            continue
        title, artist, who = song[3].strip(), credit[song[4]].strip(), members[song[4]][0]
        row = {"id": f"mb-{g[1]}", "title": title, "artist": artist, "released": when.isoformat(), "kind": types[g[4]],
               "established": sum(d < when for d in history[who]) >= ESTABLISHED}
        key = (bare(title) or title, bare(artist) or artist)
        # A single and the album it leads are one song: the earlier date is when it came out.
        if key not in out or row["released"] < out[key]["released"]:
            out[key] = row
    return sorted(out.values(), key=lambda s: (s["released"], s["id"]), reverse=True)


def earliest_of(folder: Path, recordings: set[str], official: str) -> tuple[dict[str, date], dict[str, date]]:
    """The first day each recording was out on any official release, and apart from it the last possible day of the dates known
    only in part ("2026-08"): never shown as a day, and a year alone never makes a new song old."""
    on: dict[str, set[str]] = defaultdict(set)  # medium → recordings
    for t in rows(folder, "track"):
        if t[2] in recordings:
            on[t[3]].add(t[2])
    releases: dict[str, set[str]] = defaultdict(set)
    for m in rows(folder, "medium"):
        if m[0] in on:
            releases[m[1]] |= on[m[0]]
    kept = {r[0] for r in rows(folder, "release") if r[0] in releases and r[5] == official}
    out: dict[str, date] = {}
    partly: dict[str, date] = {}
    for table, at in (("release_country", 2), ("release_unknown_country", 1)):
        for r in rows(folder, table):
            if r[0] in kept and (when := (exact := day(*r[at:at + 3])) or latest(*r[at:at + 3])):
                dates = out if exact else partly
                for recording in releases[r[0]]:
                    dates[recording] = min(dates.get(recording, when), when)
    return out, partly


def load(session, songs: list[dict]) -> tuple[int, int]:
    from ..models import NewSong
    from ..new_songs import READY_DAYS, today_kst

    # What nobody picked up and is too old to be recommended unheard goes, and so does what a newer dump no longer calls new (a
    # corrected date); what an admin decided about stays. A file with less than half of the songs is taken for a broken one:
    # nothing is missing from it, then. First of all, so that a song with a new id is not held off by its old row.
    old = today_kst() - timedelta(days=READY_DAYS)
    unheard = session.query(NewSong).filter(NewSong.state == "new", NewSong.source == "musicbrainz")
    if 2 * len(songs) >= unheard.count():
        unheard.filter(NewSong.id.not_in([s["id"] for s in songs])).delete(synchronize_session=False)
    session.query(NewSong).filter(NewSong.state == "new", NewSong.released < old).delete(synchronize_session=False)
    session.expire_all()
    existing = {s.id: s for s in session.query(NewSong).all()}
    taken = {(s.title.lower(), s.artist.lower()) for s in existing.values()}
    added = changed = 0
    for song in songs:
        values = {"title": song["title"], "artist": song["artist"], "released": date.fromisoformat(song["released"]), "established": song["established"]}
        row = existing.get(song["id"])
        if row is None:
            if values["released"] < old or (song["title"].lower(), song["artist"].lower()) in taken:  # too old to load, typed in by an admin, or there as another release
                continue
            session.add(NewSong(id=song["id"], source="musicbrainz", **values))
            taken.add((song["title"].lower(), song["artist"].lower()))
            added += 1
        elif row.state == "new" and any(getattr(row, k) != v for k, v in values.items()):
            # Only until someone has listened: after that the row says what they heard.
            same = (row.title.lower(), row.artist.lower())
            renamed = (values["title"].lower(), values["artist"].lower())
            if renamed != same and renamed in taken:
                continue
            taken.discard(same)
            taken.add(renamed)
            for key, value in values.items():
                setattr(row, key, value)
            changed += 1
    session.commit()
    return added, changed


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=("tables", "extract", "load"))
    parser.add_argument("folder", nargs="?", type=Path)
    parser.add_argument("--since", type=date.fromisoformat, default=date.today() - timedelta(days=365))
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--file", type=Path, default=OUT)
    parser.add_argument("--dump", default="", help="extract: the dump's date, kept in the file")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    if args.step == "tables":
        print("tar -xjf mbdump.tar.bz2 " + " ".join(f"mbdump/{t}" for t in TABLES))
    elif args.step == "extract":
        if args.folder is None:
            raise SystemExit("which folder holds the tables?")
        songs = extract(args.folder / "mbdump" if (args.folder / "mbdump").is_dir() else args.folder, args.since)
        data = {"source": "MusicBrainz core data (CC0), https://musicbrainz.org/doc/MusicBrainz_Database", "dump": args.dump, "since": args.since.isoformat(), "songs": songs}
        with open(args.out, "w", encoding="utf-8", newline="\n") as out:
            out.write(json.dumps({k: v for k, v in data.items() if k != "songs"}, ensure_ascii=False)[:-1] + ', "songs": [\n')
            out.write(",\n".join(json.dumps(s, ensure_ascii=False) for s in songs) + "\n]}\n")
        print(f"{len(songs)} songs ({sum(s['established'] for s in songs)} by established artists, {sum(bool(HANGUL.search(s['title'] + s['artist'])) for s in songs)} with Hangul) -> {args.out}")
    else:
        if not args.file.exists():
            print("no new_songs.json: nothing to load")
            return
        from ..db import get_sessionmaker

        with get_sessionmaker()() as session:
            added, changed = load(session, json.loads(args.file.read_text(encoding="utf-8"))["songs"])
        print(f"new songs: {added} added, {changed} corrected")


if __name__ == "__main__":
    main()
