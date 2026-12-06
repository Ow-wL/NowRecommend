"""The AI engine for POST /api/recommend (2026-11-02): the model names items from its own knowledge.

Chosen for music after the lab comparison (plans-music-ai.md §6): the catalog pool repeated the same songs, the free
picks were varied and situational. The trade is that nothing guarantees a pick exists or honours an exclusion, so the
answer carries the model's confidence, the UI says the picks are the AI's own, and a failed call falls back to the
catalog pipeline (recommend.recommend) instead of returning nothing.
"""
import logging
import time
import uuid
from collections import Counter
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .ai_items import is_ai_pick, item_label, labels_for, persist_picks
from .catalog import catalog_version, public_item, reviewed_items
from .config import get_settings
from .llm.client import JsonModel
from .llm.free import FreePick, FreeValidation, build_payload, pick_key, recommend_free, split_label, validate_free
from .models import Item, RecommendationLog
from .new_songs import find_new, meta_for, results_for, skipped_keys, wants_new
from .parsing.rules import situation_text
from .recommend import PipelineConfig, recommend
from .retrieval.reasons import NO_TASTE_REASON
from .schemas import RecommendRequest
from .similar import artist_request, asks_for_artist, leaves_out
from .song_store import MISSING, ORDER, UNKNOWN, SongStore, song_store
from .vocab import get_vocab

log = logging.getLogger(__name__)


def engine_for(request: RecommendRequest) -> str:
    """Favourites scope always ranks the saved items (catalog); otherwise the request's choice or the server default."""
    if request.candidateIds is not None:
        return "catalog"
    settings = get_settings()
    return request.engine or (settings.music_engine if request.category == "music" else settings.food_engine)


@dataclass
class AiAnswer:
    rows: list[Item]
    picks: dict[str, FreePick]  # by item id; pinned rows have none
    validation: FreeValidation | None
    error: str | None = None


OVERUSED_DAYS, OVERUSED_MIN, OVERUSED_MAX, OVERUSED_TTL = 14, 3, 40, 600.0
_overused_cache: dict[str, tuple[float, set[str]]] = {}


def overused_songs(session: Session, category: str = "music", now: datetime | None = None, cached: bool = True) -> set[str]:
    """Songs the service has sent often lately (2026-12-02): over the last two weeks, those in OVERUSED_MIN answers or more,
    the most frequent OVERUSED_MAX, as pick keys. The evaluation saw the same hits answer unrelated requests ("Super Shy" in
    11 of 49), and the operator found the lists samey; these go behind the other picks while there are spares."""
    # Read again at most every ten minutes per process: two weeks of logs on every request would be wasted work (GPT review).
    hit = _overused_cache.get(category)
    if cached and hit and time.monotonic() - hit[0] < OVERUSED_TTL:
        return hit[1]
    since = (now or datetime.now(timezone.utc)) - timedelta(days=OVERUSED_DAYS)
    rows = session.scalars(select(RecommendationLog.result_ids).where(RecommendationLog.category == category, RecommendationLog.created_at >= since)).all()
    counts = Counter(i for ids in rows for i in dict.fromkeys(ids or []))
    common = sorted((i for i, n in counts.items() if n >= OVERUSED_MIN), key=lambda i: -counts[i])
    # Labels first, then the cut: a logged id whose item is gone takes no place among the forty.
    labels = labels_for(session, common, category)[:OVERUSED_MAX] if common else []
    found = {pick_key(*split_label(label)) for label in labels}
    _overused_cache[category] = (time.monotonic(), found)
    return found


