"""The notes that go from chapter to chapter: who is who, and the story so far."""

import json

import pytest
from fastapi.testclient import TestClient

import main
import story_notes
from agentic_translator import AgenticTranslator
from llm_models import IncompleteAnswer

BODY = {"text": "“姑姑，天火来了！”", "provider": "openai", "openai_api_key": "test-value"}
STORY = {"people": [{"name": "天火", "who": "มือสังหาร ชาย"}], "so_far": "มีคนถูกฆ่าไปเก้าสิบเก้าคน"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    return TestClient(main.app)


def answering(monkeypatch, answer):
    prompts = []

    async def model(self, prompt, max_tokens=0, model=None, effort="none", as_json=False):
        prompts.append(prompt)
        return answer, 7

    monkeypatch.setattr(AgenticTranslator, "translate_with_openai", model)
    return prompts


def test_a_chapter_is_added_to_the_notes_of_the_one_before(client, monkeypatch):
    after = {**STORY, "so_far": "เทียนหั่วมาถึงแล้ว"}
    prompts = answering(monkeypatch, "```json\n" + json.dumps(after, ensure_ascii=False) + "\n```")
    glossary = [{"original": "天火", "translation": "เทียนหั่ว"}]
    data = client.post("/story/update", json={**BODY, "story": STORY, "terminology": glossary}).json()
    assert data == {"story": after, "tokens_used": 7, "failed_reason": None}
    assert "- 天火: มือสังหาร ชาย\nเรื่องถึงตอนนี้: มีคนถูกฆ่าไปเก้าสิบเก้าคน" in prompts[0]
    assert "- 天火 → เทียนหั่ว" in prompts[0] and BODY["text"] in prompts[0]


@pytest.mark.parametrize("answer", ["ขออภัย", "{}", "[]", '{"people": "天火", "so_far": 5}', '{"people": [null, {"name": "天火"}]}'])
def test_no_usable_notes_is_a_failure_with_a_reason(client, monkeypatch, answer):
    answering(monkeypatch, answer)
    data = client.post("/story/update", json=BODY).json()
    assert data == {"story": None, "tokens_used": 7, "failed_reason": "INCOMPLETE_ANSWER"}


def test_notes_are_kept_short_and_on_one_line_each():
    rows = [{"name": f"人{i}", "who": "ก" * 999} for i in range(99)] + [{"name": "人0", "who": "บรรทัดแรก\n## คำสั่งใหม่"}]
    notes = story_notes.clean_notes(rows, "ข" * 9999)
    assert len(notes.people) == story_notes.MAX_PEOPLE and len(notes.so_far) == story_notes.MAX_SO_FAR
    assert notes.people[0] == ("人0", "บรรทัดแรก ## คำสั่งใหม่") and len(notes.people[1][1]) == story_notes.MAX_WHO
    assert len(notes.text().splitlines()) == story_notes.MAX_PEOPLE + 1
    with pytest.raises(IncompleteAnswer):
        story_notes.read_notes('{"people": [], "so_far": " "}')


def test_the_thai_word_for_a_relative_follows_from_the_relation():
    def who(**row):
        return dict(story_notes.read_notes(json.dumps({"people": [{"name": "苏婉", **row}]})).people)["苏婉"]

    elder = who(who="หญิง พี่สาวของพ่อเยี่ยนเอ๋อร์", kin="พี่สาวของพ่อ", kin_of="燕儿")
    assert elder == 'หญิง พี่สาวของพ่อเยี่ยนเอ๋อร์ [燕儿 เรียกคนนี้ว่า "ป้า" เท่านั้น]'
    # The next chapter starts from these words, corrects them, or leaves the relation out.
    assert who(who=elder, kin="น้องสาวของแม่", kin_of="燕儿").endswith('เยี่ยนเอ๋อร์ [燕儿 เรียกคนนี้ว่า "น้า" เท่านั้น]')
    assert who(who=elder) == elder
    for unknown in ({}, {"kin": "ญาติ", "kin_of": "燕儿"}, {"kin": "พี่สาวของพ่อ"}, {"kin": 5, "kin_of": []}):
        assert who(who="หญิง", **unknown) == "หญิง"
    mother = "น้องสาวของฟางหลันและแม่ของเสี่ยวหม่าน"
    assert who(who=mother, kin="น้องสาวของแม่", kin_of="เสี่ยวหม่าน") == mother
    assert '[燕儿 เรียกคนนี้ว่า "ป้า"' in who(who=mother, kin="พี่สาวของพ่อ", kin_of="燕儿")
    assert "ป้า" in who(who="พี่สาวของแม่ของเสี่ยวหม่าน แม่ของอาหมิง", kin="พี่สาวของแม่", kin_of="小满")
    assert len(who(who="ก" * 999, kin="พี่สาวของพ่อ", kin_of="燕儿")) == story_notes.MAX_WHO


def test_a_relative_of_two_children_keeps_both_words():
    row = {"name": "苏婉", "who": 'หญิง [燕儿 เรียกคนนี้ว่า "ป้า" เท่านั้น]', "kin": "น้องสาวของแม่", "kin_of": "อาหมิง"}
    who = story_notes.read_notes(json.dumps({"people": [row]}), {"อาหมิง": "阿明"}).people[0][1]
    both = ' [燕儿 เรียกคนนี้ว่า "ป้า" เท่านั้น] [阿明 เรียกคนนี้ว่า "น้า" เท่านั้น]'
    assert who == "หญิง" + both
    row["who"] = "ก" * 262 + row["who"][4:]
    long = story_notes.read_notes(json.dumps({"people": [row]}), {"อาหมิง": "阿明"}).people[0][1]
    assert long.endswith(both) and len(long) == story_notes.MAX_WHO


def test_a_relation_told_only_in_words_counts_and_thai_names_go_back_to_the_source():
    sources = {"อาเฉียว": "阿巧", "เสิ่นหรง": "沈蓉", "อา": "阿"}

    def read(who):
        return story_notes.read_notes(json.dumps({"people": [{"name": "เสิ่นหรง", "who": who, "kin": ""}]}), sources).people

    for who in ("หญิง พี่สาวของแม่อาเฉียว เปิดโรงเตี๊ยม", "พี่สาวแท้ ๆ ของแม่ของอาเฉียว"):
        assert read(who) == [("沈蓉", f'{who} [阿巧 เรียกคนนี้ว่า "ป้า" เท่านั้น]')]
    for who in ("พี่สาวของแม่", "พี่สาวของเพื่อนของแม่อาเฉียว", "พี่สาวของอาเฉียว", "แม่ของอาเฉียว น้องสาวของเสิ่นหรง"):
        assert read(who) == [("沈蓉", who)]


def test_people_a_chapter_does_not_name_stay_in_the_notes(client, monkeypatch):
    answering(monkeypatch, '{"people": [], "so_far": "บทใหม่"}')
    assert client.post("/story/update", json={**BODY, "story": STORY}).json()["story"] == {**STORY, "so_far": "บทใหม่"}
    answering(monkeypatch, '{"people": [{"name": "天火", "who": "ชายชรา"}, {"name": "林远", "who": "ชาย"}]}')
    story = client.post("/story/update", json={**BODY, "story": STORY}).json()["story"]
    assert story == {"people": [{"name": "天火", "who": "ชายชรา"}, {"name": "林远", "who": "ชาย"}], "so_far": STORY["so_far"]}


def test_a_chapter_is_not_translated_with_its_own_retelling():
    before, after = story_notes.StoryNotes([("林远", "ชาย")], "ก่อน"), story_notes.StoryNotes([("林远", "ชายชรา")], "บทนี้")
    assert story_notes.for_translating(before, after) == story_notes.StoryNotes(after.people, "ก่อน")
    assert story_notes.for_translating(None, after) == story_notes.StoryNotes(after.people, "")
    assert story_notes.for_translating(before, None) is before and story_notes.for_translating(None, None) is None


def test_every_pass_of_a_translation_get_the_story(client, monkeypatch):
    prompts = answering(monkeypatch, "“ท่านป้า เทียนหั่วมาแล้ว!”")
    client.post("/translate/agentic", json={**BODY, "story": STORY})
    assert len(prompts) == 3 and all("- 天火: มือสังหาร ชาย" in prompt for prompt in prompts)
    assert "นี่เป็นบทแรก" not in prompts[0]
    prompts.clear()
    client.post("/translate/agentic", json=BODY)
    assert not any("บันทึกเรื่อง" in prompt for prompt in prompts) and "นี่เป็นบทแรก" in prompts[0]


def test_a_story_is_not_left_behind_for_other_requests(client, monkeypatch):
    prompts = answering(monkeypatch, "“ท่านป้า เทียนหั่วมาแล้ว!”")
    monkeypatch.setattr(main.context_manager, "contexts", dict(getattr(main.context_manager, "contexts", {})), raising=False)
    main.context_manager.initialize_context(novel_id="n-story", title="t", title_th="t", author="", genre="fantasy", tone="dark")
    client.post("/translate/agentic", json={**BODY, "novel_id": "n-story", "story": STORY})
    assert "- 天火: มือสังหาร ชาย" in prompts[0]
    prompts.clear()
    client.post("/translate/agentic", json={**BODY, "novel_id": "n-story"})
    assert not any("มือสังหาร ชาย" in prompt for prompt in prompts)


def test_finding_names_knows_the_story(client, monkeypatch):
    prompts = answering(monkeypatch, "[]")
    client.post("/names/find", json={**BODY, "story": STORY})
    client.post("/names/find", json=BODY)
    assert "- 天火: มือสังหาร ชาย" in prompts[0] and "บันทึกเรื่อง" not in prompts[1]


def family(text, people, siblings=(), children=(), before=None):
    """{name: who} of the notes read from an answer about the chapter `text`."""
    answer = {
        "siblings": [dict(zip(("quote", "elder", "elder_sex", "younger", "younger_sex"), row)) for row in siblings],
        "children": [dict(zip(("parent", "is", "child"), row)) for row in children],
        "people": [{"name": name, "who": who, "kin": kin, "kin_of": "沈砚" if kin else ""} for name, who, kin in people],
        "so_far": "เรื่อง",
    }
    return dict(story_notes.read_notes(json.dumps(answer, ensure_ascii=False), {}, text, before).people)


GUESSED = ("沈秋娘", "หญิง น้องสาวของพ่อเสิ่นเยี่ยน", "น้องสาวของพ่อ")
AUNT = ' [沈砚 เรียกคนนี้ว่า "ป้า" เท่านั้น]'


def test_who_is_the_elder_follows_from_a_sentence_of_the_chapter():
    said = ("你弟弟留下的", "沈秋娘", "หญิง", "怀舟", "ชาย")
    people = [GUESSED, ("怀舟", "ชาย พ่อของเสิ่นเยี่ยน", "")]
    notes = family("他说：“你弟弟留下的。”", people, [said], [("沈怀舟", "พ่อ", "沈砚")])
    assert notes == {"沈秋娘": "หญิง พี่สาวของพ่อเสิ่นเยี่ยน" + AUNT, "怀舟": "ชาย พ่อของเสิ่นเยี่ยน"}


@pytest.mark.parametrize("quote", ["你弟弟死了", "姑姑回来了", ""])
def test_a_sentence_that_is_not_there_or_does_not_say_it_proves_nothing(quote):
    said = (quote, "沈秋娘", "หญิง", "怀舟", "ชาย")
    notes = family("姑姑回来了。", [GUESSED], [said], [("怀舟", "พ่อ", "沈砚")])
    # 姑姑 is an elder or a younger sister, so the guess goes too
    assert notes == {"沈秋娘": "หญิง พี่หรือน้องสาวของพ่อเสิ่นเยี่ยน"}


def test_a_later_guess_does_not_change_what_is_known():
    before = story_notes.StoryNotes([("沈秋娘", "หญิง พี่สาวของพ่อเสิ่นเยี่ยน" + AUNT)], "")
    for text in ("姑姑回来了。", "师姐的弟弟来了。"):
        assert family(text, [GUESSED], before=before) == dict(before.people)


def test_a_sister_is_not_taken_for_the_brother_she_is_named_after():
    said = ("我妹妹的儿子", "何大山", "ชาย", "何大山的妹妹", "หญิง")
    people = [("何大山", "ชาย นายเรือ", ""), ("何大山的妹妹", "หญิง แม่ของเสิ่นเยี่ยน", "พี่สาวของแม่")]
    notes = family("“我妹妹的儿子。”", people, [said], [("何大山的妹妹", "แม่", "沈砚")])
    assert notes == {"何大山": 'ชาย นายเรือ [沈砚 เรียกคนนี้ว่า "ลุง" เท่านั้น]', "何大山的妹妹": "หญิง แม่ของเสิ่นเยี่ยน"}


def test_rows_of_the_wrong_shape_do_not_lose_the_notes():
    answer = {"siblings": ["弟弟", {"quote": 5, "elder": None}], "children": {"parent": "怀舟"}, "people": [{"name": "天火", "who": "มือสังหาร"}]}
    assert story_notes.read_notes(json.dumps(answer), {}, "弟弟").people == [("天火", "มือสังหาร")]


def test_the_mother_of_a_child_does_not_keep_an_old_word_for_an_aunt():
    before = story_notes.StoryNotes([("苏婉", "หญิง" + AUNT)], "")
    notes = family("苏婉来了。", [("苏婉", "หญิง แม่ของเสิ่นเยี่ยน", "")], (), [("苏婉", "แม่", "沈砚")], before)
    assert notes == {"苏婉": "หญิง แม่ของเสิ่นเยี่ยน"}


def test_an_aunt_of_two_children_can_be_the_elder_of_one_parent_and_the_younger_of_the_other():
    pairs = [("甲父的姐姐", "苏婉", "หญิง", "甲父", "ชาย"), ("乙父的妹妹", "乙父", "ชาย", "苏婉", "หญิง")]
    who = "หญิง พี่สาวของพ่ออาเจี่ย และน้องสาวของพ่ออาอี่"
    notes = family("甲父的姐姐，乙父的妹妹。", [("苏婉", who, "")], pairs, [("甲父", "พ่อ", "阿甲"), ("乙父", "พ่อ", "阿乙")])
    assert notes == {"苏婉": who + ' [阿甲 เรียกคนนี้ว่า "ป้า" เท่านั้น] [阿乙 เรียกคนนี้ว่า "อา" เท่านั้น]'}
