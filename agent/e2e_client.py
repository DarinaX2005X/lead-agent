"""
End-to-end checks through Fetch's own network, the way ASI:One and other agents reach the Frontage agents.

A throwaway client agent registers a mailbox on Agentverse with the API key, then talks to the hosted
agents: it sends chat text, "taps" interactive cards by sending back the selection JSON (what ASI:One
sends when a user talks to an agent directly), pays testnet FET with the Agent Payment Protocol from its
own faucet-funded wallet, and prints every message with its timing.

  python e2e_client.py chat <agent> "<text>"     one chat turn with frontage|scout|auditor|studio
  python e2e_client.py designer                  the whole designer flow with Frontage: vague intro ->
                                                 intake form -> leads carousel -> pick a lead -> confirm ->
                                                 proof page -> redesign ready
  python e2e_client.py audit-site "<url>"        Frontage: score a site, then tap "make the proof page"
  python e2e_client.py pack                      use up the free proof pages, buy the pitch pack in test FET,
                                                 then make one more proof page from the pack
  python e2e_client.py hire-auditor "<url>"      another agent hires the auditor (typed protocol); past the
                                                 free audits it pays per audit in test FET
  python e2e_client.py hire-studio "<url>"       another agent hires the studio (typed protocol) and pays first
  python e2e_client.py replay                    pays the auditor once, then tries to reuse the same
                                                 transaction for a second audit (must be refused)

Env: AGENTVERSE_API_KEY and the agent addresses (AGENT_ADDRESS, SCOUT_ADDRESS, AUDITOR_ADDRESS,
STUDIO_ADDRESS), e.g. `set -a; . ../../.env; set +a`. --as <n> picks one of five client identities
(their addresses are on the agents' ignore list, so tests never count as users). Exit code 0 = passed.
"""

import asyncio
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Agent, Context, Protocol
from uagents.mailbox import AgentverseConnectRequest, register_in_agentverse
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, MetadataContent, TextContent, chat_protocol_spec
from uagents_core.contrib.protocols.payment import CancelPayment, CompletePayment, RequestPayment, payment_protocol_spec
from uagents_core.registration import RegistrationRequest

sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("FET_NETWORK", "testnet")
import payments  # noqa: E402
from models import AuditRequest, AuditResult, RedesignRequest, RedesignUpdate, audit_protocol_name, protocol, studio_protocol_name  # noqa: E402

KEY = os.environ["AGENTVERSE_API_KEY"]
TARGETS = {
    "frontage": os.environ.get("AGENT_ADDRESS", ""),
    "scout": os.environ.get("SCOUT_ADDRESS", ""),
    "auditor": os.environ.get("AUDITOR_ADDRESS", ""),
    "studio": os.environ.get("STUDIO_ADDRESS", ""),
}
args = sys.argv[1:]
who = "1"
if "--as" in args:
    i = args.index("--as")
    who = args[i + 1]
    del args[i : i + 2]
SCENARIO = args[0] if args else "designer"


def client_seed(n: str) -> str:
    return f"frontage-e2e-{n}:" + hashlib.sha256(KEY.encode()).hexdigest()[:32]


client = Agent(name=f"frontage-e2e-{who}", seed=client_seed(who), port=int(os.getenv("E2E_PORT", "8011")), mailbox=True)
chat = Protocol(spec=chat_protocol_spec)
buyer = Protocol(spec=payment_protocol_spec, role="buyer")
audit_jobs = protocol(audit_protocol_name)
studio_jobs = protocol(studio_protocol_name)
inbox: asyncio.Queue = asyncio.Queue()
T0 = time.perf_counter()
failures = []
sent_sessions: set = set()  # every reply must come back in the session (chat) the request was sent in
foreign_sessions: list = []


def stamp() -> str:
    return f"{time.perf_counter() - T0:6.1f}s"


def show(kind: str, sender: str, body: str) -> None:
    name = next((k for k, v in TARGETS.items() if v == sender), sender[:14])
    print(f"\n[{stamp()}] <- {name} {kind}\n{body}", flush=True)


