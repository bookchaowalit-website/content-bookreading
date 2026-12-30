"""A manga page is translated by the provider the reader chose, with that provider's key."""

from types import SimpleNamespace

import pytest

import llm_models
import main
import manga_translator as mt

BOTH = {"openai_key": "o", "gemini_key": "g"}


def regions():
    kinds = {
        "안녕": mt.TextRegionType.SPEECH_BUBBLE,
        "그날 밤": mt.TextRegionType.NARRATION_BOX,
        "학교": mt.TextRegionType.SIGN,
    }
    return [
        mt.TextRegion(text=text, bbox=(0, 0, 10, 10), confidence=0.9, region_type=kind) for text, kind in kinds.items()
    ]


def gemini(calls, text='["แปลแล้ว"]', finish="STOP"):
    async def generate_content(**call):
        calls.append(call)
        return SimpleNamespace(
            text=text,
            candidates=[SimpleNamespace(finish_reason=finish)],
            usage_metadata=SimpleNamespace(total_token_count=5),
        )

    return SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))


def openai(calls):
    async def create(**call):
        calls.append(call)
        message = SimpleNamespace(content='["แปลแล้ว"]')
        return SimpleNamespace(
            choices=[SimpleNamespace(message=message, finish_reason="stop")],
            usage=SimpleNamespace(total_tokens=7),
        )

    return SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))


async def translate(translator):
    mt._tokens.set(0)
    return await translator.translate_regions(regions(), mt.MangaTranslationContext(), mt.SourceLanguage.KOREAN)


async def test_gemini_translates_every_kind_of_text():
    translator = main.get_manga_translator(provider="Gemini", **BOTH).translator
    calls = []
    translator._gemini_client = gemini(calls)
    done = await translate(translator)
    assert [r.translated_text for r in done] == ["แปลแล้ว"] * 3
    assert {c["model"] for c in calls} == {llm_models.DEFAULT_GEMINI_MODEL}
    assert mt._tokens.get() == 15
    assert translator.provider == "gemini"
    assert translator._openai_client is None


async def test_openai_stays_the_default():
    translator = main.get_manga_translator(**BOTH).translator
    calls = []
    translator._openai_client = openai(calls)
    done = await translate(translator)
    assert [r.translated_text for r in done] == ["แปลแล้ว"] * 3
    assert {c["model"] for c in calls} == {llm_models.DEFAULT_OPENAI_MODEL}
    assert mt._tokens.get() == 21


async def test_gemini_without_its_key_does_not_use_the_other_one():
    translator = main.get_manga_translator(provider="gemini", **{**BOTH, "gemini_key": None}).translator
    with pytest.raises(ValueError, match="Gemini"):
        await translate(translator)


async def test_a_cut_off_answer_is_an_error_and_its_tokens_count():
    translator = main.get_manga_translator(provider="gemini", **BOTH).translator
    translator._gemini_client = gemini([], text='["ครึ่ง', finish="MAX_TOKENS")
    with pytest.raises(llm_models.IncompleteAnswer):
        await translate(translator)
    assert mt._tokens.get() == 5
