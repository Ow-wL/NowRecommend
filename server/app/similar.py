"""Does a music request ask for songs like a named song or artist? (2026-12-03)

Those requests go to a larger model (SIMILAR_MODEL). On the 13 evaluation cases gemini-3.6-flash had a fitting song in every
answer, flash-lite in 6 (server/eval/runs/sim2-*-oj.json, blind judging), for about 8 seconds instead of 3. The wait is why
the test is strict: "카페 같은 분위기" or "여름 느낌 노래" name no song, and must stay with the fast model.
"""
import logging
import re
import time
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from .cli.media import ALIASES
from .models import Item

log = logging.getLogger(__name__)

ARTISTS_TTL = 600.0
_artists: tuple[float, frozenset[str]] | None = None

ALIKE = re.compile(r"비슷(?:한|하게|해)|닮은")  # says it outright, once there is something for it to be like
LIKE = re.compile(r"같은|느낌|처럼|스타일|분위기|풍의|감성의")  # only next to a name
# What "비슷한" often refers to when no song is named: "비슷한 분위기로", "아까랑 비슷한 거".
NO_NAME = re.compile(r"^(?:아까|방금|이거|그거|이것|그것|지난번|저번|전이?)?(?:이?랑|하고|와|과)?$")
LATIN = re.compile(r"[A-Za-z][A-Za-z'’.&-]*(?:\s+[A-Za-z][A-Za-z'’.&-]*)*")
LATIN_WORDS = {"kpop", "k-pop", "jpop", "j-pop", "pop", "rnb", "r&b", "lofi", "lo-fi", "edm", "ost", "bgm", "jazz", "rock", "hiphop", "hip-hop", "indie", "ballad", "cafe", "dj", "city",
               "soul", "funk", "house", "techno", "disco", "blues", "folk", "metal", "punk", "music", "song", "playlist", "vibe", "mood", "new", "age", "trap", "hip", "hop"}
# Artists whose names are ordinary words: "노을 같은 분위기" and "여자친구랑 듣기 좋은 느낌" name nobody.
ORDINARY = {"노을", "바다", "치즈", "태양", "여자친구", "거미", "소란", "거북이", "하늘", "새벽", "비밀", "여름", "가을", "겨울"}


def known_artists(session: Session) -> frozenset[str]:
    """Artists of the songs the service knows, read again at most every ten minutes. One-letter names ("비", "넬") would match
    ordinary words, so they are left out."""
    global _artists
    if _artists and time.monotonic() - _artists[0] < ARTISTS_TTL:
        return _artists[1]
    names = session.scalars(select(Item.artist).where(Item.category == "music", Item.artist.is_not(None)).distinct()).all()
    _artists = (time.monotonic(), frozenset(n.strip().casefold() for n in [*names, *ALIASES] if n and len(n.strip()) >= 2 and n.strip() not in ORDINARY))
    return _artists[1]


def names_artist(text: str, artists: Iterable[str]) -> bool:
    """A known artist at the start of a word ("아이유의 밤편지"), so a name inside a longer word does not count."""
    folded = text.casefold()
    return any(re.search(rf"(?<![0-9a-z가-힣]){re.escape(a)}(?![a-z0-9])", folded) for a in artists if a in folded)


def wants_similar(text: str, artists: Iterable[str] = ()) -> bool:
    if match := ALIKE.search(text):
        before = re.sub(r"\s+", "", text[:match.start()])
        if not NO_NAME.match(before):
            return True
    if not LIKE.search(text):
        return False
    latin = [w for phrase in LATIN.findall(text) for w in phrase.split() if len(w) >= 3 and w.casefold() not in LATIN_WORDS]
    return bool(latin) or names_artist(text, artists)


