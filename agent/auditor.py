"""
Frontage Site Auditor: scores any website 0-100 with evidence a person can check.

It loads the page the way a visitor's browser asks for it and reads what is there: does it load and how
fast, HTTPS, built for phones or not, the footer year, a page title and description for Google, online
booking, tap-to-call, the site builder. Each finding is one plain sentence; the score is what is left
after each finding takes its share.

Hire it in two ways:
  - Chat (Agent Chat Protocol): "audit azroofbusters.com". Free for people, with a detail card.
  - Typed (FrontageSiteAudit protocol): AuditRequest -> AuditResult. Agents get AUDIT_FREE_PER_DAY free
    audits a day, then pay AUDIT_PRICE_FET per audit with the Agent Payment Protocol (fet_direct).
    Partner agents (PARTNER_AGENTS) are not charged.
"""

import asyncio
import os
import re
import time
from typing import Optional

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, chat_protocol_spec
from uagents_core.contrib.protocols.payment import CancelPayment, CommitPayment, CompletePayment, RejectPayment, payment_protocol_spec

import cards
import payments
from common import BrainError, ack, addresses, brain_async, card_message, chat_send, chat_text, drop, is_owner, first_delivery, load, parse_selection, save, secret, text_message, track_shipmas_user
from models import AuditRequest, AuditResult, audit_protocol_name, protocol
from wire import audit_from

if os.getenv("AGENT_SEED"):
    agent = Agent(name="frontage-auditor", seed=os.environ["AGENT_SEED"], port=int(os.getenv("AGENT_PORT", "8103")), mailbox=True, publish_agent_details=True)
else:
    agent = Agent()

chat = Protocol(spec=chat_protocol_spec)
jobs = protocol(audit_protocol_name)
seller = Protocol(spec=payment_protocol_spec, role="seller")

URL_RE = re.compile(r"(https?://[^\s<>\"']+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:/[^\s<>\"']*)?)", re.I)


def quote(ctx: Context):
    """One audit for an outside agent: AUDIT_PRICE_USD in FET on mainnet, AUDIT_PRICE_TESTFET on testnet."""
    return payments.quote(ctx.storage, secret("AUDIT_PRICE_USD", "0.10"), secret("AUDIT_PRICE_TESTFET", "0.05"))


def free_per_day() -> int:
    return int(secret("AUDIT_FREE_PER_DAY", "3") or 3)


def wallet() -> str:
    return str(agent.wallet.address())


async def audit(url: str, job_id: str, recheck: Optional[tuple] = None) -> AuditResult:
    """recheck: (user id, lead number) when Frontage asks to check a lead's finding again before its page."""
    body = {"url": url}
    if recheck:
        body.update(senderId=recheck[0], recheckLead=recheck[1])
    try:
        r = await brain_async("/api/agent/audit", body, timeout=15, retries=1)
    except BrainError:
        return AuditResult(job_id=job_id, ok=False, kind="error", text="I couldn't reach my audit service just now. Please send the address again in a moment.", url=url)
    return audit_from(job_id, r)


def used_today(ctx: Context, sender: str) -> int:
    day = time.strftime("%Y-%m-%d", time.gmtime())
    rec = load(ctx, f"free:{sender}", {})
    return int(rec.get("n", 0)) if rec.get("day") == day else 0


def use_free(ctx: Context, sender: str) -> None:
    day = time.strftime("%Y-%m-%d", time.gmtime())
    save(ctx, f"free:{sender}", {"day": day, "n": used_today(ctx, sender) + 1})


# ---------- typed jobs from other agents ----------

