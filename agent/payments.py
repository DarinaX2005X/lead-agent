"""
FET payments between agents with the Agent Payment Protocol (uagents_core.contrib.protocols.payment).

Follows the official FET example (innovation-lab-examples/fet-example): the seller sends RequestPayment
with Funds(currency="FET", payment_method="fet_direct"), the buyer transfers on the Fetch ledger and
answers CommitPayment with the transaction hash, the seller checks the transfer on-chain and only then
sends CompletePayment. There is no "trust the commit" fallback: an unverifiable payment is cancelled.

Each payment is bound to the one request it pays for, so a transaction cannot unlock anything else:
  - the transfer's memo must equal the request's reference (a fresh id per request);
  - the transfer must be in a block at or after the time the request was made;
  - it must send at least the price, in the network's denomination, to this agent's own wallet;
  - a transaction hash is accepted once (claim_tx records it in the agent's storage).
The buyer_fet_wallet in CommitPayment.metadata is only cross-checked, never taken as proof of who paid.

Network: FET_NETWORK=testnet (default, Dorado, test FET from the public faucet) or mainnet.
"""

import calendar
import time
from typing import Optional

from cosmpy.aerial.client import LedgerClient, NetworkConfig
from uagents_core.contrib.protocols.payment import CommitPayment, Funds, RequestPayment

from common import secret

ATTO = 10**18


def network() -> str:
    return "mainnet" if secret("FET_NETWORK", "testnet").lower() == "mainnet" else "testnet"


def denom() -> str:
    return "afet" if network() == "mainnet" else "atestfet"


def network_label() -> str:
    return "FET" if network() == "mainnet" else "test FET (Dorado testnet)"


def network_meta() -> str:
    return "mainnet" if network() == "mainnet" else "stable-testnet"


def ledger() -> LedgerClient:
    return LedgerClient(NetworkConfig.fetchai_mainnet() if network() == "mainnet" else NetworkConfig.fetchai_stable_testnet())


def to_atto(amount_fet: str) -> int:
    whole, _, frac = str(amount_fet).strip().partition(".")
    return int(whole or "0") * ATTO + int((frac + "0" * 18)[:18] or "0")


def fet_funds(amount_fet: str) -> Funds:
    return Funds(currency="FET", amount=str(amount_fet), payment_method="fet_direct")


def fet_request(wallet: str, amount_fet: str, reference: str, description: str, service: str, extra: Optional[dict] = None) -> RequestPayment:
    """What the seller asks for. recipient is the seller's own Fetch wallet; the memo must be the reference."""
    metadata = {
        "service": service,
        "fet_network": network_meta(),
        "provider_agent_wallet": wallet,
        "memo": reference,
        "content": f"{description}. Put {reference} in the transfer memo.",
    }
    metadata.update(extra or {})
    return RequestPayment(
        accepted_funds=[fet_funds(amount_fet)],
        recipient=wallet,
        deadline_seconds=600,
        reference=reference,
        description=description,
        metadata=metadata,
    )


# ---------- reading a transfer from the ledger ----------

def fetch_tx(tx_hash: str) -> Optional[dict]:
    """{code, time (epoch s), memo, sends: [(from, to, {denom: amount})]} or None if not found.
    Reads the transaction body itself, so the memo and every MsgSend are seen exactly."""
    from cosmpy.protos.cosmos.bank.v1beta1.tx_pb2 import MsgSend
    from cosmpy.protos.cosmos.tx.v1beta1.service_pb2 import GetTxRequest

    client = ledger()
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


def check_transfer(tx: Optional[dict], expected_fet: str, my_wallet: str, reference: str, not_before: float, buyer_wallet: Optional[str] = None) -> tuple:
    """(ok, why) for one transfer read by fetch_tx. Pure: the tests drive it with made-up transfers."""
    if tx is None:
        return False, "transaction not found on the ledger"
    if tx["code"] != 0:
        return False, "transaction failed on the ledger"
    if not reference or tx.get("memo") != reference:
        return False, "the transfer memo does not match this payment request"
    if tx.get("time", 0) + 5 < not_before:  # a few seconds of clock skew between ledger and agent
        return False, "the transfer is older than this payment request"
    paid = sum(coins.get(denom(), 0) for (_frm, to, coins) in tx["sends"] if to == my_wallet)
    senders = {frm for (frm, to, _c) in tx["sends"] if to == my_wallet}
    if paid < to_atto(expected_fet):
        return False, "the transfer to this agent's wallet is lower than the price" if paid else "the transfer did not go to this agent's wallet"
    if buyer_wallet and buyer_wallet not in senders:
        return False, "the transfer came from a different wallet than the one named in the commit"
    return True, "verified"


def verify_fet(tx_hash: str, expected_fet: str, my_wallet: str, reference: str, not_before: float, buyer_wallet: Optional[str] = None) -> tuple:
    if not tx_hash or not isinstance(tx_hash, str) or len(tx_hash) > 100:
        return False, "missing transaction hash"
    return check_transfer(fetch_tx(tx_hash.strip().upper()), expected_fet, my_wallet, reference, not_before, buyer_wallet)


def claim_tx(storage, tx_hash: str, reference: str) -> bool:
    """Record a verified transaction as spent. False if it already paid for something."""
    key = f"tx:{tx_hash.strip().upper()}"
    if storage.get(key):
        return False
    storage.set(key, reference)
    return True


def tx_spent(storage, tx_hash: str) -> bool:
    return bool(storage.get(f"tx:{str(tx_hash).strip().upper()}"))


# ---------- paying (Frontage pays the studio) ----------

def balance_fet(wallet_address: str) -> float:
    try:
        return ledger().query_bank_balance(wallet_address, denom=denom()) / ATTO
    except Exception:
        return -1.0


def pay_fet(wallet, recipient: str, amount_fet: str, memo: str) -> str:
    """Transfer from this agent's own wallet with the request's reference as memo; returns the hash once in a block."""
    tx = ledger().send_tokens(recipient, to_atto(amount_fet), denom(), wallet, memo=memo)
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
        metadata={"buyer_fet_wallet": my_wallet, "fet_network": network_meta()},
    )


def top_up_from_faucet(wallet_address: str, below_fet: float = 3.0) -> bool:
    """Testnet only: ask the public Dorado faucet for test FET when the agent's wallet runs low."""
    if network() != "testnet":
        return False
    have = balance_fet(wallet_address)
    if have < 0 or have >= below_fet:  # unknown balance: do not hammer the faucet
        return False
    try:
        from cosmpy.aerial.faucet import FaucetApi

        FaucetApi(NetworkConfig.fetchai_stable_testnet()).get_wealth(wallet_address)
        return True
    except Exception:
        return False
