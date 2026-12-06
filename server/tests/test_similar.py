"""Requests for songs like a named song go to the larger model, and back to the everyday one when it fails (2026-12-03)."""
import pytest

from app import similar
from app.budget import AllowanceSpent, BudgetSpent
from app.evaluation_ai import load_ai_cases
from app.llm.provider import FallbackModel
from app.models import Item
from app.routes.recommend import get_similar_model
from app.similar import known_artists, wants_similar
from tests.test_ai_engine import FakeModel, catalog, client_for, pick  # noqa: F401 - `catalog` is a fixture

ARTISTS = {a.casefold() for a in similar.ALIASES if len(a) >= 2} - similar.ORDINARY
MUSIC = [c for c in load_ai_cases()["cases"] if c["category"] == "music"]


@pytest.mark.parametrize("case", MUSIC, ids=[c["id"] for c in MUSIC])
def test_the_evaluation_requests_are_told_apart(case):
    assert wants_similar(case["text"], ARTISTS) == (case["kind"] == "similar")


@pytest.mark.parametrize("text", ["카페 같은 분위기의 노래", "여름 느낌 노래", "비 오는 날 같은 노래", "꿈처럼 몽환적인 곡", "비슷한 분위기로 잔잔하게", "아까랑 비슷한 거",
                                  "k-pop 스타일로 신나게", "lofi 느낌 공부 음악", "City pop 느낌", "R&B 느낌의 끈적한 노래", "노을 같은 분위기", "여자친구랑 듣기 좋은 느낌", "아이유 노래", ""])
def test_a_mood_is_not_a_named_song(text):
    assert not wants_similar(text, ARTISTS | {"노을", "여자친구"} - similar.ORDINARY)


@pytest.mark.parametrize("text", ["아이유 같은 노래", "밤편지랑 비슷한 노래", "Coldplay 느낌", "BTS 봄날 같은 곡"])
def test_a_named_song_or_artist_is(text):
    assert wants_similar(text, ARTISTS)


def test_a_failure_goes_to_the_second_model_and_a_spent_limit_does_not():
    ok = FakeModel({"picks": []})
    ok.model = "lite"
    model = FallbackModel(FakeModel(TimeoutError("slow")), ok)
    assert model.generate_json("s", {}, {}) == {"picks": []} and model.model == "lite"
    for spent in (AllowanceSpent("x"), BudgetSpent("x")):
        with pytest.raises(type(spent)):
            FallbackModel(FakeModel(spent), ok).generate_json("s", {}, {})
    assert len(ok.payloads) == 1
    assert FallbackModel(FakeModel({"picks": []}), FakeModel({"picks": [1]})).generate_json("s", {}, {}) == {"picks": [1]}  # an empty list too


def ask(catalog, large, everyday, text, wait=32000):  # noqa: F811
    with client_for(catalog, everyday) as client:
        client.app.dependency_overrides[get_similar_model] = lambda: large
        return client.post("/api/recommend", json={"category": "music", "raw": text, "count": 1, "waitMs": wait}).json()


def test_the_route_uses_the_larger_model_only_for_a_named_song(catalog, monkeypatch):  # noqa: F811
    monkeypatch.setattr(similar, "_artists", None)
    large, everyday = FakeModel({"picks": [pick("큰 모델 곡")]}), FakeModel({"picks": [pick("평소 곡")]})
    large.model = "large"
    answer = ask(catalog, large, everyday, "아이유 밤편지 같은 노래")
    assert answer["results"][0]["item"]["name"] == "큰 모델 곡" and answer["meta"]["model"] == "large" and everyday.payloads == []
    assert ask(catalog, large, everyday, "비 오는 밤 잔잔하게")["results"][0]["item"]["name"] == "평소 곡"
    answer = ask(catalog, FakeModel(TimeoutError("slow")), everyday, "아이유 밤편지 같은 노래")
    assert answer["meta"]["ai"] == "used" and answer["meta"]["model"] == "fake-llm"
    asked = len(large.payloads)  # a browser that waits only 15 s (an older build) never gets the slow model
    assert ask(catalog, large, everyday, "아이유 밤편지 같은 노래", wait=0)["meta"]["model"] == "fake-llm" and len(large.payloads) == asked


def test_unreadable_artists_mean_the_everyday_model_not_an_error(catalog, monkeypatch):  # noqa: F811
    def broken(session):
        raise RuntimeError("db")
    monkeypatch.setattr(similar, "known_artists", broken)
    assert similar.similar_request(catalog, "카페 같은 분위기") is False
    assert similar.similar_request(catalog, "밤편지랑 비슷한 노래") is True  # settled without them


def test_known_artists_come_from_the_items_without_one_letter_names(catalog, monkeypatch):  # noqa: F811
    monkeypatch.setattr(similar, "_artists", None)
    row = catalog.query(Item).filter(Item.category == "music").first()
    row.artist = "새 가수"
    catalog.commit()
    names = known_artists(catalog)
    assert "새 가수" in names and "넬" not in names and "노을" not in names
    monkeypatch.setattr(similar, "_artists", None)


@pytest.mark.parametrize("text, artist", [
    ("정승환 노래 추천해줘.", "정승환"), ("정승환의 신곡", "정승환"), ("비 오는 날 정승환 발라드 틀어줘", "정승환"), ("아이유 노래 중에 잔잔한 거", "아이유"),
    ("정승환 같은 노래", ""), ("정승환 노래 같은 곡", ""), ("정승환이랑 비슷한 노래", ""), ("정승환 콘서트 가는 길", ""), ("노을 노래", ""),
    ("잔잔한 노래", ""), ("", ""),
    ("정승환 노래 말고 다른 발라드", ""), ("아이유 노래와 정승환 노래", ""), ("Straße 걸으며 정승환 노래", "정승환"),
])
def test_the_artist_whose_songs_are_asked_for(text, artist):
    """2026-12-06: the server reads the name, so "정승환 노래 추천해줘." no longer waits on the model to name it."""
    assert similar.named_artist(text, {"정승환", "아이유", "임영웅"}) == artist
