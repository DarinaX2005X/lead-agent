"""
FET payments with the Agent Payment Protocol (uagents_core.contrib.protocols.payment).

Follows the official FET example (innovation-lab-examples/fet-example): the seller sends RequestPayment
with Funds(currency="FET", payment_method="fet_direct"), the buyer transfers on the Fetch ledger and
answers CommitPayment with the transaction hash, the seller checks the transfer on-chain and only then
sends CompletePayment. There is no "trust the commit" fallback: an unverifiable payment is cancelled.

Two kinds of payment, on purpose on different networks:
  - Customers (designers buying a pitch pack, outside agents hiring the auditor or the studio) pay on
    the customer network. That is Fetch.ai mainnet only when FET_NETWORK=mainnet AND FET_RECEIVE_ADDRESS
    holds a public fetch1... address: the money then goes straight to that wallet, and prices set in USD
    are converted to FET at request time. Otherwise everything runs on the Dorado testnet with fixed test
    prices, paid to the agent's own wallet. The agents never hold a key to the receiving wallet; they only
    read the ledger.
  - Settlements between our own agents (Frontage and the studio) always use the testnet. Never real money.

Each payment is bound to the one request it pays for, so a transaction cannot unlock anything else:
  - the transfer's memo must equal the request's reference (a fresh id per request);
  - the transfer must be in a block at or after the time the request was made;
  - it must send at least the quoted amount, in the network's denomination, to the stated recipient;
  - a transaction hash is accepted once (claim_tx records it in the agent's storage).
The buyer_fet_wallet in CommitPayment.metadata is only cross-checked, never taken as proof of who paid.
"""

import calendar
import json
import math
import re
import time
from typing import Optional

import requests
from cosmpy.aerial.client import LedgerClient, NetworkConfig
from uagents_core.contrib.protocols.payment import CommitPayment, Funds, RequestPayment

from common import secret

ATTO = 10**18
ADDRESS_RE = re.compile(r"^fetch1[02-9ac-hj-np-z]{38}$")
RATE_TTL_S = 600  # a USD price is converted with a rate at most 10 minutes old


# ---------- networks ----------

def receive_address() -> Optional[str]:
    a = secret("FET_RECEIVE_ADDRESS")
    return a if ADDRESS_RE.match(a) else None


def customer_network() -> str:
    """mainnet only when it is switched on and there is a wallet to receive the money."""
    return "mainnet" if secret("FET_NETWORK", "testnet").lower() == "mainnet" and receive_address() else "testnet"


def network() -> str:  # the customer network, for older callers
    return customer_network()


def denom(net: Optional[str] = None) -> str:
    return "afet" if (net or customer_network()) == "mainnet" else "atestfet"


def network_meta(net: Optional[str] = None) -> str:
    return "mainnet" if (net or customer_network()) == "mainnet" else "stable-testnet"


def network_label(net: Optional[str] = None) -> str:
    return "FET" if (net or customer_network()) == "mainnet" else "test FET (Dorado testnet)"


def ledger(net: Optional[str] = None) -> LedgerClient:
    return LedgerClient(NetworkConfig.fetchai_mainnet() if (net or customer_network()) == "mainnet" else NetworkConfig.fetchai_stable_testnet())


def to_atto(amount_fet: str) -> int:
    whole, _, frac = str(amount_fet).strip().partition(".")
    return int(whole or "0") * ATTO + int((frac + "0" * 18)[:18] or "0")


# ---------- prices ----------

def _fetch_rate() -> Optional[float]:
    """USD per FET from public price feeds, first that answers sensibly."""
    sources = [
        ("https://api.coingecko.com/api/v3/simple/price?ids=fetch-ai&vs_currencies=usd", lambda j: j["fetch-ai"]["usd"]),
        ("https://api.binance.com/api/v3/ticker/price?symbol=FETUSDT", lambda j: j["price"]),
        ("https://api.kraken.com/0/public/Ticker?pair=FETUSD", lambda j: next(iter(j["result"].values()))["c"][0]),
    ]
    for url, pick in sources:
        try:
            v = float(pick(requests.get(url, timeout=4).json()))
            if 0.0001 < v < 1000:
                return v
        except Exception:
            continue
    return None


