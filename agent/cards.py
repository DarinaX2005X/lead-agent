"""
ASI:One Interactive Cards for the Frontage agents (card_protocol_version "1"), following
https://innovationlab.fetch.ai/resources/docs/interactive-cards/asi-interactive-cards.

Selections carry an "action" plus short, distinctive ids (lead-3, a URL), so they read back the same
whether ASI:One sends the tap as JSON (direct chat) or retells it in prose (planner-routed).
"""

from typing import Optional

from common import defang

OFFERS = [
    {"value": "website", "label": "Websites and redesigns"},
    {"value": "seo", "label": "SEO and Google ranking"},
    {"value": "booking", "label": "Online booking"},
    {"value": "reviews", "label": "Reviews and reputation"},
    {"value": "other", "label": "Something else for local businesses"},
]

REASON_LABELS = {
    "no_website": "No website",
    "site_unreachable": "Site down",
    "no_https": "Not secure",
    "no_viewport_meta": "Not built for phones",
    "stale_copyright": "Outdated",
    "no_online_booking": "No online booking",
    "no_title": "No page title",
    "no_meta_description": "Invisible on Google",
    "builder_template": "Template site",
    "flash_or_legacy": "Very old build",
    "no_click_to_call": "No tap-to-call",
    "low_rating": "Low rating",
    "few_reviews": "Few reviews",
}


def intake_form(offer: Optional[str] = None, niche: Optional[str] = None, city: Optional[str] = None, title: str = "Find businesses that need you") -> dict:
    """What the designer sells, the kind of business and the city; or one website to score."""
    def field(name, kind, label, placeholder, default=None, options=None):
        f = {"type": "input", "name": name, "kind": kind, "label": label, "placeholder": placeholder}
        if default:
            f["default"] = default
        if options:
            f["options"] = options
        return f

    return {
        "root": {
            "type": "section",
            "title": title,
            "subtitle": "I check each business's own website and keep the ones with a reason you can point to.",
            "children": [
                field("offer", "select", "What you sell", "Choose one", offer or "website", OFFERS),
                field("niche", "text", "Kind of business", "plumbers, dentists, hair salons", niche),
                field("city", "text", "City", "Phoenix, AZ", city),
                {"type": "button", "label": "Find businesses", "primary": True, "action": {"selection": {"action": "search"}}},
                {"type": "divider"},
                field("url", "text", "Or one website to score", "azroofbusters.com"),
                {"type": "button", "label": "Score this website", "action": {"selection": {"action": "audit"}, "bypass_required_validation": True}},
            ],
        }
    }


def leads_carousel(result, free_left: Optional[int]) -> dict:
    """One card per lead: the site on a phone, rating, the one checkable reason, and a tap to pitch it."""
    items = []
    for lead in result.leads[:10]:
        facts = []
        if lead.rating is not None:
            facts.append(f"{lead.rating:.1f}★ ({lead.reviews or 0})")
        facts.append(lead.host or "no website")
        items.append(
            {
                "id": f"lead-{lead.n}",
                "image": lead.image or "",
                "title": f"{lead.n}. {lead.name}"[:80],
                "subtitle": " · ".join(facts)[:90],
                "badges": [{"label": REASON_LABELS.get(lead.reason_id, "Needs work"), "variant": "warning"}] + ([{"label": reach_label(lead), "variant": "info" if lead.contact_direct else "warning"}] if lead.contact_best else []),
                "secondary_text": (lead.reason[:120] + (f" Reach them: {lead.contact_best}" if lead.contact_best else ""))[:200],
                "primary_cta": {"label": "Make proof page", "selection": {"action": "pick_lead", "lead": f"lead-{lead.n}"}},
            }
        )
    for it in items:
        if not it["image"]:
            del it["image"]
    sub = f"Found by Frontage Scout: {result.total_found} businesses and their sites checked, {result.total_qualified} with something to fix."
    if free_left is not None:
        sub += f" {free_left} free proof page{'s' if free_left != 1 else ''} left."
    return {"title": f"{result.niche.capitalize() if result.niche else 'Businesses'} in {result.city or ''}".strip()[:80], "subtitle": sub[:160], "items": items}


