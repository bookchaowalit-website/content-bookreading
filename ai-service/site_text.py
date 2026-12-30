"""Lines a source site puts around a chapter, which are not part of the story."""

import re

_SITE_LINES = re.compile(
    r"^[^\n]*(?:均由网友发表或上传|属个人行为，与本站立场无关)[^\n]*$|^\s*(?:小说阅读网|飘天文学网?|PT文学)\s*$", re.MULTILINE
)


def drop_site_lines(text: str) -> str:
    return _SITE_LINES.sub("", text)
