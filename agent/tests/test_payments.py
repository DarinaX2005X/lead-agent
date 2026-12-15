"""
Payment binding: a FET transfer unlocks exactly the one request it was made for, once.
Run from app/agent:  python -m unittest discover -s tests
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("FET_NETWORK", "testnet")

import payments  # noqa: E402

ME = "fetch1seller000000000000000000000000000000"
BUYER = "fetch1buyer0000000000000000000000000000000"
OTHER = "fetch1other0000000000000000000000000000000"
REF = "studio-abc123"
ASKED = 1_800_000_000.0


def tx(memo=REF, when=ASKED + 30, to=ME, frm=BUYER, amount="0.5", code=0, denom="atestfet"):
    return {"code": code, "time": when, "memo": memo, "sends": [(frm, to, {denom: payments.to_atto(amount)})]}


class Storage(dict):
    def set(self, k, v):
        self[k] = v


class CheckTransfer(unittest.TestCase):
    def check(self, t, expected="0.5", net="testnet", expires=None):
        return payments.check_transfer(t, expected, ME, REF, ASKED, net, expires)

    def test_valid_payment(self):
        self.assertEqual(self.check(tx()), (True, "verified"))
        self.assertFalse(self.check(tx(amount="0.75"))[0])  # only the exact amount is credited, memo or not

    def test_wrong_memo(self):
        self.assertFalse(self.check(tx(memo="studio-other"))[0])
        self.assertIn("memo", self.check(tx(memo="x"))[1])

    def test_no_memo_needs_the_exact_unique_amount(self):
        self.assertTrue(self.check(tx(memo=""))[0])
        self.assertFalse(self.check(tx(memo="", amount="0.75"))[0])
        self.assertFalse(self.check(tx(memo="", amount="0.4999"))[0])
        self.assertEqual(self.check(tx(memo="", amount="0.5000001"))[1], payments.EXACT_MISS)

    def test_transfer_older_than_the_request_or_after_expiry(self):
        ok, why = self.check(tx(when=ASKED - 3600))
        self.assertFalse(ok)
        self.assertIn("older", why)
        ok, why = self.check(tx(when=ASKED + 4000), expires=ASKED + 1800)
        self.assertFalse(ok)
        self.assertIn("expired", why)
        self.assertTrue(self.check(tx(when=ASKED + 1000), expires=ASKED + 1800)[0])

    def test_someone_elses_payment(self):
        self.assertFalse(self.check(tx(to=OTHER))[0])

    def test_amount_denom_and_failed_tx(self):
        self.assertFalse(self.check(tx(amount="0.4999"))[0])
        self.assertFalse(self.check(tx(denom="afet"))[0])  # mainnet coins do not pay a testnet price
        self.assertFalse(payments.check_transfer(tx(), "0.5", ME, REF, ASKED, "mainnet")[0])  # nor test coins a mainnet one
        self.assertTrue(payments.check_transfer(tx(denom="afet"), "0.5", ME, REF, ASKED, "mainnet")[0])
        self.assertFalse(self.check(tx(code=5))[0])
        self.assertFalse(self.check(None)[0])

    def test_reference_namespaces(self):
        self.assertTrue(payments.owns("auditor", "au-" + "a" * 24))
        self.assertFalse(payments.owns("frontage", "au-" + "a" * 24))  # another agent's reference
        self.assertFalse(payments.owns("studio", "e2e-studio-123"))  # a client's own job id
        self.assertFalse(payments.owns("studio", None))

    def test_malformed_hash(self):
        self.assertFalse(payments.verify_fet("not-a-hash", "0.5", ME, REF, ASKED)[0])

    def test_to_atto(self):
        self.assertEqual(payments.to_atto("0.5"), 5 * 10**17)
        self.assertEqual(payments.to_atto("5"), 5 * 10**18)
        self.assertEqual(payments.to_atto("0.000000000000000001"), 1)


class Quotes(unittest.TestCase):
    def setUp(self):
        self.env = {k: os.environ.get(k) for k in ("FET_NETWORK", "FET_RECEIVE_ADDRESS")}

    def tearDown(self):
        for k, v in self.env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_mainnet_needs_a_receiving_wallet(self):
        os.environ["FET_NETWORK"] = "mainnet"
        os.environ.pop("FET_RECEIVE_ADDRESS", None)
        self.assertEqual(payments.customer_network(), "testnet")
        os.environ["FET_RECEIVE_ADDRESS"] = "not-an-address"
        self.assertEqual(payments.customer_network(), "testnet")
        os.environ["FET_RECEIVE_ADDRESS"] = "fetch1rlphrpgk70uemwcnhuwds2clz6c9gmzpc5gyuz"
        self.assertEqual(payments.customer_network(), "mainnet")
        self.assertEqual(payments.recipient_for({"net": "mainnet"}, ME), "fetch1rlphrpgk70uemwcnhuwds2clz6c9gmzpc5gyuz")

    def test_usd_price_converted_at_the_cached_rate_rounded_up(self):
        os.environ["FET_NETWORK"] = "mainnet"
        os.environ["FET_RECEIVE_ADDRESS"] = "fetch1rlphrpgk70uemwcnhuwds2clz6c9gmzpc5gyuz"
        import time as _t
        store = Storage()
        store.set("fet_usd_rate", {"usd": 0.082, "at": _t.time()})
        q = payments.quote(store, "19", "5")
        self.assertEqual(q["net"], "mainnet")
        self.assertEqual(q["fet"], "231.7074")  # 19 / 0.082 = 231.70731..., rounded up
        self.assertIn("$19", payments.quote_label(q))

    def test_no_rate_no_quote(self):
        os.environ["FET_NETWORK"] = "mainnet"
        os.environ["FET_RECEIVE_ADDRESS"] = "fetch1rlphrpgk70uemwcnhuwds2clz6c9gmzpc5gyuz"
        orig = payments._fetch_rate
        payments._fetch_rate = lambda: None
        try:
            self.assertIsNone(payments.quote(Storage(), "19", "5"))
        finally:
            payments._fetch_rate = orig

    def test_testnet_uses_the_fixed_test_price(self):
        os.environ["FET_NETWORK"] = "testnet"
        q = payments.quote(Storage(), "19", "5")
        self.assertEqual((q["net"], q["fet"]), ("testnet", "5"))
        self.assertEqual(payments.recipient_for(q, ME), ME)
