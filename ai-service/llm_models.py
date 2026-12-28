"""The one place that names the LLM models and the request parameters they need."""

import os
from typing import Any, Dict, Optional

DEFAULT_OPENAI_MODEL = "gpt-6-luna"
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"

# OpenAI ends every model of these families on 2027-01-14 or earlier
# (https://developers.openai.com/api/docs/deprecations). An old browser tab, a saved request or an old
# OPENAI_MODEL may still name one, so they are replaced instead of failing at the provider.
_RETIRED_OPENAI_PREFIXES = ("gpt-3.5", "gpt-4")


def resolve_openai_model(name: Optional[str] = None) -> str:
    """The model to call: the one asked for, else OPENAI_MODEL, else the default. Never a retired one."""
    for candidate in (name, os.getenv("OPENAI_MODEL")):
        candidate = (candidate or "").strip()
        if candidate and not candidate.startswith(_RETIRED_OPENAI_PREFIXES):
            return candidate
    return DEFAULT_OPENAI_MODEL


def resolve_gemini_model(name: Optional[str] = None) -> str:
    return (name or "").strip() or (os.getenv("GEMINI_MODEL") or "").strip() or DEFAULT_GEMINI_MODEL


def openai_chat_params(model: Optional[str], max_tokens: int, temperature: float) -> Dict[str, Any]:
    """Parameters of one Chat Completions call.

    GPT-6 rejects `max_tokens`, and accepts `temperature` only with reasoning off. Reasoning off also keeps
    hidden reasoning tokens from using up the output limit. Not every model can turn it off, so a model set
    with OPENAI_MODEL gets neither parameter and runs with its own defaults.
    """
    params: Dict[str, Any] = {"model": resolve_openai_model(model), "max_completion_tokens": max_tokens}
    if params["model"].startswith(DEFAULT_OPENAI_MODEL):
        params.update(temperature=temperature, reasoning_effort="none")
    return params


# Thinking counts as Gemini output, so a call gets this much room on top of the text it asks for.
GEMINI_THINKING_ROOM = 16000


class IncompleteAnswer(RuntimeError):
    """The model answered, but not with a whole text."""


def gemini_text(response: Any) -> str:
    """The text of a Gemini answer; a blocked or cut-off answer is an error, not a translation."""
    for candidate in response.candidates or []:
        if "MAX_TOKENS" in str(candidate.finish_reason):
            raise IncompleteAnswer("Gemini stopped at the token limit before the text was complete")
    if not response.text:
        raise IncompleteAnswer("Gemini returned no text")
    return response.text
