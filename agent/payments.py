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

Each payment is bound to the one open quote it pays for (see issue() and check_transfer()):
  - the quote's amount is unique among this agent's open quotes (a random tag drawn by the agent);
  - a transfer with the quote's reference as memo must pay at least that amount; one without a memo must
    pay exactly that amount;
  - it must reach the stated recipient in the network's denomination, after the quote was issued and
    before it expired;
  - a transaction hash is accepted once across all agents (claim() in the shared registry).
The buyer_fet_wallet in CommitPayment.metadata is not needed and not trusted.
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

from common import clean_ca_env, secret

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
            clean_ca_env()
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


# ---------- open quotes: the amount is the binding ----------
#
# The official FET example and the ASI:One wallet carry the request's reference in the protocol messages,
# not in the on-chain memo, so a transfer cannot be assumed to carry a memo. On mainnet all agents receive
# to the same wallet, so quotes and claims live in one registry shared by all agents (the web API's
# database, /api/agent/payment): each open request gets a reference drawn there (agent prefix + random id)
# and an amount no quote of any agent ever had (the price plus a random tag of 1 to 9,999 millionths of a
# FET), and a transaction hash is claimed once across all agents.

QUOTE_TTL_S = 1800
AGENT_PREFIX = {"frontage": "fr", "auditor": "au", "studio": "st"}


def issue(agent: str, q: dict, requester: str, ttl: float = QUOTE_TTL_S) -> Optional[dict]:
    """Reserve this request's reference and unique amount. {"error": "busy" | "rate_limited"} when the
    registry declines, None when it cannot be reached."""
    from common import BrainError, brain

    try:
        r = brain("/api/agent/payment", {"op": "issue", "agent": agent, "requester": requester[:120], "net": q["net"], "baseFet": q["fet"], "ttlS": int(ttl)}, timeout=8, retries=1)
    except BrainError:
        return None
    if r.get("error"):
        return {"error": str(r["error"])}
    if not r.get("reference"):
        return None
    return {**q, "fet": r["fet"], "base": r.get("baseFet") or q["fet"], "atto": r["amountAtto"], "reference": r["reference"], "at": float(r["createdAt"]), "exp": float(r["expiresAt"])}


def quote_problem(q: Optional[dict]) -> Optional[str]:
    """Why no payment request can be made right now, in words for the buyer; None if q is usable."""
    if q and not q.get("error"):
        return None
    if q and q["error"] == "rate_limited":
        return "You've asked for many payment quotes today. Please use the one you already have, or try again tomorrow."
    if q and q["error"] == "busy":
        return "Too many payment requests are open right now. Please try again in a few minutes."
    return "The FET price or my payment registry is not available right now, so I can't quote a payment. Please try again in a few minutes."


def claim(agent: str, reference: str, tx_hash: str) -> bool:
    """Record a verified transaction as spent, once across all agents. False if it was already used
    (or the registry cannot confirm it, in which case nothing is granted)."""
    from common import BrainError, brain

    try:
        return bool(brain("/api/agent/payment", {"op": "claim", "agent": agent, "reference": reference, "txHash": tx_hash.strip()}, timeout=8, retries=1).get("ok"))
    except BrainError:
        return False


def record_review(agent: str, reference: str, tx_hash: str, net: str, paid_atto: int, candidates: list) -> bool:
    """Write a transfer down for a manual check. Claims nothing: the payment stays free for its owner."""
    from common import BrainError, brain

    try:
        return bool(brain("/api/agent/payment", {"op": "review", "agent": agent, "reference": reference, "txHash": tx_hash.strip(), "net": net, "paidAtto": str(paid_atto), "candidates": candidates}, timeout=8, retries=1).get("ok"))
    except BrainError:
        return False


def owns(agent: str, reference: Optional[str]) -> bool:
    """A reference this agent issued (another agent's reference never pays for this agent's work)."""
    return bool(reference) and re.fullmatch(rf"{AGENT_PREFIX[agent]}-[0-9a-f]{{24}}", reference or "") is not None