def reach_label(lead) -> str:
    """The best channel as a short badge: "Email", "Contact form", "Instagram DM", or "Phone only"."""
    best = (lead.contact_best or "").split(":")[0]
    return best if lead.contact_direct else "Phone only"


def confirm_pitch(name: str, where: str, reason: Optional[str], cost_line: str, ref: str, contact: Optional[str] = None) -> dict:
    """Confirmation before the slow step: a real browser visit, the proof page and the redesign."""
    rows = [{"label": "Business", "value": name[:80]}, {"label": "Site", "value": where[:80]}]
    if reason:
        rows.append({"label": "Why", "value": reason[:120]})
    if contact:
        rows.append({"label": "Reach them", "value": contact[:140]})
    rows += [
        {"label": "What happens", "value": "Opened on a phone in a real Chrome, measured, then rebuilt as a live page"},
        {"label": "Time", "value": "Link in about 10 s, redesign in a few minutes"},
        {"label": "Cost", "value": cost_line[:100]},
    ]
    return {
        "title": "Make the proof page?",
        "summary_rows": rows,
        "approve_cta": {"label": "Make it", "primary": True, "selection": {"action": "confirm_pitch", "ref": ref}},
        "reject_cta": {"label": "Not now", "selection": {"action": "cancel", "ref": ref}},
    }


def buy_pack(price_usd: str, q: Optional[dict], pitches: int, stripe_ok: bool) -> dict:
    """The pitch pack before any payment. q is the FET quote (None when no rate is available)."""
    if q and q.get("rate"):
        fet = f"{q['fet']} FET (${price_usd} at ${q['rate']:.4f} per FET today)"
    elif q:
        fet = f"{q['fet']} test FET on the Dorado testnet"
    else:
        fet = "FET price unavailable right now"
    pay = [f"${price_usd} by card (Stripe test mode)"] if stripe_ok else []
    pay.append(fet)
    rows = [
        {"label": "Proof pages", "value": f"{pitches} more, each with a phone capture, a redesign and the email"},
        {"label": "Price", "value": " or ".join(pay)[:140]},
        {"label": "Expiry", "value": "None: proof pages you buy never expire"},
        {"label": "Still free", "value": "Lead search, site scores and pitch tracking"},
    ]
    return {
        "title": "Your free proof pages are used up",
        "summary_rows": rows,
        "approve_cta": {"label": "Get the pitch pack", "primary": True, "selection": {"action": "buy_pack"}},
        "reject_cta": {"label": "Not now", "selection": {"action": "no_pack"}},
    }


def audit_detail(a, can_redesign: bool = True, intake: bool = True) -> dict:
    rows = [{"label": "Homepage HTML checks", "value": f"{a.score}/100 ({a.grade})" if a.score is not None else "not measured"}]
    if a.load_ms is not None:
        rows.append({"label": "Server sends the page in", "value": f"{a.load_ms / 1000:.1f} s"})
    if a.https is not None:
        rows.append({"label": "Secure (HTTPS)", "value": "yes" if a.https else "no"})
    if a.built_for_phones is not None:
        rows.append({"label": "Mobile viewport set", "value": "yes" if a.built_for_phones else "no"})
    if a.copyright_year:
        rows.append({"label": "Footer year", "value": str(a.copyright_year)})
    for i, f in enumerate(a.findings[:5], 1):
        rows.append({"label": f"Finding {i}", "value": f.evidence[:140]})
    rows.append({"label": "Checked by", "value": "Frontage Site Auditor"})
    card = {"title": a.host or "Website", "summary_rows": rows, "ctas": []}
    if a.image:
        card["hero_image"] = a.image
    if can_redesign and a.url:
        card["ctas"].append({"label": "Make the proof page with a redesign", "primary": True, "selection": {"action": "redesign", "url": a.url}})
    if intake:
        card["ctas"].append({"label": "Find businesses that need me", "selection": {"action": "intake"}})
    return card


