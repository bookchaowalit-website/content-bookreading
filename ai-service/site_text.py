"""Lines a source site puts around a chapter, which are not part of the story."""

import re

_SITE_LINES = re.compile(
    r"^[^\n]*均由网友发表或上传[^\n]*与本站立场无关[^\n]*$|^\s*(?:小说阅读网|飘天文学网?|PT文学)\s*$", re.MULTILINE
)


def drop_site_lines(text: str) -> str:
    return _SITE_LINES.sub("", text)


def drop_repeated_title(text: str) -> str:
    """The title of the novel, which the site puts before the chapter and again after it."""
    lines = text.strip().split("\n")
    if len(lines) > 2 and len(lines[0]) <= 40 and lines[0].strip() == lines[-1].strip():
        return "\n".join(lines[1:-1]).strip()
    return text