def ask_picks(request: RecommendRequest, model: JsonModel, liked: list[str], disliked: list[str], avoid: list[str], wanted: int,
              dishes: Mapping[str, Collection[str]] | None, store: SongStore | None = None, overused: Collection[str] = (), artist: str = "") -> FreeValidation:
    """The model's answer after the server's checks, with no database: what production sends is what the evaluation measures.
    `store` (music): songs Apple's store lists go first, so a spare replaces one it does not list. `overused` (pick keys,
    overused_songs): within the same store standing, these go after the others. `artist` (music, similar.artist_request): the
    request asks for this artist's songs, as the server read it; the model is told, and only that artist's songs stay."""
    category, conditions, profile = request.category, request.conditions, request.profile
    vocab = get_vocab().for_category(category)
    # Checks drop picks after the model answers, so it is asked for a few spare ones; only `wanted` go out.
    filtered = bool(conditions.excluded or request.years)
    food = category == "food"
    # The name check drops more dishes than the model expects: a vegan request lost five of six (2026-11-10).
    # Music asks for four spares (2026-11-23): songs Apple's store does not list under that title and artist go to the
    # back, and with two spares an unlisted (often misattributed) song still went out about one request in seven.
    asked = wanted + (6 if food and conditions.excluded else 3 if filtered and food else 4 if not food else 2)
    years = (request.years.start, request.years.end) if request.years and not food else None
    payload = build_payload(category, situation_text(request.raw, category), conditions.tags, conditions.excluded, liked, profile.tags,
                            profile.notes, disliked, [*avoid[-60:], *profile.customNames], asked, [*vocab.conditionTags, *vocab.extraTags],
                            base_dishes=list(dishes) if dishes else None, ingredient_words=vocab.excludableIngredients if food else None,
                            release_years={"from": years[0], "to": years[1]} if years else None)
    if artist and not food:
        payload["artist"] = artist
    raw, reference = recommend_free(model, category, payload)
    # "정승환 노래 추천해줘": the model names the artist as the reference, and those are the songs asked for (2026-12-06: four
    # of five 정승환 songs were cut as the reference artist's, and other songs filled the gaps).
    # The server reads the name first (similar.artist_request, 2026-12-06): the model left the reference empty for a plain
    # "정승환 노래 추천해줘." and other singers came back. A name it does not know is still taken from the model's reference.
    if not food and artist:
        artist, reference = pick_key(artist), None
    elif not food and reference and not reference[0] and asks_for_artist(request.raw, reference[1]) and not leaves_out(request.raw):
        artist, reference = pick_key(reference[1]), None
    else:
        artist = ""
    validation = validate_free(raw, wanted, [*avoid, *disliked, *liked, *profile.customNames], [*vocab.conditionTags, *vocab.extraTags],
                               detail_required=not food, excluded_values=vocab.blocked(conditions.excluded) if conditions.excluded else None, years=years,
                               dishes=dishes, rank=None if food else _ranker(store, set(overused)), reference=None if food else reference, artist=artist)
    validation.reference = reference
    # Read in the request log: how often an unlisted or unchecked song still went out.
    validation.issues.update(f"store_{p.listed}" for p in validation.picks if p.listed in (MISSING, UNKNOWN))
    return validation


def _ranker(store: SongStore | None, overused: set[str]) -> Callable[[list[FreePick]], list[FreePick]] | None:
    """Store standing first (listed, unknown, unlisted), then songs not sent often lately before those that were."""
    if store is None and not overused:
        return None

    def rank(picks: list[FreePick]) -> list[FreePick]:
        ranked = store.rank(picks) if store else picks
        tier = (lambda p: ORDER[p.listed or UNKNOWN]) if store else (lambda p: 0)
        demoted = sum(pick_key(p.name, p.detail) in overused for p in ranked)
        if demoted:
            log.info("ai engine: %d overused picks moved back", demoted)
        return sorted(ranked, key=lambda p: (tier(p), pick_key(p.name, p.detail) in overused))
    return rank