@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
    await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
    text = " ".join(c.text for c in msg.content if isinstance(c, TextContent))
    card = None
    for c in msg.content:
        if isinstance(c, MetadataContent) and (c.metadata or {}).get("card_protocol_version") == "1":
            card = {"kind": c.metadata.get("card_kind"), "payload": json.loads(c.metadata.get("card_payload") or "{}")}
    same = str(ctx.session) in sent_sessions
    if not same and sent_sessions:
        foreign_sessions.append(str(ctx.session))
    show("chat" + (f" + {card['kind']} card" if card else "") + ("" if same else " [different session]"), sender, text[:1500] + (f"\n  card: {json.dumps(card['payload'])[:700]}" if card else ""))
    if same or SCENARIO == "listen":  # a late message for an earlier chat (or a backlog before we sent) is shown, not used
        await inbox.put(("chat", sender, {"text": text, "card": card, "same": same}))


@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


@buyer.on_message(RequestPayment)
async def on_request(ctx: Context, sender: str, msg: RequestPayment):
    meta = msg.metadata or {}
    show("RequestPayment", sender, f"{[(f.amount, f.currency, f.payment_method) for f in msg.accepted_funds]} recipient={msg.recipient} network={meta.get('fet_network')} memo={meta.get('memo')} usd={meta.get('price_usd')} rate={meta.get('fet_usd_rate')} ref={msg.reference}")
    await inbox.put(("request", sender, msg))


@buyer.on_message(CompletePayment)
async def on_complete(ctx: Context, sender: str, msg: CompletePayment):
    show("CompletePayment", sender, str(msg.transaction_id))
    await inbox.put(("complete", sender, msg))


@buyer.on_message(CancelPayment)
async def on_cancel(ctx: Context, sender: str, msg: CancelPayment):
    show("CancelPayment", sender, f"{msg.transaction_id}: {msg.reason}")
    await inbox.put(("cancel", sender, msg))


@audit_jobs.on_message(AuditResult)
async def on_audit(ctx: Context, sender: str, msg: AuditResult):
    show("AuditResult", sender, f"kind={msg.kind} score={msg.score} grade={msg.grade} findings={len(msg.findings)}\n{msg.text[:600]}")
    await inbox.put(("audit", sender, msg))


@studio_jobs.on_message(RedesignUpdate)
async def on_update(ctx: Context, sender: str, msg: RedesignUpdate):
    show("RedesignUpdate", sender, f"stage={msg.stage} slug={msg.slug} before={bool(msg.before_image)} after={bool(msg.after_image)}\n{msg.text[:500]}")
    await inbox.put(("update", sender, msg))


client.include(chat)
client.include(buyer)
client.include(audit_jobs)
client.include(studio_jobs)


# ---------- helpers for scenarios ----------

async def send_text(ctx: Context, target: str, text: str) -> float:
    print(f"\n[{stamp()}] -> {target}: {text}", flush=True)
    sent_sessions.add(str(ctx.session))
    await ctx.send(TARGETS[target], ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type="text", text=text)]))
    return time.perf_counter()


async def wait_for(pred, timeout: float, what: str):
    """Next inbox item that matches pred(kind, sender, body); others are kept for later waits."""
    deadline = time.perf_counter() + timeout
    skipped = []
    try:
        while True:
            left = deadline - time.perf_counter()
            if left <= 0:
                failures.append(f"timed out waiting for {what}")
                print(f"\n!! timed out after {timeout:.0f} s waiting for {what}", flush=True)
                return None
            try:
                item = await asyncio.wait_for(inbox.get(), timeout=left)
            except asyncio.TimeoutError:
                continue
            if pred(*item):
                return item
            skipped.append(item)
    finally:
        for it in skipped:
            inbox.put_nowait(it)


def expect(cond: bool, what: str) -> None:
    print(f"   {'PASS' if cond else 'FAIL'} {what}", flush=True)
    if not cond:
        failures.append(what)


def card_of(item, kind=None):
    if not item or item[0] != "chat":
        return None
    c = item[2].get("card")
    return c if c and (kind is None or c["kind"] == kind) else None