def fet_usd_rate(storage) -> Optional[float]:
    cached = storage.get("fet_usd_rate") if storage is not None else None
    if cached and time.time() - float(cached.get("at", 0)) < RATE_TTL_S:
        return float(cached["usd"])
    rate = _fetch_rate()
    if rate and storage is not None:
        storage.set("fet_usd_rate", {"usd": rate, "at": time.time()})
    return rate


def quote(storage, usd: str, test_fet: str) -> Optional[dict]:
    """What to ask for now. Mainnet: the USD price in FET at the current rate (rounded up to 4 decimals),
    or None when no rate is available, so nothing is charged at a guessed price. Testnet: a fixed test price."""
    net = customer_network()
    if net == "testnet":
        return {"net": "testnet", "fet": str(test_fet), "usd": str(usd), "rate": None}
    rate = fet_usd_rate(storage)
    if not rate:
        return None
    fet = math.ceil(float(usd) / rate * 10_000) / 10_000
    return {"net": "mainnet", "fet": f"{fet:.4f}".rstrip("0").rstrip("."), "usd": str(usd), "rate": rate}


def quote_label(q: dict) -> str:
    if q["net"] == "mainnet":
        return f"{q['fet']} FET (${q['usd']} at ${q['rate']:.4f} per FET)"
    return f"{q['fet']} test FET (Dorado testnet)"


def recipient_for(q: dict, agent_wallet: str) -> str:
    """Mainnet money goes to the owner's wallet; test FET to the agent's own wallet."""
    return receive_address() if q["net"] == "mainnet" else agent_wallet


# ---------- asking ----------

def fet_funds(amount_fet: str) -> Funds:
    return Funds(currency="FET", amount=str(amount_fet), payment_method="fet_direct")


def fet_request(recipient: str, q: dict, reference: str, description: str, service: str, extra: Optional[dict] = None) -> RequestPayment:
    """What the seller asks for; the transfer's memo must be the reference."""
    metadata = {
        "service": service,
        "fet_network": network_meta(q["net"]),
        "provider_agent_wallet": recipient,
        "memo": reference,
        "content": f"{description}. Put {reference} in the transfer memo.",
    }
    if q.get("rate"):
        metadata.update(price_usd=str(q["usd"]), fet_usd_rate=f"{q['rate']:.6f}")
    metadata.update(extra or {})
    return RequestPayment(
        accepted_funds=[fet_funds(q["fet"])],
        recipient=recipient,
        deadline_seconds=900,
        reference=reference,
        description=description,
        metadata=metadata,
    )


# ---------- checking a transfer on the ledger ----------

def fetch_tx(tx_hash: str, net: str) -> Optional[dict]:
    """{code, time (epoch s), memo, sends: [(from, to, {denom: amount})]} or None if not found.
    Reads the transaction body itself, so the memo and every MsgSend are seen exactly."""
    from cosmpy.protos.cosmos.bank.v1beta1.tx_pb2 import MsgSend
    from cosmpy.protos.cosmos.tx.v1beta1.service_pb2 import GetTxRequest

    client = ledger(net)
    for _ in range(6):  # a fresh transfer can take a few seconds to be indexed
        try:
            r = client.txs.GetTx(GetTxRequest(hash=tx_hash))
            break
        except Exception:
            time.sleep(1.5)
    else:
        return None
    sends = []
    for m in r.tx.body.messages:
        if m.type_url.endswith("MsgSend"):
            s = MsgSend()
            m.Unpack(s)
            coins = {}
            for c in s.amount:
                coins[c.denom] = coins.get(c.denom, 0) + int(c.amount)
            sends.append((s.from_address, s.to_address, coins))
    try:  # "2026-12-15T01:32:07Z", sometimes with fractions of a second; always UTC
        when = float(calendar.timegm(time.strptime(r.tx_response.timestamp.split(".")[0].rstrip("Z"), "%Y-%m-%dT%H:%M:%S")))
    except ValueError:
        when = 0.0
    return {"code": int(r.tx_response.code), "time": when, "memo": r.tx.body.memo, "sends": sends}


