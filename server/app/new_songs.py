"""New Korean songs, from MusicBrainz's public-domain (CC0) core data (2026-12-03).

The models know songs up to about 2024, so "최신 노래" was answered with songs two years old. The songs here come from the
twice-weekly dump (cli/new_songs.py picks them out on a developer's machine; only the small result is loaded). The data says
what came out when and by whom, and nothing about how it sounds. So:

- A request for new songs and nothing else gets songs an admin has listened to ("ready"), then, newest first, unheard ones by
  artists with earlier releases that Apple's store lists.
- A request with a mood gets only listened songs carrying every tag asked for; the AI fills the rest as before.
- "요즘 유행하는 노래" asks what is popular, which this data does not say: it stays with the AI, and so does a sentence with
  words left over that nothing here understood ("최신 댄스곡").
"""
import re
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .ai_items import COLOR, EMOJI, ai_item_id, find_existing
from .budget import KST
from .catalog import catalog_version, public_item, reviewed_items
from .llm.free import pick_key
from .models import Item, NewSong
from .parsing.rules import parse_rules
from .parsing.service import uncovered_words
from .retrieval.reasons import NO_TASTE_REASON
from .schemas import RecommendRequest
from .song_store import FOUND, SongStore
from .vocab import get_vocab

READY_DAYS, UNHEARD_DAYS = 365, 120
NEW = re.compile(r"최신|신곡|신보|새로\s*나온|갓\s*나온|(?:최근|요즘|요새|이번\s*(?:주|달)|올해)에?\s*(?:새로\s*)?(?:나온|발매된|발표된)")
NOT_NEW = re.compile(r"(?:최신|신곡|신보|새로\s*나온)\S*\s*(?:노래|곡|음악)?\S*\s*(?:말고|빼|제외|아닌|싫)")
FOREIGN = re.compile(r"팝송|해외|외국|일본|제이팝|j-?pop|중국|빌보드|미국|영국|유럽|라틴", re.IGNORECASE)
GENRE = re.compile(r"댄스|힙합|랩|알앤비|r&b|인디|밴드|트로트|ost|소울|edm|일렉|포크|메탈|펑크|시티팝|클래식|국악|동요|캐럴|캐롤|뮤지컬|아이돌|걸그룹|보이그룹", re.IGNORECASE)
# What is left of "최신 한국 노래 추천해줘" once the wish itself is taken out. Whole words only: a mood or a genre stays.
FILLER = {"한국", "국내", "우리나라", "가요", "케이팝", "kpop", "노래", "음악", "음원", "곡", "추천", "소개", "좀", "나온", "중", "중에", "중에서", "뭐", "무슨",
          "어떤", "거", "것", "걸", "만한", "들을", "들을만한", "듣고", "싶어", "싶다", "싶은데", "있어", "있나", "있을까", "오늘", "지금", "몇", "개", "다섯", "하나",
          "해줘", "해", "줘", "주세요", "해주세요", "부탁해", "부탁", "알려줘", "알려", "들려줘", "들려", "틀어줘", "골라줘", "찾아줘", "보여줘", "추천해", "추천해줘",
          "추천해주세요", "추천좀", "소개해줘", "요즘", "최근", "새", "신규", "이번", "이번주", "이번달", "주", "달", "올해"}
PARTICLE = re.compile(r"(?:으로|로|을|를|이|가|은|는|의|도|들|요|만|들로|들을|들만)$")


def wants_new(text: str) -> bool:
    return bool(NEW.search(text)) and not NOT_NEW.search(text) and not FOREIGN.search(text)


def nothing_else(text: str) -> bool:
    """Only the wish for new songs is in the sentence."""
    words = re.findall(r"[0-9A-Za-z가-힣]+", re.sub(r"k-pop", "kpop", NEW.sub(" ", text), flags=re.IGNORECASE).lower())
    return all(w in FILLER or PARTICLE.sub("", w) in FILLER or re.fullmatch(r"\d+(?:곡|개)?", w) or not PARTICLE.sub("", w) for w in words)


def understood(text: str) -> bool:
    """Every word is the wish for new songs or something the rules turned into a condition ("잔잔한 신곡", not "아이유의 잔잔한 신곡"),
    and no genre is asked for that a listened song cannot say of itself."""
    if GENRE.search(text):
        return False
    read = parse_rules(text, "music")
    return nothing_else(text) if not (read.tags or read.excluded) else nothing_else(" ".join(uncovered_words(text, read.spans)))


def since_when(text: str, today: date) -> date | None:
    """The period the sentence names: "이번 달에 나온 곡" is not last month's."""
    if re.search(r"이번\s*주", text):
        return today - timedelta(days=today.weekday())
    if re.search(r"이번\s*달", text):
        return today.replace(day=1)
    return today.replace(month=1, day=1) if "올해" in text else None


def today_kst() -> date:
    return datetime.now(KST).date()


