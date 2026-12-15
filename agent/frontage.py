"""
Frontage: gets freelance web designers and small studios their next clients, inside ASI:One.

The designer talks only to Frontage. Frontage plans each turn and hires three specialist agents over
Fetch agent messages, each a separate Agentverse agent that anyone can hire on its own:
  - Frontage Scout    finds businesses in a niche and city whose website is losing them customers
  - Frontage Auditor  scores any website 0-100 with evidence
  - Frontage Studio   makes the proof page: the site today on a phone next to a redesign
Frontage sells the designer a pitch pack after the free proof pages, by card (Stripe, test mode) or in
FET, and settles each proof page with the studio through the same Agent Payment Protocol an outside
agent would use.

Pattern: orchestrator + specialists from the official fetch-hackathon-quickstarter (the user's session
travels with each job so the specialist's answer reaches the same chat), Interactive Cards from the
ASI:One cards guide, seller-side Stripe from stripe-horoscope-agent and FET from fet-example.

Every turn answers within seconds: the planner's reply, or what is happening now while a specialist
works. Results arrive as a second message. A specialist that does not answer in time is retried once
and then replaced by the same job run directly, so a request never goes unanswered.
"""

import asyncio
import json
import os
import re
import time
from typing import Optional
from uuid import UUID, uuid4

from uagents import Agent, Context, Model, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, chat_protocol_spec
from uagents_core.contrib.protocols.payment import (
    CancelPayment,
    CommitPayment,
    CompletePayment,
    Funds,
    RejectPayment,
    RequestPayment,
    payment_protocol_spec,
)

import cards
import jobbook
import payments
from wire import audit_from, result_from, update_from
from common import (
    BrainError,
    ack,
    brain_async,
    agent_links,
    card_message,
    chat_text,
    inert,
    list_add,
    list_drop,
    load,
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
    turn_card,
    channels_line,
    drop_last_step,
)
from models import (
    AuditRequest,
    AuditResult,
    LeadSearchRequest,
    LeadSearchResult,
    RedesignRequest,
    RedesignUpdate,
    audit_protocol_name,
    protocol,
    scout_protocol_name,
    studio_protocol_name,
)

if os.getenv("AGENT_SEED"):
    agent = Agent(name="frontage", seed=os.environ["AGENT_SEED"], port=int(os.getenv("AGENT_PORT", "8101")), mailbox=True, publish_agent_details=True)
else:
    agent = Agent()

chat = Protocol(spec=chat_protocol_spec)
scout_jobs = protocol(scout_protocol_name)
audit_jobs = protocol(audit_protocol_name)
studio_jobs = protocol(studio_protocol_name)
seller = Protocol(spec=payment_protocol_spec, role="seller")  # the designer pays Frontage
buyer = Protocol(spec=payment_protocol_spec, role="buyer")  # Frontage pays the studio

SPECIALIST_WAIT_S = 20  # after this a job is retried once, then run directly
STUDIO_WAIT_S = 40


def free_pitches() -> int:
    return int(secret("FREE_PITCHES", "3") or 3)


def pack_pitches() -> int:
    return int(secret("PACK_PITCHES", "10") or 10)


def pack_usd() -> str:
    return secret("PACK_PRICE_USD", "19")


def pack_quote(ctx: Context):
    """The pitch pack now: PACK_PRICE_USD in FET at the current rate on mainnet, PACK_PRICE_TESTFET on testnet."""
    return payments.quote(ctx.storage, pack_usd(), secret("PACK_PRICE_TESTFET", "5"))


def max_invoice_fet() -> float:
    return float(secret("MAX_INVOICE_FET", "1") or 1)


def wallet() -> str:
    return str(agent.wallet.address())


def specialist(kind: str) -> str:
    return secret({"scout": "SCOUT_ADDRESS", "auditor": "AUDITOR_ADDRESS", "studio": "STUDIO_ADDRESS"}[kind])


# ---------- the designer's account ----------

def account(ctx: Context, user: str) -> dict:
    a = load(ctx, f"u:{user}", {}) or {}
    a["owner"] = is_owner(user)  # the owner's own tests are always free
    return a


def save_account(ctx: Context, user: str, a: dict) -> None:
    save(ctx, f"u:{user}", a)


def pitches_left(a: dict) -> tuple:
    return jobbook.pitches_left(a, free_pitches())


def cost_line(a: dict, q: Optional[dict] = None) -> str:
    if a.get("owner"):
        return "Free (owner account)"
    free, paid = pitches_left(a)
    if free > 0:
        return f"Free ({free} of {free_pitches()} free proof pages left)"
    if paid > 0:
        return f"1 from your pitch pack ({paid} left)"
    return f"Needs a pitch pack: {pack_pitches()} proof pages for ${pack_usd()}" + (f", {payments.quote_label(q)}" if q else "")


# ---------- jobs handed to specialists ----------

async def hire(ctx: Context, user: str, session: Optional[str], kind: str, request, extra: Optional[dict] = None) -> None:
    req = request.model_dump() if hasattr(request, "model_dump") else request.dict()
    jobbook.record(ctx.storage, request.job_id, user=user, session=session, kind=kind, specialist=specialist(kind), req=req, extra={"sid": sender_id(user), **(extra or {})})
    list_add(ctx, "jobs_active", request.job_id, 60)
    await ctx.send(specialist(kind), request)
    ctx.logger.info(f"hired {kind} job={request.job_id}")


async def to_user(ctx: Context, job: dict, message) -> None:
    await send_in_session(ctx, job["user"], message, job.get("session"))


def with_news(job: dict, text: str) -> str:
    return f"{job['news']}\n\n{text}" if job.get("news") else text


# ---------- chat with the designer ----------

# Card actions with names nobody types in a sentence, so a retold tap is recognised and plain words
# ("audit joes.com", "cancel that") still go to the planner.
TAP_ACTIONS = ("confirm_pitch", "pick_lead", "buy_pack", "no_pack", "save_profile", "skip_profile")
SLUG_ACTIONS = ("kit", "sent", "won")


def prose_selection(text: str) -> Optional[dict]:
    """A card tap retold by the ASI:One planner in prose still names the action and the ids."""
    t = text.lower()
    action = next((a for a in TAP_ACTIONS if a in t), None)
    slug = re.search(r'"slug"\s*:\s*"([A-Za-z0-9_-]{10,40})"', text)
    act = re.search(r'"action"\s*:\s*"(kit|sent|won)"', text)
    if slug and act:
        return {"action": act.group(1), "slug": slug.group(1), "all": '"all": true' in t}
    lead = re.search(r"\blead-(\d+)\b", t)
    if not action and not lead:
        return None
    sel = {"action": action or "pick_lead"}
    if lead:
        sel["lead"] = sel["ref"] = f"lead-{lead.group(1)}"
    u = re.search(r"https?://[^\s\"'<>)]+", text)
    if u:
        sel["url"] = u.group(0).rstrip(".,;")
        sel.setdefault("ref", sel["url"])
    return sel