def pitch_card(u, done: bool, pack_offer: Optional[str] = None) -> dict:
    """The proof page as it is now: today's capture (and the redesign once ready) with the link."""
    children = [{"type": "heading", "value": (u.name or u.host or "Proof page")[:80], "level": 2}]
    if u.before_image and u.after_image:
        children.append(
            {
                "type": "group",
                "direction": "row",
                "gap": 12,
                "children": [
                    {"type": "group", "direction": "column", "gap": 4, "children": [{"type": "text", "value": "Today", "style": "muted"}, {"type": "image", "src": u.before_image, "alt": "The site today on a phone", "aspect_ratio": "9:19"}]},
                    {"type": "group", "direction": "column", "gap": 4, "children": [{"type": "text", "value": "Could be", "style": "muted"}, {"type": "image", "src": u.after_image, "alt": "The redesign on a phone", "aspect_ratio": "9:19"}]},
                ],
            }
        )
    elif u.before_image:
        children.append({"type": "image", "src": u.before_image, "alt": "The site today on a phone", "aspect_ratio": "9:19"})
    if u.readings:
        children.append({"type": "text", "value": "Lead with: " + u.readings[0][:200], "style": "emphasis"})
    if not done:
        children.append({"type": "badge", "label": "Redesign in progress", "variant": "info"})
    if u.link:
        children.append({"type": "button", "label": "Open the proof page", "primary": True, "action": {"redirect": u.link}})
    if done and getattr(u, "contact_channels", None):
        c = u.contact_channels[0]
        label = {"email": "Email", "form": "Contact form", "whatsapp": "WhatsApp", "instagram": "Instagram DM", "facebook": "Facebook message", "linkedin": "LinkedIn", "phone": "Phone"}.get(c.get("kind"), "")
        if label:
            value = "" if c.get("kind") == "form" else f": {defang(str(c.get('value') or ''))[:100]}"
            children.append({"type": "text", "value": f"Send it by: {label}{value}"[:200], "style": "emphasis"})
    if done and getattr(u, "edit_link", None):
        children.append({"type": "button", "label": "Edit before you send", "action": {"redirect": u.edit_link}})
        children.append({"type": "text", "value": "The editor link is private to you: don't forward it. Send the owner the proof page link.", "style": "muted"})
    if done and getattr(u, "slug", None):
        children.append({"type": "button", "label": "I sent it", "action": {"selection": {"action": "sent", "slug": u.slug}}})
        children.append({"type": "button", "label": "All messages for this lead", "action": {"selection": {"action": "kit", "slug": u.slug, "all": True}}})
    if done and pack_offer:
        children.append({"type": "text", "value": pack_offer[:200], "style": "muted"})
        children.append({"type": "button", "label": "Get the pitch pack", "action": {"selection": {"action": "buy_pack"}}})
    children.append({"type": "button", "label": "How are my pitches?", "action": {"selection": {"action": "status"}}})
    children.append({"type": "text", "value": "Captured and rebuilt by Frontage Studio" + (", checked by Frontage Site Auditor" if u.readings else ""), "style": "muted"})
    return {"root": {"type": "section", "title": "Proof page" + (" with the redesign" if done else ""), "children": children}}


