"""
Typed messages between the Frontage agents, published in each agent's protocol manifest so any other
agent can hire the scout, the auditor or the studio directly. Same idea as SharedAgentState in the
official fetch-hackathon-quickstarter, split per job so each specialist has its own contract.

Every request carries a job_id that the reply repeats. on_behalf_of is the requester's own pseudonymous
id for its end user; the specialists honour it only from partner agents (otherwise the id is derived
from the requester's address).
"""

from typing import List, Optional

from uagents import Model, Protocol


# ---------- scout: find businesses whose website is losing them customers ----------

class LeadSearchRequest(Model):
    job_id: str
    op: str = "search"  # search | plan | more | filter | text
    niche: Optional[str] = None  # "plumbers", or for op "plan" the person's own words ("any, prefer tech")
    city: Optional[str] = None  # "Phoenix, AZ", or for op "plan" several ("Astana, Almaty")
    offer: str = "website"  # website | seo | booking | reviews | other
    offer_text: Optional[str] = None  # the seller's own words, "websites"
    count: int = 5
    filter: Optional[str] = None  # no_website | no_online_booking | low_rating | not_mobile | old_site
    text: Optional[str] = None  # op == "text": a free-text request
    plan_json: Optional[str] = None  # op == "plan": cities and kinds in priority order, when already planned
    assumed_offer: bool = False
    on_behalf_of: Optional[str] = None


class Lead(Model):
    n: int
    place_id: str
    name: str
    website: Optional[str] = None
    host: Optional[str] = None
    phone: Optional[str] = None
    rating: Optional[float] = None
    reviews: Optional[int] = None
    maps_url: Optional[str] = None
    reason_id: str
    reason: str  # one checkable sentence: "Footer still says © 2016"
    others: List[str] = []
    opener: str = ""  # a first line for a cold email, built only on the reason
    image: Optional[str] = None  # the site on a phone-sized screen
    contact: str = ""  # where to reach them, best channel first: "Email: joe@acme.example · then Instagram DM: @acme"
    contact_best: Optional[str] = None  # "Email: joe@acme.example", "Contact form", "Instagram DM: @acme", "Phone: …"
    contact_direct: bool = False  # an email, form, social account or WhatsApp, not only a phone


class LeadSearchResult(Model):
    job_id: str
    ok: bool
    kind: str  # leads | clarify | error
    text: str  # Markdown, ready for a chat
    leads: List[Lead] = []
    niche: Optional[str] = None
    city: Optional[str] = None
    offer_text: Optional[str] = None
    total_found: int = 0
    total_qualified: int = 0
    shown_from: int = 0
    has_more: bool = False
    elapsed_ms: int = 0


# ---------- auditor: score any website with evidence ----------

class AuditRequest(Model):
    job_id: str
    url: str
    on_behalf_of: Optional[str] = None
    recheck_lead: Optional[int] = None  # Frontage, right before a proof page: check lead #n of on_behalf_of's list again


class Finding(Model):
    id: str
    severity: float  # 0..1
    evidence: str


class AuditResult(Model):
    job_id: str
    ok: bool
    kind: str  # audit | clarify | error | payment_required
    text: str
    url: Optional[str] = None
    host: Optional[str] = None
    reachable: bool = False
    score: Optional[int] = None  # 0-100, higher is healthier
    grade: Optional[str] = None  # A-F
    findings: List[Finding] = []
    https: Optional[bool] = None
    built_for_phones: Optional[bool] = None
    copyright_year: Optional[int] = None
    load_ms: Optional[int] = None
    image: Optional[str] = None
    recheck_status: Optional[str] = None  # holds | changed | fixed | unverified | none (for recheck_lead)
    recheck_text: Optional[str] = None


# ---------- studio: proof page with a redesign of one business's site ----------

class RedesignRequest(Model):
    job_id: str
    url: Optional[str] = None  # any public website
    target_json: Optional[str] = None  # or a lead from the scout, as Frontage's planner resolved it
    business_name: Optional[str] = None
    on_behalf_of: Optional[str] = None


class RedesignUpdate(Model):
    job_id: str
    ok: bool
    stage: str  # started | progress | ready | failed | payment_required
    kind: str = ""
    text: str = ""
    slug: Optional[str] = None
    link: Optional[str] = None  # the requester's own link to the proof page
    page_url: Optional[str] = None  # the clean link for the email
    name: Optional[str] = None
    host: Optional[str] = None
    before_image: Optional[str] = None  # today's site on a phone, captured in a real Chrome
    after_image: Optional[str] = None  # the redesign's first screen
    readings: List[str] = []
    email_subject: Optional[str] = None
    email_body: Optional[str] = None
    reused: bool = False
    price_fet: Optional[str] = None
    steps: List[str] = []  # progress: what the redesign studio has just finished, in its own words
    draft_image: Optional[str] = None  # progress: the first rendered draft's screen, when there is one
    edit_link: Optional[str] = None  # ready: the requester's private editor for the redesign, never for the business
    download_link: Optional[str] = None  # ready: the site as files, for the hand-over
    contact: Optional[str] = None  # ready: where to send the proof page, best channel first (only what the business published)
    contact_channels: List[dict] = []  # the same as data: [{"kind", "value", "url"}], rendered by the agents through inert()
    outreach_channel: Optional[str] = None  # ready: the channel the first message below is written for
    outreach_text: Optional[str] = None  # ready: a first message with the public proof page; the designer sends it
    kit_text: Optional[str] = None  # ready: the send kit (a message per channel, call script, flyer), Markdown already escaped


# ---------- closer: the proposal after an owner says "I want this" ----------

class ProposalRequest(Model):
    job_id: str
    op: str = "draft"  # draft | adjust | send | show
    slug: str
    text: Optional[str] = None  # op adjust: the designer's short message ("price 1800", "remove gallery")
    on_behalf_of: Optional[str] = None  # the designer's ASI:One address, honoured only from PARTNER_AGENTS
    session: Optional[str] = None  # the designer's chat session with that partner, echoed back


class ProposalUpdate(Model):
    job_id: str
    ok: bool
    kind: str  # draft | revised | sent | accepted | clarify | error
    text: str  # Markdown for the designer's chat; names Frontage Closer
    slug: Optional[str] = None
    link: Optional[str] = None  # the owner's private proposal page, after send (only for the designer)
    designer: Optional[str] = None
    session: Optional[str] = None


# Protocols that carry these messages (handlers are attached in each agent).
scout_protocol_name = "FrontageLeadScout"
audit_protocol_name = "FrontageSiteAudit"
studio_protocol_name = "FrontageRedesignStudio"
closer_protocol_name = "FrontageCloser"
PROTOCOL_VERSION = "0.1.0"


def protocol(name: str) -> Protocol:
    return Protocol(name=name, version=PROTOCOL_VERSION)