async def say(ctx: Context, sender: str, text: str, card: Optional[tuple] = None) -> None:
    if card:
        await chat_send(ctx, sender, card_message(text, card[0], card[1]))
    else:
        await chat_send(ctx, sender, text_message(text))


def price_line() -> str:
    return f"Lead search, site scores and pitch tracking are free, and so are your first {free_pitches()} proof pages. After that, {pack_pitches()} more proof pages are ${pack_usd()} in FET, and they never expire."


def with_price(ctx: Context, sender: str, text: str) -> str:
    """The price, said once, in the first reply a designer gets (and never again unless they ask)."""
    a = account(ctx, sender)
    if a.get("priced") or "$" + pack_usd() in text:
        return text
    a["priced"] = True
    save_account(ctx, sender, a)
    return f"{text}\n\n{price_line()}" if text else price_line()


async def plan(ctx: Context, sender: str, text: str, selection: Optional[dict] = None) -> None:
    body = {"senderId": sender_id(sender), "text": text[:2000] or "search", "sessionId": (session_of(ctx) or "")[:100] or None}
    if selection:
        body["selection"] = selection
    body = {k: v for k, v in body.items() if v is not None}
    try:
        r = await brain_async("/api/agent/plan", body, timeout=12, retries=1)
    except BrainError:
        await say(ctx, sender, "I couldn't reach my planning service just now. Please send that again in a moment; nothing was lost.")
        return
    if r.get("kind") != "dispatch":
        card = r.get("card") or {}
        text = with_price(ctx, sender, r.get("text") or "")
        if card.get("kind") == "intake":
            await say(ctx, sender, text, ("custom", cards.intake_form(card.get("offer"), card.get("niche"), card.get("city"))))
        elif card.get("kind") == "custom" and isinstance(card.get("payload"), dict):
            await say(ctx, sender, text, ("custom", card["payload"]))
        else:
            await say(ctx, sender, text or "Sorry, I have no answer for that.")
        return
    await dispatch(ctx, sender, r["dispatch"], r.get("news"))


async def dispatch(ctx: Context, sender: str, d: dict, news: Optional[str] = None) -> None:
    session = session_of(ctx)
    user = sender_id(sender)
    to, job = d.get("to"), d.get("job") or {}
    extra = {"news": news} if news else {}
    if to == "scout":
        plan = job.get("plan") if job.get("op") == "plan" else None
        req = LeadSearchRequest(
            job_id=jobbook.new_id("scout"),
            op=job.get("op", "search"),
            niche=(job.get("niche") or "")[:200] or None,
            city=(job.get("city") or "")[:200] or None,
            offer=job.get("offer") or "website",
            offer_text=job.get("offerText"),
            count=int(job.get("count") or 5),
            filter=job.get("filter"),
            assumed_offer=bool(job.get("assumedOffer")),
            plan_json=json.dumps(plan) if plan else None,
            on_behalf_of=user,
        )
        await say(ctx, sender, with_price(ctx, sender, f"Handing this to {agent_links('scout')}. {d.get('say') or 'It is searching now.'}"))
        # a planned search takes up to about a minute: no second ask, just the direct run if it never answers
        await hire(ctx, sender, session, "scout", req, {**extra, "wait": 80, "tries": 2} if plan else extra)
    elif to == "auditor":
        req = AuditRequest(job_id=jobbook.new_id("audit"), url=job.get("url", ""), on_behalf_of=user)
        await say(ctx, sender, f"Handing this to {agent_links('auditor')}. {d.get('say') or 'It is checking the site now.'}")
        await hire(ctx, sender, session, "auditor", req, extra)
    elif to == "studio":
        target = job.get("target")
        name = job.get("name") or (f"lead #{target.get('leadN')}" if target and target.get("leadN") else None)
        await start_pitch(ctx, sender, {"url": job.get("url"), "target": target, "name": name, "say": d.get("say")}, news)


async def start_pitch(ctx: Context, sender: str, p: dict, news: Optional[str] = None) -> None:
    """A proof page costs one free page or one pack credit; with neither, the pack is offered first."""
    a = account(ctx, sender)
    how = "owner" if a.get("owner") else jobbook.take_pitch(a, free_pitches())
    if not how:
        a["pending"] = p
        save_account(ctx, sender, a)
        await offer_pack(ctx, sender)
        return
    a["pitch_at"] = time.time()
    save_account(ctx, sender, a)
    list_add(ctx, "designers", sender, 200)
    req = RedesignRequest(
        job_id=jobbook.new_id("studio"),
        url=p.get("url"),
        target_json=json.dumps(p["target"]) if p.get("target") else None,
        business_name=p.get("name"),
        on_behalf_of=sender_id(sender),
    )
    await say(ctx, sender, f"Handing this to {agent_links('studio')}. {p.get('say') or 'It is starting the proof page now: the link comes in a few seconds.'}")
    await hire(ctx, sender, session_of(ctx), "studio", req, {"charged": how, "news": news} if news else {"charged": how})


async def offer_pack(ctx: Context, sender: str) -> None:
    stripe_ok = secret("STRIPE_ENABLED", "true") == "true"
    await say(
        ctx,
        sender,
        f"You've used your {free_pitches()} free proof pages. A pitch pack adds {pack_pitches()} more. Lead search, site scores and pitch tracking stay free.",
        ("review", cards.buy_pack(pack_usd(), pack_quote(ctx), pack_pitches(), stripe_ok)),
    )


