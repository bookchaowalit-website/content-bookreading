"""The OCR finds lines; a speech bubble is translated whole, and never together with its neighbour."""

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
