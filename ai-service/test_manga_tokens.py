"""The tokens of a page are the ones its own model calls used."""
import asyncio
from types import SimpleNamespace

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
