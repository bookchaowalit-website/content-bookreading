"""The OCR finds lines; a speech bubble is translated whole, and never together with its neighbour."""

from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw

import manga_translator as mt


def line(text, x1, y1, x2, y2):
    tall = y2 - y1 > (x2 - x1) * 1.5
    return mt.TextRegion(
        text=text, bbox=(x1, y1, x2, y2), confidence=0.9, font_size=14, region_type=mt.TextRegionType.SPEECH_BUBBLE,
        is_vertical=tall,
    )


def page(*bubbles):
    image = Image.new("RGB", (400, 400), "white")
    for box in bubbles:
        ImageDraw.Draw(image).rectangle(box, outline="black", width=3)
    return image


def texts(lines, image=None, spaced=True):
    return [bubble.text for bubble in mt.join_bubbles(lines, image or page(), spaced)]


def test_the_lines_of_a_bubble_become_one_text_in_reading_order():
    lines = [line("YOU GO", 60, 74, 130, 94), line("I WILL NOT", 40, 26, 150, 46), line("LET", 70, 50, 110, 70)]
    (bubble,) = mt.join_bubbles(lines, page((20, 10, 170, 110)), True)
    assert bubble.text == "I WILL NOT LET YOU GO"
    assert bubble.bbox == (40, 26, 150, 94)
    assert bubble.font_size == 14


def test_chinese_lines_are_joined_without_a_space():
    lines = [line("我不会", 40, 26, 110, 46), line("放弃的", 40, 50, 110, 70)]
    assert texts(lines, spaced=False) == ["我不会放弃的"]


def test_words_the_ocr_split_within_a_line_come_from_the_left():
    lines = [line("END", 100, 27, 140, 47), line("THE", 40, 26, 85, 46), line("NOW", 60, 52, 110, 72)]
    assert texts(lines) == ["THE END NOW"]


def test_touching_bubbles_stay_apart():
    above, below = (20, 10, 170, 55), (20, 55, 170, 100)
    lines = [line("WHO?", 60, 28, 120, 48), line("ME!", 60, 62, 120, 82)]
    assert texts(lines, page(above, below)) == ["WHO?", "ME!"]
    left, right = (10, 10, 100, 60), (100, 10, 200, 60)
    lines = [line("WHO?", 30, 26, 92, 46), line("ME!", 108, 26, 170, 46)]
    assert texts(lines, page(left, right)) == ["WHO?", "ME!"]


def test_far_text_and_letters_of_another_size_stay_apart():
    lines = [line("HELLO", 40, 26, 110, 46), line("THERE", 40, 90, 110, 110), line("BOOM", 40, 114, 200, 174)]
    assert texts(lines) == ["HELLO", "THERE", "BOOM"]


def test_columns_are_read_from_the_right():
    lines = [line("来たか", 40, 20, 60, 90), line("やっと", 66, 20, 86, 90)]
    assert texts(lines, spaced=False) == ["やっと来たか"]


def test_bubbles_of_a_row_follow_the_way_the_page_is_read():
    lines = [line("two", 240, 20, 300, 40), line("one", 40, 24, 100, 44), line("three", 40, 200, 100, 220)]
    assert texts(lines) == ["one", "two", "three"]
    order = [bubble.text for bubble in mt.join_bubbles(lines, page(), False, from_right=True)]
    assert order == ["two", "one", "three"]


def test_a_thick_divider_keeps_two_texts_apart():
    image = page()
    ImageDraw.Draw(image).rectangle((0, 50, 400, 55), fill="black")
    lines = [line("WHO?", 60, 30, 120, 50), line("ME!", 60, 56, 120, 76)]
    assert texts(lines, image) == ["WHO?", "ME!"]


def test_single_letters_in_a_row_are_read_from_the_left_and_in_a_column_from_the_top():
    row = [line("れ", 84, 20, 104, 40), line("止", 40, 20, 60, 40), line("ま", 62, 20, 82, 40)]
    assert texts(row, spaced=False) == ["止まれ"]
    column = [line("れ", 40, 64, 60, 84), line("止", 40, 20, 60, 40), line("ま", 40, 42, 60, 62)]
    assert texts(column, spaced=False) == ["止まれ"]


