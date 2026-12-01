"""The admin lab (2026-12-01): the same request to Gemini and Claude, side by side, admins only, nothing saved."""
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.db import get_session
from app.llm.claude import ClaudeJsonModel, strict_schema
from app.llm.free import response_schema
from app.main import create_app
from app.models import User
from app.routes import lab
from app.auth import TokenSigner
from app.routes.auth import current_user, get_signer
from app.routes.reports import require_admin

SONGS = [("밤편지", "아이유"), ("봄날", "방탄소년단"), ("사건의 지평선", "윤하"), ("Hype Boy", "NewJeans"), ("눈의 꽃", "박효신"),
         ("가시", "버즈"), ("주저하는 연인들을 위해", "잔나비"), ("그대에게", "신해철"), ("소주 한 잔", "임창정")]


def music_answer(offset: int = 0) -> dict:
    picks = [{"name": n, "detail": d, "tasteReason": "잔잔해요", "contextReason": "밤에 어울려요", "confidence": "high", "tags": [],
              "releaseYear": 2017, "sound": "피아노"} for n, d in SONGS[offset:offset + 9]]
    return {"reference": {"name": "", "detail": "", "sound": ""}, "picks": picks}


class Fake:
    def __init__(self, model: str, answer=None, error: Exception | None = None):
        self.model, self.answer, self.error, self.asked = model, answer, error, []

    def generate_json(self, system, payload, schema):
        self.asked.append(payload)
        if self.error:
            raise self.error
        return self.answer


def client(models, admin: bool | None = True):
    """admin True: an admin; False: no one signed in; None: a signed-in member who is not an admin."""
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(parse_enabled=False, song_store_check=False, auth_secret="test-secret")
    app.dependency_overrides[get_session] = lambda: None
    app.dependency_overrides[lab.lab_models] = lambda: models
    app.dependency_overrides[get_signer] = lambda: TokenSigner("test-secret", 3600)
    if admin:
        app.dependency_overrides[require_admin] = lambda: User(email="op@example.com", is_admin=True)
    elif admin is None:
        app.dependency_overrides[current_user] = lambda: User(email="member@example.com", is_admin=False)
    return TestClient(app)


def test_both_models_get_the_same_request_and_answer_side_by_side(monkeypatch):
    monkeypatch.setattr(lab, "song_store", lambda: None)
    gemini, claude = Fake("gemini-3.5-flash-lite", music_answer()), Fake("claude-haiku-5-5", music_answer(1))
    res = client({"gemini": gemini, "claude": claude}).post("/api/admin/lab/compare", json={"category": "music", "text": "비 오는 밤 혼자 잔잔하게"})
    assert res.status_code == 200
    body = res.json()
    assert [a["provider"] for a in body["answers"]] == ["gemini", "claude"]
    assert [a["model"] for a in body["answers"]] == ["gemini-3.5-flash-lite", "claude-haiku-5-5"]
    assert len(body["answers"][0]["picks"]) == 5 and body["answers"][0]["picks"][0]["name"] == "밤편지"
    assert body["answers"][1]["picks"][0]["name"] == "봄날"
    assert all(a["error"] is None and isinstance(a["ms"], int) for a in body["answers"])
    assert gemini.asked == claude.asked  # the very same payload


def test_a_failing_or_missing_model_is_shown_not_hidden(monkeypatch):
    monkeypatch.setattr(lab, "song_store", lambda: None)
    res = client({"gemini": Fake("g", error=TimeoutError("slow")), "claude": None}).post("/api/admin/lab/compare", json={"category": "music", "text": "신나는 노래"})
    gemini, claude = res.json()["answers"]
    assert gemini["error"] == "TimeoutError" and gemini["picks"] == []
    assert claude["error"] == "not_configured" and claude["model"] is None


def test_only_admins():
    gemini, claude = Fake("g", music_answer()), Fake("c", music_answer())
    for who, status in ((False, 401), (None, 403)):
        res = client({"gemini": gemini, "claude": claude}, admin=who).post("/api/admin/lab/compare", json={"category": "music", "text": "신나는 노래"})
        assert res.status_code == status
    assert gemini.asked == [] and claude.asked == []  # nothing asked, nothing spent


