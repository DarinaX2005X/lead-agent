"""
Frontage Studio: makes a proof page with a redesign for any business website.

It opens the site on a phone-sized screen in a real Chrome (a Luxor cloud sandbox), measures what a
visitor meets (load time, text too small to read, buttons too small to tap, broken parts), and publishes
a page that puts that capture next to the same business rebuilt as a live mobile page from what its own
site holds. The page link comes back in about ten seconds; the redesign takes a few minutes and is sent
as a second message when it is ready.

Hire it in two ways:
  - Chat (Agent Chat Protocol): "redesign joesplumbing.com". STUDIO_FREE_PER_DAY free a day per sender,
    then STUDIO_PRICE_FET per page through the Agent Payment Protocol.
  - Typed (FrontageRedesignStudio protocol): RedesignRequest -> RedesignUpdate (started, then ready).
    Agents pay STUDIO_PRICE_FET up front (RequestPayment, fet_direct, verified on-chain before the job
    starts). Partner agents (PARTNER_AGENTS, e.g. Frontage) start at once and are invoiced per job.
"""

import asyncio
import json
import os
import re
import time

from uagents import Agent, Context, Model, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, chat_protocol_spec
from uagents_core.contrib.protocols.payment import CancelPayment, CommitPayment, CompletePayment, RejectPayment, payment_protocol_spec

import cards
import payments
from common import (
    BrainError,
    ack,
    addresses,
    brain_async,
    card_message,
    chat_text,
    drop,
    inert,
    list_add,
    list_drop,
    load,
    new_job_id,
    parse_selection,
    save,
    secret,
    send_in_session,
    sender_id,
    session_of,
    text_message,
    track_shipmas_user,
    is_owner,
    chat_send,
    new_turn,
)
from models import RedesignRequest, RedesignUpdate, protocol, studio_protocol_name
from wire import update_from

if os.getenv("AGENT_SEED"):
    agent = Agent(name="frontage-studio", seed=os.environ["AGENT_SEED"], port=int(os.getenv("AGENT_PORT", "8104")), mailbox=True, publish_agent_details=True)
else:
    agent = Agent()

chat = Protocol(spec=chat_protocol_spec)
jobs = protocol(studio_protocol_name)
seller = Protocol(spec=payment_protocol_spec, role="seller")

URL_RE = re.compile(r"(https?://[^\s<>\"']+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:/[^\s<>\"']*)?)", re.I)
GIVE_UP_S = 12 * 60  # a redesign that is not ready by then is reported as unfinished


def quote(ctx: Context):
    """One proof page for a customer: STUDIO_PRICE_USD in FET on mainnet, STUDIO_PRICE_TESTFET on testnet."""
    return payments.quote(ctx.storage, secret("STUDIO_PRICE_USD", "2.00"), secret("STUDIO_PRICE_TESTFET", "0.5"))


def partner_quote() -> dict:
    """What a partner agent (Frontage) settles per page: always test FET on the testnet, never real money."""
    return {"net": "testnet", "fet": secret("STUDIO_PRICE_TESTFET", "0.5"), "usd": "0", "rate": None}


def free_per_day() -> int:
    return int(secret("STUDIO_FREE_PER_DAY", "2") or 2)


def wallet() -> str:
    return str(agent.wallet.address())


def update_of(job_id: str, r: dict, stage: str) -> RedesignUpdate:
    return update_from(job_id, r, stage)


async def deliver(ctx: Context, job: dict, u: RedesignUpdate) -> None:
    """Typed jobs get a RedesignUpdate; chat jobs get the text with the proof-page card."""
    if job.get("mode") == "chat":
        if u.stage == "progress":
            msg = card_message(u.text, "custom", cards.draft_card(u)) if u.draft_image else text_message(u.text)
        else:
            msg = card_message(u.text, "custom", cards.pitch_card(u, done=u.stage == "ready")) if u.slug else text_message(u.text)
        await send_in_session(ctx, job["requester"], msg, job.get("session"))
    else:
        await send_in_session(ctx, job["requester"], u, job.get("session"))


