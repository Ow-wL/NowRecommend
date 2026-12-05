"""New Korean songs, from MusicBrainz's public-domain (CC0) core data (2026-12-03).

The models know songs up to about 2024, so "최신 노래" was answered with songs two years old. The songs here come from the
twice-weekly dump (cli/new_songs.py picks them out on a developer's machine; only the small result is loaded). The data says
what came out when and by whom, and nothing about how it sounds. So:

- A request for new songs and nothing else gets songs an admin has listened to ("ready"), then, newest first, unheard ones by
  artists with earlier releases that Apple's store lists.
- A request with a mood gets listened songs carrying every tag asked for, then (2026-12-06) the songs a model picks from the
  recent list by what it knows of each artist, said to be its guess. Before, the AI filled the rest with the songs it knows,
  from 2024 ("최신 노래 중에 신나는 노래" got aespa's Supernova). So does a sentence with words nothing here read ("최신
  댄스곡", "정승환 최신곡"): the model reads them, and an artist the sentence names keeps the list to that artist.
- An exclusion needs someone to have listened ("보컬 없는 신곡"): only listened songs, and the AI fills the rest as before.
- "요즘 유행하는 노래" asks what is popular, which this data does not say: it stays with the AI.
"""
import logging
import re
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .ai_items import COLOR, EMOJI, ai_item_id, find_existing
from .budget import KST
from .catalog import catalog_version, public_item, reviewed_items
from .llm.client import JsonModel
from .llm.free import pick_key
from .models import Item, NewSong
from .parsing.rules import parse_rules
from .parsing.service import uncovered_words
from .retrieval.reasons import NO_TASTE_REASON
from .schemas import RecommendRequest
from .similar import ORDINARY
from .song_store import FOUND, SongStore
from .vocab import get_vocab

log = logging.getLogger(__name__)

READY_DAYS, UNHEARD_DAYS = 365, 120
CANDIDATES = 40  # what the model chooses from: about 2,500 words, and its answer is a few ids
GUESS_SYSTEM = """너는 한국 음악 추천을 돕는다. candidates는 최근 나온 한국 곡이고, 너는 이 곡들을 거의 모른다.
request에 맞을 만한 곡의 id만 고른다.
- 곡을 모르면 가수의 평소 음악(장르, 보컬, 템포, 분위기)으로 판단한다. 가수를 잘 모르거나 맞는지 확신이 없으면 고르지 않는다.
- request가 특정 가수를 말하면 그 가수의 곡만 고른다. 그 가수의 곡이 없으면 아무것도 고르지 않는다.
- request의 장르나 분위기와 다른 곡으로 수를 채우지 않는다. 맞는 곡이 적으면 적게, 없으면 빈 배열을 낸다.
- 많아야 count개를, 잘 맞을 것 같은 순서로 낸다. reason에는 그 가수의 어떤 점 때문에 맞을 것 같은지 한 문장을 쓴다."""
GUESS_SCHEMA = {"type": "object", "properties": {"picks": {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "integer"}, "reason": {"type": "string"}},
                                                                                         "required": ["id", "reason"]}}}, "required": ["picks"]}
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


def named_artists(text: str, artists: list[str]) -> set[str]:
    """Artists of the list the sentence names, as pick keys: "정승환 최신곡". Two letters at least, so a short name is not
    found inside an ordinary word."""
    said = pick_key(text)
    return {key for name, key in ((a, pick_key(a)) for a in artists) if len(key) >= 2 and key in said and name.strip() not in ORDINARY}


def find_new(session: Session, request: RecommendRequest, wanted: int, store: SongStore | None = None, today: date | None = None,
             model: JsonModel | None = None, guessed: set[str] | None = None) -> list[NewSong]:
    """`model`: chooses among recent songs for a request the rules alone cannot answer (`guessed` gets their ids)."""
    today = today or today_kst()
    tags, excluded = set(request.conditions.tags), request.conditions.excluded
    blocked = set(get_vocab().music.blocked(excluded)) if excluded else set()
    read = understood(request.raw)
    plain = read and not tags and not excluded
    if not read and (excluded or model is None):
        return []
    query = select(NewSong).where(NewSong.state != "skip", NewSong.released <= today).order_by(NewSong.released.desc(), NewSong.id)
    if named := since_when(request.raw, today):
        query = query.where(NewSong.released >= named)
    if request.years and request.years.start:
        query = query.where(NewSong.released >= date(request.years.start, 1, 1))
    if request.years and request.years.end:
        query = query.where(NewSong.released <= date(request.years.end, 12, 31))
    ready = session.scalars(query.where(NewSong.state == "ready", NewSong.released >= today - timedelta(days=READY_DAYS))).all()
    ready = [s for s in ready if read and tags <= set(s.tags) and not blocked & set(s.tags)]
    if "보컬" in excluded:  # only a song someone heard to be instrumental, not one where nobody ticked "보컬"
        ready = [s for s in ready if "연주곡" in s.tags]
    unwanted = {*request.seenIds, *request.excludedIds, *request.profile.disliked}
    unwanted |= set(session.scalars(select(Item.id).where(Item.category == "music", Item.hidden_at.is_not(None))).all())
    typed = {pick_key(n) for n in request.profile.customNames}
    chosen: list[NewSong] = []
    artists: set[str] = set()

    def usable(song: NewSong, repeat: bool = False) -> bool:
        if (pick_key(song.artist) in artists and not repeat) or {pick_key(song.title), pick_key(song.title, song.artist)} & typed:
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
    if not plain and not excluded and model is not None and len(chosen) < wanted:
        try:
            more = _guess(session, request, query, today, wanted - len(chosen), store, model, usable, chosen)
        except Exception:  # noqa: BLE001 - a model that fails or a day's allowance spent keeps the listened songs found
            session.rollback()
            log.exception("new songs: the model could not choose")
            more = []
        for song in more:
            add(song)
            if guessed is not None:
                guessed.add(song.id)
    return chosen


