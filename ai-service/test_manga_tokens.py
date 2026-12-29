"""The tokens of a page are the ones its own model calls used."""
import asyncio
import base64
from io import BytesIO
from types import SimpleNamespace

import pytest
from PIL import Image

import main
import manga_translator as mt


class Client:
    def __init__(self, tokens):
        self.chat = SimpleNamespace(completions=self)
        self.tokens = tokens

    async def create(self, **_):
        await asyncio.sleep(0)
        return SimpleNamespace(usage=SimpleNamespace(total_tokens=self.tokens))


async def page(tokens, calls):
    mt._tokens.set(0)
    for _ in range(calls):
        mt._counted(await Client(tokens).create(model="m"))
    return mt._tokens.get()


async def together():
    return await asyncio.gather(page(10, 3), page(7, 2))


def test_two_pages_at_once_keep_their_own_count():
    assert asyncio.run(together()) == [30, 14]


@pytest.mark.parametrize("fails_in", ["a later model call", "rendering"])
def test_a_failed_page_still_counts_the_tokens_it_used(monkeypatch, fails_in):
    async def translate_regions(*_):
        mt._counted(await Client(10).create())
        if fails_in == "a later model call":
            raise RuntimeError(fails_in)
        return []

    def render_translation(*_, **__):
        raise RuntimeError("rendering")

    pipeline = mt.MangaTranslationPipeline.__new__(mt.MangaTranslationPipeline)
    pipeline.ocr = SimpleNamespace(extract_text=lambda _: [])
    pipeline.translator = SimpleNamespace(translate_regions=translate_regions, model="m")
    pipeline.renderer = SimpleNamespace(render_translation=render_translation)
    monkeypatch.setattr(main, "get_manga_translator", lambda **_: pipeline)

    png = BytesIO()
    Image.new("RGB", (1, 1)).save(png, format="PNG")
    page_image = base64.b64encode(png.getvalue()).decode()
    request = main.MangaBatchTranslateRequest(images=[page_image, page_image])
    response = asyncio.run(main.batch_translate_manga(request))

    assert response.successful_pages == 0
    assert [r.tokens_used for r in response.results] == [10, 10]
    assert response.total_tokens_used == 20
