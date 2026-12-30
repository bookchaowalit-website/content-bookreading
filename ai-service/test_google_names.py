"""What the free translation may do to a chapter: only the glossary's names are held, and no word is lost."""

import pytest

import main
import name_protect
from site_text import drop_site_lines

NAMES = {"云澈": {"translation": "หยุนเช่อ"}, "绝云崖": {"translation": "ผาบรรจบเมฆ"}}


@pytest.mark.parametrize("sentence", ["这些门派的掌门全都到场", "你们这些狗屁门派", "进入了茫茫大山", "己却死在各大宗门"])
def test_ordinary_words_are_not_taken_for_a_name(sentence):
    assert name_protect.protect_text(sentence, NAMES) == (sentence, {})


def test_names_come_back_also_when_the_translator_put_spaces_in():
    sent, held = name_protect.protect_text("云澈坠下绝云崖，云澈", NAMES)
    assert "云澈" not in sent and "绝云崖" not in sent
    assert name_protect.restore_text(sent, held).count("หยุนเช่อ") == 2
    spaced = sent.replace("[[", "[ [").replace("]]", " ]]")
    assert name_protect.restore_text(spaced, held).count("หยุนเช่อ") == 2


def test_numbers_of_the_story_stay():
    assert name_protect.restore_text("[[7]] #1# 3", {"[[0]]": "ก"}) == "[[7]] #1# 3"


def test_a_report_in_the_story_is_not_a_button_of_the_site():
    assert main.format_translated_text("เขาไปรายงานท่านเจ้าสำนัก\nรายงาน") == "เขาไปรายงานท่านเจ้าสำนัก"
    assert main.clean_source_text("他下载了\n下载") == "他下载了"


def test_the_footer_of_the_source_site_goes_and_the_story_stays():
    footer = "”所有的文字、目录、评论、图片等，均由网友发表或上传并维护或来自搜索引擎结果，属个人行为，与本站立场无关。"
    text = f"他走了。\n\n{footer}\n\n小说阅读网"
    assert drop_site_lines(text).strip() == "他走了。"
    assert drop_site_lines("他在小说阅读网看书。") == "他在小说阅读网看书。"
    said = "她指着屏幕说：“这些文章均由网友发表或上传。”"
    assert drop_site_lines(said) == said


def test_a_stand_in_the_story_already_has_is_left_alone():
    sent, held = name_protect.protect_text("云澈看到任务[[0]]，绝云崖[[1]]。", NAMES)
    assert name_protect.restore_text(sent, held) == "หยุนเช่อ看到任务[[0]]，ผาบรรจบเมฆ[[1]]。"


def test_the_document_type_and_comments_are_not_story_text():
    page = "<!DOCTYPE html PUBLIC '-//W3C//DTD'><body><h1>第一章</h1><!-- 广告 -->他望着<ruby>师父<rt>弑父仇人</rt></ruby>。</body>"
    text = main.parse_piaotia_chapter_content(main.BeautifulSoup(page, "lxml"))
    assert "广告" not in text and "DTD" not in text
    assert "师父" in text and "弑父仇人" in text


def test_the_title_around_a_chapter_is_not_part_of_the_story():
    from site_text import drop_repeated_title

    assert drop_repeated_title("霜河旧灯\n\n第1章 灯\n\n她笑了。\n\n霜河旧灯") == "第1章 灯\n\n她笑了。"
    assert drop_repeated_title("第1章 灯\n\n她笑了。") == "第1章 灯\n\n她笑了。"
    assert drop_repeated_title("“是。”\n“是。”") == "“是。”\n“是。”"


@pytest.mark.parametrize(
    "written, names, wanted",
    [
        ("ฮั่วพั่วหยุนยิ้ม ฮั่วพัวหยุน", ["ฮั่วพัวหยุน"], "ฮั่วพัวหยุนยิ้ม ฮั่วพัวหยุน"),
        ("หลินหยวน", ["หลินหย่วน", "หลินหยวน"], "หลินหยวน"),  # Two people
        ("เสือผาซักเสื้อผ้า", ["เสือผา"], "เสือผาซักเสื้อผ้า"),  # Too short to be sure
        ("ซูหลินหยวนพบหลินหยวน", ["หลินหย่วน", "ซูหลินหยวน"], "ซูหลินหยวนพบหลินหย่วน"),  # One inside the other
    ],
)
def test_a_name_with_other_tone_marks_gets_the_spelling_of_the_glossary(written, names, wanted):
    from name_protect import mend_names

    assert mend_names(written, {str(i): name for i, name in enumerate(names)}) == wanted
