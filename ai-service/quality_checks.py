"""Mechanical checks of a translation against its source: is it whole, all in Thai, with the agreed names?

They find lost text and leftovers. They cannot tell whether a sentence means the same as the source, so a high
score says "nothing is visibly missing", not "this is a good translation".
"""

import re
from dataclasses import dataclass, field
from typing import Dict, List

_HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
_THAI = re.compile(r"[\u0e00-\u0e7f]")
_OPENING_QUOTES = re.compile(r"[“「『]")
_SINGLE_QUOTES = re.compile(r"‘|(?:^|(?<=\s))'(?=\S)", re.MULTILINE)
_QUOTED = re.compile(r'“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"')
_SENTENCE_MARK = re.compile(r"[。！？…，,!?.～—]")
_DIALOGUE_DASH = re.compile(r"^\s*[-–—]", re.MULTILINE)

# Thai prose needs about 2.5 to 3.5 characters for one Chinese character.
MIN_THAI_PER_HAN = 1.8
MAX_THAI_PER_HAN = 6.0
# Shorter passages vary too much for the length to say anything.
MIN_HAN_FOR_LENGTH = 30
MIN_QUOTES_TO_COMPARE = 3
# More Chinese left than this share of the source means that part of it was not translated.
MAX_LEFTOVER_SHARE = 0.2


@dataclass
class CheckResult:
    """What the checks found in one passage, or in a whole chapter once merged."""

    too_short: int = 0
    untranslated: int = 0
    too_long: int = 0
    leftover_han: int = 0
    lost_dialogue: int = 0
    missing_terms: List[str] = field(default_factory=list)

    @property
    def incomplete(self) -> bool:
        """Part of the source is probably not in the translation."""
        return bool(self.too_short or self.untranslated or self.lost_dialogue)


def _count_source_dialogue(text: str) -> int:
    """Quotes that hold a sentence. Chinese also puts names and titles in quotes, and those may lose them in Thai."""
    return sum(1 for quote in _QUOTED.finditer(text) if _SENTENCE_MARK.search(quote.group()))


def _count_dialogue(text: str) -> int:
    # Single quotes inside double ones are quotes within a line, so they do not add to the count.
    double = len(_OPENING_QUOTES.findall(text)) + text.count('"') // 2
    return max(double, len(_SINGLE_QUOTES.findall(text))) + len(_DIALOGUE_DASH.findall(text))


def is_too_short(source: str, translated: str) -> bool:
    han = len(_HAN.findall(source))
    return han >= MIN_HAN_FOR_LENGTH and len(_THAI.findall(translated)) < han * MIN_THAI_PER_HAN


def check_passage(source: str, translated: str, terms: Dict[str, str]) -> CheckResult:
    """Check one passage. `terms` maps each protected source name found in it to its Thai name."""
    han = len(_HAN.findall(source))
    thai = len(_THAI.findall(translated))
    leftover = len(_HAN.findall(translated))
    source_quotes = _count_source_dialogue(source)
    return CheckResult(
        too_short=int(is_too_short(source, translated)),
        too_long=int(han >= MIN_HAN_FOR_LENGTH and thai > han * MAX_THAI_PER_HAN),
        untranslated=int(leftover > han * MAX_LEFTOVER_SHARE),
        leftover_han=leftover,
        lost_dialogue=int(source_quotes >= MIN_QUOTES_TO_COMPARE and _count_dialogue(translated) < source_quotes * 0.6),
        missing_terms=[name for name in terms.values() if name and name not in translated],
    )


def merge(results: List[CheckResult]) -> CheckResult:
    total = CheckResult()
    for result in results:
        total.too_short += result.too_short
        total.untranslated += result.untranslated
        total.too_long += result.too_long
        total.leftover_han += result.leftover_han
        total.lost_dialogue += result.lost_dialogue
        total.missing_terms += [name for name in result.missing_terms if name not in total.missing_terms]
    return total


def score(result: CheckResult, fallback_chunks: int = 0) -> int:
    """0-100. Lost text or a passage from Google Translate can never leave a chapter with a good grade."""
    points = 100
    if result.too_short or result.untranslated:
        points -= 45
    if fallback_chunks:
        points -= 30
    if result.lost_dialogue:
        points -= 20
    if result.too_long:
        points -= 15
    if result.leftover_han:
        points -= min(30, 10 + result.leftover_han)
    points -= min(30, 10 * len(result.missing_terms))
    return max(0, points)


def grade(points: int) -> str:
    if points >= 90:
        return "A"
    if points >= 75:
        return "B"
    if points >= 60:
        return "C"
    return "D"


def issues(result: CheckResult) -> List[str]:
    found = []
    if result.too_short:
        found.append(f"คำแปลสั้นผิดปกติ {result.too_short} ช่วง อาจมีข้อความหาย")
    if result.lost_dialogue:
        found.append(f"บทพูดน้อยกว่าต้นฉบับ {result.lost_dialogue} ช่วง")
    if result.too_long:
        found.append(f"คำแปลยาวผิดปกติ {result.too_long} ช่วง อาจมีข้อความที่แต่งเพิ่ม")
    if result.leftover_han:
        found.append(f"ยังมีอักษรจีนเหลืออยู่ {result.leftover_han} ตัว")
    if result.missing_terms:
        found.append("ไม่พบชื่อหรือคำที่กำหนดไว้: " + ", ".join(result.missing_terms[:10]))
    return found