def _guess(session: Session, request: RecommendRequest, query, today: date, wanted: int, store: SongStore | None, model: JsonModel,
           usable, chosen: list[NewSong]) -> list[NewSong]:
    """The model's choice among recent songs: listened ones it was not given yet, and unheard ones by artists with earlier
    releases. A song nobody listened to goes out only once the store lists it. An artist the sentence names keeps the list
    to that artist, from the last year; otherwise one song per artist from the last 120 days."""
    taken = {s.id for s in chosen}
    rows = [s for s in session.scalars(query.where(NewSong.released >= today - timedelta(days=READY_DAYS))).all()
            if s.id not in taken and (s.state == "ready" or s.established)]
    named = named_artists(request.raw, list({s.artist for s in rows}))
    if named:
        rows = [s for s in rows if pick_key(s.artist) in named]
    else:
        rows = [s for s in rows if s.released >= today - timedelta(days=UNHEARD_DAYS)]
    # Listened songs first, then the newest; one song per artist unless the sentence names it. `usable` reads the database,
    # so it is asked only until there are enough.
    rows.sort(key=lambda s: (s.state != "ready", -s.released.toordinal()))
    candidates: list[NewSong] = []
    artists: set[str] = set()
    for song in rows:
        if len(candidates) >= CANDIDATES:
            break
        if (named or pick_key(song.artist) not in artists) and usable(song, repeat=bool(named)):
            candidates.append(song)
            artists.add(pick_key(song.artist))
    rows = candidates
    if not rows:
        return []
    payload = {"request": request.raw, "conditions": list(request.conditions.tags), "count": wanted,
               "candidates": [{"id": n, "title": s.title, "artist": s.artist, "released": s.released.isoformat()} for n, s in enumerate(rows)]}
    answer = model.generate_json(GUESS_SYSTEM, payload, GUESS_SCHEMA)
    picks = answer.get("picks") if isinstance(answer, dict) else None
    ids = [p.get("id") for p in picks if isinstance(p, dict)] if isinstance(picks, list) else []
    picked = [rows[i] for i in dict.fromkeys(i for i in ids if type(i) is int and 0 <= i < len(rows))][:2 * wanted]
    unheard = [s for s in picked if s.state != "ready"]
    listed = dict(zip([s.id for s in unheard], store.check([(s.title, s.artist) for s in unheard]), strict=True)) if store and unheard else {}
    return [s for s in picked if s.state == "ready" or listed.get(s.id) == FOUND][:wanted]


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


def results_for(session: Session, request: RecommendRequest, songs: list[NewSong], guessed: set[str] = frozenset()) -> list[dict]:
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
        if song.id in guessed and song.state != "ready":  # nobody has listened: what the model thinks of the artist
            context = f"{when} · 아직 들어 보지 않은 곡이라, 요청에 맞는지는 가수의 평소 곡으로 AI가 짐작했어요"
        else:
            context = f"{when} · {', '.join(asked[:2])}에 맞아요" if asked else when
        out.append({"item": item, "tasteReason": taste_reason, "contextReason": context})
    return out


def meta_for(session: Session, results: list[dict], request_id: str) -> dict:
    return {"mode": "retrieval_only", "engine": "catalog", "ai": "off", "eligibleCount": len(results), "newCount": len(results), "fresh": len(results),
            "catalogVersion": catalog_version(public_item(r) for r in reviewed_items(session)), "requestId": request_id,
            "contextSimilarity": True, "situational": True}


def skipped_keys(session: Session) -> set[str]:
    """Songs an admin left out, as pick keys (spaces and punctuation ignored): the AI must not bring them back (ai_engine.ask_model)."""
    return {pick_key(title, artist) for title, artist in session.execute(select(NewSong.title, NewSong.artist).where(NewSong.state == "skip"))}
