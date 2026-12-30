"""A translation that lost text, or came from Google Translate, says so."""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import agentic_translator
import llm_models
import main
import quality_checks
from agentic_translator import AgenticTranslator, TerminologyTerm
from multi_agent_translator import StyleAgent

SOURCE = "司空度看着云澈，眉头紧锁。你真的要选择这把剑？司空度冷冷地说道，这把霸天巨剑虽然品级极高，但根本不适合我们玄者使用！"
THAI = (
    "สีคงตู้มองหยุนเช่อพลางขมวดคิ้วแน่น เจ้าจะเลือกกระบี่เล่มนี้จริงหรือ สีคงตู้เอ่ยเสียงเย็น "
    "กระบี่ยักษ์เล่มนี้แม้จะมีระดับสูงยิ่ง แต่ไม่เหมาะให้ผู้ฝึกยุทธ์อย่างพวกเราใช้เลย"
)
NAMES = {"司空度": "สีคงตู้", "云澈": "หยุนเช่อ"}


def points(source, translated, terms=None):
    return quality_checks.score(quality_checks.check_passage(source, translated, terms or {}))


def test_a_whole_translation_scores_above_one_that_lost_half():
    assert points(SOURCE, THAI, NAMES) == 100
    half = quality_checks.check_passage(SOURCE, THAI[: len(THAI) // 2], {})
    assert half.too_short == 1 and half.incomplete
    assert quality_checks.grade(quality_checks.score(half)) == "D"
    assert "ข้อความหาย" in quality_checks.issues(half)[0]


def test_untranslated_text_a_lost_name_and_lost_dialogue_are_found():
    assert quality_checks.check_passage(SOURCE, SOURCE, {}).leftover_han > 40
    echoed = quality_checks.check_passage("少年走进山门。", "少年走进山门。", {})
    assert echoed.incomplete and not echoed.too_short
    assert not quality_checks.check_passage("少年走进山门。", "เด็กหนุ่มเดินเข้าประตูเขา 山", {}).incomplete
    misspelt = THAI.replace("หยุนเช่อ", "หยุนเฉ่อ")
    assert quality_checks.check_passage(SOURCE, misspelt, NAMES).missing_terms == ["หยุนเช่อ"]
    talk = "“走。”他说。“去哪？”她问。“回家。”他答。"
    lost = quality_checks.check_passage(talk, "เขาชวนนางกลับบ้าน", {})
    assert lost.lost_dialogue == 1 and lost.incomplete
    assert quality_checks.check_passage(talk, '"ไป" เขาว่า "ไปไหน" นางถาม "กลับบ้าน" เขาตอบ', {}).lost_dialogue == 0
    nested = "他说：“去找『火球术』的人。”" * 3
    assert quality_checks.check_passage(nested, "เขาบอกให้ไปหาคนที่ใช้วิชาลูกไฟเป็น", {}).lost_dialogue == 1
    skills = "他会「御剑术」「火球术」「冰封术」。"
    assert quality_checks.check_passage(skills, "เขาใช้วิชาบังคับกระบี่ ลูกไฟ และผนึกน้ำแข็งได้", {}).lost_dialogue == 0
    assert quality_checks.check_passage(talk, "‘ไป’ ‘ไปไหน’ ‘กลับบ้าน’", {}).lost_dialogue == 0
    assert quality_checks.check_passage(talk, "— ไป\n— ไปไหน\n— กลับบ้าน", {}).lost_dialogue == 0


def test_a_short_passage_is_not_judged_by_its_length():
    assert points("他走了。", "ไป") == 100


@pytest.mark.parametrize("separator", ["\n\n", "\n", ""])
def test_every_chunk_fits_and_no_text_is_lost(separator):
    text = separator.join(["云澈咬牙，说道：“我明白。”" * 12] * 60)
    chunks = AgenticTranslator()._split_into_chunks(text)
    assert max(map(len, chunks)) <= agentic_translator.MAX_CHUNK_CHARS
    assert "".join(chunks).replace("\n", "") == text.replace("\n", "")
    assert all(chunk.endswith("”") for chunk in chunks)


@pytest.mark.parametrize("name", ["司空度", "天、地、人"])
@pytest.mark.parametrize("before", range(2996, 3001))
def test_a_name_is_never_cut_in_two(before, name):
    text = "云" * before + name + "云" * 3500
    chunks = AgenticTranslator()._split_into_chunks(text, max_chars=3000, names=["地", name])
    assert "".join(chunks) == text
    assert len(chunks) == 3
    assert sum(name in chunk for chunk in chunks) == 1


def answer(reason, content="ครึ่งบท"):
    return SimpleNamespace(choices=[SimpleNamespace(finish_reason=reason, message=SimpleNamespace(content=content))])


def test_a_cut_off_or_empty_openai_answer_is_an_error():
    assert llm_models.openai_text(answer("stop")) == "ครึ่งบท"
    for bad in (answer("length"), answer("content_filter"), answer("stop", None)):
        bad.usage = SimpleNamespace(total_tokens=9)
        with pytest.raises(llm_models.IncompleteAnswer) as error:
            llm_models.openai_text(bad)
        assert error.value.tokens == 9


class ApiError(Exception):
    def __init__(self, message, status_code=None):
        super().__init__(message)
        self.status_code = status_code


@pytest.mark.parametrize(
    "error, code",
    [
        (ApiError("Incorrect API key", 401), "API_KEY_INVALID"),
        (ApiError("400 INVALID_ARGUMENT. API key not valid.", 400), "API_KEY_INVALID"),
        (ApiError("slow down", 429), "RATE_LIMITED"),
        (ApiError("insufficient_quota", 429), "QUOTA_EXCEEDED"),
        (TimeoutError(), "TIMEOUT"),
        (llm_models.IncompleteAnswer("cut"), "INCOMPLETE_ANSWER"),
        (ApiError("boom", 500), "SERVER_ERROR"),
    ],
)
def test_a_failure_has_a_code_the_reader_page_knows(error, code):
    assert llm_models.failure_code(error) == code


def scripted(monkeypatch, translator, reply):
    """The model answers with reply(prompt), Google Translate with a fixed text. Returns the prompts sent.
    The check against the source finds nothing; it is tested in test_proofreader.py."""
    prompts = []

    async def model(prompt, max_tokens=0, model=None, effort="none"):
        if is_check(prompt):
            return NOTHING_FOUND, 0
        prompts.append(prompt)
        return reply(prompt), 5

    async def google(text, source_lang="zh-CN", target_lang="th"):
        return "กูเกิล" * (len(text) // 2)

    monkeypatch.setattr(translator, "translate_with_openai", model)
    monkeypatch.setattr(translator, "translate_with_google_translate", google)
    return prompts


def is_polish(prompt):
    return "Literal Translation)" in prompt


NOTHING_FOUND = '{"mistakes": []}'


def is_check(prompt):
    return NOTHING_FOUND in prompt


async def test_a_cut_off_chunk_is_translated_again_in_parts(monkeypatch):
    translator = AgenticTranslator()

    def reply(prompt):
        if prompt.count("云来了") > 200:
            raise llm_models.IncompleteAnswer("cut", tokens=1000)
        return "เมฆมาแล้ว" * prompt.count("云来了")

    scripted(monkeypatch, translator, reply)
    result = await translator.translate_text("云来了。" * 600)
    assert result.literal_translation.count("เมฆมาแล้ว") == 600
    assert (result.fallback_chunks, result.model_used) == (0, translator.openai_model)
    assert result.tokens_used > 1000 and result.tokens_used % 1000 != 0


async def test_google_translate_is_reported(monkeypatch):
    translator = AgenticTranslator()

    def reply(prompt):
        if "山来了" in prompt:
            raise ApiError("slow down", 429)
        return "เมฆมาแล้วนะ" * 300

    scripted(monkeypatch, translator, reply)
    result = await translator.translate_text("云来了。" * 300 + "\n\n" + "山来了。" * 300)
    assert (result.total_chunks, result.fallback_chunks, result.fallback_reason) == (2, 1, "RATE_LIMITED")
    assert result.model_used == f"{translator.openai_model} + google-translate"
    assert result.quality_score == 70


async def test_untranslated_text_is_never_returned_when_google_fails_too(monkeypatch):
    translator = AgenticTranslator()

    def reply(prompt):
        raise ApiError("boom", 500)

    async def google(*args, **kwargs):
        raise RuntimeError("offline")

    scripted(monkeypatch, translator, reply)
    monkeypatch.setattr(translator, "translate_with_google_translate", google)
    with pytest.raises(RuntimeError):
        await translator.translate_text(SOURCE)


async def test_polishing_sees_the_source_and_may_not_shorten_it(monkeypatch):
    translator = AgenticTranslator()
    prompts = scripted(monkeypatch, translator, lambda prompt: "สั้น" if is_polish(prompt) else THAI)
    terms = [TerminologyTerm(original, thai, "character") for original, thai in NAMES.items()]
    result = await translator.translate_text(SOURCE, terminology=terms)
    assert "眉头紧锁" in prompts[1]
    assert result.translated_text == THAI
    assert result.issues == ["บางช่วงยังไม่ได้เกลาสำนวน"] and result.unpolished


async def test_a_chunk_that_cannot_get_smaller_is_not_asked_for_again(monkeypatch):
    translator = AgenticTranslator()

    def reply(prompt):
        raise llm_models.IncompleteAnswer("no text", tokens=3)

    prompts = scripted(monkeypatch, translator, reply)
    terms = [TerminologyTerm("司空度", "สีคงตู้", "character")]
    result = await translator.translate_text("司空度" * 210, terminology=terms)
    assert len(prompts) == 1
    assert (result.fallback_chunks, result.fallback_reason, result.tokens_used) == (1, "INCOMPLETE_ANSWER", 3)


async def test_tokens_of_a_half_finished_retry_are_counted(monkeypatch):
    translator = AgenticTranslator()

    def reply(prompt):
        if prompt.count("云来了") > 200 or "山来了" in prompt:
            raise llm_models.IncompleteAnswer("cut", tokens=100)
        return "เมฆมาแล้ว" * prompt.count("云来了")

    scripted(monkeypatch, translator, reply)
    result = await translator.translate_text("云来了。" * 145 + "山来了。" * 145)
    assert result.fallback_chunks == 1
    assert result.tokens_used == 205  # the whole, the first half, the second half


async def test_the_pipeline_keeps_a_whole_text_when_the_style_pass_is_cut():
    agent = StyleAgent()
    response = answer("length")

    async def create(**kwargs):
        response.usage = SimpleNamespace(total_tokens=4)
        return response

    agent._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    agent._build_polish_prompt = lambda *args: "prompt"
    result = await agent.polish("ทั้งบท", SimpleNamespace(main_characters=[]))
    assert result.output_text == "ทั้งบท"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    return TestClient(main.app)


def test_a_missing_key_is_an_error_and_not_a_google_translation(client, monkeypatch):
    monkeypatch.setattr(main, "translate_with_google", lambda *args: "กูเกิล")
    response = client.post(
        "/translate/agentic", json={"text": SOURCE, "provider": "openai", "gemini_api_key": "test-value"}
    )
    assert response.status_code == 400
    assert "API key required" in response.json()["detail"]


def test_the_endpoint_passes_the_checks_on(client, monkeypatch):
    async def openai(self, prompt, max_tokens=0, model=None, effort="none"):
        raise ApiError("Incorrect API key", 401)

    async def google(self, text, source_lang="zh-CN", target_lang="th"):
        return THAI

    monkeypatch.setattr(AgenticTranslator, "translate_with_openai", openai)
    monkeypatch.setattr(AgenticTranslator, "translate_with_google_translate", google)
    data = client.post(
        "/translate/agentic", json={"text": SOURCE, "provider": "openai", "openai_api_key": "test-value"}
    ).json()
    assert data["model_used"] == "google-translate"
    assert (data["fallback_chunks"], data["fallback_reason"]) == (1, "API_KEY_INVALID")
    assert (data["quality_score"], data["grade"]) == (70, "C")


async def test_chunks_are_translated_side_by_side_and_stay_in_order(monkeypatch):
    translator = AgenticTranslator()
    waiting = 0
    most = 0

    async def model(prompt, max_tokens=0, model=None, effort="none"):
        nonlocal waiting, most
        if is_check(prompt):
            return NOTHING_FOUND, 0
        waiting += 1
        most = max(most, waiting)
        # The first chunk answers last
        await asyncio.sleep(0.05 if "甲" in prompt else 0.01)
        waiting -= 1
        return ("หนึ่ง" if "甲" in prompt else "สอง" if "乙" in prompt else "สาม"), 5

    monkeypatch.setattr(translator, "translate_with_openai", model)
    text = "\n\n".join(mark + "云" * (agentic_translator.MAX_CHUNK_CHARS - 10) for mark in "甲乙丙")
    result = await translator.translate_text(text)
    assert most == 3
    assert result.polished_translation == "หนึ่ง\n\nสอง\n\nสาม"
    assert result.tokens_used == 30


@pytest.mark.parametrize(("slow_step", "fallbacks", "unpolished"), [("literal", 1, False), ("polish", 0, True)])
async def test_a_slow_model_does_not_hold_the_chapter_past_the_sites_limit(monkeypatch, slow_step, fallbacks, unpolished):
    monkeypatch.setattr(agentic_translator, "TRANSLATE_BY_SECONDS", 0.05)
    monkeypatch.setattr(agentic_translator, "POLISH_BY_SECONDS", 0.1)
    translator = AgenticTranslator()
    scripted(monkeypatch, translator, lambda prompt: THAI)

    async def model(prompt, max_tokens=0, model=None, effort="none"):
        if is_check(prompt):
            return NOTHING_FOUND, 0
        if is_polish(prompt) == (slow_step == "polish"):
            await asyncio.sleep(5)
        return THAI, 5

    monkeypatch.setattr(translator, "translate_with_openai", model)
    result = await asyncio.wait_for(translator.translate_text(SOURCE), 2)
    assert (result.fallback_chunks, result.unpolished) == (fallbacks, unpolished)


async def test_all_chunks_are_translated_before_the_first_is_polished(monkeypatch):
    monkeypatch.setattr(agentic_translator, "CHUNKS_AT_ONCE", 1)
    translator = AgenticTranslator()
    prompts, checks = [], []

    async def model(prompt, max_tokens=0, model=None, effort="none"):
        if is_check(prompt):  # Has slots of its own, so a slow one holds nothing up
            await asyncio.sleep(0.05)
            checks.append(len(prompts))
            return NOTHING_FOUND, 5
        prompts.append(prompt)
        await asyncio.sleep(0.01)
        return "เมฆ" * 1000, 5

    monkeypatch.setattr(translator, "translate_with_openai", model)
    await translator.translate_text("\n\n".join(["云" * 1400] * 3))
    assert [is_polish(prompt) for prompt in prompts] == [False] * 3 + [True] * 3
    assert checks == [6] * 3


async def test_a_slow_google_translate_ends_the_chapter_with_an_error(monkeypatch):
    monkeypatch.setattr(agentic_translator, "GOOGLE_BY_SECONDS", 0.05)
    translator = AgenticTranslator(provider=agentic_translator.LLMProvider.GOOGLE_TRANSLATE)

    async def google(*args, **kwargs):
        await asyncio.sleep(5)

    monkeypatch.setattr(translator, "translate_with_google_translate", google)
    with pytest.raises(TimeoutError):
        await translator.translate_text(SOURCE)


@pytest.mark.parametrize(("error", "status"), [(TimeoutError(), 504), (RuntimeError("offline"), 500)])
def test_a_failed_chapter_is_not_tried_again(monkeypatch, error, status):
    async def fail(*args, **kwargs):
        raise error

    again = []
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    monkeypatch.setattr(AgenticTranslator, "translate_chapter", fail)
    monkeypatch.setattr(main, "translate_with_google", lambda *args: again.append(args) or "คำแปล")
    body = {"text": SOURCE, "provider": "openai", "openai_api_key": "test-value"}
    assert TestClient(main.app).post("/translate/agentic", json=body).status_code == status
    assert not again


@pytest.mark.parametrize(("which", "number"), [({"chapter_id": "a"}, 6), ({"chapter_number": 4}, 4)])
def test_earlier_chapters_can_be_sent_along(monkeypatch, which, number):
    seen = []

    async def model(self, prompt, max_tokens=0, model=None, effort="none"):
        seen.append(prompt)
        return THAI, 5

    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    monkeypatch.setattr(AgenticTranslator, "translate_with_openai", model)
    earlier = [{**which, "source_text": "云来了", "translated_text": "เมฆมาแล้ว"}]
    body = {"text": SOURCE, "provider": "openai", "openai_api_key": "test-value", "chapter_number": 7, "translation_context": earlier}
    assert TestClient(main.app).post("/translate/agentic", json=body).status_code == 200
    assert f"บท {number}" in seen[0]