async def pay(ctx: Context, req: RequestPayment, target_name: str) -> str:
    """Pay a RequestPayment in test FET from this client's wallet, with the reference as memo.
    A request on mainnet is never paid by this test client."""
    if (req.metadata or {}).get("fet_network") != "stable-testnet":
        raise RuntimeError("the agent asks for mainnet FET; the test client pays on the testnet only")
    funds = next(f for f in req.accepted_funds if f.payment_method == "fet_direct")
    wallet_to = (req.metadata or {}).get("provider_agent_wallet") or req.recipient
    print(f"\n[{stamp()}] paying {funds.amount} test FET to {wallet_to[:16]}... memo={req.reference}", flush=True)
    tx = await asyncio.to_thread(payments.pay_fet, client.wallet, wallet_to, funds.amount, req.reference)
    print(f"[{stamp()}] tx {tx}", flush=True)
    await ctx.send(TARGETS[target_name], payments.commit_for(req, tx, str(client.wallet.address())))
    return tx


def first_chat_after(t_sent: float):
    return lambda k, s, b: k == "chat"


# ---------- scenarios ----------

async def scenario_chat(ctx: Context):
    target, text = args[1], args[2]
    t = await send_text(ctx, target, text)
    first = await wait_for(lambda k, s, b: k == "chat", 20, "a reply")
    expect(first is not None and time.perf_counter() - t < 20, "first reply under 20 s")
    await wait_for(lambda k, s, b: False, float(os.getenv("E2E_LINGER", "25")), "more messages (optional)")
    failures[:] = [f for f in failures if "optional" not in f]


async def scenario_designer(ctx: Context):
    # 1. a vague, real introduction: the reply must answer it (no stock list) and offer the intake form
    t = await send_text(ctx, "frontage", "Hi, I'm a full stack dev and I want more freelance clients. Where do I start?")
    r = await wait_for(lambda k, s, b: k == "chat", 20, "reply to the introduction")
    expect(r is not None and time.perf_counter() - t < 20, "intro answered under 20 s")
    form = card_of(r, "custom")
    expect(form is not None and "Find businesses" in json.dumps(form["payload"]), "intake form card shown")
    expect(r is not None and "I sell websites, find plumbers" not in r[2]["text"], "answer is not the stock example list")
    # 2. fill the form: what I sell, the niche, the city
    sel = {"action": "search", "offer": "website", "niche": os.getenv("E2E_NICHE", "roofers"), "city": os.getenv("E2E_CITY", "Mesa, AZ"), "url": ""}
    t = await send_text(ctx, "frontage", json.dumps(sel))
    first = await wait_for(lambda k, s, b: k == "chat", 20, "what Frontage is doing now")
    expect(first is not None and time.perf_counter() - t < 20, f"progress message under 20 s ({time.perf_counter() - t:.1f} s)")
    leads = await wait_for(lambda k, s, b: card_of((k, s, b), "carousel") is not None, 120, "the leads carousel")
    expect(leads is not None, f"leads carousel from the scout ({time.perf_counter() - t:.1f} s after the form)")
    if not leads:
        return
    items = card_of(leads)["payload"]["items"]
    expect(all(it.get("secondary_text") for it in items), "every lead has its checkable reason")
    expect(not re.search(r"Plumbers? in [A-Z]|Near Me", leads[2]["text"]), "no unnamed listings among the leads")
    if "scoring" in leads[2]["text"]:  # the auditor scores the listed sites in parallel, into the same list
        scores = await wait_for(lambda k, s, b: k == "chat" and "· site score" in b["text"], 45, "the site scores in the list")
        expect(scores is not None and card_of(scores, "carousel") is not None, f"one list: scores filled in next to the leads ({time.perf_counter() - t:.1f} s after the form)")
    # 3. tap the first lead that has a website, then confirm
    pick = next((it for it in items if "no website" not in it.get("subtitle", "")), items[0])
    t = await send_text(ctx, "frontage", json.dumps(pick["primary_cta"]["selection"]))
    review = await wait_for(lambda k, s, b: card_of((k, s, b), "review") is not None, 20, "the confirmation card")
    expect(review is not None and time.perf_counter() - t < 20, "confirmation before the slow step")
    if not review:
        return
    t = await send_text(ctx, "frontage", json.dumps(card_of(review)["payload"]["approve_cta"]["selection"]))
    recheck = await wait_for(lambda k, s, b: k == "chat" and "checking" in b["text"] and "again" in b["text"], 20, "the auditor's recheck")
    expect(recheck is not None, "Site Auditor rechecks the finding before the page")
    page = await wait_for(lambda k, s, b: k == "chat" and re.search(r"\]\(https?://[^)]+/p/[A-Za-z0-9_-]+", b["text"]), 60, "the proof page link")
    expect(page is not None, f"proof page from the studio ({time.perf_counter() - t:.1f} s after confirming)")
    if page and card_of(page, "custom") and "Your details" in json.dumps(card_of(page)["payload"]):
        print("   (the profile form came with the first page)")
    def is_ready(k, s, b):
        c = card_of((k, s, b), "custom")
        # in this chat's own session: a redesign from an earlier run lands in its own, older chat
        return c is not None and b.get("same") and "with the redesign" in c["payload"].get("root", {}).get("title", "")

    ready = await wait_for(is_ready, float(os.getenv("E2E_READY_WAIT", "420")), "the redesign")
    expect(ready is not None, f"redesign ready, with the before/after card ({time.perf_counter() - t:.0f} s after confirming)")
    if ready:
        expect("You send these yourself" in ready[2]["text"], "the send kit comes with the ready redesign")


