"""From a picture to a translated picture. The OCR and the model are stand-ins; the drawing is real."""

import base64
import json
from io import BytesIO
from types import SimpleNamespace

import pytest
from PIL import Image, ImageFont

import llm_models
import main
import manga_translator as mt

SPEECH = mt.TextRegionType.SPEECH_BUBBLE


def region(text, kind=SPEECH, bbox=(10, 10, 190, 90)):
    return mt.TextRegion(text=text, bbox=bbox, confidence=0.9, region_type=kind, font_size=28)


def translator(*answers):
    """A translator whose model gives these answers, one a call, and the prompts it was asked."""
    made = main.get_manga_translator().translator
    prompts, waiting = [], list(answers)

    async def ask(_system, prompt, _max_tokens):
        prompts.append(prompt)
        return waiting.pop(0)

    made._ask = ask
    return made, prompts


async def translate(made, regions, language=mt.SourceLanguage.ENGLISH):
    return await made.translate_regions(regions, mt.MangaTranslationContext(), language)


@pytest.mark.parametrize(
    ("ours", "theirs"),
    [("zh", ["ch_sim", "en"]), ("zh-TW", ["ch_tra", "en"]), ("ja", ["ja", "en"]), ("ko", ["ko", "en"]), ("en", ["en"])],
)
def test_the_ocr_is_asked_for_languages_it_knows(monkeypatch, ours, theirs):
    easyocr = pytest.importorskip("easyocr")
    asked = []
    monkeypatch.setattr(easyocr, "Reader", lambda languages, **_: asked.append(languages))
    mt._ocr_reader.cache_clear()
    main.get_manga_translator(source_lang=ours).ocr._get_reader()
    mt._ocr_reader.cache_clear()
    assert asked == [theirs]


async def test_a_short_answer_is_translated_and_a_known_sound_is_not_asked_for():
    made, prompts = translator('["ไม่", "ช่วยด้วย"]')
    sound = mt.TextRegionType.SOUND_EFFECT
    done = await translate(made, [region("NO", sound), region("쾅", sound), region("Help me")])
    assert [r.translated_text for r in done] == ["ไม่", mt.SOUND_EFFECTS["쾅"], "ช่วยด้วย"]
    assert len(prompts) == 1 and "English" in prompts[0]


async def test_a_list_that_does_not_fit_is_asked_for_again():
    made, prompts = translator('["หนึ่ง"]', '["หนึ่ง", "สอง"]')
    done = await translate(made, [region("one"), region("two")])
    assert [r.translated_text for r in done] == ["หนึ่ง", "สอง"]
    assert len(prompts) == 2


@pytest.mark.parametrize("answer", ['["หนึ่ง"]', '["หนึ่ง", ""]', "[broken", "no list"])
async def test_text_left_untranslated_does_not_pass_for_a_translation(answer):
    made, _ = translator(answer, answer)
    with pytest.raises(llm_models.IncompleteAnswer):
        await translate(made, [region("one"), region("two")])


def test_thai_is_broken_between_words_and_no_line_is_too_wide():
    text = "ข้าจะไม่มีวันยอมแพ้เด็ดขาด"
    font = ImageFont.load_default(20)
    lines = mt.MangaImageRenderer()._wrap_text(text, font, 120).split("\n")
    assert len(lines) > 1
    assert "".join(lines) == text
    assert all(font.getlength(line) <= 120 for line in lines)
    assert not any(line[0] in "ะัาำิีึืุู็่้๊๋์" for line in lines)


def test_text_that_fits_on_one_line_stays_on_it():
    made = mt.MangaImageRenderer()
    width = int(made._get_font(mt.MIN_FONT_SIZE).getlength("สวัสดีครับ")) + 1
    assert made._fit("สวัสดีครับ", width, 12, 8)[1] == "สวัสดีครับ"


@pytest.mark.parametrize("style", ["overlay", "inpaint", "side_by_side"])
def test_a_very_narrow_text_does_not_fail_the_page(style):
    narrow = region("縦", bbox=(5, 5, 14, 45))
    narrow.translated_text = "ข้าจะไม่มีวันยอมแพ้"
    assert mt.MangaImageRenderer().render_translation(Image.new("RGB", (200, 100)), [narrow], style=style)


def picture(mode, fmt):
    data = BytesIO()
    Image.new(mode, (200, 100)).save(data, format=fmt)
    return base64.b64encode(data.getvalue()).decode()


@pytest.mark.parametrize(("mode", "fmt"), [("CMYK", "JPEG"), ("RGBA", "PNG"), ("L", "PNG")])
async def test_a_batch_takes_every_kind_of_picture_and_no_first_chapter(monkeypatch, mode, fmt):
    pipeline = main.get_manga_translator()
    pipeline.ocr = SimpleNamespace(extract_text=lambda _: [region("Run!")])
    asked = []

    async def ask(_system, prompt, _max_tokens):
        asked.append(prompt)
        return json.dumps(["วิ่ง"])

    pipeline.translator._ask = ask
    monkeypatch.setattr(main, "get_manga_translator", lambda **_: pipeline)
    request = main.MangaBatchTranslateRequest(images=[picture(mode, fmt)], source_lang="en", chapter_start=None)
    response = await main.batch_translate_manga(request)
    assert response.successful_pages == 1
    assert "from English to Thai" in asked[0]