async def request_pack_payment(ctx: Context, sender: str) -> None:
    """RequestPayment with two rails: card through Stripe (test mode) and FET on the ledger."""
    funds = []
    q = pack_quote(ctx)
    q = await asyncio.to_thread(payments.issue, "frontage", q, sender) if q else None
    problem = payments.quote_problem(q)
    if problem:
        q = None
    # the reference comes from the shared payment registry with the unique amount; a card-only request
    # (no FET quote available) gets one of the same form from here
    reference = q["reference"] if q else f"fr-{uuid4().hex[:24]}"
    to = payments.recipient_for(q, wallet()) if q else wallet()
    meta = {"service": "frontage_pitch_pack", "pitches": str(pack_pitches()), "provider_agent_wallet": to, "memo": reference}
    if q:
        meta["fet_network"] = payments.network_meta(q["net"])
        if q.get("rate"):
            meta.update(price_usd=pack_usd(), fet_usd_rate=f"{q['rate']:.6f}")
    hosted_url = None
    try:
        c = await brain_async("/api/agent/checkout", {"op": "create", "senderId": sender_id(sender), "pack": "pitch10", "reference": reference}, timeout=10, retries=1)
    except BrainError:
        c = {"ok": False}
    if c.get("ok"):
        funds.append(Funds(currency="USD", amount=c["pack"]["amount"], payment_method="stripe"))
        meta["stripe"] = {k: str(v) for k, v in c["embedded"].items()}
        hosted_url = c["hosted"]["url"]
        a = account(ctx, sender)
        a["checkouts"] = ([{"id": c["embedded"]["id"], "reference": reference}, {"id": c["hosted"]["id"], "reference": reference}] + [x for x in a.get("checkouts") or [] if isinstance(x, dict)])[:6]
        save_account(ctx, sender, a)
    if q:
        funds.append(payments.fet_funds(q["fet"]))
    if not funds:
        await say(ctx, sender, f"{problem or 'I cannot quote the pack right now.'} Your free features keep working meanwhile.")
        return
    save(ctx, f"pack:{reference}", payments.pending_record(q, to, {"user": sender}) if q else {"user": sender, "at": time.time()})
    # the payment request goes first so ASI:One shows its payment card straight away
    await ctx.send(
        sender,
        RequestPayment(
            accepted_funds=funds,
            recipient=to,
            deadline_seconds=1800,
            reference=reference,
            description=f"Frontage pitch pack: {pack_pitches()} proof pages with redesigns",
            metadata=meta,
        ),
    )
    lines = [f"Here is the payment for the pitch pack ({pack_pitches()} proof pages)."]
    if hosted_url:
        lines.append(f"Pay by card in the payment card above, or on this Stripe page: {hosted_url} (test mode: card 4242 4242 4242 4242, any future date, any CVC), then say **paid**.")
    if q:
        lines.append(f"Or pay {payments.quote_label(q)} from the payment card, or to `{to}` with `{reference}` as the memo.")
        if q.get("rate"):
            lines.append("If you buy FET on an exchange, withdraw it on the Fetch.ai network to your fetch1 wallet (Kraken offers that); FET sent as an Ethereum token never arrives on a fetch1 address.")
    await say(ctx, sender, " ".join(lines))


async def check_card_payment(ctx: Context, sender: str) -> None:
    """"paid" after the plain Stripe link: ask Stripe about this sender's open pack checkouts."""
    a = account(ctx, sender)
    checks = [c for c in (a.get("checkouts") or []) if isinstance(c, dict) and not (load(ctx, f"pack:{c.get('reference')}") or {}).get("paid")]
    r = {}
    if checks:
        try:
            r = await brain_async("/api/agent/checkout", {"op": "verify", "senderId": sender_id(sender), "checks": checks}, timeout=10)
        except BrainError:
            r = {}
    paid_id = r.get("id") if r.get("paid") else None
    ref = next((c["reference"] for c in checks if c.get("id") == paid_id), None)
    pack = load(ctx, f"pack:{ref}") if ref else None
    if not (paid_id and pack and pack.get("user") == sender and not pack.get("paid") and await asyncio.to_thread(payments.claim, "frontage", ref, paid_id)):
        await say(ctx, sender, "I don't see a completed payment yet. If you paid on the Stripe page, give it a few seconds and say **paid** again.")
        return
    pack["paid"] = paid_id
    save(ctx, f"pack:{ref}", pack)
    await pack_paid(ctx, sender, "card, checked with Stripe")


async def pack_paid(ctx: Context, sender: str, how: str) -> None:
    a = account(ctx, sender)
    a["credits"] = int(a.get("credits", 0)) + pack_pitches()
    pending = a.pop("pending", None)
    save_account(ctx, sender, a)
    ctx.logger.info(f"pitch pack paid by {how}")
    await say(ctx, sender, f"Payment confirmed ({how}). {pack_pitches()} proof pages are on your account.")
    if pending:
        await start_pitch(ctx, sender, pending)


# ---------- the auditor rechecks a lead right before its proof page ----------

async def recheck_then_pitch(ctx: Context, sender: str, lead: dict) -> None:
    """The finding the list gave is checked again by the Site Auditor, so the page, the message and the
    list tell the same story; the page is started when the recheck comes back."""
    req = AuditRequest(job_id=jobbook.new_id("audit"), url=lead["website"], on_behalf_of=sender_id(sender), recheck_lead=int(lead["n"]))
    await say(ctx, sender, f"Before the page is made, {agent_links('auditor')} is checking {inert(lead['name'])}'s site again, so the page leads with what is true today.")
    await hire(ctx, sender, session_of(ctx), "auditor", req, {"recheck": int(lead["n"]), "lead_name": lead.get("name")})


class in_session:
    """Act inside the designer's chat (its session) while handling another agent's message."""

    def __init__(self, ctx: Context, session: Optional[str]):
        self.ctx, self.session, self.before = ctx, session, None

    def __enter__(self):
        if self.session and hasattr(self.ctx, "_session"):
            self.before = self.ctx._session
            self.ctx._session = UUID(self.session)
        return self.ctx

    def __exit__(self, *exc):
        if self.session and hasattr(self.ctx, "_session"):
            self.ctx._session = self.before
        return False


async def after_recheck(ctx: Context, job: dict, r: AuditResult) -> None:
    n = job.get("recheck")
    with in_session(ctx, job.get("session")):
        if r.recheck_status == "fixed":
            await say(ctx, job["user"], (r.recheck_text or "That site looks fixed now, so I didn't make a page and nothing was charged.") + " Pick another lead from the list, or say **more** for the next ones.")
            return
        if r.recheck_text:
            await say(ctx, job["user"], r.recheck_text)
        await plan(ctx, job["user"], f"pitch {n}")


async def designer_op(ctx: Context, sender: str, body: dict) -> None:
    """The designer's own work in the web API: profile, send kit, "I sent it", "won"."""
    try:
        r = await brain_async("/api/agent/designer", {"senderId": sender_id(sender), **body}, timeout=14, retries=1)
    except BrainError:
        await say(ctx, sender, "I couldn't reach my service just now. Please try that again in a moment.")
        return
    await say(ctx, sender, r.get("text") or "I couldn't find that page among yours. Say **how are my pitches?** to see them.")


