"""The word list of Against the Gods reaches the translation, and stays out of other novels."""

import json

import pytest
from fastapi.testclient import TestClient

import main
import service_auth
from agentic_translator import AgenticTranslator
from glossary_loader import GLOSSARY_DIR, load_glossary_csv
from test_name_finder import BODY

SITE_ID = "against-the-gods"  # as in frontend/src/lib/novels.ts
OWNER = load_glossary_csv(GLOSSARY_DIR / "against-the-gods.owner.csv")


@pytest.fixture
def client():
    main.app.dependency_overrides[service_auth.require_service_token] = lambda: None
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def ask(client, monkeypatch, text, answer="แปลแล้ว", path="/translate/agentic", **more):
    prompts = []

    async def model(self, prompt, *args, **kwargs):
        prompts.append(prompt)
        return answer, 1

    monkeypatch.setattr(AgenticTranslator, "translate_with_openai", model)
    body = {**BODY, "text": text, "two_step": False, **more}
    return client.post(path, json=body).json(), prompts


def test_the_owners_words_win_over_the_older_list():
    assert len({info["source"] for info in OWNER.values()}) == 202
    for original, info in OWNER.items():
        assert main.KNOWN_TERMINOLOGY[original]["translation"] == info["translation"], original


def test_the_site_id_of_the_novel_gets_the_names(client, monkeypatch):
    data, prompts = ask(client, monkeypatch, "沐玄音看着云澈，他已是神主境。", novel_id=SITE_ID)
    assert set(data["terms_applied"]) == {"沐玄音", "云澈", "神主境"}
    assert "[[มู่เสวียนอิน]]看着[[หยุนเช่อ]]，他已是[[ปราณจ้าวเทวะ]]。" in prompts[0]


def test_an_ordinary_word_guides_the_ai_but_is_not_replaced(client, monkeypatch):
    data, prompts = ask(client, monkeypatch, "云澈突破重围。", novel_id=SITE_ID)
    assert data["terms_applied"] == ["云澈"]
    assert "[[หยุนเช่อ]]突破重围。" in prompts[0] and "- 突破 → ทะลวงระดับ" in prompts[0]


def test_a_word_inside_a_name_is_not_listed_on_its_own(client, monkeypatch):
    _, prompts = ask(client, monkeypatch, "龙神领域展开。", novel_id=SITE_ID)
    assert "[[เขตแดนเทพมังกร]]展开。" in prompts[0] and "- 领域 →" not in prompts[0]


def test_only_people_have_short_names(client, monkeypatch):
    _, prompts = ask(client, monkeypatch, "主境之上，倾月不语。", novel_id=SITE_ID)
    assert "- 倾月 คือ 夏倾月" in prompts[0] and "- 主境 คือ" not in prompts[0]


def test_another_novel_does_not_get_these_names(client, monkeypatch):
    data, prompts = ask(client, monkeypatch, "茉莉花开了。", novel_id="frost-river-test")
    assert data["terms_applied"] == [] and "จัสมิน" not in prompts[0]
    assert main.preprocess_terminology("茉莉花开了。", novel_id="frost-river-test") == ("茉莉花开了。", {})
    found = json.dumps([{"original": "茉莉", "translation": "มั่วลี่", "type": "character"}])
    data, _ = ask(client, monkeypatch, "茉莉笑了。", found, "/names/find", novel_id="frost-river-test")
    assert data["names"][0]["translation"] == "มั่วลี่"


def test_google_gets_the_names_and_not_the_ordinary_words():
    text, names = main.preprocess_terminology("云澈神情认真神色凝重，突破了。", novel_id=SITE_ID)
    assert text == "[[0]]神情认真神色凝重，突破了。" and names == {"[[0]]": "หยุนเช่อ"}


def test_the_owners_words_win_over_a_guess_but_not_over_a_person(client, monkeypatch):
    guess = {"original": "吟雪界", "translation": "โลกเหมันต์กระจ่าง", "type": "location", "suggested": True}
    for term, wanted in ((guess, "แดนเหมันต์ขับขาน"), ({**guess, "suggested": False}, "โลกเหมันต์กระจ่าง")):
        _, prompts = ask(client, monkeypatch, "他到了吟雪界。", novel_id=SITE_ID, terminology=[term])
        assert f"他到了[[{wanted}]]。" in prompts[0]
        _, names = main.preprocess_terminology("他到了吟雪界。", [main.Term(**term)], SITE_ID)
        assert list(names.values()) == [wanted]
    # A guess for a name that the list does not have still counts
    _, prompts = ask(client, monkeypatch, "烨儿来了。", novel_id=SITE_ID, terminology=[{**guess, "original": "烨儿", "translation": "เยี่ยเอ๋อร์"}])
    assert "[[เยี่ยเอ๋อร์]]来了。" in prompts[0]


def test_a_given_name_inside_a_place_is_not_the_person(client, monkeypatch):
    for text, called in (("他回到了冰云仙宫。", False), ("他回到了冰云仙宫，冰云不语。", True)):
        for path, answer in (("/translate/agentic", "แปลแล้ว"), ("/names/find", "[]")):
            _, prompts = ask(client, monkeypatch, text, answer, path, novel_id=SITE_ID)
            assert ("- 冰云 คือ 沐冰云" in prompts[0] or "- 冰云 จาก 沐冰云" in prompts[0]) is called


def test_a_translation_into_english_gets_no_thai_names(monkeypatch):
    sent = []
    monkeypatch.setattr(main, "translate_passage", lambda text, src, tgt: sent.append(text) or "Domain")
    assert main.translate_with_google("龙神领域", "zh", "en", (), SITE_ID) == "Domain" and sent == ["龙神领域"]
