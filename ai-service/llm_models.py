"""The one place that names the LLM models and the request parameters they need."""

import os
from typing import Any, Dict, Optional

DEFAULT_OPENAI_MODEL = "gpt-6-luna"
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
# Reads the finished translation against the source (proofreader.py). The cheap model overlooks mistakes when it answers at
# once; when it thinks first it corrects as well as one at ten times the price (evals/README.md).
OPENAI_CHECK_MODEL = "gpt-6-luna"
OPENAI_CHECK_EFFORT = "high"
# Thinking counts as output, so a call that thinks gets this much room on top of the text it asks for.
OPENAI_THINKING_ROOM = 16000
# Marks translations in translation_eval.py; the app never calls it. Stronger than the model that translates, and not
# the same one: a model overlooks its own mistakes.
EVAL_JUDGE_MODEL = "gpt-6.2-sol"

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


def openai_chat_params(
    model: Optional[str], max_tokens: int, temperature: float, effort: str = "none"
) -> Dict[str, Any]:
    """Parameters of one Chat Completions call.

    GPT-6 rejects `max_tokens`, and accepts `temperature` only with reasoning off. Reasoning off also keeps
    hidden reasoning tokens from using up the output limit. Not every model can turn it off, so a model set
    with OPENAI_MODEL gets neither parameter and runs with its own defaults. With an `effort` the default model thinks.
    """
    params: Dict[str, Any] = {"model": resolve_openai_model(model), "max_completion_tokens": max_tokens}
    if params["model"].startswith(DEFAULT_OPENAI_MODEL):
        params["reasoning_effort"] = effort
        if effort == "none":
            params["temperature"] = temperature
        else:
            params["max_completion_tokens"] += OPENAI_THINKING_ROOM
    return params


# Thinking counts as Gemini output, so a call gets this much room on top of the text it asks for.
GEMINI_THINKING_ROOM = 16000


class IncompleteAnswer(RuntimeError):
    """The model answered, but not with a whole text. The tokens it used are still paid for."""

    def __init__(self, message: str, tokens: int = 0):
        super().__init__(message)
        self.tokens = tokens


def _used(response: Any, usage: str, field: str) -> int:
    return getattr(getattr(response, usage, None), field, None) or 0


def gemini_text(response: Any) -> str:
    """The text of a Gemini answer; a blocked or cut-off answer is an error, not a translation."""
    tokens = _used(response, "usage_metadata", "total_token_count")
    for candidate in response.candidates or []:
        if "MAX_TOKENS" in str(candidate.finish_reason):
            raise IncompleteAnswer("Gemini stopped at the token limit before the text was complete", tokens)
    if not response.text:
        raise IncompleteAnswer("Gemini returned no text", tokens)
    return response.text


def openai_text(response: Any) -> str:
    """The text of an OpenAI answer; a cut-off, filtered or empty answer is an error, not a translation."""
    tokens = _used(response, "usage", "total_tokens")
    choice = response.choices[0]
    reason = getattr(choice, "finish_reason", None)
    if reason in ("length", "content_filter"):
        raise IncompleteAnswer(f"OpenAI stopped before the text was complete ({reason})", tokens)
    if not choice.message.content:
        raise IncompleteAnswer("OpenAI returned no text", tokens)
    return choice.message.content


def failure_code(error: BaseException) -> str:
    """Why a model call failed, as one of the codes in frontend/src/lib/translationErrors.ts."""
    message = str(error).lower()
    status = getattr(error, "status_code", None) or getattr(error, "code", None)
    if isinstance(error, IncompleteAnswer):
        return "INCOMPLETE_ANSWER"
    if "insufficient_quota" in message or "billing" in message:
        return "QUOTA_EXCEEDED"
    if status in (401, 403) or "api key not valid" in message or "api_key_invalid" in message:
        return "API_KEY_INVALID"
    if status == 429:
        return "RATE_LIMITED"
    if "timeout" in type(error).__name__.lower() or "timed out" in message:
        return "TIMEOUT"
    return "SERVER_ERROR"
