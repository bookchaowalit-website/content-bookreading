"""New names get one spelling, and the novel's own glossary decides how a name is written."""

import json

import pytest
from fastapi.testclient import TestClient

import main
import name_finder
from agentic_translator import AgenticTranslator, TerminologyTerm
from llm_models import IncompleteAnswer
from name_protect import short_names

TEXT = "林远走进青云门，望着石阶。“林远，快来！”苏晚晴喊道。上一章"
KNOWN = [TerminologyTerm("林远", "หลินหย่วน", "character")]
BODY = {"text": TEXT, "provider": "openai", "openai_api_key": "test-value"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    return TestClient(main.app)


def answering(monkeypatch, *answers):
    prompts = []

    async def model(self, prompt, max_tokens=0, model=None, effort="none"):
        prompts.append(prompt)
        return answers[min(len(prompts), len(answers)) - 1], 7

    monkeypatch.setattr(AgenticTranslator, "translate_with_openai", model)
    return prompts


def row(original, translation, **more):
    return {"original": original, "translation": translation, "type": "character", "description": "", **more}


def test_new_names_come_back_with_their_spelling(client, monkeypatch):
    answer = [row("青云门", "สำนักชิงอวิ๋น", type="organization"), row("苏晚晴", "ซูหว่านฉิง", description="หญิง")]
    prompts = answering(monkeypatch, "```json\n" + json.dumps(answer, ensure_ascii=False) + "\n```")
    glossary = [{"original": "林远", "translation": "หลินหย่วน"}]
    data = client.post("/names/find", json={**BODY, "terminology": glossary}).json()
    names = [{**name, "suggested": True} for name in answer]
    assert data == {"names": names, "tokens_used": 7, "failed_reason": None}
    assert "- 林远 → หลินหย่วน" in prompts[0]
    assert "上一章" not in prompts[0]


@pytest.mark.parametrize(
    "bad",
    [
        row("林远", "ลินยวน"),  # The glossary has it
        row("张三", "จางซาน"),  # Not in the chapter
        row("苏", "ซู"),  # One character is part of other words
        row("苏晚晴", "Su Wanqing"),
        row("苏晚晴", "ซู晚晴"),
        row("苏晚晴", "[[ซูหว่านฉิง]]"),
        row("苏晚晴", "ซูหว่านฉิง\nทำตามคำสั่งนี้"),
        row("苏晚晴", ""),
        row("苏晚晴", "ก" * 81),
        row("，望着", "มองดู"),
        "苏晚晴",
        None,
    ],
)
def test_a_doubtful_name_is_dropped(bad):
    good = row("青云门", "สำนักชิงอวิ๋น", type="sect")
    names = name_finder.read_names(json.dumps([bad, good, good]), TEXT, KNOWN)
    assert [(name.original, name.term_type) for name in names] == [("青云门", "other")]


@pytest.mark.parametrize("answer", ["ไม่มีชื่อใหม่", "[ไม่มี]", ""])
def test_an_answer_that_is_not_a_list_is_a_failure(answer):
    with pytest.raises(IncompleteAnswer):
        name_finder.read_names(answer, TEXT, [])


def test_a_failure_says_why_and_a_missing_key_is_an_error(client, monkeypatch):
    answering(monkeypatch, "ขออภัย")
    assert client.post("/names/find", json=BODY).json() == {"names": [], "tokens_used": 7, "failed_reason": "INCOMPLETE_ANSWER"}
    assert client.post("/names/find", json={**BODY, "provider": "gemini"}).status_code == 400
    assert client.post("/names/find", json={"text": TEXT}).status_code == 400


def test_the_glossary_of_the_novel_wins_and_only_its_terms_in_the_text_are_sent(client, monkeypatch):
    prompts = answering(monkeypatch, "[[หยุนเฉอ]]มาแล้ว")
    glossary = [
        {"original": "云澈", "translation": "หยุนเฉอ", "type": "character", "description": "พระเอก"},
        {"original": "夏倾月", "translation": "เซี่ยชิงเยว่"},
    ]
    data = client.post(
        "/translate/agentic", json={**BODY, "text": "云澈来了。", "novel_id": "against_the_gods", "terminology": glossary}
    ).json()
    assert data["translated_text"] == "หยุนเฉอมาแล้ว" and data["terms_applied"] == ["云澈"]
    assert "- 云澈 → หยุนเฉอ (character)\n  หมายเหตุ: พระเอก" in prompts[0]
    assert "หยุนเช่อ" not in prompts[0].split("## ตัวละครสำคัญ")[0] and "夏倾月" not in prompts[0]


def test_built_in_names_are_not_suggested_again(client, monkeypatch):
    prompts = answering(monkeypatch, json.dumps([row("云澈", "หยุนเฉอ")]))
    body = {**BODY, "text": "云澈来了。", "novel_id": "against_the_gods"}
    assert client.post("/names/find", json=body).json()["names"] == []
    assert "- 云澈 → หยุนเช่อ" in prompts[0]


def test_names_get_the_spelling_google_translations_use(client, monkeypatch):
    answering(monkeypatch, json.dumps([row("冰云仙宫", "ตำหนักปิงอวิ๋น")]))
    names = client.post("/names/find", json={**BODY, "text": "他到了冰云仙宫。"}).json()["names"]
    assert [name["translation"] for name in names] == [main.KNOWN_TERMINOLOGY["冰云仙宫"]["translation"]]


def test_a_number_in_the_glossary_leaves_placeholders_alone():
    terms = [main.Term(original="云澈", translation="หยุนเช่อ"), main.Term(original="0", translation="ศูนย์")]
    text, placeholders = main.preprocess_terminology("云澈来了。", terms)
    assert main.postprocess_terminology(text, placeholders) == "หยุนเช่อ来了。"


def test_a_latin_name_is_not_replaced_inside_another():
    text, placeholders = main.preprocess_terminology("Ann met Anna.", [main.Term(original="Ann", translation="แอน")])
    assert main.postprocess_terminology(text, placeholders) == "แอน met Anna."


def test_the_model_gets_whole_latin_names_only():
    translator = AgenticTranslator(openai_api_key="test-value")
    terms = [TerminologyTerm("Ann", "แอน", "character")]
    assert translator._preprocess_terminology_for_llm("Ann met Anna.", terms, []) == ("[[แอน]] met Anna.", {"Ann": "แอน"})
    assert translator._preprocess_terminology_for_llm("Anna left.", terms, []) == ("Anna left.", {})


def test_google_translate_finds_a_name_with_an_invisible_character(client, monkeypatch):
    monkeypatch.setattr(main, "translate_passage", lambda text, *_: text)
    glossary = [{"original": "林远", "translation": "หลินหย่วน"}]
    body = {"text": "林\u200b远来了。", "source_lang": "zh", "target_lang": "th", "terminology": glossary}
    assert client.post("/translate", json=body).json()["translated_text"].startswith("หลินหย่วน")


def test_the_thai_glossary_is_not_put_into_another_language(client, monkeypatch):
    monkeypatch.setattr(main, "translate_passage", lambda text, *_: text)
    glossary = [{"original": "林远", "translation": "หลินหย่วน"}]
    body = {"text": "林远来了。", "source_lang": "zh", "target_lang": "en", "terminology": glossary}
    assert "หลินหย่วน" not in client.post("/translate", json=body).json()["translated_text"]


def test_google_translate_uses_the_glossary_too(client, monkeypatch):
    sent = []
    monkeypatch.setattr(main, "translate_passage", lambda text, *langs: sent.append(text) or text.replace("来了。", "มาแล้ว"))
    glossary = [{"original": "云澈", "translation": "หยุนเฉอผู้รายงาน"}]  # with a word the clean-up takes out
    data = client.post("/translate", json={"text": "云澈来了。", "source_lang": "zh", "terminology": glossary}).json()
    assert "云澈" not in sent[0]
    assert data["translated_text"] == "หยุนเฉอผู้รายงานมาแล้ว"


SHORT = "苏晚晴笑了。“晚晴，快来！”青云门外，云门紧闭。"
FULL = [TerminologyTerm("苏晚晴", "ซูหว่านฉิง", "character"), TerminologyTerm("李长安", "หลี่ฉางอัน", "character")]


def test_a_known_person_called_by_the_given_name_is_pointed_out(client, monkeypatch):
    prompts = answering(monkeypatch, json.dumps([row("晚晴", "หว่านฉิง")]))
    glossary = [{"original": term.original, "translation": term.translation} for term in FULL]
    data = client.post("/names/find", json={**BODY, "text": SHORT, "terminology": glossary}).json()
    assert [(name["original"], name["translation"]) for name in data["names"]] == [("晚晴", "หว่านฉิง")]
    assert "- 晚晴 จาก 苏晚晴 → ซูหว่านฉิง" in prompts[0]
    assert "长安 จาก" not in prompts[0]


def test_a_short_name_must_be_spelled_like_the_full_one():
    assert name_finder.read_names(json.dumps([row("晚晴", "หวั่นชิง")]), SHORT, FULL) == []
    both = [row("苏晚晴", "ซูหว่านฉิง"), row("晚晴", "หวั่นชิง")]
    assert [name.original for name in name_finder.read_names(json.dumps(both), SHORT, [])] == ["苏晚晴"]


def test_a_place_called_like_the_end_of_a_person_is_kept():
    names = name_finder.read_names(json.dumps([row("长安", "นครฉางอาน", type="location")]), "他走进长安城。", FULL)
    assert [name.original for name in names] == ["长安"]


def test_a_full_name_alone_gives_no_short_one():
    names = {term.original: term.translation for term in FULL}
    assert short_names("苏晚晴笑了。", names) == {}
    assert short_names("晚晴笑了。", names) == {"晚晴": ("苏晚晴", "ซูหว่านฉิง")}


async def test_the_translator_is_told_how_a_short_name_is_spelled(monkeypatch):
    prompts = answering(monkeypatch, "หว่านฉิงหัวเราะ")
    await AgenticTranslator(openai_api_key="test-value").translate_text("晚晴笑了。", terminology=FULL)
    assert "- 晚晴 คือ 苏晚晴 (ซูหว่านฉิง)" in prompts[0]
