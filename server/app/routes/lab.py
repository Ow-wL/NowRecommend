"""The admin lab (2026-12-01): one sentence, the same request to Gemini (what production uses) and to Claude, side by side.

For deciding whether Claude should answer recommendations, before anything changes for users. Nothing is saved: no
request log, no AI 추천 기록 rows (ask_picks needs no database), no stats. Each model call counts against the day's AI
budget like any other (reading the sentence may take a third), so the lab cannot run up a bill past it. Admins only; the sentence goes to Google and to
Anthropic, so the screen asks for test sentences, never a member's own words.
"""
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, StringConstraints
from sqlalchemy.orm import Session

from ..ai_engine import ask_picks
from ..budget import BudgetSpent, take_total
from ..catalog import reviewed_items
from ..config import Settings, get_settings
from ..db import get_session
from ..llm.claude import ClaudeJsonModel
from ..llm.client import JsonModel
from ..llm.free import FreePick
from ..llm.provider import BudgetedModel, shared_model
from ..models import User
from ..schemas import Conditions, RecommendRequest
from ..song_store import song_store
from ..vocab import get_vocab
from ..parsing.service import ParseService
from .reports import require_admin

router = APIRouter()


class LabRequest(BaseModel):
    category: Literal["food", "music"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=300)]


def lab_models(settings: Settings = Depends(get_settings)) -> dict[str, JsonModel | None]:
    """Gemini as production has it (budget and back-off included), and Claude when a key is set, counted the same way."""
    claude = None
    if settings.anthropic_api_key:
        claude = BudgetedModel(ClaudeJsonModel(settings.anthropic_api_key, settings.lab_claude_model), take_total)
    return {"gemini": shared_model(budgeted=True), "claude": claude}


def _pick(p: FreePick) -> dict:
    return {"name": p.name, "detail": p.detail, "tasteReason": p.taste_reason, "contextReason": p.context_reason,
            "confidence": p.confidence, "releaseYear": p.release_year, "listed": p.listed, "ingredients": p.ingredients}


def _answer(provider: str, model: JsonModel | None, request: RecommendRequest, dishes) -> dict:
    if model is None:
        return {"provider": provider, "model": None, "ms": None, "picks": [], "dropped": None, "error": "not_configured"}
    started = time.perf_counter()
    try:
        validation = ask_picks(request, model, [], [], [], request.result_count, dishes, song_store())
    except BudgetSpent:
        error, validation = "budget", None
    except Exception as exc:  # what went wrong is the point of a lab: shown, not hidden behind the catalog
        error, validation = type(exc).__name__, None
    else:
        error = None if validation.picks else "empty"
    return {"provider": provider, "model": model.model, "ms": round((time.perf_counter() - started) * 1000),
            "picks": [_pick(p) for p in validation.picks] if validation else [], "dropped": validation.summary() if validation else None,
            "error": error}


@router.post("/api/admin/lab/compare")
def compare(body: LabRequest, _: User = Depends(require_admin), session: Session = Depends(get_session),
            models: dict[str, JsonModel | None] = Depends(lab_models), settings: Settings = Depends(get_settings)):
    # The sentence is read once, by the rules and (as production does) Gemini, so both models get the same conditions.
    # A parser of its own (GPT review): the shared one keeps sentences in its cache, and a lab sentence must not stay there.
    parsed = ParseService().parse(body.category, body.text, get_vocab(), models["gemini"] if settings.parse_enabled else None)
    conditions = Conditions(tags=parsed["conditions"]["tags"], excluded=parsed["conditions"]["excluded"])
    request = RecommendRequest(category=body.category, raw=body.text, conditions=conditions)
    dishes = {r.name: {*r.tags, *r.ingredients} for r in reviewed_items(session) if r.category == "food"} if body.category == "food" else None
    # Both at once: each model's time is its own, and the wait is the slower one, not the sum.
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(_answer, name, models[name], request, dishes) for name in ("gemini", "claude")]
        answers = [f.result() for f in futures]
    return {"conditions": conditions.model_dump(), "parsedBy": parsed.get("source"), "answers": answers}