def asks_for_artist(text: str, artist: str) -> bool:
    """The model read an artist and no song as what the request is about: "정승환 노래 추천해줘" asks for that artist's songs,
    "정승환 같은 노래" and "정승환이랑 비슷한 곡" for others like them (2026-12-06). Only a likeness word right after the name
    counts, so "정승환 노래 중 카페 분위기에 맞는 곡" still asks for 정승환. A name the sentence does not spell the same way
    (the model wrote it in English) is an artist request unless the sentence says "비슷한" or "같은" anywhere. "비슷한" far
    from the name ("정승환 노래 중 아까 그 곡과 비슷한 분위기") still asks for 정승환."""
    if not artist:
        return False
    at = text.casefold().find(artist.casefold())
    if at < 0:
        return not (ALIKE.search(text) or LIKE.search(text))
    after = text[at + len(artist):]
    return not (re.match(r"\s*(?:의|이|가)?\s*(?:노래|곡|음악)?\s*(?:같은|같이|느낌|처럼|스타일|풍|감성)", after)
                or re.match(r"\s*(?:의\s*)?(?:노래|곡|음악)?\s*(?:이?랑|와|과|하고)?\s*(?:비슷|닮은)", after))


# What follows an artist's name when their own songs are asked for: "정승환 노래", "아이유의 신곡", "성시경 발라드 틀어줘".
SONGS_OF = re.compile(r"\s*(?:의\s*)?(?:노래|곡|음악|신곡|최신곡|대표곡|히트곡|명곡|앨범|플리|플레이리스트|발라드)")
# "정승환 노래 말고 다른 발라드": the name is what to leave out.
NOT_THESE = re.compile(r"\s*(?:은|는|이|가|을|를)?\s*(?:말고|빼고|제외|말구|대신|아닌|싫)")


def named_artist(text: str, artists: Iterable[str]) -> str:
    """The artist whose songs the sentence asks for, found by the server (2026-12-06): "정승환 노래 추천해줘." went to other
    singers because the model, asked only about songs to be like, left the reference empty. A known artist at the start of a
    word, right before a word for songs, with no likeness ("정승환 노래 같은 곡") or refusal ("정승환 노래 말고") after it.
    Empty when the sentence names nobody that way, or asks for two ("아이유 노래와 정승환 노래": a filter to one would
    drop the other's songs). A name inside a longer one that also matches counts once ("아이유" in "아이유와 친구들")."""
    folded = text.casefold()
    if len(folded) != len(text):  # "ß" folds to "ss": positions would no longer match the sentence
        folded = text.lower()
    found: dict[str, tuple[int, int]] = {}
    for a in sorted(artists):
        if a not in folded:
            continue
        for match in re.finditer(rf"(?<![0-9a-z가-힣]){re.escape(a)}(?![a-z0-9])", folded):
            songs = SONGS_OF.match(folded, match.end())
            if songs and not NOT_THESE.match(folded, songs.end()) and asks_for_artist(text[match.start():], text[match.start():match.end()]):
                found[a] = match.span()
                break
    spans = [span for a, span in found.items() if not any(o != a and other[0] <= span[0] and span[1] <= other[1] for o, other in found.items())]
    names = {text[start:end].casefold() for start, end in spans}
    return text[spans[0][0]:spans[0][1]] if len(names) == 1 else ""


def leaves_out(text: str) -> bool:
    """"정승환 노래 말고 다른 발라드": songs named only to be left out, so no one artist is what is asked for."""
    return bool(re.search(r"(?:노래|곡|음악|발라드)\s*(?:은|는|을|를)?\s*(?:말고|빼고|제외|말구|대신)", text))


def artist_request(session: Session, text: str) -> str:
    """`named_artist` with the service's artists. A failed read means no artist, never a failed request."""
    if not text or wants_similar(text):
        return ""
    try:
        return named_artist(text, known_artists(session))
    except Exception:  # noqa: BLE001 - reading names must not cost the answer
        session.rollback()
        log.exception("artists could not be read; the model reads the artist")
        return ""


def similar_request(session: Session, text: str) -> bool:
    """`wants_similar` with the service's artists, which are read only for a sentence they could settle. A failed read means
    the fast model, never a failed request (GPT review)."""
    if wants_similar(text):
        return True
    if not LIKE.search(text):
        return False
    try:
        return wants_similar(text, known_artists(session))
    except Exception:  # noqa: BLE001 - choosing a model must not cost the answer
        session.rollback()
        log.exception("artists could not be read; using the everyday model")
        return False
