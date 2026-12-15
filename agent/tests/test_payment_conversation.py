"""
The whole pitch-pack payment conversation on mainnet settings, run against a mocked chain built from a
recorded mainnet transfer (tests/fixtures/mainnet_nomemo.json, re-addressed to our wallet with the quoted
amount) and an in-memory copy of the shared payment registry (the same rules as /api/agent/payment:
unique amounts across agents, one claim per transaction). Covers: the pack offer with the live price,
a price-feed outage, two quotes at once, someone else's transfer, a duplicate and a late CommitPayment,
an expired quote, and one transaction claimed at two agents. Nothing touches a network.
Run from app/agent:  python -m unittest discover -s tests
"""

import asyncio
import json
import logging
import os
import secrets as rnd
import sys
import time
import unittest
import uuid
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

RECEIVE = "fetch1kwl0hw7phkerpwj3zdnku36y7rknu66e6g7gs6"  # the recipient of the recorded transfer
os.environ.update(
    FET_NETWORK="mainnet",
    FET_RECEIVE_ADDRESS=RECEIVE,
    AGENT_API_TOKEN="test-token",
    STUDIO_ADDRESS="agent1qstudio0000000000000000000000000000000000000000000000000",
    SCOUT_ADDRESS="agent1qscout",
    AUDITOR_ADDRESS="agent1qauditor",
    STRIPE_ENABLED="false",
)

import payments  # noqa: E402
import frontage  # noqa: E402
import auditor  # noqa: E402
from uagents_core.contrib.protocols.chat import ChatMessage, TextContent  # noqa: E402
from uagents_core.contrib.protocols.payment import CancelPayment, CommitPayment, CompletePayment, RequestPayment  # noqa: E402
from models import AuditRequest  # noqa: E402

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "mainnet_nomemo.json")
U = "agent1quser" + "u" * 52
V = "agent1quser" + "v" * 52


# ---------- fakes ----------

class Storage:
    def __init__(self):
        self.d = {}

    def get(self, k):
        return self.d.get(k)

    def set(self, k, v):
        self.d[k] = json.loads(json.dumps(v))  # storage keeps JSON, like the hosted one

    def remove(self, k):
        self.d.pop(k, None)


class Agent:
    def __init__(self, address):
        self.address = address


class Ctx:
    def __init__(self, address, storage):
        self.agent = Agent(address)
        self.storage = storage
        self.sent = []
        self._session = uuid.uuid4()
        self.logger = logging.getLogger("test")

    @property
    def session(self):
        return self._session

    async def send(self, dest, msg):
        self.sent.append((dest, msg))


class Registry:
    """In-memory twin of /api/agent/payment: unique amounts across agents, one claim per transaction."""

    def __init__(self):
        self.quotes, self.amounts, self.claims = {}, set(), {}

    def issue(self, agent, q, requester, ttl=payments.QUOTE_TTL_S):
        base = payments.to_atto(q["fet"]) // 10**14 * 10**14
        while True:
            amount = base + (rnd.randbelow(9999) + 1) * 10**12
            if (q["net"], amount) not in self.amounts:
                break
        self.amounts.add((q["net"], amount))
        ref = f"{payments.AGENT_PREFIX[agent]}-{rnd.token_hex(12)}"
        now = time.time()
        self.quotes[ref] = {"agent": agent, "requester": requester}
        whole, frac = divmod(amount, payments.ATTO)
        return {**q, "fet": f"{whole}.{frac:018d}".rstrip("0").rstrip("."), "atto": str(amount), "reference": ref, "at": now, "exp": now + ttl}

    def claim(self, agent, reference, tx_hash):
        h = tx_hash.strip().upper()
        if h in self.claims:
            return False
        self.claims[h] = (agent, reference)
        return True


class Chain:
    """Transactions built from the recorded mainnet transfer, keyed by hash."""

    def __init__(self):
        self.txs = {}

    def transfer(self, to, atto, memo="", when=None, frm="fetch1aayp9dv6yv789pq2yv3vj3cfdsh830uc9qkcxy"):
        with open(FIXTURE, encoding="utf8") as f:
            raw = json.load(f)
        m = raw["tx"]["body"]["messages"][0]
        m["to_address"], m["from_address"] = to, frm
        m["amount"] = [{"denom": "afet", "amount": str(atto)}]
        raw["tx"]["body"]["memo"] = memo
        raw["tx_response"]["timestamp"] = datetime.fromtimestamp(when or time.time(), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        h = rnd.token_hex(32).upper()
        self.txs[h] = payments.parse_lcd_tx(raw)
        return h

    def fetch(self, tx_hash, net):
        return self.txs.get(tx_hash.upper()) if net == "mainnet" else None


# ---------- the conversation ----------

def chat(text):
    return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid.uuid4(), content=[TextContent(type="text", text=text)])


def of(ctx, cls):
    return [m for _d, m in ctx.sent if isinstance(m, cls)]


def texts(ctx):
    return " ".join(c.text for _d, m in ctx.sent if isinstance(m, ChatMessage) for c in m.content if isinstance(c, TextContent))


def commit(req, tx_hash):
    return CommitPayment(funds=req.accepted_funds[0], recipient=req.recipient, transaction_id=tx_hash, reference=req.reference, description=req.description, metadata={})