async def scenario_designer_tools(ctx: Context):
    """The profile, the pipeline by stage, the send kit and "I sent it", on this client's own pages."""
    t = await send_text(ctx, "frontage", "set my price to $1,200 and my timeline is 2 weeks")
    r = await wait_for(lambda k, s, b: k == "chat", 20, "the profile answer")
    expect(r is not None and "$1,200" in r[2]["text"] and time.perf_counter() - t < 20, "profile saved from a sentence")
    t = await send_text(ctx, "frontage", "How are my pitches?")
    r = await wait_for(lambda k, s, b: k == "chat", 20, "the pipeline")
    card = card_of(r, "custom")
    expect(r is not None and "by stage" in r[2]["text"] and card is not None, "pipeline by stage with its card")
    expect(r is not None and "/api/agent/export?t=" in r[2]["text"], "CSV export link in the pipeline")
    sels = [b["action"]["selection"] for b in _buttons(card["payload"]["root"]) if "selection" in b.get("action", {})] if card else []
    kit = next((x for x in sels if x.get("action") == "kit"), None)
    if kit:
        await send_text(ctx, "frontage", json.dumps(kit))
        r = await wait_for(lambda k, s, b: k == "chat", 20, "the send kit")
        expect(r is not None and "You send these yourself" in r[2]["text"], "send kit for a page")
    sent = next((x for x in sels if x.get("action") == "sent"), None)
    if sent:
        await send_text(ctx, "frontage", json.dumps(sent))
        r = await wait_for(lambda k, s, b: k == "chat", 20, "the sent answer")
        expect(r is not None and "Noted" in r[2]["text"], "I sent it is recorded")


def _buttons(node):
    out = [node] if node.get("type") == "button" else []
    for k in node.get("children") or []:
        out += _buttons(k)
    return out


async def scenario_audit_site(ctx: Context):
    url = args[1] if len(args) > 1 else "https://www.example.com"
    t = await send_text(ctx, "frontage", f"check {url}")
    detail = await wait_for(lambda k, s, b: card_of((k, s, b), "detail") is not None, 40, "the audit card")
    expect(detail is not None, f"audit detail card ({time.perf_counter() - t:.1f} s)")
    if not detail:
        return
    cta = next(c for c in card_of(detail)["payload"]["ctas"] if c["selection"].get("action") == "redesign")
    t = await send_text(ctx, "frontage", json.dumps(cta["selection"]))
    page = await wait_for(lambda k, s, b: k == "chat" and re.search(r"\]\(https?://[^)]+/p/[A-Za-z0-9_-]+", b["text"]), 60, "the proof page link")
    expect(page is not None, f"proof page after the audit ({time.perf_counter() - t:.1f} s)")


