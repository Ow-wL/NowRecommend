"""The AI engine behind POST /api/recommend for music (app/ai_engine.py, app/ai_items.py)."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.ai_engine import engine_for
from app.ai_items import AI_PICK_PREFIX, ai_item_id, is_ai_pick
from app.catalog import load_seed, refresh_embeddings, seed_items
from app.config import get_settings
from app.db import get_session
from app.drafting import export_review
from app.main import create_app
from app.models import Item, RecommendationLog
from app.retrieval.reasons import NO_TASTE_REASON
from app.routes.recommend import get_ai_engine_model, get_query_embedder, get_rerank_model
from app.schemas import RecommendRequest
from app.vocab import get_vocab
from tests.conftest import FakeEmbedder, needs_db


def test_engine_defaults_to_ai_except_favourites(monkeypatch):
    monkeypatch.setattr(get_settings(), "food_engine", "ai")
    assert engine_for(RecommendRequest(category="music")) == "ai"
    assert engine_for(RecommendRequest(category="food")) == "ai"
    assert engine_for(RecommendRequest(category="food", candidateIds=["f01"])) == "catalog"
    assert engine_for(RecommendRequest(category="food", engine="catalog")) == "catalog"
    assert engine_for(RecommendRequest(category="food", engine="ai")) == "ai"
    assert engine_for(RecommendRequest(category="music", engine="catalog")) == "catalog"
    assert engine_for(RecommendRequest(category="music", candidateIds=["m01"])) == "catalog"
    monkeypatch.setattr(get_settings(), "music_engine", "catalog")
    assert engine_for(RecommendRequest(category="music")) == "catalog"


def test_ai_item_ids_are_stable_and_recognisable():
    assert ai_item_id("music", "Spring Day", "BTS") == ai_item_id("music", "spring  day", "bts")
    assert ai_item_id("music", "A", "B") != ai_item_id("food", "A", "B")
    assert is_ai_pick(ai_item_id("music", "A", "B")) and not is_ai_pick("m01")
    assert RecommendRequest(category="music", seenIds=[ai_item_id("music", "A", "B")]).seenIds[0].startswith(AI_PICK_PREFIX)


def pick(name, detail="아티스트", taste="취향 이유", context="상황 이유", confidence="high", tags=("차분함",)):
    return {"name": name, "detail": detail, "tasteReason": taste, "contextReason": context, "confidence": confidence, "tags": list(tags)}


class FakeModel:
    model = "fake-llm"

    def __init__(self, answer):
        self.answer, self.payloads = answer, []

    def generate_json(self, system, payload, schema):
        self.payloads.append(payload)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.fixture
def catalog(db_session):
    seed_items(db_session, get_vocab(), load_seed())
    refresh_embeddings(db_session, FakeEmbedder())
    return db_session


def client_for(session, model):
    app = create_app()
    app.dependency_overrides[get_session] = lambda: session
    app.dependency_overrides[get_rerank_model] = lambda: None
    app.dependency_overrides[get_ai_engine_model] = lambda: model
    fake = FakeEmbedder()
    app.dependency_overrides[get_query_embedder] = lambda: (lambda text: fake.embed([text])[0])
    return TestClient(app)


def body(**overrides):
    return {"category": "music", "raw": "비 오는 밤 잔잔하게", "conditions": {"tags": ["차분함"], "excluded": []},
            "profile": {"selected": ["m01"], "tags": [], "disliked": ["m13"]}, **overrides}


@pytest.mark.db
@needs_db
def test_music_answers_come_from_the_model_and_are_persisted_as_items(catalog):
    model = FakeModel({"picks": [pick("밤편지", "아이유"), pick("Spring Day", "BTS", confidence="medium"), pick("Blue in Green", "Miles Davis", tags=["재즈", "연주곡"]),
                                 pick("새 곡", "새 가수"), pick("Spring Day", "bts"), pick("Nocturne", "Chopin", confidence="low")]})
    with client_for(catalog, model) as client:
        data = client.post("/api/recommend", json=body(seenIds=["m05"])).json()
    names = [r["item"]["name"] for r in data["results"]]
    # 밤편지 is the liked song (blocked), the second Spring Day is a duplicate; 5 picks were asked, 4 survive.
    assert names == ["Spring Day", "Blue in Green", "새 곡", "Nocturne"]
    assert data["meta"]["engine"] == "ai" and data["meta"]["ai"] == "used" and data["meta"]["mode"] == "rag" and data["meta"]["model"] == "fake-llm"
    assert [r["confidence"] for r in data["results"]] == ["medium", "high", "high", "low"]
    # Blue in Green is in the catalog (m11): the catalog item, with its cover, comes back instead of a new draft.
    by_name = {r["item"]["name"]: r["item"] for r in data["results"]}
    assert by_name["Blue in Green"]["id"] == "m11" and by_name["Spring Day"]["id"].startswith("ai-")
    assert by_name["Spring Day"]["subtitle"] == "BTS" and by_name["Spring Day"]["tags"] == ["차분함"]
    sent = model.payloads[0]
    assert sent["taste"]["liked"] == ["밤편지 - 아이유"] and sent["taste"]["disliked"] == ["좋은 날 - 아이유"] and sent["count"] == 9  # five wanted and four spares (2026-11-23)
    assert sent["avoid"] == ["봄날 - BTS"]  # the seen m05, as a label
    drafts = catalog.scalars(select(Item).where(Item.status == "draft")).all()
    assert {d.name for d in drafts} == {"Spring Day", "새 곡", "Nocturne"} and all(d.source == "ai_draft" for d in drafts)
    assert export_review(catalog)["items"] == []  # auto-saved picks are not review work
    log_entry = catalog.scalars(select(RecommendationLog)).one()
    assert log_entry.params["engine"] == "ai" and log_entry.mode == "rag" and log_entry.result_ids[0].startswith("ai-")
    # /api/catalog still lists reviewed items only.
    with client_for(catalog, model) as client:
        assert all(not i["id"].startswith("ai-") for i in client.get("/api/catalog?category=music").json()["items"])


@pytest.mark.db
@needs_db
def test_seen_and_pinned_ai_picks_resolve_to_labels_on_the_next_round(catalog):
    first = FakeModel({"picks": [pick("Spring Day", "BTS"), pick("Love poem", "아이유")]})
    with client_for(catalog, first) as client:
        shown = client.post("/api/recommend", json=body(count=2)).json()["results"]
    spring, love = shown[0]["item"]["id"], shown[1]["item"]["id"]
    second = FakeModel({"picks": [pick("Spring Day", "BTS"), pick("Through the Night", "IU"), pick("새 곡", "새 가수")]})
    with client_for(catalog, second) as client:
        data = client.post("/api/recommend", json=body(count=3, seenIds=[spring, love], pinnedIds=[love])).json()
    assert second.payloads[0]["avoid"] == ["Spring Day - BTS", "Love poem - 아이유"] and second.payloads[0]["count"] == 6
    names = [r["item"]["name"] for r in data["results"]]
    assert names == ["Love poem", "Through the Night", "새 곡"]  # pinned first; the repeated Spring Day was blocked
    assert data["results"][0]["contextReason"] == "고정한 곡이라 그대로 두었어요" and "confidence" not in data["results"][0]
    assert data["meta"]["newCount"] == 2


@pytest.mark.db
@needs_db
def test_model_failure_falls_back_to_the_catalog_pipeline(catalog):
    with client_for(catalog, FakeModel(TimeoutError("slow"))) as client:
        data = client.post("/api/recommend", json=body()).json()
    assert len(data["results"]) == 5 and all(not r["item"]["id"].startswith("ai-") for r in data["results"])
    expected = {"engine": "catalog", "engineWanted": "ai", "ai": "failed", "aiError": "TimeoutError", "mode": "retrieval_only"}
    assert {k: data["meta"][k] for k in expected} == expected
    with client_for(catalog, None) as client:
        off = client.post("/api/recommend", json=body()).json()
    assert off["meta"]["engine"] == "catalog" and off["meta"]["ai"] == "off"


@pytest.mark.db
@needs_db
def test_food_and_favourites_keep_the_catalog_engine(catalog):
    model = FakeModel({"picks": [pick("새 메뉴", "")]})
    with client_for(catalog, model) as client:
        food = client.post("/api/recommend", json={"category": "food", "raw": "담백한 저녁"}).json()
        saved = client.post("/api/recommend", json=body(candidateIds=["m01", "m02", "m03", "m04", "m05"])).json()
        forced = client.post("/api/recommend", json={"category": "food", "raw": "담백한 저녁", "engine": "ai", "count": 1}).json()
    assert food["meta"]["engine"] == "catalog" and saved["meta"]["engine"] == "catalog"
    assert len(model.payloads) == 1  # only the forced request reached the model
    assert forced["meta"]["engine"] == "ai" and forced["results"][0]["item"]["name"] == "새 메뉴" and forced["results"][0]["item"]["category"] == "food"


def food_pick(name, detail="BHC · 치킨", ingredients=(), base="치킨", confidence="high", broad=False):
    return {**pick(name, detail), "ingredients": list(ingredients), "baseDish": base, "broad": broad, "confidence": confidence}


def test_food_picks_name_detail_menus_and_lend_the_general_dish_photo(catalog):
    model = FakeModel({"picks": [food_pick("뿌링클", ingredients=["닭고기", "밀"]), food_pick("치킨 세트", detail="치킨", broad=True, base="없는 음식")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "food", "raw": "치킨 중에서 골라줘", "engine": "ai", "count": 2}).json()
    first, second = answer["results"]
    assert first["item"]["subtitle"] == "BHC · 치킨" and first["item"]["ingredients"] == ["닭고기", "밀"]
    assert first["item"]["parentId"] == "f13" and "broad" not in first
    assert second["broad"] is True and "parentId" not in second["item"]
    payload = model.payloads[0]
    assert "치킨" in payload["baseDishes"] and "유제품" in payload["ingredientWords"]


def test_a_pick_listing_an_excluded_ingredient_or_doubted_by_the_model_is_dropped(catalog):
    model = FakeModel({"picks": [food_pick("밀 든 메뉴", ingredients=["밀"]), food_pick("자신 없는 메뉴", confidence="low"), food_pick("해물 메뉴", ingredients=["해산물"]), food_pick("안전한 메뉴", detail="한식 · 덮밥", ingredients=["닭고기"])]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "food", "raw": "저녁", "engine": "ai", "conditions": {"excluded": ["밀", "해산물"]}}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["안전한 메뉴"]
    assert "excluded_value=3" in answer["meta"]["issues"]


def test_a_song_outside_the_years_or_without_one_is_dropped(catalog):
    model = FakeModel({"picks": [{**pick("옛 노래", "가수"), "releaseYear": 1995}, {**pick("새 노래", "가수2"), "releaseYear": 2021}, pick("모르는 해", "가수3")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "90년대", "years": {"from": 1990, "to": 1999}, "count": 3}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["옛 노래"]
    assert answer["results"][0]["item"]["releaseYear"] == 1995
    assert model.payloads[0]["releaseYears"] == {"from": 1990, "to": 1999}
    assert "out_of_years=2" in answer["meta"]["issues"]


def test_reversed_years_are_refused(catalog):
    with client_for(catalog, FakeModel({"picks": []})) as client:
        assert client.post("/api/recommend", json={"category": "music", "years": {"from": 2000, "to": 1990}}).status_code == 422


def test_written_reasons_reach_the_model_and_a_typed_favourite_is_not_recommended_back(catalog):
    model = FakeModel({"picks": [pick("뿌링클", "BHC"), pick("황금올리브", "BBQ")]})
    profile = {"notes": ["치킨: 바삭해서", "뿌링클"], "customNames": ["뿌링클"]}
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "food", "engine": "ai", "count": 2, "profile": profile}).json()
    assert model.payloads[0]["taste"]["likedText"] == ["치킨: 바삭해서", "뿌링클"]
    assert [r["item"]["name"] for r in answer["results"]] == ["황금올리브"]
    assert answer["results"][0]["tasteReason"] != NO_TASTE_REASON


def test_one_song_per_artist_while_there_are_spare_picks(catalog):
    model = FakeModel({"picks": [pick("첫 곡", "같은 가수"), pick("둘째 곡", "같은 가수"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "count": 2}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["첫 곡", "다른 곡"]


def test_songs_the_store_lists_go_first_and_unlisted_ones_are_counted(catalog, monkeypatch):
    from app import ai_engine
    from app.song_store import SongStore

    listed = {"Spring Day": "BTS", "다른 곡": "다른 가수"}
    def store(path, params, timeout):  # the US search answers with the listed songs only; nothing needs the Korean names
        return [{"trackId": 1, "trackName": t, "artistName": a} for t, a in listed.items() if params.get("term") == f"{a} {t}"]
    monkeypatch.setattr(ai_engine, "song_store", lambda: SongStore(store))
    model = FakeModel({"picks": [pick("없는 곡", "아무개"), pick("Spring Day", "BTS"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "count": 3}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["Spring Day", "다른 곡", "없는 곡"]  # short of spares, the unlisted one still fills
    assert "store_missing=1" in answer["meta"]["issues"]


def test_the_song_a_request_is_like_is_not_recommended_back(catalog):
    """'한로로의 입춘이랑 비슷한 노래' came back with 입춘 first (2026-11-24); its artist keeps one song at most."""
    model = FakeModel({"reference": {"name": "입춘", "detail": "한로로", "sound": "인디 록 · 맑은 보컬"},
                       "picks": [pick("입춘", "한로로"), pick("0+0", "한로로"), pick("사랑하게 될 거야", "한로로"), pick("다른 곡", "다른 밴드")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "한로로의 입춘이랑 비슷한 노래", "count": 3}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["0+0", "다른 곡"]
    assert "reference=1" in answer["meta"]["issues"] and "reference_artist=1" in answer["meta"]["issues"]


@pytest.mark.parametrize("text, names", [
    ("정승환 노래 추천해줘", ["너였다면", "눈사람", "이 바보야"]),
    ("정승환 노래 중에 카페 분위기에 맞는 곡", ["너였다면", "눈사람", "이 바보야"]),
    ("정승환 같은 노래 추천해줘", ["너였다면", "다른 곡"]),
    ("정승환이랑 비슷한 가수 노래", ["너였다면", "다른 곡"]),
    ("정승환 노래랑 비슷한 곡", ["너였다면", "다른 곡"]),
    ("정승환의 노래와 닮은 곡", ["너였다면", "다른 곡"]),
    ("정승환 노래 중에 아까 그 곡과 비슷한 분위기", ["너였다면", "눈사람", "이 바보야"]),
])
def test_songs_of_a_named_artist_are_what_is_asked_for(catalog, text, names):
    """2026-12-06: the model named 정승환 as the reference, and four of its five 정승환 songs were cut."""
    model = FakeModel({"reference": {"name": "", "detail": "정승환", "sound": "발라드"},
                       "picks": [pick("너였다면", "정승환"), pick("눈사람", "정승환"), pick("이 바보야", "정승환"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": text, "count": 3}).json()
    assert [r["item"]["name"] for r in answer["results"]] == names


@needs_db
def test_a_spare_replaces_a_pick_that_turns_out_already_seen(catalog):
    seen = ai_item_id("music", "본 곡", "가수 가")
    model = FakeModel({"picks": [pick("본 곡", "가수 가"), pick("새 곡", "가수 나"), pick("예비 곡", "가수 다")]})
    # The browser saw "본 곡" under the id it will resolve to, but this database has no row for it, so no label blocks it
    # before it is stored: it is dropped only by its id, and the spare takes its place.
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "count": 2, "seenIds": [seen]}).json()
    names = [r["item"]["name"] for r in answer["results"]]
    assert names == ["새 곡", "예비 곡"]
    assert "blocked_id=1" in answer["meta"]["issues"]


def test_songs_sent_often_lately_go_behind_the_others_while_there_are_spares(catalog):
    """2026-12-02: the same hits answered unrelated requests ("Super Shy" in 11 of 49). A song in three or more answers of the
    last two weeks goes after the songs that were not, and still fills in when picks would run short."""
    from datetime import datetime, timedelta, timezone

    from app.ai_engine import overused_songs
    from app.ai_items import ai_item_id

    first = FakeModel({"picks": [pick("Super Shy", "NewJeans")]})
    with client_for(catalog, first) as client:  # puts the song in the catalog as an AI item, and its id in a log
        client.post("/api/recommend", json={"category": "music", "count": 1})
    hit = ai_item_id("music", "Super Shy", "NewJeans")
    old = datetime.now(timezone.utc) - timedelta(days=30)
    catalog.add_all([RecommendationLog(category="music", conditions={}, params={}, candidate_ids=[], candidate_scores={}, result_ids=[hit], mode="rag")
                     for _ in range(2)] + [RecommendationLog(category="music", conditions={}, params={}, candidate_ids=[], candidate_scores={}, result_ids=[hit],
                                                             mode="rag", created_at=old) for _ in range(5)])
    other = ai_item_id("music", "Hype Boy", "NewJeans")  # two recent answers and old ones: not overused
    with client_for(catalog, FakeModel({"picks": [pick("Hype Boy", "NewJeans")]})) as client:
        client.post("/api/recommend", json={"category": "music", "count": 1})
    catalog.add_all([RecommendationLog(category="music", conditions={}, params={}, candidate_ids=[], candidate_scores={}, result_ids=[other], mode="rag")
                     for _ in range(2)] + [RecommendationLog(category="music", conditions={}, params={}, candidate_ids=[], candidate_scores={}, result_ids=[other],
                                                             mode="rag", created_at=old) for _ in range(3)])
    catalog.commit()
    assert overused_songs(catalog, cached=False) == {"supershynewjeans"}  # three recent answers; old ones do not count

    model = FakeModel({"picks": [pick("Super Shy", "NewJeans"), pick("다른 곡", "다른 가수"), pick("셋째 곡", "셋째 가수")]})
    with client_for(catalog, model) as client:
        two = client.post("/api/recommend", json={"category": "music", "count": 2}).json()
        three = client.post("/api/recommend", json={"category": "music", "count": 3, "seenIds": []}).json()
    assert [r["item"]["name"] for r in two["results"]] == ["다른 곡", "셋째 곡"]
    assert [r["item"]["name"] for r in three["results"]][-1] == "Super Shy"  # no spare left: it still fills in


def test_a_store_title_is_shown_but_the_song_keeps_its_id(catalog, monkeypatch):
    """The store's title goes out ("혜화동", not the invented "혜화동 (또는 로터리)"), but the id stays the model's: a song seen
    under the old name is still seen (GPT review, 2026-12-02)."""
    from app import ai_engine
    from app.ai_items import ai_item_id
    from app.song_store import SongStore

    def store(path, params, timeout):
        return [{"trackId": 1, "trackName": "혜화동", "artistName": "동물원"}] if params.get("term") == "동물원 혜화동" else []
    monkeypatch.setattr(ai_engine, "song_store", lambda: SongStore(store))
    model = FakeModel({"picks": [pick("혜화동 (또는 로터리)", "동물원"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        first = client.post("/api/recommend", json={"category": "music", "count": 1}).json()
        again = client.post("/api/recommend", json={"category": "music", "count": 1, "seenIds": [first["results"][0]["item"]["id"]]}).json()
    assert first["results"][0]["item"]["name"] == "혜화동"
    assert first["results"][0]["item"]["id"] == ai_item_id("music", "혜화동 (또는 로터리)", "동물원")
    assert [r["item"]["name"] for r in again["results"]] == ["다른 곡"]


@pytest.mark.parametrize("text", ["정승환 노래 추천해줘.", "정승환 노래 추천해줘", "비 오는 날 듣기 좋은 정승환 발라드"])
def test_the_server_reads_the_artist_when_the_model_does_not(catalog, monkeypatch, text):
    """2026-12-06 again: for "정승환 노래 추천해줘." the model left the reference empty, and 임영웅 and 김민석 came back. The
    server reads the name itself, tells the model, and keeps only that artist's songs."""
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"정승환", "임영웅"}))
    model = FakeModel({"reference": {"name": "", "detail": "", "sound": ""},
                       "picks": [pick("사랑은 늘 도망가", "임영웅"), pick("너였다면", "정승환"), pick("눈사람", "정승환"), pick("이 바보야", "정승환")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": text, "count": 3}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["너였다면", "눈사람", "이 바보야"]
    assert model.payloads[0]["artist"] == "정승환"


def test_a_mood_names_no_artist_to_the_model(catalog, monkeypatch):
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"정승환"}))
    model = FakeModel({"reference": {"name": "", "detail": "", "sound": ""}, "picks": [pick("너였다면", "정승환"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "정승환 같은 발라드 추천해줘", "count": 2}).json()
    assert "artist" not in model.payloads[0]
    assert [r["item"]["name"] for r in answer["results"]] == ["너였다면", "다른 곡"]


def test_the_artists_known_songs_answer_when_the_model_gives_none_of_theirs(catalog, monkeypatch):
    """GPT review: with none of the artist's songs left (or the model failing), the catalog's answer ignored the artist."""
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"정승환"}))
    first = FakeModel({"reference": {"name": "", "detail": "", "sound": ""}, "picks": [pick("너였다면", "정승환"), pick("눈사람", "정승환")]})
    with client_for(catalog, first) as client:
        client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 추천해줘", "count": 2})
    others = FakeModel({"reference": {"name": "", "detail": "", "sound": ""}, "picks": [pick("사랑은 늘 도망가", "임영웅")]})
    with client_for(catalog, others) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 추천해줘", "count": 3}).json()
    assert sorted(r["item"]["name"] for r in answer["results"]) == ["너였다면", "눈사람"]
    assert "artist_fill=2" in answer["meta"]["issues"]
    with client_for(catalog, FakeModel(RuntimeError("model down"))) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 추천해줘", "count": 3}).json()
    assert sorted(r["item"]["name"] for r in answer["results"]) == ["너였다면", "눈사람"]


