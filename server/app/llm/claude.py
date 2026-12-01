"""Claude as a JsonModel (2026-12-01), for the admin lab only: the same request the AI engine sends Gemini, so the two
answers can be compared side by side (routes/lab.py). Production recommendations still go to Gemini (llm/provider.py).

Structured outputs (output_config.format) make the answer valid JSON for the schema; the schema the engine builds is
completed here with what Claude requires (additionalProperties: false on every object). Thinking stays adaptive with
effort low: picking a few menus or songs needs knowledge more than long reasoning, and thinking is billed as output.
"""
import copy
import json

from .client import usage_log


def strict_schema(schema: dict) -> dict:
    """A copy with additionalProperties: false on every object, which Claude's structured outputs require."""
    out = copy.deepcopy(schema)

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
    def __init__(self, api_key: str, model: str, timeout_ms: int = 30000, effort: str = "low", max_tokens: int = 8000, client=None):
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
        return value
