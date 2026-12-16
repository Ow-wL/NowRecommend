"""Claude as a JsonModel (2026-12-01), for the admin lab only: the same request the AI engine sends Gemini, so the two
answers can be compared side by side (routes/lab.py). Production recommendations still go to Gemini (llm/provider.py).

Structured outputs (output_config.format) make the answer valid JSON for the schema; the schema the engine builds is
completed here with what Claude requires (additionalProperties: false on every object) and a short note on each field.

Settings measured on 2026-12-01 (claude-haiku-5-5, music, the lab's own request):
- effort low (adaptive thinking): about one answer in three stopped after one or two picks with empty fields, in 2 s;
  the lab showed "no answer passed the checks". Effort medium with thinking: always complete, but 14-25 s.
- Thinking off, effort high: about 7 s, still one empty answer in six. With the field notes below: 10 of 10 complete.
So thinking is off (picking songs needs knowledge more than long reasoning) and every field says it must be filled.
"""
import copy
import json

from ..retrieval.reasons import NO_TASTE_REASON
from .client import usage_log


# What each field of a pick holds. Without these, Claude sometimes closed the list after a pick or two with empty strings.
FIELD_NOTES = {
    "name": "곡명 또는 메뉴 이름. 비우지 않는다.",
    "detail": "음악은 원곡 아티스트, 음식은 짧은 설명. 비우지 않는다.",
    "tasteReason": "평소 취향과의 연결, 40자 이내 한 문장. taste가 비었거나 연결이 약하면 새로운 취향이라고 쓴다. 비우지 않는다.",
    "contextReason": "이번 상황과의 연결, 40자 이내 한 문장. 비우지 않는다.",
    "sound": "곡의 실제 소리, 20자 안팎. 비우지 않는다.",
    "releaseYear": "처음 발매된 해.",
    "baseDish": "이 메뉴가 baseDishes 중 한 음식의 한 종류일 때만 그 이름. 비슷하기만 한 다른 음식이면 빈 문자열.",
    "ingredients": "ingredientWords 중 이 메뉴에 들어가는 것.",
}
PICKS_NOTE = "추천 목록. 요청의 count개를 빠짐없이 채운다."


def strict_schema(schema: dict) -> dict:
    """A copy with additionalProperties: false on every object, which Claude's structured outputs require, and a
    description on the picks and their fields (FIELD_NOTES)."""
    out = copy.deepcopy(schema)
    picks = out.get("properties", {}).get("picks")
    if isinstance(picks, dict):
        picks.setdefault("description", PICKS_NOTE)
        for key, field in picks.get("items", {}).get("properties", {}).items():
            if key in FIELD_NOTES:
                field.setdefault("description", FIELD_NOTES[key])

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "object":
                node["additionalProperties"] = False
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(out)
    return out


class ClaudeJsonModel:
    def __init__(self, api_key: str, model: str, timeout_ms: int = 30000, effort: str = "high", max_tokens: int = 8000, client=None):
        if client is None:
            import anthropic

            # No retry inside: the day's budget counts one call per generate_json, and the lab shows a failure rather than waiting it out.
            client = anthropic.Anthropic(api_key=api_key, timeout=timeout_ms / 1000, max_retries=0)
        self.client, self.model, self.effort, self.max_tokens = client, model, effort, max_tokens

    def generate_json(self, system: str, payload: dict, schema: dict) -> dict:
        response = self.client.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            system=system,
            # The request is data for the model, never instructions; the system instruction says so too.
            messages=[{"role": "user", "content": json.dumps(payload, ensure_ascii=False)}],
            thinking={"type": "disabled"},  # see the module notes: thinking added 10-20 s and no better picks
            output_config={"effort": self.effort, "format": {"type": "json_schema", "schema": strict_schema(schema)}},
        )
        usage = getattr(response, "usage", None)
        if usage is not None:
            usage_log.warning("model usage model=%s prompt=%d output=%d", self.model, getattr(usage, "input_tokens", 0) or 0,
                              getattr(usage, "output_tokens", 0) or 0)
        if response.stop_reason in ("refusal", "max_tokens"):
            raise ValueError(f"model stopped: {response.stop_reason}")
        text = next((b.text for b in response.content if getattr(b, "type", None) == "text"), "")
        value = json.loads(text)
        if not isinstance(value, dict):
            raise ValueError("model returned non-object JSON")
        # With no taste to connect to, Claude keeps to "do not invent a taste" and leaves tasteReason empty, which the
        # checks then drop as incomplete (2026-12-01, four answers in ten). The engine shows NO_TASTE_REASON for a request
        # with no taste anyway (ai_engine.recommend_ai), so the empty field gets that sentence instead.
        taste = payload.get("taste") or {}
        if not (taste.get("liked") or taste.get("likedTags") or taste.get("likedText")):
            for pick in value.get("picks") or []:
                if isinstance(pick, dict) and not str(pick.get("tasteReason") or "").strip():
                    pick["tasteReason"] = NO_TASTE_REASON
        return value
