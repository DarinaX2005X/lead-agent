"""Regression tests for independent ASI:One updates."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from uagents_core.contrib.protocols.chat import MetadataContent, TextContent  # noqa: E402

import common  # noqa: E402


class Storage(dict):
    def get(self, k):
        return dict.get(self, k)

    def set(self, k, v):
        self[k] = json.loads(json.dumps(v))


class Ctx:
    def __init__(self):
        self.storage = Storage()
        self.session = "11111111-1111-1111-1111-111111111111"


def text_of(m):
    return "\n".join(c.text for c in m.content if isinstance(c, TextContent))


def card_of(m):
    return next((c.metadata for c in m.content if isinstance(c, MetadataContent)), None)


class Delivery(unittest.IsolatedAsyncioTestCase):
    async def test_updates_do_not_replay_text_or_cards(self):
        from unittest.mock import AsyncMock
        ctx, user = Ctx(), "agent1quser"
        ctx.send = AsyncMock()
        ctx.storage[f"turn:{user}:{ctx.session}"] = {"lines": ["old"], "card": {"card_kind": "custom"}}
        await common.chat_send(ctx, user, common.card_message("Leads", "carousel", {"items": []}))
        await common.send_in_session(ctx, user, common.text_message("Ready"), ctx.session)
        await common.chat_send(ctx, user, common.card_message("New", "detail", {}))
        sent = [c.args[1] for c in ctx.send.await_args_list]
        self.assertEqual([text_of(m) for m in sent], ["Leads", "Ready", "New"])
        self.assertIsNone(card_of(sent[1]))
        self.assertEqual(card_of(sent[2])["card_kind"], "detail")

    def test_identical_requests_with_new_ids_still_work(self):
        ctx, msg = Ctx(), common.text_message("Audit example.com")
        self.assertTrue(common.first_delivery(ctx, "user", msg))
        self.assertFalse(common.first_delivery(ctx, "user", msg))
        self.assertTrue(common.first_delivery(ctx, "user", common.text_message("Audit example.com")))
        self.assertTrue(common.first_delivery(ctx, "other", msg))