def find_new(session: Session, request: RecommendRequest, wanted: int, store: SongStore | None = None, today: date | None = None) -> list[NewSong]:
    today = today or today_kst()
    tags, excluded = set(request.conditions.tags), request.conditions.excluded
    blocked = set(get_vocab().music.blocked(excluded)) if excluded else set()
    plain = not tags and not excluded
    if not understood(request.raw):
        return []
    query = select(NewSong).where(NewSong.state != "skip", NewSong.released <= today).order_by(NewSong.released.desc(), NewSong.id)
    if named := since_when(request.raw, today):
        query = query.where(NewSong.released >= named)
    if request.years and request.years.start:
        query = query.where(NewSong.released >= date(request.years.start, 1, 1))
    if request.years and request.years.end:
        query = query.where(NewSong.released <= date(request.years.end, 12, 31))
    ready = session.scalars(query.where(NewSong.state == "ready", NewSong.released >= today - timedelta(days=READY_DAYS))).all()
    ready = [s for s in ready if tags <= set(s.tags) and not blocked & set(s.tags)]
    if "보컬" in excluded:  # only a song someone heard to be instrumental, not one where nobody ticked "보컬"
        ready = [s for s in ready if "연주곡" in s.tags]
    unwanted = {*request.seenIds, *request.excludedIds, *request.profile.disliked}
    unwanted |= set(session.scalars(select(Item.id).where(Item.category == "music", Item.hidden_at.is_not(None))).all())
    typed = {pick_key(n) for n in request.profile.customNames}
    chosen: list[NewSong] = []
    artists: set[str] = set()

    def usable(song: NewSong) -> bool:
        if pick_key(song.artist) in artists or {pick_key(song.title), pick_key(song.title, song.artist)} & typed:
            return False
        row = find_existing(session, "music", song.title, song.artist)
        return not {ai_item_id("music", song.title, song.artist), *([row.id] if row else [])} & unwanted

    def add(song: NewSong) -> None:
        chosen.append(song)
        artists.add(pick_key(song.artist))

    for song in ready:
        if len(chosen) < wanted and usable(song):
            add(song)
    if plain and len(chosen) < wanted and store:  # without the store's check nobody has confirmed an unheard song
        unheard = session.scalars(query.where(NewSong.state == "new", NewSong.established, NewSong.released >= today - timedelta(days=UNHEARD_DAYS)).limit(60)).all()
        candidates: list[NewSong] = []
        for song in unheard:
            if len(candidates) < 2 * (wanted - len(chosen)) and usable(song) and pick_key(song.artist) not in {pick_key(c.artist) for c in candidates}:
                candidates.append(song)
        listed = store.check([(s.title, s.artist) for s in candidates]) if candidates else []
        for song, status in zip(candidates, listed, strict=True):
            if status == FOUND and len(chosen) < wanted:
                add(song)
    return chosen


def keep_items(session: Session, songs: list[NewSong]) -> list[Item]:
    """The `items` row each song is known by, as an AI pick has one (ai_items.py): the same id whichever way it is recommended."""
    try:
        rows = _rows(session, songs)
        session.commit()
    except IntegrityError:  # another request saved the same song first: its row is the one to use
        session.rollback()
        rows = _rows(session, songs)
        session.commit()
    return rows


def _rows(session: Session, songs: list[NewSong]) -> list[Item]:
    rows = []
    for song in songs:
        item_id = ai_item_id("music", song.title, song.artist)
        row = find_existing(session, "music", song.title, song.artist) or session.get(Item, item_id)
        if row is None:
            row = Item(id=item_id, category="music", name=song.title, artist=song.artist, subtitle=song.artist,
                       description="새로 나온 곡이에요. 발매 정보는 MusicBrainz 공개 데이터예요.", tags=list(song.tags), ingredients=[], emoji=EMOJI["music"],
                       color=COLOR["music"], release_year=song.released.year, status="draft", source="open_data", ai_fields=[],
                       review_notes=["MusicBrainz 공개 데이터의 신곡"])
            session.add(row)
        elif row.source == "open_data":
            row.tags = list(song.tags)
        rows.append(row)
    return rows


def results_for(session: Session, request: RecommendRequest, songs: list[NewSong]) -> list[dict]:
    out, taste = [], set(request.profile.tags)
    for song, row in zip(songs, keep_items(session, songs), strict=True):
        shared, asked = [t for t in song.tags if t in taste], [t for t in request.conditions.tags if t in song.tags]
        when = f"{song.released.year}년 {song.released.month}월 {song.released.day}일에 나온 곡이에요"
        if shared:
            taste_reason = f"평소 고른 {', '.join(shared[:2])} 취향과 닿아 있어요"
        elif taste or request.profile.selected:
            taste_reason = "새로 나온 곡이라 평소 취향과는 견주지 않았어요"
        else:
            taste_reason = NO_TASTE_REASON
        # A listened song shows what the admin heard, also when its row was an AI's guess before.
        item = {**public_item(row), **({"tags": list(song.tags)} if song.state == "ready" else {}), "released": song.released.isoformat()}
        out.append({"item": item, "tasteReason": taste_reason,
                    "contextReason": f"{when} · {', '.join(asked[:2])}에 맞아요" if asked else when})
    return out


def meta_for(session: Session, results: list[dict], request_id: str) -> dict:
    return {"mode": "retrieval_only", "engine": "catalog", "ai": "off", "eligibleCount": len(results), "newCount": len(results), "fresh": len(results),
            "catalogVersion": catalog_version(public_item(r) for r in reviewed_items(session)), "requestId": request_id,
            "contextSimilarity": True, "situational": True}


def skipped_keys(session: Session) -> set[str]:
    """Songs an admin left out, as pick keys (spaces and punctuation ignored): the AI must not bring them back (ai_engine.ask_model)."""
    return {pick_key(title, artist) for title, artist in session.execute(select(NewSong.title, NewSong.artist).where(NewSong.state == "skip"))}