async def scenario_pack(ctx: Context):
    sites = ["https://www.example.com", "https://www.example.org", "https://www.example.net", "https://www.iana.org"]
    for url in sites:  # use up the free proof pages (a repeat of the same site is free)
        await send_text(ctx, "frontage", json.dumps({"action": "redesign", "url": url}))
        got = await wait_for(lambda k, s, b: k == "chat" and ("/p/" in b["text"] or card_of((k, s, b), "review") is not None), 60, f"proof page or pack offer for {url}")
        if card_of(got, "review"):
            break
    offer = got if card_of(got, "review") else await wait_for(lambda k, s, b: card_of((k, s, b), "review") is not None, 30, "the pitch pack offer")
    expect(offer is not None and "pack" in json.dumps(card_of(offer)["payload"]).lower(), "pitch pack offered once the free pages are used")
    if not offer:
        return
    await send_text(ctx, "frontage", json.dumps(card_of(offer)["payload"]["approve_cta"]["selection"]))
    req = await wait_for(lambda k, s, b: k == "request", 30, "RequestPayment")
    expect(req is not None, "RequestPayment from Frontage")
    if not req:
        return
    methods = [f.payment_method for f in req[2].accepted_funds]
    print(f"   accepted rails: {methods}")
    await pay(ctx, req[2], "frontage")
    done = await wait_for(lambda k, s, b: k in ("complete", "cancel"), 60, "CompletePayment")
    expect(done is not None and done[0] == "complete", "payment verified on-chain, CompletePayment")
    page = await wait_for(lambda k, s, b: k == "chat" and re.search(r"\]\(https?://[^)]+/p/[A-Za-z0-9_-]+", b["text"]), 60, "the proof page that was waiting")
    expect(page is not None, "the waiting proof page runs from the pack")


async def scenario_hire_auditor(ctx: Context, replay: bool = False):
    url = args[1] if len(args) > 1 else "https://www.example.com"
    paid_tx = None
    for i in range(5):
        job = f"e2e-audit-{uuid4().hex[:8]}"
        t = time.perf_counter()
        await ctx.send(TARGETS["auditor"], AuditRequest(job_id=job, url=url))
        got = await wait_for(lambda k, s, b: (k == "audit" and b.job_id == job and b.kind != "payment_required") or (k == "request" and (b.metadata or {}).get("job_id") == job), 40, f"audit {i + 1}")
        if not got:
            return
        if got[0] == "audit":
            expect(got[2].score is not None, f"free audit {i + 1}: {got[2].score}/100 in {time.perf_counter() - t:.1f} s")
            continue
        if paid_tx and replay:
            # reuse the earlier transaction for this new request: must be cancelled
            await ctx.send(TARGETS["auditor"], payments.commit_for(got[2], paid_tx, str(client.wallet.address())))
            c = await wait_for(lambda k, s, b: k in ("complete", "cancel"), 40, "the replay verdict")
            expect(c is not None and c[0] == "cancel", f"replayed transaction refused ({c[2].reason if c and c[0] == 'cancel' else 'accepted!'})")
            return
        paid_tx = await pay(ctx, got[2], "auditor")
        c = await wait_for(lambda k, s, b: k in ("complete", "cancel"), 60, "CompletePayment")
        expect(c is not None and c[0] == "complete", "auditor verified the payment on-chain")
        res = await wait_for(lambda k, s, b: k == "audit" and b.job_id == job and b.kind != "payment_required", 40, "the paid audit")
        expect(res is not None and res[2].score is not None, "paid audit delivered")
        if not replay:
            return


