from collections.abc import Callable
from functools import lru_cache

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ..ai_engine import engine_for, recommend_ai, recommend_new
from ..budget import BudgetedEmbedder, Gate, allowance_for, take_total
from ..config import Settings, get_settings
from ..db import get_session
from ..embeddings import GeminiEmbedder, QueryEmbedder
from ..llm.client import JsonModel
from ..llm.provider import FallbackModel, model_named, shared_model
from ..ratelimit import client_address
from ..models import RecommendationLog
from ..recommend import PipelineConfig, recommend
from ..schemas import RecommendRequest
from ..similar import artist_request, similar_request
from ..stats import count
from .auth import optional_user_id

router = APIRouter()


@lru_cache
def get_query_embedder() -> Callable[[str], list[float]] | None:
    """None without an API key: ranking then uses taste and condition tags only."""
    settings = get_settings()
    if not settings.gemini_api_key:
        return None
    # One attempt with a short timeout: a slow embedding should degrade the ranking, not stall the request.
    # The embedding is a paid call too: a sentence not in the cache is counted against the service's day (budget.py).
    return QueryEmbedder(BudgetedEmbedder(GeminiEmbedder(settings.gemini_api_key, settings.embedding_model, settings.embedding_dim,
                                                         attempts=1, timeout_ms=5000), take_total))


def get_rerank_model() -> JsonModel | None:
    """None without an API key or with RERANK_ENABLED=false: results stay retrieval_only."""
    return shared_model(budgeted=True) if get_settings().rerank_enabled else None


def get_ai_engine_model(model: JsonModel | None = Depends(get_rerank_model)) -> JsonModel | None:
    """The model that names items itself (engine "ai"): the rerank model, its 429 cooldown and its test override."""
    return model


def get_similar_model() -> JsonModel | None:
    """The larger model for "X 같은 노래" (similar.py); None when it is off, or the same as the everyday one."""
    settings = get_settings()
    if not settings.rerank_enabled or not settings.similar_model or settings.similar_model == settings.llm_model:
        return None
    return model_named(settings.similar_model, True, settings.similar_timeout_ms)


def get_pipeline_config() -> PipelineConfig:
    return PipelineConfig(log_raw_text=get_settings().log_raw_text)


# The larger model's 12 s, then the everyday one's 10 s when that fails; the rest is room for the store and the database.
SLOW_WAIT_MS = 30000


def rest_of(request: RecommendRequest, fresh: dict) -> RecommendRequest:
    """What the AI is still asked for once the listened new songs are in."""
    ids = [r["item"]["id"] for r in fresh["results"]]
    return request.model_copy(update={"count": request.result_count - len(ids), "seenIds": [*request.seenIds, *ids]})


def add_to_new(session: Session, fresh: dict, rest: dict, wanted: int) -> dict:
    ids = {r["item"]["id"] for r in fresh["results"]}
    results = [*fresh["results"], *(r for r in rest["results"] if r["item"]["id"] not in ids)][:wanted]
    if (log := session.get(RecommendationLog, uuid.UUID(rest["meta"]["requestId"]))) is not None:  # one line for the whole answer
        log.result_ids = [r["item"]["id"] for r in results]
        session.commit()
    return {**rest, "results": results, "meta": {**rest["meta"], "fresh": len(ids), "eligibleCount": len(results),
                                                 "newCount": rest["meta"]["newCount"] + len(ids)}}


@router.post("/api/recommend")
def recommend_route(request: RecommendRequest, http: Request, session: Session = Depends(get_session),
                    embed_query=Depends(get_query_embedder), rerank_model=Depends(get_rerank_model),
                    ai_model=Depends(get_ai_engine_model), similar_model=Depends(get_similar_model), config: PipelineConfig = Depends(get_pipeline_config),
                    user_id: uuid.UUID | None = Depends(optional_user_id), settings: Settings = Depends(get_settings)):
    # The models go through this request's gate (budget.py): the caller's day is charged at the first call that really
    # reaches a model, and past the allowance or the service's budget the pipeline answers as it does when a model
    # fails. `limit` then tells the browser it was a limit, not a fault.
    gate = Gate(allowance_for(http, user_id, session, settings))
    ai_model, rerank_model, embed_query = gate.model(ai_model), gate.model(rerank_model), gate.embedder(embed_query)
    if engine_for(request) == "ai" and (fresh := recommend_new(session, request, config, ai_model)) is not None:
        answer = fresh if fresh.pop("complete") else add_to_new(
            session, fresh, recommend_ai(session, rest_of(request, fresh), ai_model, config, embed_query=embed_query, rerank_model=rerank_model), request.result_count)
    elif engine_for(request) == "ai":
        if (ai_model is not None and similar_model is not None and request.category == "music" and request.waitMs >= SLOW_WAIT_MS
                and (similar_request(session, request.raw) or artist_request(session, request.raw))):
            ai_model = FallbackModel(gate.model(similar_model), ai_model)  # one gate: the caller's day is charged once either way
            rerank_model = embed_query = None  # after two models failed, the list answers at once: no third call, no 5 s embedding
        answer = recommend_ai(session, request, ai_model, config, embed_query=embed_query, rerank_model=rerank_model)
    else:
        answer = recommend(session, request, embed_query, config, rerank_model=rerank_model)
        answer["meta"]["engine"] = "catalog"
    if limit := gate.limit():
        answer["meta"]["limit"] = limit
    count(session, f"recommend:{request.category}", address=client_address(http, settings.trust_proxy))  # admin dashboard (stats.py)
    return answer
