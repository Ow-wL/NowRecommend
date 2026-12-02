import logging
from collections.abc import Callable
from functools import lru_cache

from ..budget import AllowanceSpent, BudgetSpent, take_total
from ..config import get_settings
from .client import CooldownModel, GeminiJsonModel, JsonModel


log = logging.getLogger(__name__)


class FallbackModel:
    """Asks `first`, and `second` when it fails (a timeout, an overload, bad JSON, an empty list). Made for one request: `model` then names
    the one that answered. A spent daily limit is not a failure to work around, so it is passed on."""

    def __init__(self, first: JsonModel, second: JsonModel):
        self.first, self.second, self.model = first, second, first.model

    def generate_json(self, system: str, payload: dict, schema: dict) -> dict:
        try:
            answer = self.first.generate_json(system, payload, schema)
            if not answer.get("picks"):
                raise ValueError("no picks")
            return answer
        except (AllowanceSpent, BudgetSpent):
            raise
        except Exception as exc:  # noqa: BLE001 - whatever went wrong, the faster model is still there
            log.warning("%s failed (%s); asking %s", self.first.model, type(exc).__name__, self.second.model)
            self.model = self.second.model
            return self.second.generate_json(system, payload, schema)


class BudgetedModel:
    """Asks the daily budget before every call, so the bill has a ceiling whoever is calling."""

    def __init__(self, inner: JsonModel, take: Callable[[], bool]):
        self.inner, self.model, self.take = inner, inner.model, take

    def generate_json(self, system: str, payload: dict, schema: dict) -> dict:
        if not self.take():
            raise BudgetSpent("daily AI budget spent")
        return self.inner.generate_json(system, payload, schema)


@lru_cache
def model_named(name: str, budgeted: bool = False, timeout_ms: int | None = None) -> JsonModel | None:
    """One object per model name: the quota is per model and project, so a 429 seen by one caller
    must pause every other caller of the same model too. `budgeted` (the API's routes): every call is first counted
    against the day's budget; the command-line tools (draft, eval) are not, they run by hand on a developer's key.
    The budget sits inside the cooldown, so a paused model spends nothing."""
    settings = get_settings()
    if not settings.gemini_api_key:
        return None
    model: JsonModel = GeminiJsonModel(settings.gemini_api_key, name, timeout_ms=timeout_ms or settings.rerank_timeout_ms)
    if budgeted:
        model = BudgetedModel(model, take_total)
    return CooldownModel(model)


def shared_model(budgeted: bool = False) -> JsonModel | None:
    """The configured model (LLM_MODEL), shared by rerank, parsing and drafting."""
    return model_named(get_settings().llm_model, budgeted)
