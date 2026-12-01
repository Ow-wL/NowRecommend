"""The evaluation command's spending guards (2026-12-02): evaluation runs used up the prepaid Gemini credit production shares."""
from types import SimpleNamespace

import pytest

from app.cli.eval_ai import confirm_cost, estimate, gemini_key
from app.config import Settings


def test_evaluations_need_their_own_gemini_key_unless_told_otherwise():
    args = SimpleNamespace(main_key=False)
    with pytest.raises(SystemExit, match="EVAL_GEMINI_API_KEY"):
        gemini_key(Settings(gemini_api_key="production"), args)
    assert gemini_key(Settings(gemini_api_key="production", eval_gemini_api_key="eval"), args) == "eval"
    assert gemini_key(Settings(gemini_api_key="production"), SimpleNamespace(main_key=True)) == "production"


def test_a_step_says_its_cost_and_stops_past_the_limit(capsys):
    assert estimate("claude-haiku-5-5", "judge", 49) < estimate("gemini-3.6-flash", "judge", 49)
    assert estimate("some-new-model", "run", 10) is None
    confirm_cost("gemini-3.5-flash-lite", "run", 10, SimpleNamespace(max_usd=0.5, yes=False))
    assert "about $" in capsys.readouterr().out
    with pytest.raises(SystemExit, match="--yes"):
        confirm_cost("gemini-3.6-flash", "judge", 1000, SimpleNamespace(max_usd=0.5, yes=False))
    with pytest.raises(SystemExit):
        confirm_cost("some-new-model", "run", 1, SimpleNamespace(max_usd=0.5, yes=False))
    confirm_cost("gemini-3.6-flash", "judge", 1000, SimpleNamespace(max_usd=0.5, yes=True))