def check_transfer(tx: Optional[dict], expected_fet: str, recipient: str, reference: str, not_before: float, buyer_wallet: Optional[str] = None, net: str = "testnet") -> tuple:
    """(ok, why) for one transfer read by fetch_tx. Pure: the tests drive it with made-up transfers."""
    if tx is None:
        return False, "transaction not found on the ledger"
    if tx["code"] != 0:
        return False, "transaction failed on the ledger"
    if not reference or tx.get("memo") != reference:
        return False, "the transfer memo does not match this payment request"
    if tx.get("time", 0) + 5 < not_before:  # a few seconds of clock skew between ledger and agent
        return False, "the transfer is older than this payment request"
    d = denom(net)
    paid = sum(coins.get(d, 0) for (_frm, to, coins) in tx["sends"] if to == recipient)
    senders = {frm for (frm, to, _c) in tx["sends"] if to == recipient}
    if paid < to_atto(expected_fet):
        return False, "the transfer to the receiving wallet is lower than the price" if paid else "the transfer did not go to the receiving wallet"
    if buyer_wallet and buyer_wallet not in senders:
        return False, "the transfer came from a different wallet than the one named in the commit"
    return True, "verified"


def verify_fet(tx_hash: str, expected_fet: str, recipient: str, reference: str, not_before: float, buyer_wallet: Optional[str] = None, net: str = "testnet") -> tuple:
    if not tx_hash or not isinstance(tx_hash, str) or len(tx_hash) > 100:
        return False, "missing transaction hash"
    return check_transfer(fetch_tx(tx_hash.strip().upper(), net), expected_fet, recipient, reference, not_before, buyer_wallet, net)


def claim_tx(storage, tx_hash: str, reference: str) -> bool:
    """Record a verified transaction as spent. False if it already paid for something."""
    key = f"tx:{tx_hash.strip().upper()}"
    if storage.get(key):
        return False
    storage.set(key, reference)
    return True


def tx_spent(storage, tx_hash: str) -> bool:
    return bool(storage.get(f"tx:{str(tx_hash).strip().upper()}"))


def pending_record(q: dict, recipient: str, extra: dict) -> dict:
    """What a seller keeps for an open request: the quote it must be paid at, where to, and since when."""
    rec = {"fet": q["fet"], "net": q["net"], "to": recipient, "at": time.time()}
    rec.update(extra)
    return rec


def verify_for(rec: dict, tx_hash: str, reference: str, buyer_wallet: Optional[str]) -> tuple:
    return verify_fet(tx_hash, rec["fet"], rec["to"], reference, float(rec.get("at") or 0), buyer_wallet, rec.get("net", "testnet"))


# ---------- paying (testnet only: settlements between our own agents and the test client) ----------

def balance_fet(wallet_address: str, net: str = "testnet") -> float:
    try:
        return ledger(net).query_bank_balance(wallet_address, denom=denom(net)) / ATTO
    except Exception:
        return -1.0


def pay_fet(wallet, recipient: str, amount_fet: str, memo: str) -> str:
    """Transfer test FET from an agent's own wallet with the reference as memo; returns the hash once in a block."""
    tx = ledger("testnet").send_tokens(recipient, to_atto(amount_fet), denom("testnet"), wallet, memo=memo)
    tx.wait_to_complete(timeout=30)
    return tx.tx_hash


def commit_for(req: RequestPayment, tx_hash: str, my_wallet: str) -> CommitPayment:
    funds = next((f for f in req.accepted_funds if f.payment_method == "fet_direct"), req.accepted_funds[0])
    return CommitPayment(
        funds=funds,
        recipient=req.recipient,
        transaction_id=tx_hash,
        reference=req.reference,
        description=req.description,
        metadata={"buyer_fet_wallet": my_wallet, "fet_network": "stable-testnet"},
    )


def top_up_from_faucet(wallet_address: str, below_fet: float = 3.0) -> bool:
    """Ask the public Dorado faucet for test FET when an agent's testnet wallet runs low."""
    have = balance_fet(wallet_address, "testnet")
    if have < 0 or have >= below_fet:  # unknown balance: do not hammer the faucet
        return False
    try:
        from cosmpy.aerial.faucet import FaucetApi

        FaucetApi(NetworkConfig.fetchai_stable_testnet()).get_wealth(wallet_address)
        return True
    except Exception:
        return False


def describe() -> str:
    """For logs: where customer payments go now."""
    q = customer_network()
    return json.dumps({"customer_network": q, "receives": receive_address() if q == "mainnet" else "agent wallet (testnet)"})
