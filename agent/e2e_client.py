"""
End-to-end check through Fetch's own network, the same path ASI:One uses to reach the agent:
a throwaway mailbox agent registers itself on Agentverse with the API key, sends a ChatMessage to the
hosted lead agent, and times the reply.

  AGENTVERSE_API_KEY=... AGENT_ADDRESS=agent1q... python e2e_client.py "I sell websites, find plumbers in Phoenix who need one"

Exit code 0 when a ChatMessage reply arrives in under 20 s.
"""

import asyncio
import hashlib
import os
import sys
import time
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Agent, Context, Protocol
from uagents.mailbox import AgentverseConnectRequest, register_in_agentverse
from uagents_core.registration import RegistrationRequest
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec

TARGET = os.environ["AGENT_ADDRESS"]
KEY = os.environ["AGENTVERSE_API_KEY"]
TEXT = sys.argv[1] if len(sys.argv) > 1 else "I sell websites, find plumbers in Phoenix who need one"
LIMIT_S = 20.0

# A stable seed derived from the API key so the test agent keeps one address across runs.
seed = "lead-agent-e2e:" + hashlib.sha256(KEY.encode()).hexdigest()[:32]
client = Agent(name="lead-agent-e2e", seed=seed, port=int(os.getenv("E2E_PORT", "8011")), mailbox=True)
chat = Protocol(spec=chat_protocol_spec)
state = {"sent": 0.0, "ack": None}


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    state["ack"] = time.perf_counter() - state["sent"]
    ctx.logger.info(f"ack after {state['ack']:.2f} s")


@chat.on_message(ChatMessage)
async def on_reply(ctx: Context, sender: str, msg: ChatMessage):
    elapsed = time.perf_counter() - state["sent"]
    text = " ".join(c.text for c in msg.content if isinstance(c, TextContent))
    print(f"\n=== reply from {sender[:20]}... after {elapsed:.2f} s (ack {state['ack'] or 0:.2f} s) ===\n{text}\n", flush=True)
    await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
    await asyncio.sleep(0.5)
    os._exit(0 if elapsed < LIMIT_S else 2)


client.include(chat)


@client.on_event("startup")
async def start(ctx: Context):
    res = await register_in_agentverse(
        request=AgentverseConnectRequest(user_token=KEY, agent_type="mailbox"),
        identity=client._identity,
        prefix=client._prefix,
        agentverse=client.agentverse,
        agent_details=RegistrationRequest(address=client.address, name=client.name, endpoints=client._endpoints, protocols=list(client.protocols.keys())),
    )
    ctx.logger.info(f"mailbox registration: {res.success} {getattr(res, 'detail', '')}")
    await asyncio.sleep(3)
    state["sent"] = time.perf_counter()
    await ctx.send(TARGET, ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type="text", text=TEXT)]))
    ctx.logger.info(f"sent to {TARGET[:20]}...: {TEXT}")

    async def watchdog():
        await asyncio.sleep(45)
        print("no reply within 45 s", flush=True)
        os._exit(1)

    asyncio.create_task(watchdog())


if __name__ == "__main__":
    client.run()