async def scenario_hire_studio(ctx: Context):
    url = args[1] if len(args) > 1 else "https://www.example.com"
    job = f"e2e-studio-{uuid4().hex[:8]}"
    await ctx.send(TARGETS["studio"], RedesignRequest(job_id=job, url=url))
    req = await wait_for(lambda k, s, b: k == "request" and (b.metadata or {}).get("job_id") == job, 30, "the studio's RequestPayment")
    expect(req is not None, "studio asks to be paid first")
    if not req:
        return
    await pay(ctx, req[2], "studio")
    c = await wait_for(lambda k, s, b: k in ("complete", "cancel"), 60, "CompletePayment")
    expect(c is not None and c[0] == "complete", "studio verified the payment on-chain")
    started = await wait_for(lambda k, s, b: k == "update" and b.job_id == job and b.stage in ("started", "ready", "failed"), 60, "the started update")
    expect(started is not None and started[2].slug is not None, "proof page started")
    ready = await wait_for(lambda k, s, b: k == "update" and b.job_id == job and b.stage in ("ready", "failed"), float(os.getenv("E2E_READY_WAIT", "420")), "the redesign")
    expect(ready is not None and ready[2].stage == "ready" and ready[2].after_image, "redesign ready with the after image")


async def scenario_listen(ctx: Context):
    """Send nothing; print what the agents push on their own (an owner's answer, a finished redesign)."""
    want = os.getenv("E2E_EXPECT", "")
    got = await wait_for(lambda k, s, b: k == "chat" and want.lower() in b["text"].lower(), float(os.getenv("E2E_LINGER", "90")), f"a pushed message{' with ' + repr(want) if want else ''}")
    expect(got is not None, "a message pushed by the agent without being asked")


SCENARIOS = {
    "listen": scenario_listen,
    "chat": scenario_chat,
    "designer": scenario_designer,
    "tools": scenario_designer_tools,
    "audit-site": scenario_audit_site,
    "pack": scenario_pack,
    "hire-auditor": scenario_hire_auditor,
    "hire-studio": scenario_hire_studio,
    "replay": lambda ctx: scenario_hire_auditor(ctx, replay=True),
}


@client.on_event("startup")
async def start(ctx: Context):
    print(f"client {client.address} wallet {client.wallet.address()} scenario={SCENARIO}", flush=True)
    res = await register_in_agentverse(
        request=AgentverseConnectRequest(user_token=KEY, agent_type="mailbox"),
        identity=client._identity,
        prefix=client._prefix,
        agentverse=client.agentverse,
        agent_details=RegistrationRequest(address=client.address, name=client.name, endpoints=client._endpoints, protocols=list(client.protocols.keys())),
    )
    print(f"mailbox registration: {res.success}", flush=True)
    if SCENARIO in ("pack", "hire-auditor", "hire-studio", "replay"):
        if payments.balance_fet(str(client.wallet.address())) < 6:
            await asyncio.to_thread(payments.top_up_from_faucet, str(client.wallet.address()), 6)
            await asyncio.sleep(6)
        print(f"client balance: {payments.balance_fet(str(client.wallet.address())):.2f} test FET", flush=True)
    await asyncio.sleep(3)

    async def run():
        try:
            await SCENARIOS[SCENARIO](ctx)
        except Exception as e:  # report and fail rather than hang
            failures.append(f"scenario crashed: {e!r}")
            print(f"!! {e!r}", flush=True)
        if foreign_sessions:
            print(f"   note: {len(foreign_sessions)} message(s) arrived for an earlier chat of this client (late results of an earlier run land in their own session)")
        print(f"\n== {SCENARIO}: {'PASSED' if not failures else 'FAILED: ' + '; '.join(failures)} ({stamp()})", flush=True)
        await asyncio.sleep(1)
        os._exit(0 if not failures else 1)

    asyncio.create_task(run())


if __name__ == "__main__":
    if SCENARIO == "addresses":  # the five client identities, for MS_IGNORE_SENDERS
        from uagents_core.identity import Identity

        print(",".join(Identity.from_seed(client_seed(str(n)), 0).address for n in range(1, 6)))
        sys.exit(0)
    client.run()