class PackConversation(unittest.TestCase):
    def setUp(self):
        self.reg, self.chain = Registry(), Chain()
        self.rate = 0.08
        self.patches = [
            (payments, "issue", self.reg.issue),
            (payments, "claim", self.reg.claim),
            (payments, "fetch_tx", self.chain.fetch),
            (payments, "_fetch_rate", lambda: self.rate),
            (frontage, "brain_async", self.fake_brain),
        ]
        self.saved = [(o, n, getattr(o, n)) for o, n, _ in self.patches]
        for o, n, v in self.patches:
            setattr(o, n, v)
        self.store = Storage()
        for user in (U, V):  # both designers have used their free proof pages
            self.store.set(f"u:{user}", {"free_used": 3})

    def tearDown(self):
        for o, n, v in self.saved:
            setattr(o, n, v)

    async def fake_brain(self, path, body, timeout=16.0, retries=1):
        if path == "/api/agent/checkout":
            return {"ok": False, "error": "stripe_not_configured"}
        raise AssertionError(f"unexpected brain call {path}")

    def ctx(self):
        return Ctx("agent1qfrontage", self.store)

    def run_(self, coro):
        loop = asyncio.new_event_loop()
        try:
            return loop.run_until_complete(coro)
        finally:
            loop.close()

    def buy(self, user):
        c = self.ctx()
        self.run_(frontage.on_chat(c, user, chat(json.dumps({"action": "redesign", "url": "https://example.com"}))))
        c2 = self.ctx()
        self.run_(frontage.on_chat(c2, user, chat(json.dumps({"action": "buy_pack"}))))
        reqs = of(c2, RequestPayment)
        return c, c2, (reqs[0] if reqs else None)

    def pay(self, user, req, tx_hash):
        c = self.ctx()
        self.run_(frontage.on_pack_commit(c, user, commit(req, tx_hash)))
        return c

    def test_offer_shows_dollars_and_live_fet(self):
        offer, _c2, req = self.buy(U)
        self.assertIn("$19 at $0.0800 per FET", json.dumps([m.dict() for _d, m in offer.sent if isinstance(m, ChatMessage)], default=str))
        self.assertEqual(req.recipient, RECEIVE)
        self.assertEqual(req.accepted_funds[0].payment_method, "fet_direct")
        self.assertEqual(req.metadata["fet_network"], "mainnet")
        self.assertTrue(payments.owns("frontage", req.reference))
        self.assertGreater(payments.to_atto(req.accepted_funds[0].amount), payments.to_atto("237.5"))  # 19 / 0.08 plus its tag

    def test_price_feed_down_means_no_charge(self):
        self.rate = None
        _offer, c2, req = self.buy(U)
        self.assertIsNone(req)
        self.assertIn("not available", texts(c2))

    def test_pay_once_then_duplicate_and_someone_else(self):
        _o, _c, req_u = self.buy(U)
        _o, _c, req_v = self.buy(V)  # two quotes at once
        self.assertNotEqual(req_u.accepted_funds[0].amount, req_v.accepted_funds[0].amount)
        tx_u = self.chain.transfer(RECEIVE, payments.to_atto(req_u.accepted_funds[0].amount))  # U pays, no memo
        # V tries U's transfer, on U's reference and on its own
        self.assertTrue(of(self.pay(V, req_u, tx_u), CancelPayment))
        self.assertTrue(of(self.pay(V, req_v, tx_u), CancelPayment))
        # U's own commit goes through and the waiting proof page starts
        c = self.pay(U, req_u, tx_u)
        self.assertTrue(of(c, CompletePayment))
        self.assertEqual(self.store.get(f"u:{U}")["credits"], 9)  # 10 bought, 1 used by the waiting page
        self.assertTrue([m for d, m in c.sent if d == os.environ["STUDIO_ADDRESS"]])
        # the same commit again does nothing
        self.assertTrue(of(self.pay(U, req_u, tx_u), CancelPayment))
        self.assertEqual(self.store.get(f"u:{U}")["credits"], 9)

    def test_late_and_expired(self):
        _o, _c, req = self.buy(U)
        amount = payments.to_atto(req.accepted_funds[0].amount)
        old = self.chain.transfer(RECEIVE, amount, memo=req.reference, when=time.time() - 3600)
        self.assertTrue(of(self.pay(U, req, old), CancelPayment))
        late = self.chain.transfer(RECEIVE, amount, memo=req.reference, when=time.time() + payments.QUOTE_TTL_S + 600)
        self.assertTrue(of(self.pay(U, req, late), CancelPayment))
        ok = self.chain.transfer(RECEIVE, amount, memo=req.reference)
        self.assertTrue(of(self.pay(U, req, ok), CompletePayment))

    def test_one_transfer_two_agents(self):
        _o, _c, req = self.buy(U)
        tx = self.chain.transfer(RECEIVE, payments.to_atto(req.accepted_funds[0].amount), memo=req.reference)
        self.assertTrue(of(self.pay(U, req, tx), CompletePayment))
        # the auditor's quote for the same sender, paid with the same transaction
        astore = Storage()
        ac = Ctx("agent1qauditor", astore)
        day = time.strftime("%Y-%m-%d", time.gmtime())
        astore.set(f"free:{U}", {"day": day, "n": 3})
        saved = auditor.audit

        async def no_audit(url, job_id):
            raise AssertionError("must not run")

        auditor.audit = no_audit
        try:
            self.run_(auditor.on_request(ac, U, AuditRequest(job_id="j1", url="https://example.com")))
            areq = of(ac, RequestPayment)[0]
            ac2 = Ctx("agent1qauditor", astore)
            self.run_(auditor.on_commit(ac2, U, commit(areq, tx)))
            self.assertTrue(of(ac2, CancelPayment))
        finally:
            auditor.audit = saved


if __name__ == "__main__":
    unittest.main()