async def start_job(ctx: Context, job_id: str, job: dict) -> None:
    body = {"senderId": job["user"], "waitMs": 8000}
    if job.get("url"):
        body["url"] = job["url"]
    else:
        body["target"] = json.loads(job.get("target_json") or "{}")
    try:
        r = await brain_async("/api/agent/studio", body, timeout=15, retries=1)
    except BrainError:
        r = {"kind": "error", "text": "My browser service did not answer just now. Please send the same request again in a moment."}
    u = update_of(job_id, r, "started" if r.get("slug") else "failed")
    ctx.logger.info(f"job {job_id} {u.stage} slug={u.slug} design={r.get('design')} reused={u.reused}")
    if u.slug and r.get("design") == "ready":
        u.stage = "ready"
    # stored under the requester's address too: job ids come from requesters and must not collide
    jk = f"{job['requester']}:{job_id}"
    job.update(slug=u.slug, started_at=time.time(), name=u.name, job_id=job_id)
    save(ctx, f"job:{jk}", job)
    if u.slug and u.stage == "started":
        list_add(ctx, "active", jk, 50)
    await deliver(ctx, job, u)
    # partners are invoiced per job once it has started (a reused page is not charged again)
    if u.slug and not u.reused and job.get("invoice"):
        q = await asyncio.to_thread(payments.issue, "studio", partner_quote(), job["requester"])
        if payments.quote_problem(q):
            ctx.logger.warning(f"job {job_id}: invoice not issued (payment registry unavailable)")
            return
        job["invoice_rec"] = payments.pending_record(q, wallet(), {})
        job["invoiced_at"] = time.time()
        save(ctx, f"job:{jk}", job)
        save(ctx, f"invoice:{q['reference']}", jk)
        await ctx.send(job["requester"], payments.fet_request(wallet(), q, q["reference"], f"Proof page with redesign for {u.name or u.host or 'a business'}", "redesign", {"invoice": "true", "slug": u.slug, "job_id": job_id}))


# ---------- typed jobs from other agents ----------

@jobs.on_message(RedesignRequest, replies={RedesignUpdate})
async def on_request(ctx: Context, sender: str, req: RedesignRequest):
    partner = sender in addresses("PARTNER_AGENTS")
    user = req.on_behalf_of if (req.on_behalf_of and partner) else sender_id(sender)
    if not req.url and not req.target_json:
        await ctx.send(sender, RedesignUpdate(job_id=req.job_id, ok=False, stage="failed", text="Send a website address (url) or a lead (target_json)."))
        return
    job = {"requester": sender, "user": user, "url": req.url, "target_json": req.target_json, "mode": "typed", "session": session_of(ctx), "invoice": partner, "at": time.time()}
    if partner:
        await start_job(ctx, req.job_id, job)
        return
    q = quote(ctx)
    q = await asyncio.to_thread(payments.issue, "studio", q, sender) if q else None
    problem = payments.quote_problem(q)
    if problem:
        await ctx.send(sender, RedesignUpdate(job_id=req.job_id, ok=False, stage="failed", text=problem))
        return
    to = payments.recipient_for(q, wallet())
    job.update(payments.pending_record(q, to, {"job_id": req.job_id}))
    save(ctx, f"pending:{q['reference']}", job)
    await ctx.send(sender, payments.fet_request(to, q, q["reference"], f"Proof page with redesign for {req.url or req.business_name or 'a business'}", "redesign", {"job_id": req.job_id}))
    await ctx.send(sender, RedesignUpdate(job_id=req.job_id, ok=False, stage="payment_required", text=f"One proof page with a redesign is {payments.quote_label(q)}. I've sent the payment request; the job starts as soon as the transfer checks out on-chain.", price_fet=q["fet"]))


