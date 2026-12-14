"""
Local-business lead agent for ASI:One (Fetch.ai uAgents, Agent Chat Protocol).

The agent runs hosted on Agentverse (always on). It acknowledges every chat message at once,
counts the user for Merry Shipmas, and forwards the text to the product API on Vercel, which
searches Google Places, checks each business's own website, and (for "pitch #N") drives a real
Chrome inside a Luxor sandbox. The reply comes back as Markdown, well under 20 seconds.

Secrets (Agentverse agent secrets, or environment when run locally):
  BRAIN_URL        https://<web host>/api/agent/message
  AGENT_API_TOKEN  shared secret with the web API (also keys the pseudonymous sender id)
  MS_PROJECT_ID, MS_INGEST_KEY   Merry Shipmas user counter (optional; silent when empty)
Local run: AGENT_SEED=<random> python agent.py  (mailbox agent, same code path)
"""

import asyncio
import hmac
import json
import os
from datetime import datetime, timezone
from uuid import uuid4

import requests
from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

REPLY_TIMEOUT_S = 17.0  # ASI:One must see the answer under 20 s
DEFAULT_USERS_ENDPOINT = "https://app.merryshipmas.com/api/v1/public/users"

if os.getenv("AGENT_SEED"):
    agent = Agent(name="lead-agent", seed=os.environ["AGENT_SEED"], port=int(os.getenv("AGENT_PORT", "8001")), mailbox=True)
else:
    agent = Agent()  # Agentverse hosted runtime supplies identity and transport

chat = Protocol(spec=chat_protocol_spec)


def _secret(name: str) -> str:
    return (os.getenv(name) or "").strip()


# --- Merry Shipmas user counter -------------------------------------------------------------
# Same contract as fetch_users_ping.py from github.com/nerdconf/shipmas-starter (MIT): HMAC-SHA256
# of "<project>:fetch:<sender>" keyed by the ingest key, first 24 hex, channel "fetch".
# Uses `requests` because the Agentverse hosted runtime allows it. Never raises, never blocks the reply.
def _post_ping(sender: str) -> None:
    project_id, ingest_key = _secret("MS_PROJECT_ID"), _secret("MS_INGEST_KEY")
    if not (project_id and ingest_key and sender):
        return
    digest = hmac.new(ingest_key.encode(), f"{project_id}:fetch:{sender}".encode(), "sha256").hexdigest()
    try:
        requests.post(
            _secret("MS_USERS_ENDPOINT") or DEFAULT_USERS_ENDPOINT,
            data=json.dumps({"project_id": project_id, "channel": "fetch", "hashed_person_id": f"u_{digest[:24]}"}),
            headers={"Content-Type": "application/json", "X-MS-Ingest-Key": ingest_key},
            timeout=3,
            allow_redirects=False,
        )
    except Exception:
        pass


def track_shipmas_user(sender: str) -> None:
    try:
        asyncio.get_running_loop().run_in_executor(None, _post_ping, sender)
    except RuntimeError:
        _post_ping(sender)


# --- The product API -------------------------------------------------------------------------
def sender_id(sender: str) -> str:
    """Pseudonymous, stable id for the ASI:One user: our API never sees the raw address."""
    key = _secret("AGENT_API_TOKEN") or "unset"
    return "u_" + hmac.new(key.encode(), f"lead-agent:{sender}".encode(), "sha256").hexdigest()[:24]


def ask_brain(sender: str, text: str, session_id: str | None) -> dict:
    url, token = _secret("BRAIN_URL"), _secret("AGENT_API_TOKEN")
    if not url or not token:
        return {"text": "I'm not fully set up yet. Please try again in a few minutes.", "kind": "error"}
    try:
        r = requests.post(
            url,
            data=json.dumps({"senderId": sender_id(sender), "text": text[:2000], **({"sessionId": session_id[:100]} if session_id else {})}),
            headers={"Content-Type": "application/json", "x-agent-token": token},
            timeout=REPLY_TIMEOUT_S - 1,
        )
        if r.status_code == 200:
            return r.json()
        return {"text": "Something went wrong on my side. Please send the request again.", "kind": "error"}
    except requests.Timeout:
        return {"text": "That took longer than I allow myself. Try a narrower request, for example one niche in one city.", "kind": "error"}
    except Exception:
        return {"text": "I couldn't reach my search service just now. Please send the request again.", "kind": "error"}


def _reply(text: str) -> ChatMessage:
    return ChatMessage(
        timestamp=datetime.now(timezone.utc),
        msg_id=uuid4(),
        content=[TextContent(type="text", text=text)],
    )


@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    # 1. acknowledge at once
    await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
    # 2. only real user text counts (session start/end frames carry none)
    text = " ".join(c.text.strip() for c in msg.content if isinstance(c, TextContent) and c.text and c.text.strip())
    if not text:
        return
    track_shipmas_user(sender)
    # 3. do the job within the budget
    session_id = str(getattr(ctx, "session", "") or "") or None
    try:
        result = await asyncio.wait_for(asyncio.to_thread(ask_brain, sender, text, session_id), timeout=REPLY_TIMEOUT_S)
    except asyncio.TimeoutError:
        result = {"text": "That took longer than I allow myself. Try a narrower request, for example one niche in one city."}
    ctx.logger.info(f"reply kind={result.get('kind')} elapsedMs={result.get('elapsedMs')}")
    await ctx.send(sender, _reply(result.get("text") or "Sorry, I have no answer for that."))


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


agent.include(chat, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
