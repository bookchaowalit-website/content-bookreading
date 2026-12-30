"""The last step names mistakes in meaning; only a correction that is safe to put in changes the text."""

import asyncio
import json

import pytest

import agentic_translator
import llm_models
import translation_eval as ev
from agentic_translator import NOT_CHECKED, AgenticTranslator, LLMProvider, TerminologyTerm
from proofreader import Correction, apply_corrections, build_prompt, read_corrections

SOURCE = "桥是裴寂让人砍的。\n\n林远差点没来成。林远笑了。"
THAI = "สะพานนั้นหลินหย่วนให้คนไปฟัน\n\nหลินหย่วนเกือบมาไม่ทันแล้ว หลินหย่วนหัวเราะ"
NAMES = ["หลินหย่วน", "เผยจี้"]
LATE = Correction("差点没来成", "เกือบมาไม่ทันแล้ว", "เกือบมาไม่ได้แล้ว")


def corrected(*rows, text=THAI):
    return apply_corrections(text, SOURCE, list(rows), NAMES)


def answer(*rows):
    return json.dumps({"mistakes": [vars(row) for row in rows]}, ensure_ascii=False)


def test_only_the_wrong_words_change():
    who = Correction("桥是裴寂让人砍的", "สะพานนั้นหลินหย่วน", "สะพานนั้นเผยจี้")
    text, done = corrected(who, LATE)
    assert text == "สะพานนั้นเผยจี้ให้คนไปฟัน\n\nหลินหย่วนเกือบมาไม่ได้แล้ว หลินหย่วนหัวเราะ"
    assert done == [who, LATE]


@pytest.mark.parametrize(
    "row",
    [
        Correction("林远", "หลินหย่วน", "เผยจี้"),  # Which of the three?
        Correction("差点没来成", "คำที่ไม่มีในคำแปล", "คำใหม่"),
        Correction("差点没来成", "", "คำใหม่"),
        Correction("差点没来成", "เกือบมาไม่ทันแล้ว", ""),
        Correction("差点没来成", "เกือบมาไม่ทันแล้ว", "差点没来成"),
        Correction("差点没来成", "เกือบมาไม่ทันแล้ว", "almost"),
        Correction("ไม่มีในต้นฉบับ", "เกือบมาไม่ทันแล้ว", "เกือบมาไม่ได้แล้ว"),
        Correction("", "เกือบมาไม่ทันแล้ว", "เกือบมาไม่ได้แล้ว"),
        Correction("差点没来成", "เกือบมาไม", "เกือบมาม"),  # Leaves the tone mark of ไม่ behind
    ],
)
def test_a_correction_that_cannot_be_trusted_is_left_out(row):
    assert corrected(row) == (THAI, [])


@pytest.mark.parametrize(
    "text, thai, fix, right",
    [
        ("ไป ไป ไป", "ไป ไป", "มา", None),  # Stands there twice, one over the other
        ("มี 30,000 คน", "30,", "20", None),
        ("มี 30 คน", "30", "20 people", None),
        ("เลือด HP เต็ม", "HP เต็ม", "HP หมด", "เลือด HP หมด"),
        ("เขาไป。", "ไป.", "อย่าไป.", "เขาอย่าไป."),
    ],
)
def test_places_that_only_look_right(text, thai, fix, right):
    assert corrected(Correction("林远", thai, fix), text=text)[0] == (right or text)


def test_a_name_may_not_disappear():
    text = "หลินหย่วนเกือบมาไม่ได้"
    assert corrected(Correction("林远", "หลินหย่วน", "เขา"), text=text) == (text, [])


def test_two_corrections_may_swap_two_names():
    rows = [Correction("林远", "หลินหย่วนแพ้", "เผยจี้แพ้"), Correction("裴寂", "เผยจี้ชนะ", "หลินหย่วนชนะ")]
    assert corrected(*rows, text="หลินหย่วนแพ้ เผยจี้ชนะ") == ("เผยจี้แพ้ หลินหย่วนชนะ", rows)
    assert corrected(rows[0], LATE, text="หลินหย่วนแพ้ เกือบมาไม่ทันแล้ว")[1] == [LATE]


def test_wide_marks_copied_from_the_source_are_read_as_the_ones_in_the_text():
    rows = read_corrections(answer(Correction("林远", "ไป！", "อย่าไป！")))
    assert (rows[0].thai, rows[0].fix) == ("ไป!", "อย่าไป!")


def test_wide_marks_in_the_translation_itself_do_not_hide_the_place():
    text, done = corrected(Correction("林远", "ไป!", "อย่าไป!"), text="“ไป！” เขาพูด：“เร็ว！”")
    assert (text, len(done)) == ("“อย่าไป!” เขาพูด：“เร็ว！”", 1)


