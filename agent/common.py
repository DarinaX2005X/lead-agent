"""
Shared plumbing for the four Frontage agents (frontage, scout, auditor, studio).

Each agent is a uAgent hosted on Agentverse (always on). Locally the same file runs as a mailbox agent
when AGENT_SEED is set. Everything here is allowed in the Agentverse hosted runtime: requests, cosmpy,
uagents and uagents-core. State lives in ctx.storage because hosted agents keep no globals between
invocations.

Config (Agentverse agent secrets, or environment locally):
  BRAIN_BASE        https://<web host>   (the Frontage web API on Vercel)
  AGENT_API_TOKEN   shared secret with the web API (also keys the pseudonymous user id)
  MS_PROJECT_ID, MS_INGEST_KEY   Merry Shipmas user counter (silent when empty)
  MS_IGNORE_SENDERS comma-separated agent addresses that are never counted as users (our own agents, test clients)
  OWNER_SENDERS     comma-separated ASI:One addresses of the product's owner: unlimited free proof pages and audits,
                    never counted as users
  PARTNER_AGENTS    comma-separated agent addresses that are invoiced after the job instead of paying first
  FET_NETWORK       "testnet" (default, Dorado, test FET) or "mainnet" (real FET; switching is the owner's decision)
"""

import asyncio
import hmac
import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

import requests
from uagents import Context
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    EndSessionContent,
    MetadataContent,
    TextContent,
)

USERS_ENDPOINT = "https://app.merryshipmas.com/api/v1/public/users"