async def handle_selection(ctx: Context, sender: str, sel: dict, text: str) -> bool:
    action = sel.get("action")
    a = account(ctx, sender)
    if action == "search":
        url = (sel.get("url") or "").strip()
        if url and not (sel.get("niche") or "").strip():
            await dispatch(ctx, sender, {"to": "auditor", "job": {"url": url}, "say": f"It is checking {url} the way a visitor's browser loads it."})
        else:
            await plan(ctx, sender, text, {"action": "search", "offer": sel.get("offer"), "niche": sel.get("niche"), "city": sel.get("city")})
        return True
    if action == "audit":
        url = (sel.get("url") or "").strip()
        if not url:
            await say(ctx, sender, "Which website should I score? Paste its address, like joesplumbing.com.")
        else:
            await dispatch(ctx, sender, {"to": "auditor", "job": {"url": url}, "say": f"It is checking {url} the way a visitor's browser loads it."})
        return True
    if action == "intake":
        await say(ctx, sender, "Tell me what you sell and where, and I'll find businesses whose sites are letting them down.", ("custom", cards.intake_form()))
        return True
    if action == "pick_lead":
        m = re.match(r"lead-(\d+)$", str(sel.get("lead") or sel.get("ref") or ""))
        lead = (a.get("leads") or {}).get(m.group(1)) if m else None
        if not lead:
            await plan(ctx, sender, f"pitch {m.group(1)}" if m else text)
            return True
        await say(
            ctx,
            sender,
            f"{inert(lead['name'])}: {lead['reason']}. Shall I make the proof page?",
            ("review", cards.confirm_pitch(lead["name"], lead.get("host") or "no website", lead.get("reason"), cost_line(a), f"lead-{lead['n']}", lead.get("contact"))),
        )
        return True
    if action == "confirm_pitch":
        ref = str(sel.get("ref") or sel.get("lead") or "")
        m = re.match(r"lead-(\d+)$", ref)
        lead = (a.get("leads") or {}).get(m.group(1)) if m else None
        if lead and lead.get("website"):
            await recheck_then_pitch(ctx, sender, lead)
        else:
            await plan(ctx, sender, f"pitch {m.group(1)}" if m else f"redesign {ref or sel.get('url', '')}")
        return True
    if action == "redesign":
        url = sel.get("url") or sel.get("ref")
        if url:
            await start_pitch(ctx, sender, {"url": url, "say": f"It is opening {url} on a phone in a real Chrome browser and measuring it. The proof page link comes in a few seconds; the redesign takes a few minutes, and its steps will show up here as they happen."})
            return True
        return False
    if action == "buy_pack":
        await request_pack_payment(ctx, sender)
        return True
    if action == "save_profile":
        fields = {k: str(sel.get(k))[:300] for k in ("name", "portfolio", "price", "timeline", "payment", "logo") if sel.get(k) not in (None, "")}
        await designer_op(ctx, sender, {"op": "profile_save", "fields": fields})
        return True
    if action == "skip_profile":
        await say(ctx, sender, "No problem. Your pages go out without a name for now. Whenever you like, tell me in a sentence, like \"my name is Dana Reyes\" or \"set my price to $1,500\".")
        return True
    if action in ("kit", "sent", "won"):
        slug = str(sel.get("slug") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{10,40}", slug):
            await plan(ctx, sender, "how are my pitches?")
            return True
        await designer_op(ctx, sender, {"op": action, "slug": slug, "all": bool(sel.get("all"))})
        return True
    if action == "no_pack":
        a.pop("pending", None)
        save_account(ctx, sender, a)
        await say(ctx, sender, "No problem. Lead search and site scores stay free: name another niche or city, or paste a website to score.")
        return True
    if action == "cancel":
        await say(ctx, sender, "Okay, I didn't make it. Pick another lead, or say **more** for the next ones.")
        return True
    if action == "status":
        await plan(ctx, sender, "how are my pitches?")
        return True
    return False


@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ack(ctx, sender, msg)
    new_turn(ctx, sender)  # the person wrote: a new bubble in ASI:One
    text = chat_text(msg)
    if not text:
        return
    track_shipmas_user(ctx, sender)
    a = account(ctx, sender)
    if a.get("last_session") != session_of(ctx):
        a["last_session"] = session_of(ctx)  # where pushed news (an owner's answer) goes
        save_account(ctx, sender, a)
    sel = parse_selection(text) or prose_selection(text)
    if sel and await handle_selection(ctx, sender, sel, text):
        return
    if re.fullmatch(r"\s*(i\s+)?(have\s+)?(just\s+)?paid[.!]?\s*|\s*done paying\s*", text, re.I):
        await check_card_payment(ctx, sender)
        return
    await plan(ctx, sender, text)


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


# ---------- results from the specialists ----------

def remember_leads(ctx: Context, user: str, leads: list) -> None:
    a = account(ctx, user)
    a["leads"] = {str(l.n): {"n": l.n, "name": l.name, "host": l.host, "reason": l.reason, "image": l.image, "website": l.website, "contact": l.contact} for l in leads}
    save_account(ctx, user, a)


@scout_jobs.on_message(LeadSearchResult)
async def on_leads(ctx: Context, sender: str, r: LeadSearchResult):
    job = jobbook.accept(ctx.storage, r.job_id, sender)  # only the scout this job went to, only once
    if job:
        await deliver_leads(ctx, job, r)


async def deliver_leads(ctx: Context, job: dict, r: LeadSearchResult) -> None:
    ctx.logger.info(f"scout result {r.job_id} kind={r.kind} leads={len(r.leads)} ms={r.elapsed_ms}")
    if r.leads:
        remember_leads(ctx, job["user"], r.leads)
        acc = account(ctx, job["user"])
        free = None if acc.get("owner") else pitches_left(acc)[0]
        # the swarm: the auditor scores the leads' own sites at the same time, while the designer reads the list
        sites = [l for l in r.leads if l.website and l.host and not DIRECTORY_HOSTS.search(l.host)][:AUDIT_BATCH]
        text = with_news(job, r.text)
        if sites:
            # one list: the auditor's scores are filled in next to each lead when they arrive
            text += f"\n\n{agent_links('auditor')} is scoring the {len(sites)} website{'s' if len(sites) != 1 else ''} on this list now; each score appears next to its lead in a few seconds."
        await to_user(ctx, job, card_message(text, "carousel", cards.leads_carousel(r, free)))
        if sites:
            await audit_batch(ctx, job, sites, with_news(job, r.text))
    elif r.kind == "clarify":
        await to_user(ctx, job, card_message(with_news(job, r.text), "custom", cards.intake_form()))
    else:
        await to_user(ctx, job, text_message(with_news(job, r.text)))


AUDIT_BATCH = 3
DIRECTORY_HOSTS = re.compile(r"(^|\.)(homeadvisor|angi|angieslist|yelp|facebook|fb|instagram|thumbtack|nextdoor|bbb|houzz|porch|yellowpages|linktr)\.", re.I)


async def audit_batch(ctx: Context, job: dict, leads: list, text: str = "") -> None:
    """Hire the auditor for several leads at once; one combined message when all scores are in."""
    batch_id = jobbook.new_id("batch")
    ids = []
    for lead in leads:
        req = AuditRequest(job_id=jobbook.new_id("audit"), url=lead.website, on_behalf_of=sender_id(job["user"]))
        await hire(ctx, job["user"], job.get("session"), "auditor", req, {"batch": batch_id, "quiet": True, "lead": lead.n})
        ids.append(req.job_id)
    save(ctx, f"batch:{batch_id}", {"user": job["user"], "session": job.get("session"), "jobs": ids, "results": {}, "at": time.time(), "sent": False, "text": text[:12000]})
    list_add(ctx, "batches_active", batch_id, 20)


def with_scores(text: str, scores: dict) -> str:
    """The leads list with each site's score added to its lead's first line ("· site score 42/100")."""
    out = []
    for line in text.split("\n"):
        m = re.match(r"^\*\*(\d+)\. ", line)
        sc = scores.get(m.group(1)) if m else None
        out.append(f"{line} · site score {sc}" if sc else line)
    return "\n".join(out)


async def send_batch(ctx: Context, batch_id: str, batch: dict) -> None:
    """The leads list again, now with the auditor's score next to each lead: one list, ranked by the
    reason a business is a lead; the score is a second opinion, never a second ranking."""
    if batch.get("sent") or not batch.get("results"):
        return
    batch["sent"] = True
    save(ctx, f"batch:{batch_id}", batch)
    scores = {}
    for x in batch["results"].values():
        scores[str(x["lead"])] = f"{x['score']}/100" if x.get("score") is not None else "not checked"
    base = batch.get("text") or ""
    text = with_scores(base, scores) if base else "\n".join(f"- #{k}: site score {v}" for k, v in scores.items())
    text += f"\n\nSite scores from {agent_links('auditor')}, checked the way a visitor's browser loads each site."
    cur = turn_card(ctx, batch["user"], batch.get("session"))
    card = None
    if cur and cur["kind"] == "carousel" and (cur["payload"].get("items") or []) and all(str(i.get("id", "")).startswith("lead-") for i in cur["payload"]["items"]):
        card = cur["payload"]
        for it in card["items"]:
            sc = scores.get(str(it["id"]).split("-", 1)[1])
            if sc and "site score" not in (it.get("subtitle") or ""):
                it["subtitle"] = f"{it.get('subtitle') or ''} · site score {sc}"[:90]
    # this message replaces the list in the bubble: the list's own line leaves the turn's log
    drop_last_step(ctx, batch["user"], batch.get("session"))
    message = card_message(text, "carousel", card) if card else text_message(text)
    await send_in_session(ctx, batch["user"], message, batch.get("session"))


@audit_jobs.on_message(AuditResult)
async def on_audit(ctx: Context, sender: str, r: AuditResult):
    if r.kind == "payment_required":
        return
    job = jobbook.accept(ctx.storage, r.job_id, sender)
    if not job:
        return
    if job.get("recheck"):
        await after_recheck(ctx, job, r)
        return
    if job.get("batch"):
        batch = load(ctx, f"batch:{job['batch']}")
        if not batch or batch.get("sent"):
            return
        batch["results"][r.job_id] = {"lead": job.get("lead"), "host": r.host, "score": r.score, "grade": r.grade, "finding": r.findings[0].evidence if r.findings else None}
        save(ctx, f"batch:{job['batch']}", batch)
        if len(batch["results"]) >= len(batch["jobs"]):
            await send_batch(ctx, job["batch"], batch)
        return
    await deliver_audit(ctx, job, r)


async def deliver_audit(ctx: Context, job: dict, r: AuditResult) -> None:
    ctx.logger.info(f"audit result {r.job_id} {r.host} score={r.score}")
    if r.kind != "audit":
        await to_user(ctx, job, text_message(with_news(job, r.text)))
        return
    tail = "\n\nTap **Make the proof page with a redesign** to show the owner their site today next to a better one."
    await to_user(ctx, job, card_message(with_news(job, r.text + tail), "detail", cards.audit_detail(r)))


@studio_jobs.on_message(RedesignUpdate)
async def on_redesign(ctx: Context, sender: str, u: RedesignUpdate):
    # only the studio this job went to; "started" once, and one terminal update (ready or failed)
    job = jobbook.accept(ctx.storage, u.job_id, sender, u.stage)
    if job:
        await deliver_redesign(ctx, u.job_id, job, u)


def refund(ctx: Context, job_id: str, user: str) -> None:
    a = account(ctx, user)
    if jobbook.refund_once(ctx.storage, job_id, a):
        save_account(ctx, user, a)


async def profile_ask(job: dict) -> Optional[dict]:
    """The designer's profile, when this is the moment to ask for it (once, at their first proof page)."""
    try:
        r = await brain_async("/api/agent/designer", {"senderId": job["sid"], "op": "profile_ask"}, timeout=6, retries=0)
    except BrainError:
        return None
    return (r.get("profile") or {}) if r.get("ask") else None


def pack_moment(ctx: Context, user: str) -> Optional[str]:
    """Right after a strong proof page, when the free pages are nearly gone: the pack, once per page."""
    a = account(ctx, user)
    if a.get("owner"):
        return None
    free, paid = pitches_left(a)
    if paid > 0 or free > 1:
        return None
    left = "This was your last free proof page." if free == 0 else "You have 1 free proof page left."
    return f"{left} A pitch pack adds {pack_pitches()} more for ${pack_usd()} in FET, and they never expire."


async def deliver_redesign(ctx: Context, job_id: str, job: dict, u: RedesignUpdate) -> None:
    """For an update already accepted by jobbook.accept for its stage."""
    ctx.logger.info(f"studio update {job_id} stage={u.stage} slug={u.slug}")
    if u.stage == "started":
        if u.slug:
            job = load(ctx, f"job:{job_id}") or job
            job["slug"] = u.slug
            save(ctx, f"job:{job_id}", job)
        if u.reused or not u.slug:  # the same page as before, or nothing made: the page is not charged
            refund(ctx, job_id, job["user"])
        if u.slug:
            ask = await profile_ask(job)
            if ask is not None:
                text = with_news(job, u.text) + "\n\nWhile the redesign is built: who should the owner see as the sender? Your name, portfolio and starting price make the page an offer from a real person, not an anonymous link. Fill in the card, or just tell me (\"my name is Dana Reyes, sites from $1,500\")."
                await to_user(ctx, job, card_message(text, "custom", cards.profile_form(u.link, ask.get("name"))))
            else:
                await to_user(ctx, job, card_message(with_news(job, u.text), "custom", cards.pitch_card(u, done=False)))
        else:
            await to_user(ctx, job, text_message(with_news(job, u.text)))
    elif u.stage == "progress":
        if u.draft_image:
            await to_user(ctx, job, card_message(u.text, "custom", cards.draft_card(u)))
        elif u.text:
            await to_user(ctx, job, text_message(u.text))
    elif u.stage == "ready":
        if not job.get("slug") and u.reused:
            refund(ctx, job_id, job["user"])  # the same page as before is not charged again
        if not job.get("slug") and u.text:
            # a page made earlier and already redesigned: the full pitch (link, findings, email) at once
            text = f"{with_news(job, u.text)}\n\nThe redesign is already on the page, next to the site as it is today."
        else:
            text = f"**The redesign for {inert(u.name or u.host) or 'your lead'} is ready.** The proof page now shows the site today next to the rebuilt version: [open it]({u.link}). Send the owner the email above; I'll tell you when they open it or answer."
        if u.kit_text and u.kit_text[:40] not in text:
            text += f"\n\n{u.kit_text}"
        else:
            reach = channels_line(u.contact_channels)
            if reach and "Where to send it" not in text and "Contact form" not in text:
                text += f"\n\n**Where to send it:** {reach}"
        if u.edit_link and u.page_url and u.edit_link not in text:
            text += f"\n\nBefore you send it, you can adjust the redesign in your private editor: [Edit before you send]({u.edit_link}). That link is only for you, so don't forward it to the business. The link to send the owner is the proof page: {u.page_url}"
        offer = pack_moment(ctx, job["user"])
        if offer:
            text += f"\n\n{offer}"
        await to_user(ctx, job, card_message(text, "custom", cards.pitch_card(u, done=True, pack_offer=offer)))
    elif u.stage == "failed":
        if not job.get("slug") and not u.slug:
            refund(ctx, job_id, job["user"])
        await to_user(ctx, job, text_message(u.text or "The proof page didn't work out this time. Please try again in a moment."))


# ---------- Frontage pays the studio (buyer side) ----------

@buyer.on_message(RequestPayment)
async def on_invoice(ctx: Context, sender: str, req: RequestPayment):
    """The studio invoices each proof page it made for Frontage. Pay only the studio, only for a job we
    hired it for, only once, only up to MAX_INVOICE_FET, and only in FET on the configured network."""
    job_id = (req.metadata or {}).get("job_id") or ""
    job = load(ctx, f"job:{job_id}") if job_id else None
    funds = next((f for f in req.accepted_funds if f.payment_method == "fet_direct" and f.currency == "FET"), None)
    wallet_to = (req.metadata or {}).get("provider_agent_wallet") or req.recipient
    problem = None
    if sender != specialist("studio"):
        problem = "not our studio"
    elif not job or job.get("to") != "studio":
        problem = "no such job"
    elif job.get("paid_tx"):
        problem = "already paid"
    elif not funds or float(funds.amount) > max_invoice_fet():
        problem = "amount or currency not accepted"
    elif (req.metadata or {}).get("fet_network") != "stable-testnet":
        problem = "settlements between our agents run on the testnet only"
    if problem:
        ctx.logger.info(f"invoice {req.reference} for {job_id} refused: {problem}")
        await ctx.send(sender, RejectPayment(reason=problem))
        return
    try:
        tx = await asyncio.to_thread(payments.pay_fet, agent.wallet, str(wallet_to), funds.amount, req.reference)
    except Exception as e:
        ctx.logger.error(f"invoice {req.reference} payment failed: {e}")
        await ctx.send(sender, RejectPayment(reason="payment could not be sent; will retry on the next invoice"))
        return
    job["paid_tx"] = tx
    save(ctx, f"job:{job_id}", job)
    ctx.logger.info(f"paid studio {funds.amount} test FET for {job_id} ({req.reference}) tx={tx}")
    await ctx.send(sender, payments.commit_for(req, tx, wallet()))


@buyer.on_message(CompletePayment)
async def on_invoice_done(ctx: Context, sender: str, msg: CompletePayment):
    ctx.logger.info(f"studio confirmed payment {str(msg.transaction_id)[:16]}")


@buyer.on_message(CancelPayment)
async def on_invoice_cancel(ctx: Context, sender: str, msg: CancelPayment):
    ctx.logger.warning(f"studio cancelled payment {str(msg.transaction_id)[:16]}: {msg.reason}")


# ---------- the designer pays Frontage (seller side) ----------

@seller.on_message(CommitPayment)
async def on_pack_commit(ctx: Context, sender: str, msg: CommitPayment):
    """The designer paid for a pitch pack: by card (the Stripe Checkout session must be paid, made for
    this pack request and this sender) or in FET (the transfer must carry this request's reference as
    memo, be newer than the request and reach our wallet). Each payment unlocks one pack, once."""
    pack = load(ctx, f"pack:{msg.reference}") if payments.owns("frontage", msg.reference) else None
    if not pack or pack.get("user") != sender or pack.get("paid"):
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason="No pitch pack is waiting for this payment."))
        return
    ok, how = False, ""
    if msg.funds.payment_method == "stripe":
        try:
            r = await brain_async("/api/agent/checkout", {"op": "verify", "senderId": sender_id(sender), "checks": [{"id": msg.transaction_id, "reference": msg.reference}]}, timeout=10)
            ok, how = bool(r.get("paid")), "card, checked with Stripe"
        except BrainError:
            ok, how = False, "Stripe could not be reached"
    elif msg.funds.payment_method == "fet_direct":
        if not pack.get("fet"):
            ok, how = False, "no FET price was quoted for this request"
        else:
            status, why = await asyncio.to_thread(payments.settle, "frontage", pack, msg.transaction_id, msg.reference)
            if status == "review":
                ctx.logger.warning(f"pack payment {msg.reference} held for review: {why}")
                await say(ctx, sender, f"Your payment arrived, but {why}. It is held for a manual check and nothing is lost: the pitch pack is added as soon as it is confirmed. Your free features keep working meanwhile.")
                return
            ok = status == "ok"
            how = "FET, checked on-chain" if ok else why
    if ok and msg.funds.payment_method == "stripe" and not await asyncio.to_thread(payments.claim, "frontage", msg.reference, msg.transaction_id):
        ok, how = False, "this payment was already used"
    if not ok:
        await ctx.send(sender, CancelPayment(transaction_id=msg.transaction_id, reason=f"Payment not verified{': ' + how if how else ''}."))
        await say(ctx, sender, "I couldn't confirm that payment, so nothing was added. If you paid by card, finish the checkout and say **paid**.")
        return
    pack["paid"] = msg.transaction_id
    save(ctx, f"pack:{msg.reference}", pack)
    await ctx.send(sender, CompletePayment(transaction_id=msg.transaction_id))
    await pack_paid(ctx, sender, how)