def test_the_round_edge_of_a_bubble_stays():
    image = Image.new("RGB", (200, 140), "white")
    image.putpixel((48, 32), (0, 0, 0))
    (bubble,) = mt.join_bubbles([line("GO", 75, 32, 125, 52), line("AWAY FROM ME", 30, 56, 170, 76)], image, True)
    bubble.translated_text = "ไป"
    for style in ("overlay", "inpaint"):
        assert mt.MangaImageRenderer().render_translation(image, [bubble], style=style).getpixel((48, 32)) == (0, 0, 0)


def test_a_title_of_two_lines_stays_a_title():
    lines = [line("THE LAST NIGHT IN TOWN", 40, 20, 260, 40), line("CHAPTER ONE BEGINS", 52, 45, 240, 65)]
    for one in lines:
        one.region_type = mt.TextRegionType.TITLE
    (title,) = mt.join_bubbles(lines, page(), True)
    assert title.region_type == mt.TextRegionType.TITLE


def test_bold_letters_do_not_look_like_a_dark_ground():
    image = page()
    ImageDraw.Draw(image).rectangle((66, 74, 137, 109), fill="black")
    lines = [line("SAY", 52, 21, 152, 62), line("NO", 63, 71, 140, 112)]
    assert texts(lines, image) == ["SAY NO"]
    assert texts(lines[::-1], image) == ["SAY NO"]


def test_a_wide_block_of_upright_letters_is_read_in_columns():
    def letter(text, x, y):
        return line(text, x, y, x + 22, y + 22)

    lines = [letter("無", 40, 20), letter("理", 40, 48), letter("絶", 76, 20), letter("対", 76, 48)]
    assert texts(lines, spaced=False) == ["絶対無理"]


def test_the_translation_can_be_seen_in_a_dark_bubble():
    image = Image.new("RGB", (260, 200), "black")
    (bubble,) = mt.join_bubbles([line("GO", 85, 40, 175, 80), line("AWAY", 60, 90, 200, 130)], image, True)
    bubble.lines = [(85, 40, 175, 60), (60, 110, 200, 130)]
    bubble.translated_text = "ไปซะ"
    for style in ("overlay", "inpaint"):
        drawn = mt.MangaImageRenderer().render_translation(image, [bubble], style=style)
        middle = drawn.convert("L").crop((110, 75, 150, 95))
        assert middle.getextrema()[0] < 80 and middle.getextrema()[1] > 200


def test_a_dark_bubble_and_a_light_one_stay_apart():
    image = page()
    ImageDraw.Draw(image).rectangle((0, 0, 400, 47), fill="black")
    lines = [line("DON'T YOU DARE", 36, 20, 184, 40), line("WHY?", 75, 48, 145, 68)]
    assert texts(lines, image) == texts(lines[::-1], image) == ["DON'T YOU DARE", "WHY?"]


def test_columns_the_ocr_broke_into_pieces_are_read_from_the_right():
    lines = [line("無理だ", 40, 20, 60, 80), line("よ", 40, 84, 60, 104), line("絶対", 66, 20, 86, 60), line("に", 66, 64, 86, 84)]
    assert texts(lines, spaced=False) == ["絶対に無理だよ"]


def test_upright_text_as_the_ocr_gives_it(monkeypatch):
    def corners(x1, y1, x2, y2):
        return np.array([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], dtype=np.int32)

    found = [(corners(40, 20, 60, 90), "来たか", 0.9), (corners(66, 20, 86, 90), "やっと", 0.8)]
    reader = SimpleNamespace(readtext=lambda *_, **__: found)
    monkeypatch.setattr(mt.MangaOCRExtractor, "_get_reader", lambda _: reader)
    (bubble,) = mt.MangaOCRExtractor(["ja", "en"]).extract_text(page())
    assert bubble.text == "やっと来たか"
    assert bubble.is_vertical is True