@seller.on_message(CommitPayment)
async def on_commit(ctx: Context, sender: str, msg: CommitPayment):
    ref = msg.reference or ""
    mine = payments.owns("studio", ref)
    pending = load(ctx, f"pending:{ref}") if mine else None
    jk = load(ctx, f"invoice:{ref}") if mine and not pending else None
    invoice = load(ctx, f"job:{jk}") if jk else None
    job = pending or invoice
    if not job or job.get("requester") != sender or (invoice and invoice.get("paid")):
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason="No job is waiting for this payment."))
        return
    rec = invoice.get("invoice_rec") if invoice else job
    status = "no"
    if msg.funds.payment_method != "fet_direct" or not rec or not rec.get("fet"):
        ok, why = False, "only fet_direct is accepted"
    else:
        status, why = await asyncio.to_thread(payments.settle, "studio", rec, msg.transaction_id, ref)
        ok = status == "ok"
    if not ok and status == "review":
        ctx.logger.warning(f"payment for {ref} held for review: {why}")
        text = f"Your payment arrived, but {why}. It is held for a manual check and nothing is lost; the proof page starts once it is confirmed."
        if job.get("mode") == "chat":
            await chat_send(ctx, sender, text_message(text))
        else:
            await ctx.send(sender, RedesignUpdate(job_id=job.get("job_id") or ref, ok=False, stage="payment_review", text=text))
        return
    if not ok:
        ctx.logger.info(f"payment for {ref} not verified: {why}")
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason=f"Payment not verified: {why}."))
        return
    await ctx.send(sender, CompletePayment(transaction_id=msg.transaction_id))
    job_id = job.get("job_id") or ref
    ctx.logger.info(f"payment verified for {job_id} tx={msg.transaction_id[:12]} ({'invoice' if invoice else 'prepaid'})")
    if invoice:
        invoice["paid"] = msg.transaction_id
        save(ctx, f"job:{jk}", invoice)
        return
    drop(ctx, f"pending:{ref}")
    if job.get("mode") == "chat":
        await chat_send(ctx, sender, text_message("Payment received and checked on-chain. Starting the proof page now."))
    await start_job(ctx, job_id, job)


@seller.on_message(RejectPayment)
async def on_reject(ctx: Context, sender: str, msg: RejectPayment):
    ctx.logger.info(f"payment rejected by {sender[:16]}: {msg.reason}")


# ---------- the redesign finishes later ----------

# While the redesign is built, the studio tells what it found and decided, each once, when it has
# happened: what the site is for, the direction with its palette and type, each rendered draft (with its
# picture) and each round of review.


@agent.on_interval(period=10.0)
async def follow_up(ctx: Context):
    active = load(ctx, "active", [])
    if not active:
        return
    finished = []
    for jk in active:
        job = load(ctx, f"job:{jk}")
        if not job or not job.get("slug"):
            finished.append(jk)
            continue
        job_id = job.get("job_id") or jk.rsplit(":", 1)[-1]
        try:
            r = await brain_async("/api/agent/studio", {"senderId": job["user"], "op": "status", "slug": job["slug"]}, timeout=8, retries=0)
        except BrainError:
            continue
        if r.get("design") == "ready":
            await deliver(ctx, job, update_of(job_id, r, "ready"))
            ctx.logger.info(f"job {job_id} redesign ready")
            finished.append(jk)
            continue
        if r.get("status") == "failed" or time.time() - float(job.get("started_at") or 0) > GIVE_UP_S:
            u = update_of(job_id, r, "failed")
            u.text = f"The redesign for {inert(job.get('name')) or 'this site'} did not finish this time. The proof page still shows the site today with what I measured: {r.get('link') or ''}"
            await deliver(ctx, job, u)
            finished.append(jk)
            continue
        # what the redesign studio has decided and done since the last look, in its own words
        told = list(job.get("told") or [])
        raw_name = job.get("name") or ""
        if not raw_name or re.fullmatch(r"(?i)(home|welcome|index|home page|homepage|untitled)", raw_name.strip()):
            raw_name = r.get("host") or raw_name  # a page title like "Home" says nothing; the address does
        name = inert(raw_name) or "the site"
        d = r.get("details") or {}
        notes = []
        if d.get("purpose") and "purpose" not in told:
            notes.append(f"I read their site: {d['purpose'].rstrip('.')}.")
            told.append("purpose")
        c = d.get("concept") or {}
        if c.get("idea") and "concept" not in told:
            idea = c["idea"].strip()
            if not idea.endswith((".", "!", "?")) and ". " in idea:
                idea = idea[: idea.rfind(". ") + 1]  # the studio caps it; end on a whole sentence
            look = [f"Direction: {idea.rstrip('.')}."]
            if c.get("colours"):
                look.append(f"Palette {', '.join(c['colours'][:4])}.")
            if c.get("display"):
                look.append(f"Type: {c['display']}" + (f" with {c['body']}" if c.get("body") and c["body"] != c["display"] else "") + ".")
            notes.append(" ".join(look))
            told.append("concept")
        for st in r.get("steps") or []:
            if st.get("stage") in ("review", "revise") and st.get("label") and st["label"] not in told:
                notes.append(st["label"].rstrip(".") + ".")
                told.append(st["label"])
        draft_n = d.get("draft")
        draft = r.get("draft") if r.get("draft") and draft_n and draft_n != job.get("draft_told") else None
        if notes or draft:
            u = update_of(job_id, r, "progress")
            u.steps = notes
            u.draft_image = draft
            head = f"**Redesign for {name}, in progress.**"
            if draft:
                notes.append(f"Draft {draft_n} is rendered in Chrome on a phone; I'm checking it and improving it.")
            u.text = " ".join([head] + notes)
            job["told"] = told
            if draft:
                job["draft_told"] = draft_n
            save(ctx, f"job:{jk}", job)
            await deliver(ctx, job, u)
    list_drop(ctx, "active", finished)