@seller.on_message(RejectPayment)
async def on_pack_reject(ctx: Context, sender: str, msg: RejectPayment):
    a = account(ctx, sender)
    a.pop("pending", None)
    save_account(ctx, sender, a)
    await say(ctx, sender, "No problem, nothing was charged. Lead search and site scores stay free.")


# ---------- reliability: specialists that do not answer ----------
#
# The timer only notices late jobs and nudges Frontage itself with a message; the retry or the direct
# run happens in that message's own handler, which reads the job afresh. A long call inside the timer
# could act on a job state read before the specialist's answer arrived.

class Nudge(Model):
    job_id: str
    action: str  # retry | direct | watch


async def run_directly(ctx: Context, job_id: str, job: dict) -> None:
    """The same job without the specialist agent, so the designer still gets an answer."""
    req = job.get("req") or {}
    try:
        if job["to"] == "scout":
            body = {"senderId": job["sid"], "job": {"op": req.get("op"), "niche": req.get("niche"), "city": req.get("city"), "offer": req.get("offer"), "offerText": req.get("offer_text"), "count": req.get("count"), "filter": req.get("filter")}}
            if req.get("plan_json"):
                body["job"]["plan"] = json.loads(req["plan_json"])
            r = await brain_async("/api/agent/scout", body, timeout=58 if req.get("op") == "plan" else 17, retries=0)
            await deliver_leads(ctx, job, result_from(job_id, r))
        elif job["to"] == "auditor":
            body = {"url": req.get("url")}
            if job.get("recheck"):
                body.update(senderId=job["sid"], recheckLead=job["recheck"])
            r = await brain_async("/api/agent/audit", body, timeout=15, retries=0)
            if job.get("recheck"):
                await after_recheck(ctx, job, audit_from(job_id, r))
            else:
                await deliver_audit(ctx, job, audit_from(job_id, r))
        elif job["to"] == "studio":
            body = {"senderId": job["sid"], "waitMs": 8000}
            if req.get("url"):
                body["url"] = req["url"]
            else:
                body["target"] = json.loads(req.get("target_json") or "{}")
            r = await brain_async("/api/agent/studio", body, timeout=15, retries=0)
            stage = "started" if r.get("slug") else "failed"
            accepted = jobbook.accept(ctx.storage, job_id, job["expect_from"], stage)  # as if from the studio, once
            if accepted:
                await deliver_redesign(ctx, job_id, accepted, update_from(job_id, r, stage))
            if r.get("slug"):
                j = load(ctx, f"job:{job_id}") or job
                j["watch"] = True
                save(ctx, f"job:{job_id}", j)
    except BrainError:
        await to_user(ctx, job, text_message("That took longer than it should and my service is not answering right now. Please send the same request again in a minute."))