def secret(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def addresses(name: str) -> set:
    return {a.strip() for a in secret(name).split(",") if a.strip()}


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- chat messages ----------

def chat_text(msg: ChatMessage) -> str:
    return " ".join(c.text.strip() for c in msg.content if isinstance(c, TextContent) and c.text and c.text.strip())


_URL = re.compile(r"\b(?:https?://|www\.)[^\s<>]+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s<>]*)?", re.I)


def defang(text: Optional[str]) -> str:
    """Web addresses in third-party text made inert: "https://x.com/p" -> "hxxps://x[.]com/p", so no client
    turns them into links. For plain-text card fields."""
    if not text:
        return ""

    def one(m):
        v = m.group(0)
        if "@" in v and "/" not in v:  # an email address stays readable, just not a mailto link
            return v.replace("@", " (at) ").replace(".", "[.]")
        return re.sub(r"^http", "hxxp", v, flags=re.I).replace(".", "[.]")

    return _URL.sub(one, str(text))


def inert(text: Optional[str], links: bool = False) -> str:
    """Third-party text (an owner's comment, a business or site name) made safe for Markdown chat text:
    addresses defanged (unless links=True, for an owner's validated email or phone) and every Markdown
    character escaped, so it cannot format the message or fake a link."""
    if not text:
        return ""
    out = str(text) if links else defang(text)
    return re.sub(r"([\\`*_{}\[\]()#+\-!<>|~])", r"\\\1", out)


# Every message closes its turn, as in the official ASI:One examples (EndSessionContent). ASI:One still
# shows one agent bubble per user turn, so send_in_session makes each message carry the turn's log.
def text_message(text: str) -> ChatMessage:
    return ChatMessage(timestamp=now(), msg_id=uuid4(), content=[TextContent(type="text", text=text), EndSessionContent(type="end-session")])


def card_message(text: str, kind: str, payload: dict, terminal: bool = False, width: int = 560) -> ChatMessage:
    """One text bubble plus one ASI:One Interactive Card (MetadataContent). The text alone reads well
    when a client does not render the card, so every card has a plain-text fallback by construction."""
    meta = {
        "card_protocol_version": "1",
        "requires_card_interaction": "true",
        "card_kind": kind,
        "card_payload": json.dumps(payload, separators=(",", ":")),
        "preferred_drawer_width_px": str(width),
    }
    if terminal:  # informational only: the planner expects no input back
        meta["is_terminal"] = "true"
    if len(meta["card_payload"]) > 60000:  # ASI:One rejects payloads over 64 KB; the text still arrives
        return text_message(text)
    return ChatMessage(timestamp=now(), msg_id=uuid4(), content=[TextContent(type="text", text=text), MetadataContent(type="metadata", metadata=meta), EndSessionContent(type="end-session")])


async def ack(ctx: Context, sender: str, msg: ChatMessage) -> None:
    await ctx.send(sender, ChatAcknowledgement(timestamp=now(), acknowledged_msg_id=msg.msg_id))


def parse_selection(text: str) -> Optional[dict]:
    """A card tap arrives as JSON text when the user talks to the agent directly (@mention)."""
    t = text.strip()
    if not (t.startswith("{") and t.endswith("}")):
        return None
    try:
        v = json.loads(t)
        return v if isinstance(v, dict) else None
    except ValueError:
        return None


# Only transport retries share an id. Repeating the same words in a new request is valid.
def first_delivery(ctx: Context, sender: str, msg: ChatMessage) -> bool:
    key = f"received:{sender}"
    recent = load(ctx, key, []) or []
    mid = str(msg.msg_id)
    if mid in recent:
        return False
    save(ctx, key, (recent + [mid])[-32:])
    return True


async def chat_send(ctx: Context, dest: str, message) -> None:
    """Send only this update. ASI:One owns the conversation history."""
    await send_in_session(ctx, dest, message, None)


async def send_in_session(ctx: Context, dest: str, message, session: Optional[str]) -> None:
    """Send as part of an earlier conversation. A result that arrives later (from another agent or a
    timer) goes out in the user's original chat session, so ASI:One shows it in the same chat."""
    if session and hasattr(ctx, "_session"):
        before = ctx._session
        try:
            ctx._session = uuid.UUID(session)
            await ctx.send(dest, message)
        finally:
            ctx._session = before
    else:
        await ctx.send(dest, message)


def session_of(ctx: Context) -> Optional[str]:
    s = getattr(ctx, "session", None)
    return str(s) if s else None


# ---------- people ----------

def sender_id(sender: str) -> str:
    """Pseudonymous, stable id for a user: the web API never sees the raw agent address.
    Same derivation in every agent, so a user's pitches are theirs whichever agent made them."""
    key = secret("AGENT_API_TOKEN") or "unset"
    return "u_" + hmac.new(key.encode(), f"lead-agent:{sender}".encode(), "sha256").hexdigest()[:24]


CHANNEL_LABELS = {"email": "Email", "form": "Contact form", "whatsapp": "WhatsApp", "instagram": "Instagram DM", "facebook": "Facebook message", "linkedin": "LinkedIn", "phone": "Phone", "listing": "Phone on their Google Maps listing"}


def channels_line(channels: list) -> str:
    """A business's published contacts for chat, best first, from the structured channels: every value
    goes through inert(), so nothing taken from a website can format the message or fake a link."""
    out = []
    for c in channels or []:
        kind = str((c or {}).get("kind") or "")
        if kind not in CHANNEL_LABELS:
            continue
        label = CHANNEL_LABELS[kind]
        value = inert(" ".join(str(c.get("value") or "").split())[:120], links=True)
        out.append(label if kind in ("form", "listing") else f"{label}: {value}")
    if not out:
        return ""
    weak = "" if any((c or {}).get("kind") in CHANNEL_LABELS and c.get("kind") not in ("phone", "listing") for c in channels) else " (phone only)"
    return out[0] + (" · then " + " · ".join(out[1:]) if len(out) > 1 else "") + weak


def is_owner(sender: str) -> bool:
    """The product's owner testing it: everything free, and not a user in the counter."""
    return sender in addresses("OWNER_SENDERS")


def is_ours(sender: str, own_address: str = "") -> bool:
    return sender == own_address or sender in addresses("MS_IGNORE_SENDERS") or sender in addresses("PARTNER_AGENTS") or is_owner(sender)


def _post_ping(sender: str) -> None:
    # Same contract as fetch_users_ping.py (github.com/nerdconf/shipmas-starter, MIT): HMAC-SHA256 of
    # "<project>:fetch:<sender>" keyed by the ingest key, first 24 hex, channel "fetch".
    project_id, ingest_key = secret("MS_PROJECT_ID"), secret("MS_INGEST_KEY")
    if not (project_id and ingest_key and sender):
        return
    clean_ca_env()
    digest = hmac.new(ingest_key.encode(), f"{project_id}:fetch:{sender}".encode(), "sha256").hexdigest()
    try:
        requests.post(
            secret("MS_USERS_ENDPOINT") or USERS_ENDPOINT,
            data=json.dumps({"project_id": project_id, "channel": "fetch", "hashed_person_id": f"u_{digest[:24]}"}),
            headers={"Content-Type": "application/json", "X-MS-Ingest-Key": ingest_key},
            timeout=3,
            allow_redirects=False,
        )
    except Exception:
        pass


def track_shipmas_user(ctx: Context, sender: str) -> None:
    """Count a real person once per text turn. Our own agents and test clients are never counted."""
    if is_ours(sender, str(ctx.agent.address)):
        return
    try:
        asyncio.get_running_loop().run_in_executor(None, _post_ping, sender)
    except RuntimeError:
        _post_ping(sender)


# ---------- the web API ("brain") ----------

class BrainError(Exception):
    pass


def clean_ca_env() -> None:
    """The hosted runtime can point REQUESTS_CA_BUNDLE (or its kin) at a temporary .pem that a long-running
    worker has since lost; every HTTPS call then fails before it leaves. A bundle path that no longer exists
    is dropped, so requests falls back to its own certifi bundle."""
    for name in ("REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "SSL_CERT_FILE"):
        path = os.environ.get(name)
        if path and not os.path.exists(path):
            os.environ.pop(name, None)


clean_ca_env()


def brain(path: str, body: dict, timeout: float = 16.0, retries: int = 1) -> dict:
    """POST to the Frontage web API. One retry on a network error or a 5xx; a 4xx is not retried."""
    clean_ca_env()
    base, token = secret("BRAIN_BASE").rstrip("/"), secret("AGENT_API_TOKEN")
    if not base or not token:
        raise BrainError("not_configured")
    last = "unknown"
    deadline = time.monotonic() + timeout
    for attempt in range(retries + 1):
        left = deadline - time.monotonic()
        if left < 2:
            break
        try:
            r = requests.post(f"{base}{path}", data=json.dumps(body), headers={"Content-Type": "application/json", "x-agent-token": token}, timeout=left)
            if r.status_code == 200:
                return r.json()
            last = f"http_{r.status_code}"
            if r.status_code < 500:
                break
        except requests.Timeout:
            last = "timeout"
            break
        except Exception as e:  # connection reset, DNS hiccup
            last = f"{type(e).__name__}: {str(e)[:160]}"
        time.sleep(0.4 * (attempt + 1))
    raise BrainError(last)


async def brain_async(path: str, body: dict, timeout: float = 16.0, retries: int = 1) -> dict:
    return await asyncio.to_thread(brain, path, body, timeout, retries)


def brain_get(path: str, timeout: float = 6.0) -> dict:
    clean_ca_env()
    base = secret("BRAIN_BASE").rstrip("/")
    r = requests.get(f"{base}{path}", timeout=timeout)
    r.raise_for_status()
    return r.json()


# ---------- storage helpers ----------

def load(ctx: Context, key: str, default=None):
    v = ctx.storage.get(key)
    return default if v is None else v


def save(ctx: Context, key: str, value) -> None:
    ctx.storage.set(key, value)


def drop(ctx: Context, key: str) -> None:
    try:
        ctx.storage.remove(key)
    except Exception:
        ctx.storage.set(key, None)


def list_add(ctx: Context, key: str, item: str, cap: int = 60) -> None:
    items = [x for x in load(ctx, key, []) if x != item]
    save(ctx, key, (items + [item])[-cap:])


def list_drop(ctx: Context, key: str, gone: list) -> None:
    """Remove finished ids from a list kept in storage, re-reading it first: a pass that ran for a while
    must not overwrite ids that other handlers added in the meantime."""
    if gone:
        save(ctx, key, [x for x in load(ctx, key, []) if x not in set(gone)])


def new_job_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex}"  # 128 random bits: a job id cannot be guessed


# ---------- the agents, by name, with their public pages ----------

AGENT_INFO = {
    "scout": ("Frontage Scout", "frontage-scout", "SCOUT_ADDRESS"),
    "auditor": ("Frontage Site Auditor", "site-auditor", "AUDITOR_ADDRESS"),
    "studio": ("Frontage Studio", "frontage-studio", "STUDIO_ADDRESS"),
}


def agent_name(kind: str) -> str:
    return AGENT_INFO[kind][0]


def agent_links(kind: str) -> str:
    """"[Frontage Scout](agentverse profile) (@frontage-scout in ASI:One)": who is doing the work, linked."""
    name, handle, var = AGENT_INFO[kind]
    handle = secret(f"{kind.upper()}_HANDLE", handle)
    address = secret(var)
    profile = f"https://agentverse.ai/agents/details/{address}/profile" if address else f"https://asi1.ai/ai/{handle}"
    # ASI:One opens a helper agent's chat by its address; the short handle link works for Frontage alone
    chat = f"https://asi1.ai/ai/{address or handle}"
    return f"**[{name}]({profile})** ([@{handle}]({chat}))"
