import time

import pytest
import requests

import google_translate


@pytest.fixture
def stalled(monkeypatch):
    """Every service stalls until the time limit it was given."""
    limits = []

    def request(self, method, url, timeout=None, **kwargs):
        limits.append(timeout)
        time.sleep(timeout)
        raise requests.ReadTimeout

    monkeypatch.setattr(requests.Session, "request", request)
    monkeypatch.setattr(google_translate, "REQUEST_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(google_translate, "LAST_REQUEST_TIMEOUT_SECONDS", 0.02)
    monkeypatch.setattr(google_translate, "PASSAGE_TIMEOUT_SECONDS", 0.05)
    return limits


def test_stalled_services_end_with_an_error_within_the_limit(stalled):
    started = time.monotonic()
    with pytest.raises(RuntimeError):
        google_translate.translate_passage("云来了", "zh-CN", "th")
    assert time.monotonic() - started < 2
    assert stalled and None not in stalled
