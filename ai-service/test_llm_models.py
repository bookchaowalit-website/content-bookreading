"""The model names live in llm_models.py, and every OpenAI call uses parameters GPT-6 accepts."""

import re
from pathlib import Path
from types import SimpleNamespace

import pytest

import agentic_translator
import llm_models
from agentic_translator import AgenticTranslator, LLMProvider
from multi_agent_translator import QualityAgent


@pytest.fixture(autouse=True)
def no_model_env(monkeypatch):
    monkeypatch.delenv("OPENAI_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)


@pytest.mark.parametrize("name", [None, "", "gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-4.1", "gpt-3.5-turbo"])
def test_missing_or_retired_names_become_the_default(name):
    assert llm_models.resolve_openai_model(name) == llm_models.DEFAULT_OPENAI_MODEL


def test_a_current_name_and_the_environment_are_respected(monkeypatch):
    assert llm_models.resolve_openai_model("gpt-6.1-terra") == "gpt-6.1-terra"
    monkeypatch.setenv("OPENAI_MODEL", "gpt-6.1-terra")
    assert llm_models.resolve_openai_model("gpt-4o") == "gpt-6.1-terra"
    monkeypatch.setenv("OPENAI_MODEL", "gpt-4o")
    assert llm_models.resolve_openai_model() == llm_models.DEFAULT_OPENAI_MODEL


def fake_client(content):
    calls = []

    async def create(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
            usage=SimpleNamespace(total_tokens=7),
        )

    return SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create))), calls


def assert_gpt6_parameters(call):
    assert call["model"] == llm_models.DEFAULT_OPENAI_MODEL
    assert call["reasoning_effort"] == "none"
    assert call["max_completion_tokens"] > 0
    assert "max_tokens" not in call


def test_a_model_of_the_owner_gets_no_parameter_it_may_refuse(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "gpt-6.3-astra")
    assert llm_models.openai_chat_params(None, 100, 0.3) == {"model": "gpt-6.3-astra", "max_completion_tokens": 100}


def test_a_gemini_answer_cut_at_the_limit_is_an_error():
    def answer(reason):
        return SimpleNamespace(text="ครึ่งบท", candidates=[SimpleNamespace(finish_reason=reason)])

    assert llm_models.gemini_text(answer("STOP")) == "ครึ่งบท"
    with pytest.raises(llm_models.IncompleteAnswer):
        llm_models.gemini_text(answer("MAX_TOKENS"))
    with pytest.raises(llm_models.IncompleteAnswer):
        llm_models.gemini_text(SimpleNamespace(text=None, candidates=None))


async def test_a_failed_polish_keeps_the_literal_translation(monkeypatch):
    translator = AgenticTranslator(provider=LLMProvider.GEMINI)
    answers = iter(["แปลตรงตัวครบทั้งบท"])

    async def gemini(prompt, max_tokens=4000):
        try:
            return next(answers), 5
        except StopIteration:
            raise llm_models.IncompleteAnswer("Gemini stopped at the token limit before the text was complete") from None

    monkeypatch.setattr(translator, "translate_with_gemini", gemini)
    result = await translator.translate_text("少年走进山门。")
    assert "แปลตรงตัวครบทั้งบท" in result.translated_text
    assert result.literal_translation == "แปลตรงตัวครบทั้งบท"


async def test_agentic_translator_sends_accepted_parameters():
    translator = AgenticTranslator()
    translator._openai_client, calls = fake_client("แปลแล้ว")
    assert await translator.translate_with_openai("prompt") == ("แปลแล้ว", 7)
    assert_gpt6_parameters(calls[0])
    # A stalled answer is given up in time to be asked for again; one that thinks has the longer limit of the client.
    assert 2 * calls[0]["timeout"] <= agentic_translator.TRANSLATE_BY_SECONDS
    await translator.translate_with_openai("prompt", effort="high")
    assert "timeout" not in calls[1]


async def test_pipeline_agent_replaces_a_retired_model_from_an_old_client():
    agent = QualityAgent(model="gpt-4o")
    agent._client, calls = fake_client('{"grade": "A"}')
    agent._build_scoring_prompt = lambda *args: "prompt"
    assert (await agent.score("a", "b", None)).grade.value == "A"
    assert_gpt6_parameters(calls[0])
    assert calls[0]["response_format"] == {"type": "json_object"}


def test_no_other_module_names_a_model_or_sends_max_tokens_to_openai():
    for path in Path(__file__).parent.glob("*.py"):
        if path.name in {"llm_models.py", Path(__file__).name}:
            continue
        source = path.read_text(encoding="utf-8")
        assert not re.search(r"[\"'](gpt|gemini)-\d", source), path.name
        assert source.count("chat.completions.create(") == source.count("**openai_chat_params("), path.name


def test_a_call_that_thinks_gets_room_for_it_and_no_temperature():
    assert llm_models.openai_chat_params("gpt-6-luna", 100, 0.3, "high") == {
        "model": "gpt-6-luna",
        "max_completion_tokens": 100 + llm_models.OPENAI_THINKING_ROOM,
        "reasoning_effort": "high",
    }
