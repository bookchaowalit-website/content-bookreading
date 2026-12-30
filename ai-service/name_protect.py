"""Protect the names of the glossary before machine translation.

Each name is replaced by a stand-in first, and its Thai is put back after. Only names somebody wrote in a glossary:
guessing them from the text (any words before 门, 宗 or 山) took parts of ordinary sentences and spelled them out.
"""

from __future__ import annotations

import re
from itertools import count
from typing import Dict, Tuple

from glossary_loader import terms_longest_first


def replace_name(text: str, name: str, new: str) -> str:
    """Replace a name everywhere. One in Latin letters must stand alone: "Ann" is not a part of "Anna"."""
    if not name:
        return text
    before = r"(?<![A-Za-z0-9À-ɏ])" if re.match(r"[A-Za-z0-9À-ɏ]", name) else ""
    after = r"(?![A-Za-z0-9À-ɏ])" if re.search(r"[A-Za-z0-9À-ɏ]\Z", name) else ""
    return re.sub(before + re.escape(name) + after, lambda _: new, text)


_HAN_NAME = re.compile(r"[\u4e00-\u9fff]{3,4}")


def short_names(text: str, names: Dict[str, str]) -> Dict[str, Tuple[str, str]]:
    """What may be a name without its surname (晚晴 of 苏晚晴), used on its own in the text: with the full name and its Thai."""
    alone = text
    for name in sorted(names, key=len, reverse=True):
        alone = alone.replace(name, "\n")
    return {
        name[1:]: (name, thai)
        for name, thai in names.items()
        if _HAN_NAME.fullmatch(name) and name[1:] not in names and name[1:] in alone
    }


_TONES = "\u0e47\u0e48\u0e49\u0e4a\u0e4b\u0e4c"
# A shorter name without its tone marks may be another word: เสือผา and เสื้อผ้า.
_MIN_LETTERS_TO_MEND = 8


def mend_names(text: str, names: Dict[str, str]) -> str:
    """A name the model wrote with other tone marks (ฮั่วพั่วหยุน for ฮั่วพัวหยุน) gets the spelling of the glossary."""
    plain = {thai: re.sub(f"[{_TONES}]", "", thai) for thai in set(names.values()) if thai}
    ordered = sorted(plain, key=lambda thai: len(plain[thai]), reverse=True)
    patterns = []
    for thai in ordered:
        # Two names that differ only in their tone marks are two people.
        unsure = len(plain[thai]) < _MIN_LETTERS_TO_MEND or list(plain.values()).count(plain[thai]) > 1
        loose = "".join(f"{re.escape(letter)}[{_TONES}]*" for letter in plain[thai])
        patterns.append(f"({re.escape(thai) if unsure else loose})")
    if not patterns:
        return text
    # All at once, the longest first: a name inside a longer one is not touched.
    return re.sub("|".join(patterns), lambda found: ordered[found.lastindex - 1], text)


def protect_text(text: str, glossary: Dict[str, Dict]) -> Tuple[str, Dict[str, str]]:
    """Replace the names of the glossary with [[N]]. Google read the earlier #N# as "number N"."""
    placeholders: Dict[str, str] = {}
    free = (n for n in count() if f"[[{n}]]" not in text)  # the story may have one of its own
    number = next(free)
    for original, info in terms_longest_first(glossary):
        token = f"[[{number}]]"
        replaced = replace_name(text, original, token)
        if replaced != text:
            placeholders[token] = info["translation"]
            text = replaced
            number = next(free)
    return text, placeholders


def restore_text(text: str, placeholders: Dict[str, str]) -> str:
    """Put the Thai names back, also where the translator put spaces in a stand-in."""
    return re.sub(
        r"\[\s*\[\s*(\d+)\s*\]\s*\]", lambda found: placeholders.get(f"[[{found.group(1)}]]", found.group()), text
    )