def draft_card(u) -> dict:
    """The redesign's latest rendered draft while the studio is still improving it."""
    children = [{"type": "heading", "value": (u.name or u.host or "Redesign")[:80], "level": 2}]
    if u.before_image:
        children.append(
            {
                "type": "group",
                "direction": "row",
                "gap": 12,
                "children": [
                    {"type": "group", "direction": "column", "gap": 4, "children": [{"type": "text", "value": "Today", "style": "muted"}, {"type": "image", "src": u.before_image, "alt": "The site today on a phone", "aspect_ratio": "9:19"}]},
                    {"type": "group", "direction": "column", "gap": 4, "children": [{"type": "text", "value": "Latest draft", "style": "muted"}, {"type": "image", "src": u.draft_image, "alt": "The latest draft on a phone", "aspect_ratio": "9:19"}]},
                ],
            }
        )
    else:
        children.append({"type": "image", "src": u.draft_image, "alt": "The latest draft on a phone", "aspect_ratio": "9:19"})
    children.append({"type": "badge", "label": "Still improving", "variant": "info"})
    children.append({"type": "text", "value": "Frontage Studio is building it now", "style": "muted"})
    if u.link:
        children.append({"type": "button", "label": "Watch it on the proof page", "action": {"redirect": u.link}})
    return {"root": {"type": "section", "title": "The redesign, in progress", "children": children}}


def owner_answer_card(e: dict) -> dict:
    """An owner tapped "I want this": who, how to reach them, what they wrote, and the next step."""
    children = [{"type": "heading", "value": f"{e.get('name') or 'The owner'} wants the new site"[:80], "level": 2}, {"type": "badge", "label": "I want this", "variant": "success"}]
    if e.get("contact"):
        children.append({"type": "text", "value": f"Contact: {e['contact']}"[:300], "style": "emphasis"})
    if e.get("comment"):
        children.append({"type": "text", "value": f"They wrote: \u201c{defang(e['comment'])}\u201d"[:640]})
    if e.get("others"):
        children.append({"type": "text", "value": f"{int(e['others'])} other answer{'s' if int(e['others']) != 1 else ''} on the page", "style": "muted"})
    children.append({"type": "text", "value": "Next step: reply today with your price and two times you can talk.", "style": "muted"})
    if e.get("link"):
        children.append({"type": "button", "label": "Open the proof page", "primary": True, "action": {"redirect": e["link"]}})
    if e.get("edit"):
        children.append({"type": "button", "label": "Edit the site", "action": {"redirect": e["edit"]}})
    if e.get("download"):
        children.append({"type": "button", "label": "Download site", "action": {"redirect": e["download"]}})
    if e.get("edit") or e.get("download"):
        children.append({"type": "text", "value": "The edit and download links are private to you.", "style": "muted"})
    children.append({"type": "button", "label": "How are my pitches?", "action": {"selection": {"action": "status"}}})
    return {"root": {"type": "section", "title": "Owner answered", "children": children}}


def profile_form(link: Optional[str] = None, name: Optional[str] = None) -> dict:
    """Asked once, when the first proof page is made: who the owner sees as the sender, and the offer."""

    def field(key, label, placeholder, default=None):
        f = {"type": "input", "name": key, "kind": "text", "label": label, "placeholder": placeholder}
        if default:
            f["default"] = default
        return f

    children = []
    if link:
        children.append({"type": "button", "label": "Open the proof page", "action": {"redirect": link}})
    children += [
        {"type": "text", "value": "The owner sees this on every proof page. Fill in what you like; all of it is optional and you can change it later in a sentence.", "style": "muted"},
        field("name", "Your name", "Dana Reyes", name),
        field("portfolio", "Portfolio link", "https://dana.studio"),
        field("price", "Sites start at (USD)", "1500"),
        field("timeline", "Usual timeline", "2 to 3 weeks"),
        field("payment", "Your payment link for deposits", "https://buy.stripe.com/..."),
        field("logo", "Logo link (optional)", "https://dana.studio/logo.png"),
        {"type": "button", "label": "Save", "primary": True, "action": {"selection": {"action": "save_profile"}}},
        {"type": "button", "label": "Skip for now", "action": {"selection": {"action": "skip_profile"}, "bypass_required_validation": True}},
    ]
    return {"root": {"type": "section", "title": "Your details on the proof page", "children": children}}