# ---------- chat (people in ASI:One, or any agent) ----------

class StartWork(Model):
    job_id: str


@agent.on_message(StartWork)
async def on_start_work(ctx: Context, sender: str, w: StartWork):
    if sender != str(ctx.agent.address):
        return
    job = load(ctx, f"queued:{w.job_id}")
    if not job:
        return
    drop(ctx, f"queued:{w.job_id}")
    await start_job(ctx, w.job_id, job)



@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ack(ctx, sender, msg)
    new_turn(ctx, sender)  # the person wrote: a new bubble in ASI:One
    text = chat_text(msg)
    if not text:
        return
    track_shipmas_user(ctx, sender)
    sel = parse_selection(text) or {}
    if sel.get("action") == "status" or re.search(r"\b(how are my pitches|status)\b", text, re.I):
        await chat_send(ctx, sender, text_message("I'll message you here when your redesign is ready. To see who opened your proof pages and who answered, ask Frontage: https://asi1.ai/ai/frontage"))
        return
    m = URL_RE.search(text)
    url = sel.get("url") or (m.group(1).rstrip(".,;:!?)") if m else None)
    if not url or "@" in url:
        await chat_send(ctx, sender, text_message("Send me a business website, like \"redesign joesplumbing.com\". I'll open it on a phone in a real browser, show what a visitor meets, and rebuild it as a live page you can send to the owner."))
        return
    job_id = new_job_id("chat")
    job = {"requester": sender, "user": sender_id(sender), "url": url, "mode": "chat", "session": session_of(ctx), "invoice": False, "at": time.time()}
    day = time.strftime("%Y-%m-%d", time.gmtime())
    rec = load(ctx, f"free:{sender}", {})
    used = int(rec.get("n", 0)) if rec.get("day") == day else 0
    if used < free_per_day() or sender in addresses("PARTNER_AGENTS") or is_owner(sender):
        save(ctx, f"free:{sender}", {"day": day, "n": used + 1})
        save(ctx, f"queued:{job_id}", job)
        # say what is happening now; the capture runs in the next handler (messages leave when a handler ends)
        await chat_send(ctx, sender, text_message(f"Opening {url} on a phone in a real Chrome browser now. The proof page link comes in about ten seconds; the redesign takes a few minutes and I'll send it here when it's ready."))
        await ctx.send(str(ctx.agent.address), StartWork(job_id=job_id))
        return
    q = quote(ctx)
    q = await asyncio.to_thread(payments.issue, "studio", q, sender) if q else None
    problem = payments.quote_problem(q)
    if problem:
        await chat_send(ctx, sender, text_message(f"Your free proof pages for today are used. {problem}"))
        return
    to = payments.recipient_for(q, wallet())
    job.update(payments.pending_record(q, to, {"job_id": job_id}))
    save(ctx, f"pending:{q['reference']}", job)
    # the payment request goes first so ASI:One can show its payment card at once
    await ctx.send(sender, payments.fet_request(to, q, q["reference"], f"Proof page with redesign for {url[:80]}", "redesign"))
    await chat_send(ctx, sender, text_message(f"Your free proof pages for today are used. One more is {payments.quote_label(q)}; approve the payment and I'll start right away."))


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


agent.include(chat, publish_manifest=True)
agent.include(jobs, publish_manifest=True)
agent.include(seller, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
