"""
ASI:One replaces an agent's earlier bubble with each later message of the same turn, so every message
of a turn carries the earlier steps as a compact log and keeps the latest card.
Run from app/agent:  python -m unittest discover -s tests
"""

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


class TurnLog(unittest.TestCase):
    def test_messages_grow_like_a_log(self):
        ctx, user, s = Ctx(), "agent1quser", Ctx().session
        common.new_turn(ctx, user)
        hand = "Handing this to **[Frontage Scout](https://agentverse.ai/x)** ([@frontage-scout](https://asi1.ai/ai/frontage-scout)). It is searching Mesa for roofers. That takes up to a minute."
        m1 = common.in_turn(ctx, user, common.text_message(hand), s)
        self.assertEqual(text_of(m1), hand)  # the first message of a turn is itself
        m2 = common.in_turn(ctx, user, common.card_message("**5 roofers in Mesa that could use websites**\n\n**1. Acme**", "carousel", {"title": "Roofers", "items": [{"id": "lead-1"}]}), s)
        self.assertTrue(text_of(m2).startswith("- Handing this to **[Frontage Scout](https://agentverse.ai/x)**"))
        self.assertIn("**1. Acme**", text_of(m2))
        m3 = common.in_turn(ctx, user, common.text_message("The auditor is checking the sites."), s)
        t3 = text_of(m3)
        self.assertIn("- **5 roofers in Mesa that could use websites**", t3)
        self.assertTrue(t3.endswith("The auditor is checking the sites."))
        self.assertEqual(json.loads(card_of(m3)["card_payload"])["title"], "Roofers")  # the latest card stays
        self.assertEqual(common.turn_card(ctx, user, s)["payload"]["items"][0]["id"], "lead-1")
        common.new_turn(ctx, user)  # the person writes again: a fresh bubble
        self.assertEqual(text_of(common.in_turn(ctx, user, common.text_message("Hi"), s)), "Hi")

    def test_step_line_keeps_links_whole(self):
        long = "Handing this to **[Frontage Studio](https://agentverse.ai/agents/details/agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc/profile)** ([@frontage-studio](https://asi1.ai/ai/frontage-studio)) " + "and more words " * 30
        line = common.step_line(long)
        self.assertIn("[@frontage-studio](https://asi1.ai/ai/frontage-studio)", line)
        self.assertEqual(line.count("("), line.count(")"))
        self.assertEqual(common.step_line("First line\nsecond line\n\nNext paragraph"), "First line second line")


if __name__ == "__main__":
    unittest.main()