def test_a_correction_does_not_make_the_next_one_ambiguous():
    first, second = Correction("林远", "เขามาแล้ว", "เขาไปแล้ว"), Correction("裴寂", "เขาไปแล้ว", "เขากลับมาแล้ว")
    assert corrected(first, second, text="เขามาแล้ว\n\nเขาไปแล้ว") == ("เขาไปแล้ว\n\nเขากลับมาแล้ว", [first, second])


def test_of_two_corrections_of_the_same_words_the_first_counts():
    inside = Correction("差点没来成", "มาไม่ทัน", "มาไม่ได้")
    assert corrected(LATE, inside)[1] == [LATE]


@pytest.mark.parametrize(
    "text, right",
    [("เขาอายุ 30 ปี", "เขาอายุ 20 ปี"), ("เขาอายุ 130 ปี", None), ("ราคา 30,000 เหรียญ", None), ("ยาว 2.30 เมตร", None)],
)
def test_a_number_alone_can_be_corrected_but_not_a_part_of_one(text, right):
    assert corrected(Correction("林远", "30", "20"), text=text)[0] == (right or text)


def test_an_answer_is_read_whatever_stands_around_it_and_bad_rows_are_skipped():
    assert read_corrections("```json\n" + answer(LATE) + "\n```") == [LATE]
    assert read_corrections(answer(LATE).replace("[", '["x", {"thai": 5}, ', 1)) == [LATE]
    for bad in ("ไม่มีที่ผิด", "{}", '{"mistakes": "none"}', "[]", '{"mistakes": [null]}', '{"mistakes": [{"thai": 5}]}', answer(Correction("", "", ""))):
        with pytest.raises(llm_models.IncompleteAnswer):
            read_corrections(bad)


def test_the_prompt_numbers_the_paragraphs_and_carries_names_and_notes():
    prompt = build_prompt(SOURCE, THAI, {"林远": "หลินหย่วน"}, "- 裴寂: ศัตรูเก่า")
    assert "[1] 桥是裴寂让人砍的。\n[2] 林远差点没来成" in prompt
    assert "林远 → หลินหย่วน" in prompt and "ศัตรูเก่า" in prompt and THAI in prompt


def translator_with(monkeypatch, check, provider=LLMProvider.OPENAI):
    """Translates and polishes to THAI; check() answers the last step. Returns the models asked."""
    translator = AgenticTranslator(provider=provider)
    models = []

    async def model(prompt, max_tokens=0, model=None, effort="none"):
        models.append((model, effort))
        return (await check() if '"mistakes"' in prompt else THAI), 5

    monkeypatch.setattr(translator, "translate_with_openai", model)
    monkeypatch.setattr(translator, "translate_with_gemini", model)
    return translator, models


TERMS = [TerminologyTerm("林远", "หลินหย่วน", "character")]


@pytest.mark.parametrize("provider", [LLMProvider.OPENAI, LLMProvider.GEMINI])
async def test_a_chapter_is_checked_last(monkeypatch, provider):
    async def check():
        return answer(LATE)

    translator, models = translator_with(monkeypatch, check, provider)
    result = await translator.translate_text(SOURCE, terminology=TERMS)
    assert "เกือบมาไม่ได้แล้ว" in result.translated_text and "เกือบมาไม่ทัน" in result.polished_translation
    assert (result.corrections, result.issues, result.tokens_used) == ([LATE], [], 15)
    check = (llm_models.OPENAI_CHECK_MODEL, llm_models.OPENAI_CHECK_EFFORT)
    assert models[-1] == (check if provider == LLMProvider.OPENAI else (None, "none"))


async def test_without_the_check_the_translation_stays_and_says_so(monkeypatch):
    async def nonsense():
        return "ขอโทษ"

    async def slow():
        await asyncio.sleep(5)

    async def refused():
        raise RuntimeError("model not found")

    monkeypatch.setattr(agentic_translator, "CHECK_BY_SECONDS", 0.2)
    for check, tokens in ((nonsense, 15), (slow, 10), (refused, 10)):
        translator, _ = translator_with(monkeypatch, check)
        result = await asyncio.wait_for(translator.translate_text(SOURCE, terminology=TERMS), 2)
        assert "เกือบมาไม่ทันแล้ว" in result.translated_text
        assert (result.issues, result.tokens_used, result.incomplete) == ([NOT_CHECKED], tokens, False)


async def test_planted_mistakes_left_wrong_and_right_texts_broken_are_told():
    case = next(case for case in ev.load_cases() if not case.earlier)
    first, second = case.points[:2]

    async def judge(case, text):
        return {point.id: point.right_text in text for point in case.points}

    async def proofreader(case, text):
        if text == case.reference:
            return case.with_mistake(second), 1
        return (case.reference, 1) if text == case.with_mistake(first) else (text, 0)

    found = await ev.check_proofreader([case], judge, proofreader)
    assert found["left wrong"] == [f"{case.id}/{point.id}" for point in case.points[1:]]
    assert found["broken beside a correction"] == []
    assert found["touched"] == [case.id] and f"{case.id}/{second.id}" in found["broken"]