@agent.on_message(Nudge)
async def on_nudge(ctx: Context, sender: str, n: Nudge):
    if sender != str(ctx.agent.address):
        return
    job = load(ctx, f"job:{n.job_id}")
    if not job or not job.get("expect_from"):
        return
    if n.action == "retry" and not job.get("done"):
        cls = {"scout": LeadSearchRequest, "auditor": AuditRequest}.get(job["to"])
        if cls:
            await ctx.send(job["expect_from"], cls(**job["req"]))
            ctx.logger.warning(f"{job['to']} did not answer job {n.job_id}; asked again")
    elif n.action == "direct" and not job.get("done") and not job.get("started"):
        ctx.logger.warning(f"{job['to']} did not answer job {n.job_id}; running it directly")
        if job["to"] != "studio":
            job["done"] = True
            save(ctx, f"job:{n.job_id}", job)
        await run_directly(ctx, n.job_id, job)
    elif n.action == "watch" and job.get("watch") and not job.get("terminal"):
        try:
            r = await brain_async("/api/agent/studio", {"senderId": job["sid"], "op": "status", "slug": job.get("slug")}, timeout=8, retries=0)
        except BrainError:
            return
        if r.get("design") == "ready":
            accepted = jobbook.accept(ctx.storage, n.job_id, job["expect_from"], "ready")
            if accepted:
                await deliver_redesign(ctx, n.job_id, accepted, update_from(n.job_id, r, "ready"))


