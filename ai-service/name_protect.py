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
