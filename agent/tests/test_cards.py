"""
Interactive Card payloads stay inside the ASI:One card contract: required keys, at most 8 levels for a
custom tree, http(s) images, under 64 KB, and every button carries a selection or a redirect.
Run from app/agent:  python -m unittest discover -s tests
"""

import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import cards  # noqa: E402
from models import AuditResult, Finding, Lead, LeadSearchResult, RedesignUpdate  # noqa: E402


def depth(node, level=1):
    kids = list(node.get("children") or [])
    for item in node.get("items") or []:
        kids += item.get("children") or []
    return max([level] + [depth(k, level + 1) for k in kids if isinstance(k, dict)])


def buttons(node):
    out = [node] if node.get("type") == "button" else []
    for k in node.get("children") or []:
        out += buttons(k)
    return out


def leads(n=5):
    return LeadSearchResult(
        job_id="scout-1", ok=True, kind="leads", text="x", niche="roofers", city="Mesa, AZ", total_found=52, total_qualified=10,
        leads=[Lead(n=i, place_id=f"p{i}", name=f"Roofer {i}" * 3, website="https://a.example" if i % 2 else None, host="a.example" if i % 2 else None,
                    rating=4.5, reviews=30, reason_id="stale_copyright", reason="The footer still says © 2014", image=f"https://img.example/{i}.png") for i in range(1, n + 1)],
    )


UPDATE = RedesignUpdate(job_id="s1", ok=True, stage="ready", slug="abc", link="https://x.example/p/abc?you=1", name="Acme Roofing", host="acme.example",
                        before_image="https://x.example/p/abc/shot.jpg", after_image="https://x.example/p/abc/could-be/shot.jpg", draft_image="https://x.example/d.jpg",
                        readings=["Text too small to read: most words are 9 px"])


class Cards(unittest.TestCase):
    def test_custom_trees(self):
        for name, payload in {
            "intake": cards.intake_form("website", "roofers", "Mesa, AZ"),
            "pitch started": cards.pitch_card(UPDATE.copy(update={"after_image": None}), done=False),
            "pitch ready": cards.pitch_card(UPDATE, done=True),
            "draft": cards.draft_card(UPDATE),
            "owner": cards.owner_answer_card({"name": "Acme", "contact": "joe@acme.example", "comment": "How much?", "link": "https://x.example/p/abc"}),
        }.items():
            root = payload["root"]
            self.assertLessEqual(depth(root), 8, name)
            self.assertLess(len(json.dumps(payload)), 64_000, name)
            for b in buttons(root):
                self.assertTrue(b.get("label"), name)
                self.assertTrue(b["action"].get("selection") or str(b["action"].get("redirect", "")).startswith("http"), name)

    def test_carousel(self):
        c = cards.leads_carousel(leads(), free_left=2)
        self.assertTrue(c["title"] and c["items"])
        for it in c["items"]:
            self.assertTrue(it["id"].startswith("lead-"))
            self.assertEqual(it["primary_cta"]["selection"]["action"], "pick_lead")
            self.assertTrue(it["secondary_text"])
            self.assertTrue(it.get("image", "https://").startswith("http"))

    def test_review_and_detail(self):
        r = cards.confirm_pitch("Acme", "acme.example", "Footer says © 2014", "Free (3 of 3 left)", "lead-2")
        self.assertEqual(r["approve_cta"]["selection"], {"action": "confirm_pitch", "ref": "lead-2"})
        self.assertEqual(r["reject_cta"]["selection"]["action"], "cancel")
        p = cards.buy_pack("19", {"net": "mainnet", "fet": "231.7", "usd": "19", "rate": 0.082}, 10, False)
        self.assertIn("231.7 FET", p["summary_rows"][1]["value"])
        self.assertIn("unavailable", cards.buy_pack("19", None, 10, False)["summary_rows"][1]["value"])
        self.assertEqual(p["approve_cta"]["selection"]["action"], "buy_pack")
        a = AuditResult(job_id="a", ok=True, kind="audit", text="x", url="https://acme.example/", host="acme.example", score=40, grade="D",
                        findings=[Finding(id="stale_copyright", severity=0.8, evidence="The footer still says © 2004")], load_ms=200, https=True, built_for_phones=True)
        d = cards.audit_detail(a)
        self.assertTrue(d["ctas"] and all("selection" in c for c in d["ctas"]))
        self.assertEqual(d["ctas"][0]["selection"], {"action": "redesign", "url": "https://acme.example/"})

    def test_private_handoff_links(self):
        ready = cards.pitch_card(UPDATE.copy(update={"edit_link": "https://x.example/e/abc?k=t", "download_link": "https://x.example/api/editor/abc/export?k=t"}), done=True)
        self.assertIn("Edit before you send", [b["label"] for b in buttons(ready["root"])])
        self.assertNotIn("Edit before you send", [b["label"] for b in buttons(cards.pitch_card(UPDATE, done=True)["root"])])  # no link, no button
        owner = cards.owner_answer_card({"name": "Acme", "contact": "joe@acme.example", "link": "https://x.example/p/abc", "edit": "https://x.example/e/abc?k=t", "download": "https://x.example/api/editor/abc/export?k=t"})
        labels = {b["label"]: b["action"].get("redirect") for b in buttons(owner["root"])}
        self.assertEqual(labels["Download site"], "https://x.example/api/editor/abc/export?k=t")
        self.assertIn("Edit the site", labels)

    def test_contacts_are_inert(self):
        import common
        line = common.channels_line([
            {"kind": "instagram", "value": "@a](javascript:alert(1))"},
            {"kind": "email", "value": "x@y.com\n[click](https://evil.example)"},
            {"kind": "script", "value": "<b>"},
            {"kind": "phone", "value": "+1 555 0100"},
        ])
        self.assertNotIn("](javascript", line)
        self.assertNotIn("[click](", line)
        self.assertNotIn("<b>", line)
        self.assertNotIn("\n", line)
        self.assertTrue(line.startswith("Instagram DM: "))
        self.assertEqual(common.channels_line([{"kind": "phone", "value": "+1 555 0100"}]), "Phone: \\+1 555 0100 (phone only)")
        card = cards.pitch_card(UPDATE.copy(update={"contact_channels": [{"kind": "instagram", "value": "@a](javascript:x)"}]}), done=True)
        self.assertTrue(any("Send it by: Instagram DM" in str(c.get("value")) for c in card["root"]["children"]))


if __name__ == "__main__":
    unittest.main()