async def watchdog(ctx: Context):
    """Quick pass, no network calls: which jobs are late, and what to do about each."""
    me = str(ctx.agent.address)
    active = load(ctx, "jobs_active", [])
    keep = []
    for job_id in active:
        job = load(ctx, f"job:{job_id}")
        if not job or not job.get("expect_from"):
            continue
        age = time.time() - float(job.get("sent") or 0)
        if job.get("watch"):
            if job.get("terminal") or age > 15 * 60:
                continue
            if time.time() - float(job.get("nudged") or 0) > 25:
                job["nudged"] = time.time()
                save(ctx, f"job:{job_id}", job)
                await ctx.send(me, Nudge(job_id=job_id, action="watch"))
            keep.append(job_id)
            continue
        if job.get("done") or job.get("started"):
            continue
        if job.get("quiet"):  # part of a batch: the batch goes out with what arrived
            if age < 60:
                keep.append(job_id)
            continue
        wait = float(job.get("wait") or (STUDIO_WAIT_S if job.get("to") == "studio" else SPECIALIST_WAIT_S))
        if age < wait:
            keep.append(job_id)
            continue
        if job.get("tries", 1) < 2 and job.get("to") != "studio":
            job["tries"] = 2
            job["sent"] = time.time() - wait / 2  # half a wait more for the retry
            save(ctx, f"job:{job_id}", job)
            await ctx.send(me, Nudge(job_id=job_id, action="retry"))
            keep.append(job_id)
        elif not job.get("direct"):
            job["direct"] = True
            save(ctx, f"job:{job_id}", job)
            await ctx.send(me, Nudge(job_id=job_id, action="direct"))
            keep.append(job_id)  # stays listed so a direct studio run can be watched
        elif age < 20 * 60:
            keep.append(job_id)
    list_drop(ctx, "jobs_active", [j for j in active if j not in keep])
    batches = load(ctx, "batches_active", [])
    still = []
    for batch_id in batches:
        batch = load(ctx, f"batch:{batch_id}")
        if not batch or batch.get("sent"):
            continue
        if time.time() - float(batch.get("at") or 0) > 40:
            await send_batch(ctx, batch_id, batch)  # what arrived in time; nothing if none did
            continue
        still.append(batch_id)
    list_drop(ctx, "batches_active", [b for b in batches if b not in still])