def fet_request(recipient: str, q: dict, reference: str, description: str, service: str, extra: Optional[dict] = None) -> RequestPayment:
    """What the seller asks for (q from issue(), with this request's unique amount)."""
    metadata = {
        "service": service,
        "fet_network": network_meta(q["net"]),
        "provider_agent_wallet": recipient,
        "memo": reference,
        "content": f"{description}. Pay exactly {q['fet']} FET; {reference} as the memo is welcome.",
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
#
# Where the transaction is read: Fetch.ai's own gRPC endpoint through cosmpy first (grpc-fetchhub.fetch.ai,
# grpc-dorado.fetch.ai), then Fetch.ai's own REST/LCD endpoint, then a public LCD as the last fallback.
LCD = {
    "mainnet": ["https://rest-fetchhub.fetch.ai", "https://fetch-rest.publicnode.com"],
    "testnet": ["https://rest-dorado.fetch.ai"],
}


def _utc(ts: str) -> float:
    """"2026-12-15T01:32:07Z", sometimes with fractions of a second; always UTC."""
    try:
        return float(calendar.timegm(time.strptime(ts.split(".")[0].rstrip("Z"), "%Y-%m-%dT%H:%M:%S")))
    except (ValueError, AttributeError):
        return 0.0


def parse_lcd_tx(j: dict) -> Optional[dict]:
    """A GET /cosmos/tx/v1beta1/txs/{hash} answer as {code, time, memo, sends: [(from, to, {denom: amount})]}.
    Only bank MsgSend messages count as payments; anything else (MultiSend, IBC, contracts) is ignored."""
    r, tx = j.get("tx_response"), j.get("tx")
    if not r or not tx:
        return None
    sends = []
    for m in tx.get("body", {}).get("messages", []):
        if m.get("@type") == "/cosmos.bank.v1beta1.MsgSend":
            coins = {}
            for c in m.get("amount", []):
                coins[c["denom"]] = coins.get(c["denom"], 0) + int(c["amount"])
            sends.append((m.get("from_address"), m.get("to_address"), coins))
    return {"code": int(r.get("code", 0)), "time": _utc(r.get("timestamp", "")), "memo": tx.get("body", {}).get("memo", ""), "sends": sends}


def _grpc_tx(tx_hash: str, net: str) -> Optional[dict]:
    from cosmpy.protos.cosmos.bank.v1beta1.tx_pb2 import MsgSend
    from cosmpy.protos.cosmos.tx.v1beta1.service_pb2 import GetTxRequest

    r = ledger(net).txs.GetTx(GetTxRequest(hash=tx_hash))
    sends = []
    for m in r.tx.body.messages:
        if m.type_url == "/cosmos.bank.v1beta1.MsgSend":
            s = MsgSend()
            m.Unpack(s)
            coins = {}
            for c in s.amount:
                coins[c.denom] = coins.get(c.denom, 0) + int(c.amount)
            sends.append((s.from_address, s.to_address, coins))
    return {"code": int(r.tx_response.code), "time": _utc(r.tx_response.timestamp), "memo": r.tx.body.memo, "sends": sends}


def fetch_tx(tx_hash: str, net: str) -> Optional[dict]:
    """The transfer as parse_lcd_tx describes it, or None if no endpoint has it (a fresh transfer can take a
    few seconds to be indexed, so each source is tried a few times)."""
    for attempt in range(4):
        try:
            return _grpc_tx(tx_hash, net)
        except Exception:
            pass
        for base in LCD[net]:
            try:
                clean_ca_env()
                r = requests.get(f"{base}/cosmos/tx/v1beta1/txs/{tx_hash}", timeout=6)
                if r.status_code == 200:
                    parsed = parse_lcd_tx(r.json())
                    if parsed:
                        return parsed
            except Exception:
                continue
        time.sleep(1.5 * (attempt + 1))
    return None


def check_transfer(tx: Optional[dict], expected_fet: str, recipient: str, reference: str, not_before: float, net: str = "testnet", expires: Optional[float] = None) -> tuple:
    """(ok, why) for one transfer read by fetch_tx, against one payable quote. Pure: the tests drive it with
    recorded transfers. Credited only when all hold: a successful transaction, in a block after the quote
    was issued and before it expired, paying exactly the quoted amount (unique among held quotes, see the
    registry) to the receiving address in the network's own denomination, and, if it carries a memo, the
    memo is the quote's reference."""
    if tx is None:
        return False, "transaction not found on the ledger"
    if tx["code"] != 0:
        return False, "transaction failed on the ledger"
    memo = (tx.get("memo") or "").strip()
    if memo and memo != reference:
        return False, "the transfer memo does not match this payment request"
    if tx.get("time", 0) + 5 < not_before:  # a few seconds of clock skew between ledger and agent
        return False, "the transfer is older than this payment request"
    if expires and tx.get("time", 0) > expires + 5:
        return False, "the transfer came after this quote expired"
    d = denom(net)
    paid = sum(coins.get(d, 0) for (_frm, to, coins) in tx["sends"] if to == recipient)
    if not paid:
        return False, "the transfer did not send FET to the receiving wallet"
    if paid != to_atto(expected_fet):
        return False, EXACT_MISS
    return True, "verified"


def verify_fet(tx_hash: str, expected_fet: str, recipient: str, reference: str, not_before: float, net: str = "testnet", expires: Optional[float] = None) -> tuple:
    if not tx_hash or not isinstance(tx_hash, str) or not re.fullmatch(r"[0-9A-Fa-f]{64}", tx_hash.strip()):
        return False, "missing or malformed transaction hash"
    return check_transfer(fetch_tx(tx_hash.strip().upper(), net), expected_fet, recipient, reference, not_before, net, expires)


def pending_record(q: dict, recipient: str, extra: dict) -> dict:
    """What a seller keeps for an open request: the amount it must be paid, where to, from when, until when."""
    rec = {"fet": q["fet"], "base": q.get("base") or q["fet"], "atto": q.get("atto"), "net": q["net"], "to": recipient, "at": float(q.get("at") or time.time()), "exp": q.get("exp"), "reference": q.get("reference")}
    rec.update(extra)
    return rec


EXACT_MISS = "the amount is not exactly the quoted amount"


def paid_to(tx: Optional[dict], rec: dict) -> int:
    d = denom(rec.get("net"))
    return sum(coins.get(d, 0) for (_frm, to, coins) in (tx or {}).get("sends", []) if to == rec["to"])


def settle(agent: str, rec: dict, tx_hash: str, reference: str) -> tuple:
    """("ok" | "review" | "no", why) for one CommitPayment. Only an exact match is credited: the transfer
    checks out against this quote (check_transfer) and its hash is claimed once across all agents. Any
    other real transfer to the receiving wallet (a rounded amount, a payment after the quote expired, an
    amount that is another quote's) is written down for a manual check: claimed by nobody, crediting
    nothing, so it never blocks the exact claim of the payment's real owner. The wallet address in the
    commit is not used: the official protocol carries it only as a self-declared field at commit time."""
    if not tx_hash or not isinstance(tx_hash, str) or not re.fullmatch(r"[0-9A-Fa-f]{64}", tx_hash.strip()):
        return "no", "missing or malformed transaction hash"
    net = rec.get("net", "testnet")
    tx = fetch_tx(tx_hash.strip().upper(), net)
    ok, why = check_transfer(tx, rec["fet"], rec["to"], reference, float(rec.get("at") or 0), net, rec.get("exp"))
    if ok:
        return ("ok", why) if claim(agent, reference, tx_hash) else ("no", "this transaction was already used")
    paid = paid_to(tx, rec) if tx and tx["code"] == 0 else 0
    if paid:
        record_review(agent, reference, tx_hash, net, paid, [reference])
        return "review", f"it does not match this request exactly ({why})"
    return "no", why


def verify_for(rec: dict, tx_hash: str, reference: str) -> tuple:
    return verify_fet(tx_hash, rec["fet"], rec["to"], reference, float(rec.get("at") or 0), rec.get("net", "testnet"), rec.get("exp"))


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