def ask_model(session: Session, request: RecommendRequest, model: JsonModel, artist: str = "") -> AiAnswer:
    category, profile = request.category, request.profile
    # Hidden by an admin (2026-11-26): not even when the browser pins it.
    pinned_rows = session.scalars(select(Item).where(Item.id.in_(request.pinnedIds), Item.category == category, Item.hidden_at.is_(None))).all() if request.pinnedIds else []
    pinned_rows = [r for r in pinned_rows if r.id in request.pinnedIds]
    pinned_rows.sort(key=lambda r: request.pinnedIds.index(r.id))
    wanted = request.result_count - len(pinned_rows)
    if wanted <= 0:
        return AiAnswer(pinned_rows, {}, None)
    liked, disliked = labels_for(session, profile.selected, category), labels_for(session, profile.disliked, category)
    # Everything shown in this request, excluded from it, or pinned must not come back as a "new" pick.
    # Items an admin hid (admin console, 2026-11-26) are asked to be avoided too, and dropped below if named anyway.
    hidden = session.scalars(select(Item).where(Item.category == category, Item.hidden_at.is_not(None))).all()
    hidden_labels = {item_label(r).lower() for r in hidden}
    skipped = skipped_keys(session) if category == "music" else set()
    avoid = list(dict.fromkeys([*labels_for(session, [*request.seenIds, *request.excludedIds], category), *(item_label(r) for r in pinned_rows),
                                *(item_label(r) for r in hidden[:60])]))
    dishes = {r.name: {*r.tags, *r.ingredients} for r in reviewed_items(session) if r.category == "food"} if category == "food" else None
    overused = overused_songs(session) if category == "music" else set()
    try:
        validation = ask_picks(request, model, liked, disliked, avoid, wanted, dishes, song_store(), overused, artist)
    except Exception:
        if not artist:
            raise
        # The catalog's answer knows nothing of the artist (GPT review): their songs the service knows answer instead.
        log.warning("ai engine failed on an artist request; answering from their known songs", exc_info=True)
        validation = FreeValidation([], Counter({"model_failed": 1}))
    # A pick that resolved to an item the client already saw or excluded (same song, different spelling) is dropped too,
    # and a spare takes its place (2026-11-24: before, the answer simply came back one short).
    blocked = {*request.seenIds, *request.excludedIds, *profile.disliked, *(r.id for r in pinned_rows)}
    seen_ids: set[str] = set()
    unique: list[tuple[Item, FreePick]] = []
    queue, spares = [*validation.picks], [*validation.spares]
    while queue and len(unique) < wanted:
        for row, pick in zip(persist_picks(session, category, queue), queue, strict=True):
            # By the row or by its name: a row rebuilt after a failed save carries no hidden_at.
            hidden_pick = getattr(row, "hidden_at", None) is not None or item_label(row).lower() in hidden_labels or pick_key(row.name, row.artist or "") in skipped
            if row.id in blocked or row.id in seen_ids or hidden_pick:
                validation.issues["hidden" if hidden_pick else "blocked_id" if row.id in blocked else "duplicate_id"] += 1
            elif len(unique) < wanted:
                seen_ids.add(row.id)
                unique.append((row, pick))
        queue, spares = spares[:wanted - len(unique)], spares[wanted - len(unique):]
    if artist and len(unique) < wanted and not request.years and not request.conditions.excluded:
        # Too few of the artist's songs passed (or none, and the catalog's answer would ignore the artist, GPT review):
        # their other songs the service already knows fill in, never someone else's.
        taken = {*blocked, *seen_ids}
        taken |= set(profile.selected)  # already in the person's taste, as the model is told to skip (GPT review)
        own = {pick_key(*split_label(n)) for n in profile.customNames}
        rows = session.scalars(select(Item).where(Item.category == "music", Item.hidden_at.is_(None), Item.status != "rejected", Item.artist.is_not(None))
                               .where(func.lower(Item.artist) == artist.casefold()).order_by(Item.id)).all()
        for row in rows:
            if len(unique) >= wanted:
                break
            if row.id in taken or pick_key(row.name, row.artist or "") in own or pick_key(row.name) in own or pick_key(row.artist or "") != pick_key(artist) or pick_key(row.name, row.artist or "") in skipped or item_label(row).lower() in hidden_labels:
                continue
            taken.add(row.id)
            unique.append((row, FreePick(row.name, row.artist or "", "요청한 가수의 곡이에요", f"{row.artist}의 곡을 찾으셔서 골랐어요", "high", list(row.tags)[:6])))
            validation.issues["artist_fill"] += 1
    return AiAnswer([*pinned_rows, *(r for r, _ in unique)], {r.id: p for r, p in unique}, validation)


def recommend_new(session: Session, request: RecommendRequest, config: PipelineConfig = PipelineConfig(), model: JsonModel | None = None) -> dict | None:
    """New songs for a request that asks for them (new_songs.py), without a model; None when there are none to give, or
    the request keeps pinned songs. Anything that goes wrong here leaves the request to the AI as before. `complete`: the AI is
    not needed. A request the new songs answered is complete with whatever there is, unless it excludes something (only
    listened songs can be checked for that): the AI's songs would be old ones (2026-12-06, 2024's songs for "최신 노래 중에
    신나는 노래"). `model` chooses among recent songs for a mood or for words the rules do not read.
    An incomplete answer writes no log of its own; the AI's answer does."""
    if request.category != "music" or request.pinnedIds or not wants_new(request.raw):
        return None
    started = time.perf_counter()
    try:
        guessed: set[str] = set()
        songs = find_new(session, request, request.result_count, song_store(), model=model, guessed=guessed)
        if not songs:
            return None
        results = results_for(session, request, songs, guessed)
    except Exception:  # noqa: BLE001
        session.rollback()
        log.exception("new songs could not be read; asking the AI")
        return None
    request_id = uuid.uuid4()
    complete = len(results) >= request.result_count or not request.conditions.excluded
    if config.write_log and complete:
        _write_log(session, RecommendationLog(
            id=request_id, category=request.category, raw_text=request.raw if config.log_raw_text else None, conditions=request.conditions.model_dump(),
            params={"engine": "new", "count": request.result_count, "guessed": len(guessed)}, candidate_ids=[], candidate_scores={}, result_ids=[r["item"]["id"] for r in results],
            mode="retrieval_only", latency_ms=round((time.perf_counter() - started) * 1000), error=None,
        ))
    meta = meta_for(session, results, str(request_id))
    if guessed:
        meta |= {"ai": "used", "guessed": len(guessed)}
    return {"complete": complete, "results": results, "meta": meta}


