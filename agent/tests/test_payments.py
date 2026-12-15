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
    def check(self, t, buyer=None):
        return payments.check_transfer(t, "0.5", ME, REF, ASKED, buyer)

    def test_valid_payment(self):
        self.assertEqual(self.check(tx()), (True, "verified"))
        self.assertTrue(self.check(tx(amount="0.75"))[0])
        self.assertTrue(self.check(tx(), buyer=BUYER)[0])

    def test_wrong_or_missing_memo(self):
        self.assertFalse(self.check(tx(memo="studio-other"))[0])
        self.assertFalse(self.check(tx(memo=""))[0])
        self.assertIn("memo", self.check(tx(memo="x"))[1])

    def test_transfer_older_than_the_request(self):
        ok, why = self.check(tx(when=ASKED - 3600))
        self.assertFalse(ok)
        self.assertIn("older", why)

    def test_someone_elses_payment_or_wrong_wallet(self):
        self.assertFalse(self.check(tx(to=OTHER))[0])
        # the commit names a wallet that did not send the transfer
        self.assertFalse(self.check(tx(frm=OTHER), buyer=BUYER)[0])

    def test_amount_denom_and_failed_tx(self):
        self.assertFalse(self.check(tx(amount="0.4999"))[0])
        self.assertFalse(self.check(tx(denom="afet"))[0])  # mainnet coins do not pay a testnet price
        self.assertFalse(self.check(tx(code=5))[0])
        self.assertFalse(self.check(None)[0])

    def test_replay_is_refused(self):
        store = Storage()
        h = "84C1FB48A7AE8EBA509C767A28F53A4E066D9C6EC7026CCBA19720F7351966FD"
        self.assertTrue(payments.claim_tx(store, h, REF))
        self.assertTrue(payments.tx_spent(store, h.lower()))
        self.assertFalse(payments.claim_tx(store, h, "studio-second-job"))
        self.assertFalse(payments.claim_tx(store, " " + h.lower(), "studio-third-job"))

    def test_to_atto(self):
        self.assertEqual(payments.to_atto("0.5"), 5 * 10**17)
        self.assertEqual(payments.to_atto("5"), 5 * 10**18)
        self.assertEqual(payments.to_atto("0.000000000000000001"), 1)


if __name__ == "__main__":
    unittest.main()