def test_no_other_singer_stands_in_for_the_artist_asked_for(catalog, monkeypatch):
    """GPT review: with none of the artist's songs anywhere, the catalog's answer brought other singers back. Now it keeps
    only theirs, even if that is none; a failed model is not counted as the model's answer."""
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"없는가수"}))
    model = FakeModel({"reference": {"name": "", "detail": "", "sound": ""}, "picks": [pick("사랑은 늘 도망가", "임영웅")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "없는가수 노래 추천해줘", "count": 3}).json()
    assert answer["results"] == []
    assert answer["meta"]["ai"] == "failed"


def test_a_refused_artist_is_not_pinned_by_the_models_reference(catalog, monkeypatch):
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"정승환"}))
    model = FakeModel({"reference": {"name": "", "detail": "정승환", "sound": ""}, "picks": [pick("너였다면", "정승환"), pick("다른 곡", "다른 가수")]})
    with client_for(catalog, model) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 말고 다른 발라드", "count": 2}).json()
    assert "다른 곡" in [r["item"]["name"] for r in answer["results"]]


def test_songs_answered_after_a_failed_model_say_the_model_failed(catalog, monkeypatch):
    from app import similar
    monkeypatch.setattr(similar, "known_artists", lambda session: frozenset({"정승환"}))
    with client_for(catalog, FakeModel({"reference": {"name": "", "detail": "", "sound": ""}, "picks": [pick("너였다면", "정승환")]})) as client:
        client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 추천해줘", "count": 1})
    with client_for(catalog, FakeModel(RuntimeError("model down"))) as client:
        answer = client.post("/api/recommend", json={"category": "music", "raw": "정승환 노래 추천해줘", "count": 2}).json()
    assert [r["item"]["name"] for r in answer["results"]] == ["너였다면"]
    assert answer["meta"]["ai"] == "failed" and "model_failed=1" in answer["meta"]["issues"]
