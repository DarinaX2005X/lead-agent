"""
Frontage Scout: finds local businesses whose website is losing them customers.

Hire it in two ways:
  - Chat (Agent Chat Protocol, ASI:One or any agent): "find dentists in Austin, TX with weak websites".
  - Typed (FrontageLeadScout protocol): LeadSearchRequest -> LeadSearchResult with structured leads.

For each request it pulls the Google Maps listings for the niche and city, opens every business's own
website, and keeps the ones with a concrete, checkable reason (no website, not built for phones, a
footer still saying (c) 2016, no online booking...), strongest first, each with a first line for an email.
Lead search is free; it is the top of the funnel for the paid redesigns.
"""

import json
import os

from typing import Optional

from uagents import Agent, Context, Model, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, chat_protocol_spec

from common import BrainError, ack, addresses, brain_async, chat_send, chat_text, new_turn, send_in_session, sender_id, session_of, text_message, track_shipmas_user
from models import LeadSearchRequest, LeadSearchResult, protocol, scout_protocol_name
from wire import result_from

if os.getenv("AGENT_SEED"):
    agent = Agent(name="frontage-scout", seed=os.environ["AGENT_SEED"], port=int(os.getenv("AGENT_PORT", "8102")), mailbox=True, publish_agent_details=True)
else:
    agent = Agent()  # Agentverse hosted runtime supplies identity and transport

chat = Protocol(spec=chat_protocol_spec)
jobs = protocol(scout_protocol_name)


async def run_job(user: str, job: dict, job_id: str) -> LeadSearchResult:
    try:
        # a planned search (several kinds and cities) widens query by query for up to about 45 s
        long = job.get("op") == "plan"
        r = await brain_async("/api/agent/scout", {"senderId": user, "job": job}, timeout=58 if long else 17, retries=0 if long else 1)
        if "error" in r and "text" not in r:
            return LeadSearchResult(job_id=job_id, ok=False, kind="clarify", text="I need a kind of business and a city, like \"plumbers in Phoenix\".")
        return result_from(job_id, r)
    except BrainError as e:
        text = "Google Maps and the sites took too long this time. Please send the same request again." if str(e) == "timeout" else "My search service did not answer just now. Please send the request again in a moment."
        return LeadSearchResult(job_id=job_id, ok=False, kind="error", text=text)


@jobs.on_message(LeadSearchRequest, replies={LeadSearchResult})
async def on_request(ctx: Context, sender: str, req: LeadSearchRequest):
    # a partner may search on behalf of its own user; anyone else searches as themselves
    user = req.on_behalf_of if (req.on_behalf_of and sender in addresses("PARTNER_AGENTS")) else sender_id(sender)
    job = {"op": req.op}
    if req.op == "search":
        job.update(niche=req.niche, city=req.city, offer=req.offer, offerText=req.offer_text, count=req.count, filter=req.filter, assumedOffer=req.assumed_offer)
    elif req.op == "filter":
        job.update(filter=req.filter)
    elif req.op == "text":
        job.update(text=req.text or "")
    elif req.op == "plan":
        job.update(niche=req.niche or "", city=req.city or "", offer=req.offer, offerText=req.offer_text, count=req.count)
        if req.plan_json:
            try:
                job["plan"] = json.loads(req.plan_json)
            except ValueError:
                pass
    ctx.logger.info(f"job {req.job_id} op={req.op} from {sender[:16]}")
    result = await run_job(user, job, req.job_id)
    ctx.logger.info(f"job {req.job_id} kind={result.kind} leads={len(result.leads)} ms={result.elapsed_ms}")
    await ctx.send(sender, result)


class ChatWork(Model):
    """A chat search handed from the chat handler to a second handler, so the person sees at once that
    the search is running (a hosted agent sends a handler's messages when the handler ends)."""
    requester: str
    session: Optional[str] = None
    text: str


@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ack(ctx, sender, msg)
    new_turn(ctx, sender)  # the person wrote: a new bubble in ASI:One
    text = chat_text(msg)
    if not text:
        return
    track_shipmas_user(ctx, sender)
    await chat_send(ctx, sender, text_message("Searching now: I'm pulling the Google Maps listings and opening each business's own website. The list comes in about fifteen seconds."))
    await ctx.send(str(ctx.agent.address), ChatWork(requester=sender, session=session_of(ctx), text=text[:800]))


@agent.on_message(ChatWork)
async def on_chat_work(ctx: Context, sender: str, w: ChatWork):
    if sender != str(ctx.agent.address):
        return
    low = w.text.lower().strip()
    job = {"op": "more"} if low in {"more", "next", "show more", "more please"} else {"op": "text", "text": w.text}
    result = await run_job(sender_id(w.requester), job, "chat")
    await send_in_session(ctx, w.requester, text_message(result.text or "Tell me a kind of business and a city, like \"dentists in Austin, TX\"."), w.session)


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


agent.include(chat, publish_manifest=True)
agent.include(jobs, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