def _only_artist(answer: dict, artist: str) -> dict:
    """The catalog's answer to a request for one artist's songs keeps only theirs, even if that leaves none (GPT review:
    other singers came back when none of theirs were left)."""
    if artist:
        kept = [r for r in answer["results"] if pick_key(r["item"].get("subtitle") or "") == pick_key(artist)]
        if len(kept) < len(answer["results"]):
            answer["meta"]["issues"] = ",".join(filter(None, [answer["meta"].get("issues"), f"other_artist={len(answer['results']) - len(kept)}"]))
        answer["results"] = kept
        answer["meta"]["eligibleCount"] = len(kept)
    return answer


def recommend_ai(session: Session, request: RecommendRequest, model: JsonModel | None, config: PipelineConfig = PipelineConfig(),
                 fallback: Callable[..., dict] = recommend, **fallback_kwargs) -> dict:
    """AI picks, or the catalog pipeline's answer (with ai 'failed'/'off' and engine 'catalog') when the model is
    missing, errors out, or returns nothing usable."""
    started = time.perf_counter()
    artist = artist_request(session, request.raw) if request.category == "music" else ""
    if model is None:
        answer = _only_artist(fallback(session, request, config=config, **fallback_kwargs), artist)
        answer["meta"].update({"engine": "catalog", "engineWanted": "ai", "ai": "off"})
        return answer
    try:
        result = ask_model(session, request, model, artist)
    except Exception as exc:  # Timeouts, 5xx, quota, bad JSON: the user still gets the catalog's answer.
        log.warning("ai engine failed: %s", exc)
        answer = _only_artist(fallback(session, request, config=config, **fallback_kwargs), artist)
        answer["meta"].update({"engine": "catalog", "engineWanted": "ai", "ai": "failed", "aiError": type(exc).__name__})
        return answer
    if not result.rows:
        answer = _only_artist(fallback(session, request, config=config, **fallback_kwargs), artist)
        answer["meta"].update({"engine": "catalog", "engineWanted": "ai", "ai": "failed", "aiError": result.validation.summary() if result.validation else "empty"})
        return answer

    has_taste = bool(request.profile.selected or request.profile.tags or request.profile.notes)
    results = []
    for row in result.rows:
        pick = result.picks.get(row.id)
        if pick is None:  # pinned: kept as the client showed it, with neutral reasons
            taste, context, confidence = ("내 취향에 등록한 곡이에요" if row.id in request.profile.selected else "이번 요청에 고정한 곡이에요"), "고정한 곡이라 그대로 두었어요", None
        else:
            taste, context, confidence = pick.taste_reason, pick.context_reason, pick.confidence
        if not has_taste:
            taste = NO_TASTE_REASON
        item = public_item(row)
        if pick and pick.shown:  # the store's title (song_store.shown_title); the id stays the model's, so seen and excluded songs still match
            item["name"] = pick.shown
        results.append({"item": item, "tasteReason": taste, "contextReason": context,
                        **({"confidence": confidence} if confidence else {}), **({"aiPick": True} if is_ai_pick(row.id) or pick else {}),
                        **({"broad": True} if pick and pick.broad else {})})

    request_id = uuid.uuid4()
    latency_ms = round((time.perf_counter() - started) * 1000)
    issues = result.validation.summary() if result.validation else None
    if config.write_log:
        _write_log(session, RecommendationLog(
            id=request_id, category=request.category, raw_text=request.raw if config.log_raw_text else None,
            conditions=request.conditions.model_dump(),
            params={"engine": "ai", "model": model.model, "count": request.result_count, "pinned": len(request.pinnedIds), "issues": issues},
            candidate_ids=[], candidate_scores={}, result_ids=[r["item"]["id"] for r in results], mode="rag", latency_ms=latency_ms, error=None,
        ))
    log.info("ai engine: %s results=%d issues=%s %dms", request.category, len(results), issues, latency_ms)
    return {
        "results": results,
        "meta": {
            "mode": "rag", "engine": "ai", "model": model.model,
            "eligibleCount": len(results),
            "newCount": sum(r["item"]["id"] not in set(request.seenIds) for r in results),
            "catalogVersion": catalog_version(public_item(r) for r in reviewed_items(session)),
            "requestId": str(request_id),
            "contextSimilarity": True,  # the model read the sentence itself
            # Answered from the artist's known songs after the model failed (GPT review): not counted as the model's answer.
            "ai": "failed" if result.validation and result.validation.issues.get("model_failed") else "used",
            "situational": bool(request.raw.strip() or request.conditions.tags),
            "issues": issues,
        },
    }


def _write_log(session: Session, entry: RecommendationLog) -> None:
    try:
        session.add(entry)
        session.commit()
    except Exception as exc:
        session.rollback()
        log.warning("recommendation log failed: %s", exc)