def test_claude_is_there_only_with_a_key(monkeypatch):
    monkeypatch.setattr(lab, "shared_model", lambda budgeted=False: None)
    assert lab.lab_models(Settings())["claude"] is None
    with_key = lab.lab_models(Settings(anthropic_api_key="k", lab_claude_model="claude-haiku-5-5"))["claude"]
    assert with_key is not None and with_key.model == "claude-haiku-5-5"


def test_claude_schema_closes_every_object():
    schema = strict_schema(response_schema(["잔잔함"]))
    assert schema["additionalProperties"] is False
    assert schema["properties"]["reference"]["additionalProperties"] is False
    assert schema["properties"]["picks"]["items"]["additionalProperties"] is False
    assert "additionalProperties" not in response_schema(["잔잔함"])  # the engine's own schema is left as it was
    # Every pick field says it must be filled: without it Claude sometimes stopped after one empty pick (2026-12-01).
    assert "count" in schema["properties"]["picks"]["description"]
    assert all("description" in f for f in schema["properties"]["picks"]["items"]["properties"].values() if f.get("type") == "string" and "enum" not in f)


class FakeMessages:
    def __init__(self, response):
        self.response, self.kwargs = response, None

    def create(self, **kwargs):
        self.kwargs = kwargs
        return self.response


def test_claude_model_sends_the_payload_as_data_with_structured_output():
    response = SimpleNamespace(stop_reason="end_turn", usage=SimpleNamespace(input_tokens=10, output_tokens=5),
                               content=[SimpleNamespace(type="thinking"), SimpleNamespace(type="text", text='{"picks": []}')])
    messages = FakeMessages(response)
    model = ClaudeJsonModel("k", "claude-haiku-5-5", client=SimpleNamespace(messages=messages))
    assert model.generate_json("시스템", {"situation": "비"}, {"type": "object", "properties": {}}) == {"picks": []}
    sent = messages.kwargs
    assert sent["system"] == "시스템" and json.loads(sent["messages"][0]["content"]) == {"situation": "비"}
    assert sent["output_config"]["effort"] == "high" and sent["thinking"] == {"type": "disabled"}
    assert sent["output_config"]["format"]["schema"]["additionalProperties"] is False


@pytest.mark.parametrize("stop", ["max_tokens", "refusal"])
def test_claude_model_refuses_a_cut_or_refused_answer(stop):
    response = SimpleNamespace(stop_reason=stop, usage=None, content=[SimpleNamespace(type="text", text='{"pi')])
    model = ClaudeJsonModel("k", "m", client=SimpleNamespace(messages=FakeMessages(response)))
    with pytest.raises(ValueError, match=stop):
        model.generate_json("s", {}, {"type": "object"})


def test_claude_schema_for_food_closes_every_object_too():
    schema = strict_schema(response_schema(["따뜻한"], ["밀"]))
    assert schema["additionalProperties"] is False and schema["properties"]["picks"]["items"]["additionalProperties"] is False


def test_claude_fills_an_empty_taste_reason_only_when_there_is_no_taste():
    from app.retrieval.reasons import NO_TASTE_REASON
    answer = '{"picks": [{"name": "밤편지", "tasteReason": ""}]}'
    response = SimpleNamespace(stop_reason="end_turn", usage=None, content=[SimpleNamespace(type="text", text=answer)])
    model = ClaudeJsonModel("k", "m", client=SimpleNamespace(messages=FakeMessages(response)))
    empty = {"taste": {"liked": [], "likedTags": [], "likedText": [], "disliked": []}}
    assert model.generate_json("s", empty, {"type": "object"})["picks"][0]["tasteReason"] == NO_TASTE_REASON
    liked = {"taste": {"liked": ["봄날 - 방탄소년단"], "likedTags": [], "likedText": [], "disliked": []}}
    assert model.generate_json("s", liked, {"type": "object"})["picks"][0]["tasteReason"] == ""  # left to the checks