# ---------- news from the proof pages, pushed to the designer ----------

async def proof_page_news(ctx: Context):
    """An owner answered on a proof page, or opened it for the first time: tell the designer now, in the
    chat they last used. Each answer is taken once by the web API; each first open is announced once."""
    by_sid = {}
    for addr in load(ctx, "designers", []):
        a = account(ctx, addr)
        if time.time() - float(a.get("pitch_at") or 0) < 10 * 24 * 3600:  # day-7 follow-ups included
            by_sid[sender_id(addr)] = addr
    if not by_sid:
        return
    try:
        r = await brain_async("/api/agent/news", {"senderIds": list(by_sid)[:50]}, timeout=15, retries=0)
    except BrainError:
        return
    for e in r.get("events") or []:
        addr = by_sid.get(e.get("senderId"))
        if not addr:
            continue
        session = account(ctx, addr).get("last_session")
        name = inert(e.get("name")) or "A business"
        if e["kind"] == "answer" and e.get("response") == "want" and not e.get("fromSender"):
            text = f"**{name} wants the new site.** The owner tapped \"I want this\" on your proof page." + (f" Contact: {inert(e['contact'], links=True)}." if e.get("contact") else "") + (f" They wrote: \"{inert(e['comment'])}\"" if e.get("comment") else "") + (f" ({int(e['others'])} other answer{'s' if int(e['others']) != 1 else ''} on the page.)" if e.get("others") else "") + "\n\nNext step: write to them today with your price and two times you can talk; the proof page stays up for them."
            reach = channels_line([c for c in e.get("reachChannels") or [] if isinstance(c, dict)])
            if reach:
                text += f"\n\nTheir own published contacts: {reach}"
            if e.get("edit") and e.get("download"):
                text += f"\n\nTo hand the site over, adjust it in your editor ([edit the site]({e['edit']})) and then [download the site]({e['download']}) as files. Both links are private to you, so don't forward them."
            await send_in_session(ctx, addr, card_message(text, "custom", cards.owner_answer_card(e)), session)
        elif e["kind"] == "answer" and not e.get("fromSender"):
            await send_in_session(ctx, addr, text_message(f"{name} tapped \"Not interested\" on your proof page." + (f" They wrote: \"{inert(e['comment'])}\"" if e.get("comment") else "") + " Say **more** for the next businesses on your list."), session)
        elif e["kind"] == "removed":
            await send_in_session(ctx, addr, text_message(f"The owner of {name} asked to take their proof page down, so it is removed."), session)
        elif e["kind"] == "hot" and not load(ctx, f"hot:{e['slug']}:{e.get('day')}"):
            save(ctx, f"hot:{e['slug']}:{e.get('day')}", time.time())
            text = f"**{name} opened your proof page {int(e.get('opensToday') or 2)} times today.** This is a good moment to reach out" + (f": call {inert(e['phone'], links=True)}." if e.get("phone") else ".") + f" [See the page]({e['link']})."
            if e.get("script"):
                text += "\n\n**30-second call script**\n\n" + "\n".join(f"> {inert(line, links=True)}" for line in str(e["script"]).split("\n"))
            await send_in_session(ctx, addr, text_message(text), session)
        elif e["kind"] == "followup" and not load(ctx, f"fu:{e['slug']}:{e.get('day')}"):
            save(ctx, f"fu:{e['slug']}:{e.get('day')}", time.time())
            day = int(e.get("day") or 3)
            lead = f"It's day {day} since your proof page for {name} went out and they haven't answered." + (" Here is a follow-up with a new angle, not a plain bump:" if day == 3 else " Here is a short last note; after this, let it rest:")
            text = lead + (f"\n\n{e['draft']}" if e.get("draft") else "") + f"\n\n[The page]({e['link']}). You send it yourself; tap **I sent it** in your pipeline when you do."
            await send_in_session(ctx, addr, text_message(text), session)
        elif e["kind"] == "remind" and not load(ctx, f"remind:{e['slug']}:{time.strftime('%Y-%m-%d')}"):
            save(ctx, f"remind:{e['slug']}:{time.strftime('%Y-%m-%d')}", time.time())
            text = f"**{name} asked to be reminded about the redesign today.** Good moment to follow up." + (f" The best way to reach them: {inert(e['channel'], links=True)}." if e.get("channel") else "") + (f"\n\n{e['draft']}" if e.get("draft") else "") + f"\n\n[The page]({e['link']})"
            await send_in_session(ctx, addr, text_message(text), session)
        elif e["kind"] == "opened" and not load(ctx, f"opened:{e['slug']}"):
            save(ctx, f"opened:{e['slug']}", time.time())
            secs = int(e.get("seconds") or 0)
            await send_in_session(ctx, addr, text_message(f"**{name} opened your proof page**" + (f" and spent {secs} s on it" if secs >= 5 else "") + f". [See it]({e['link']}). I'll tell you if they answer."), session)


async def keep_wallet_funded(ctx: Context):
    # Frontage's own wallet only settles with the studio, on the testnet
    if await asyncio.to_thread(payments.top_up_from_faucet, wallet()):
        ctx.logger.info("wallet topped up from the testnet faucet")


# Agentverse hosted agents may have at most two interval handlers: one timer runs all three jobs.
@agent.on_interval(period=10.0)
async def timer(ctx: Context):
    await watchdog(ctx)
    now = time.time()
    if now - float(load(ctx, "news_at", 0) or 0) >= 30:
        save(ctx, "news_at", now)
        await proof_page_news(ctx)
    if now - float(load(ctx, "warm_at", 0) or 0) >= 6 * 3600:
        # the suggested prompts' searches are kept ready, so a tap on one answers at once
        save(ctx, "warm_at", now)
        try:
            await brain_async("/api/agent/warm", {}, timeout=8, retries=0)
        except BrainError:
            pass
    if now - float(load(ctx, "wallet_at", 0) or 0) >= 600:
        save(ctx, "wallet_at", now)
        await keep_wallet_funded(ctx)


agent.include(chat, publish_manifest=True)
agent.include(scout_jobs, publish_manifest=True)
agent.include(audit_jobs, publish_manifest=True)
agent.include(studio_jobs, publish_manifest=True)
agent.include(seller, publish_manifest=True)
agent.include(buyer, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
