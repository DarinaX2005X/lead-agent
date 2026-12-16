"""
The designer's side of Frontage: one leads list with the auditor's scores filled in (not a second
ranking), no duplicate list, the profile form and kit buttons inside the
card contract, the price said once, and the pitch pack offered right after a page when free pages run low.
Run from app/agent:  python -m unittest discover -s tests
"""

import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import cards  # noqa: E402
import common  # noqa: E402
from models import RedesignUpdate  # noqa: E402
from test_cards import buttons, depth  # noqa: E402
from test_turn_log import Ctx, text_of  # noqa: E402

os.environ.setdefault("AGENT_API_TOKEN", "test-token")
# Register the real protocols without scheduling external manifest uploads.
from unittest.mock import patch
from uagents import Agent

_include = Agent.include
with patch.object(Agent, "include", lambda self, protocol, **kw: _include(self, protocol, publish_manifest=False)):
    import frontage  # noqa: E402

LIST = "**3 plumbers in Phoenix that could use websites**\nI checked 72 businesses.\n\n**1. Ocean Plumbing**: 5.0★ (135) · oceanplumbingaz.com\n**Why:** broken link\n\n**2. Small Plumber**: 5.0★ (46) · small.example\n**Why:** not secure"


class DesignerFlow(unittest.TestCase):
    def test_scores_fill_in_the_one_list(self):
        out = frontage.with_scores(LIST, {"1": "12/100", "2": "not checked"})
        self.assertIn("**1. Ocean Plumbing**: 5.0★ (135) · oceanplumbingaz.com · site score 12/100", out)
        self.assertIn("· small.example · site score not checked", out)
        self.assertEqual(out.count("site score"), 2)
        self.assertTrue(out.startswith("**3 plumbers in Phoenix"))  # the order and header stay the list's own

    def test_one_carousel_even_after_timeout_or_late_result(self):
        import asyncio
        from unittest.mock import AsyncMock
        from test_turn_log import card_of
        for results in ({}, {"a": {"lead": 1, "score": 80}}):
            ctx = Ctx()
            ctx.send = AsyncMock()
            batch = dict(user="user", session=ctx.session, results=results, text=LIST,
                         card={"items": [{"id": "lead-1"}]})
            loop = asyncio.new_event_loop()
            try:
                loop.run_until_complete(frontage.send_batch(ctx, "b", batch))
                loop.run_until_complete(frontage.send_batch(ctx, "b", ctx.storage["batch:b"]))
            finally:
                loop.close()
            ctx.send.assert_awaited_once()
            message = ctx.send.await_args.args[1]
            self.assertEqual(text_of(message).count("Ocean Plumbing"), 1)
            self.assertEqual("80/100" in text_of(message), bool(results))
            self.assertEqual(card_of(message)["card_kind"], "carousel")

    def test_profile_form_and_kit_buttons_fit_the_card_contract(self):
        form = cards.profile_form("https://x.example/p/abcdefghijkl?you=1", "Dana")
        self.assertLessEqual(depth(form["root"]), 8)
        names = {c.get("name") for c in form["root"]["children"] if c.get("type") == "input"}
        self.assertEqual(names, {"name", "portfolio", "price", "timeline", "payment", "logo"})
        for b in buttons(form["root"]):
            self.assertTrue("selection" in b["action"] or "redirect" in b["action"])
        u = RedesignUpdate(job_id="s1", ok=True, stage="ready", slug="abcdefghijkl", link="https://x.example/p/abcdefghijkl?you=1", name="Acme")
        card = cards.pitch_card(u, done=True, pack_offer="You have 1 free proof page left.")
        actions = [b["action"].get("selection", {}).get("action") for b in buttons(card["root"])]
        self.assertIn("sent", actions)
        self.assertIn("kit", actions)
        self.assertIn("buy_pack", actions)
        self.assertLess(len(json.dumps(card)), 60000)

    def test_prose_tap_with_a_slug(self):
        sel = frontage.prose_selection('The user selected {"action": "sent", "slug": "abcdefghijkl"}')
        self.assertEqual(sel, {"action": "sent", "slug": "abcdefghijkl", "all": False})

    def test_price_said_once_and_pack_offered_when_free_pages_run_low(self):
        ctx = Ctx()
        user = "agent1qdesigner"
        first = frontage.with_price(ctx, user, "Which city?")
        self.assertIn("$19 in FET", first)
        self.assertIn("never expire", first)
        self.assertEqual(frontage.with_price(ctx, user, "Which city?"), "Which city?")
        frontage.save_account(ctx, user, {"free_used": 1})
        self.assertIsNone(frontage.pack_moment(ctx, user))  # 2 free pages left: not yet
        frontage.save_account(ctx, user, {"free_used": 2})
        self.assertIn("1 free proof page left", frontage.pack_moment(ctx, user))
        frontage.save_account(ctx, user, {"free_used": 3, "credits": 4})
        self.assertIsNone(frontage.pack_moment(ctx, user))  # paid pages left


if __name__ == "__main__":
    unittest.main()
