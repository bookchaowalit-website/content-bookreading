"""The free translators that stand in for the AI model: Google first, then the others translatepy knows.

The libraries wait for ever when a service stalls, which would keep a worker thread busy. Here one passage has a
time limit over all services.
"""

import time
import types

import requests
from deep_translator import GoogleTranslator, google
from translatepy import Translator
from translatepy.utils.request import Request

REQUEST_TIMEOUT_SECONDS = 5  # So that a stalled service leaves time for the others
LAST_REQUEST_TIMEOUT_SECONDS = 10
PASSAGE_TIMEOUT_SECONDS = 30


class _LimitedRequest(Request):
    def __init__(self, deadline: float):
        super().__init__()
        self._deadline = deadline

    def _timeout(self) -> float:
        left = self._deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError("No translation service answered in time")
        return min(REQUEST_TIMEOUT_SECONDS, left)

    def get(self, url, **kwargs):
        return super().get(url, timeout=self._timeout(), **kwargs)

    def post(self, url, **kwargs):
        return super().post(url, timeout=self._timeout(), **kwargs)


google.requests = types.SimpleNamespace(
    get=lambda *args, **kwargs: requests.get(*args, timeout=LAST_REQUEST_TIMEOUT_SECONDS, **kwargs)
)


def translate_passage(text: str, source_lang: str, target_lang: str) -> str:
    """Translate one passage of at most 5,000 characters. Raises when every service failed."""
    try:
        translator = Translator(request=_LimitedRequest(time.monotonic() + PASSAGE_TIMEOUT_SECONDS - LAST_REQUEST_TIMEOUT_SECONDS))
        result = translator.translate(text, source_language=source_lang, destination_language=target_lang).result
        if result:
            return result
    except Exception as e:
        print(f"translatepy failed: {e}")
    try:
        result = GoogleTranslator(source=source_lang, target=target_lang).translate(text)
        if result:
            return result
    except Exception as e:
        print(f"deep_translator failed: {e}")
    # The source text must not pass for a translation
    raise RuntimeError("All translation methods failed")
