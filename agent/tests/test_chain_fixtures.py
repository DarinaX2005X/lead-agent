"""
The payment check run on real transactions recorded from Fetch.ai mainnet and the Dorado testnet
(tests/fixtures/*.json, the official LCD's GET /cosmos/tx/v1beta1/txs/{hash} answers):
  mainnet_memo        a MsgSend in afet with a memo
  mainnet_nomemo      a MsgSend in afet without a memo
  mainnet_otherdenom  a MsgSend of another token (not afet)
  mainnet_multisend   a MsgMultiSend (not a plain transfer)
  testnet_plain       a MsgSend in atestfet on Dorado
Each is checked with parameters that must pass and ones that must fail.
Run from app/agent:  python -m unittest discover -s tests
"""

import copy
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import payments  # noqa: E402

HERE = os.path.join(os.path.dirname(__file__), "fixtures")


def raw(name):
    with open(os.path.join(HERE, f"{name}.json"), encoding="utf8") as f:
        return json.load(f)


def tx(name):
    return payments.parse_lcd_tx(raw(name))


def fet(atto: int) -> str:
    whole, frac = divmod(atto, payments.ATTO)
    return f"{whole}.{frac:018d}".rstrip("0").rstrip(".")


class RecordedMainnet(unittest.TestCase):
    def check(self, t, expected, to, ref, not_before, net="mainnet", expires=None):
        return payments.check_transfer(t, expected, to, ref, not_before, net, expires)

    def test_parsed_as_recorded(self):
        t = tx("mainnet_memo")
        self.assertEqual(t["code"], 0)
        self.assertEqual(t["memo"], "100516366")
        frm, to, coins = t["sends"][0]
        self.assertEqual(coins, {"afet": 8217884322740000000000})
        self.assertGreater(t["time"], 1.7e9)
        self.assertEqual(tx("mainnet_multisend")["sends"], [])  # MultiSend is not a plain transfer

    def test_memo_transfer(self):
        t = tx("mainnet_memo")
        frm, to, coins = t["sends"][0]
        amount = fet(coins["afet"])
        before = t["time"] - 60
        self.assertEqual(self.check(t, amount, to, "100516366", before), (True, "verified"))
        self.assertFalse(self.check(t, "8000", to, "100516366", before)[0])  # only the exact amount, memo or not
        self.assertTrue(self.check(t, amount, to, "100516366", before, expires=t["time"] + 600)[0])
        fails = {
            "wrong memo": self.check(t, amount, to, "fr-" + "0" * 24, before),
            "too little": self.check(t, fet(coins["afet"] + 1), to, "100516366", before),
            "other recipient": self.check(t, amount, frm, "100516366", before),
            "before the request": self.check(t, amount, to, "100516366", t["time"] + 3600),
            "after the quote expired": self.check(t, amount, to, "100516366", before, expires=t["time"] - 60),
            "testnet denom": self.check(t, amount, to, "100516366", before, net="testnet"),
        }
        for why, result in fails.items():
            self.assertFalse(result[0], why)

    def test_no_memo_transfer_needs_the_exact_amount(self):
        t = tx("mainnet_nomemo")
        frm, to, coins = t["sends"][0]
        exact = fet(coins["afet"])
        before = t["time"] - 60
        self.assertEqual(self.check(t, exact, to, "fr-" + "1" * 24, before), (True, "verified"))
        self.assertFalse(self.check(t, fet(coins["afet"] - 1), to, "fr-" + "1" * 24, before)[0])  # pays more than this quote
        self.assertFalse(self.check(t, fet(coins["afet"] + 1), to, "fr-" + "1" * 24, before)[0])  # pays less
        self.assertFalse(self.check(t, exact, frm, "fr-" + "1" * 24, before)[0])  # to someone else
        self.assertFalse(self.check(t, exact, to, "fr-" + "1" * 24, t["time"] + 60)[0])  # older than the quote

    def test_other_token_and_multisend_never_pay(self):
        t = tx("mainnet_otherdenom")
        frm, to, coins = t["sends"][0]
        self.assertFalse(self.check(t, "0.000001", to, "", t["time"] - 60)[0])
        m = tx("mainnet_multisend")
        self.assertFalse(self.check(m, "0.000001", "fetch1anything", "Oct-Nov 2006", m["time"] - 60)[0])

    def test_testnet_transfer_only_on_testnet(self):
        t = tx("testnet_plain")
        frm, to, coins = t["sends"][0]
        amount = fet(coins["atestfet"])
        self.assertTrue(self.check(t, amount, to, "x", t["time"] - 60, net="testnet")[0])
        self.assertFalse(self.check(t, amount, to, "x", t["time"] - 60, net="mainnet")[0])

    def test_failed_and_two_message_variants(self):
        # variants of a recorded transaction: the same body marked failed, and two MsgSends in one tx
        failed = copy.deepcopy(raw("mainnet_memo"))
        failed["tx_response"]["code"] = 5
        t = payments.parse_lcd_tx(failed)
        frm, to, coins = t["sends"][0]
        self.assertFalse(self.check(t, fet(coins["afet"]), to, "100516366", t["time"] - 60)[0])
        two = copy.deepcopy(raw("mainnet_memo"))
        msg = two["tx"]["body"]["messages"][0]
        half = int(msg["amount"][0]["amount"]) // 2
        second = copy.deepcopy(msg)
        msg["amount"][0]["amount"] = str(half)
        second["amount"][0]["amount"] = str(half)
        two["tx"]["body"]["messages"].append(second)
        t2 = payments.parse_lcd_tx(two)
        self.assertEqual(len(t2["sends"]), 2)
        self.assertTrue(self.check(t2, fet(2 * half), to, "100516366", t2["time"] - 60)[0])  # both sends count toward the amount
        self.assertFalse(self.check(t2, fet(2 * half + 1), to, "100516366", t2["time"] - 60)[0])


if __name__ == "__main__":
    unittest.main()