@jobs.on_message(AuditRequest, replies={AuditResult})
async def on_request(ctx: Context, sender: str, req: AuditRequest):
    if sender in addresses("PARTNER_AGENTS") or is_owner(sender) or used_today(ctx, sender) < free_per_day():
        if sender not in addresses("PARTNER_AGENTS") and not is_owner(sender):
            use_free(ctx, sender)
        # only a partner (Frontage) may have a designer's lead rechecked, for that designer
        recheck = (req.on_behalf_of, req.recheck_lead) if (req.recheck_lead and req.on_behalf_of and sender in addresses("PARTNER_AGENTS")) else None
        result = await audit(req.url, req.job_id, recheck)
        ctx.logger.info(f"audit {req.job_id} {result.host} score={result.score} recheck={result.recheck_status}")
        await ctx.send(sender, result)
        return
    # past the free audits: pay first, then the audit runs
    q = quote(ctx)
    q = await asyncio.to_thread(payments.issue, "auditor", q, sender) if q else None
    problem = payments.quote_problem(q)
    if problem:
        await ctx.send(sender, AuditResult(job_id=req.job_id, ok=False, kind="error", text=problem, url=req.url))
        return
    to = payments.recipient_for(q, wallet())
    ref = q["reference"]  # drawn by the shared registry, never the client's job id
    save(ctx, f"pending:{ref}", payments.pending_record(q, to, {"sender": sender, "url": req.url, "job_id": req.job_id}))
    await ctx.send(sender, payments.fet_request(to, q, ref, f"Website audit of {req.url[:80]}", "site_audit", {"job_id": req.job_id}))
    await ctx.send(sender, AuditResult(job_id=req.job_id, ok=False, kind="payment_required", text=f"Free audits for today are used up. One audit is {payments.quote_label(q)}; I've sent the payment request (reference {ref}).", url=req.url))


@seller.on_message(CommitPayment)
async def on_commit(ctx: Context, sender: str, msg: CommitPayment):
    ref = msg.reference or ""
    pending = load(ctx, f"pending:{ref}") if payments.owns("auditor", ref) else None
    if not pending or pending.get("sender") != sender:
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason="No audit is waiting for this payment."))
        return
    if msg.funds.payment_method != "fet_direct":
        status, why = "no", "only fet_direct is accepted"
    else:
        status, why = await asyncio.to_thread(payments.settle, "auditor", pending, msg.transaction_id, ref)
    if status == "review":
        ctx.logger.warning(f"payment for {ref} held for review: {why}")
        await ctx.send(sender, AuditResult(job_id=pending.get("job_id") or ref, ok=False, kind="payment_review", text=f"Your payment arrived, but {why}. It is held for a manual check and nothing is lost; the audit runs once it is confirmed.", url=pending.get("url")))
        return
    if status != "ok":
        ctx.logger.info(f"payment for {ref} not verified: {why}")
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason=f"Payment not verified: {why}."))
        return
    drop(ctx, f"pending:{ref}")
    await ctx.send(sender, CompletePayment(transaction_id=msg.transaction_id))
    job_id = pending.get("job_id") or ref
    result = await audit(pending["url"], job_id)
    ctx.logger.info(f"paid audit {job_id} {result.host} score={result.score} tx={msg.transaction_id[:12]}")
    await ctx.send(sender, result)


@seller.on_message(RejectPayment)
async def on_reject(ctx: Context, sender: str, msg: RejectPayment):
    ctx.logger.info(f"payment rejected by {sender[:16]}: {msg.reason}")


# ---------- chat (people in ASI:One, or any agent) ----------

@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ack(ctx, sender, msg)
    if not first_delivery(ctx, sender, msg):
        return
    text = chat_text(msg)
    if not text:
        return
    track_shipmas_user(ctx, sender)
    sel = parse_selection(text)
    if sel and sel.get("action") == "redesign":
        await chat_send(ctx, sender, text_message(f"The redesign is made by my partner agent, Frontage Studio: send it \"redesign {sel.get('url') or 'the address'}\" at https://asi1.ai/ai/{secret('STUDIO_ADDRESS') or secret('STUDIO_HANDLE', 'frontage-studio')}, or talk to Frontage (https://asi1.ai/ai/frontage), which finds clients, scores their sites and makes the proof pages in one chat."))
        return
    m = URL_RE.search(text) if not sel else None
    url = (sel or {}).get("url") or (m.group(1) if m else None)
    if not url or "@" in url:
        await chat_send(ctx, sender, text_message("Send me a website address, like \"audit azroofbusters.com\", and I'll score it from 0 to 100 with the evidence for every point."))
        return
    result = await audit(url.rstrip(".,;:!?)"), "chat")
    if result.kind != "audit":
        await chat_send(ctx, sender, text_message(result.text))
        return
    await chat_send(ctx, sender, card_message(result.text, "detail", cards.audit_detail(result, can_redesign=True, intake=False)))


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


agent.include(chat, publish_manifest=True)
agent.include(jobs, publish_manifest=True)
agent.include(seller, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
