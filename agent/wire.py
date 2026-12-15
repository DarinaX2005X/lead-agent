"""
The web API's JSON turned into the typed messages of models.py. Used by each specialist for its own
job and by Frontage when it has to run a job directly because a specialist did not answer.
"""

from models import AuditResult, Finding, Lead, LeadSearchResult, RedesignUpdate


def lead_from(d: dict) -> Lead:
    return Lead(
        n=int(d.get("n") or 0),
        place_id=str(d.get("placeId") or ""),
        name=str(d.get("name") or ""),
        website=d.get("website"),
        host=d.get("host"),
        phone=d.get("phone"),
        rating=d.get("rating"),
        reviews=d.get("reviews"),
        maps_url=d.get("mapsUrl"),
        reason_id=str(d.get("reasonId") or ""),
        reason=str(d.get("reason") or ""),
        others=[str(x) for x in d.get("others") or []],
        opener=str(d.get("opener") or ""),
        image=d.get("image"),
        contact=str(d.get("contact") or ""),
        contact_best=d.get("contactBest"),
        contact_direct=bool(d.get("contactDirect")),
    )


def result_from(job_id: str, r: dict) -> LeadSearchResult:
    return LeadSearchResult(
        job_id=job_id,
        ok=r.get("kind") == "leads",
        kind=str(r.get("kind") or "error"),
        text=str(r.get("text") or "I couldn't finish that search. Please send it again."),
        leads=[lead_from(x) for x in r.get("leads") or []],
        niche=r.get("niche"),
        city=r.get("city"),
        offer_text=r.get("offerText"),
        total_found=int(r.get("totalFound") or 0),
        total_qualified=int(r.get("totalQualified") or 0),
        shown_from=int(r.get("shownFrom") or 0),
        has_more=bool(r.get("hasMore")),
        elapsed_ms=int(r.get("elapsedMs") or 0),
    )


def audit_from(job_id: str, r: dict) -> AuditResult:
    facts = r.get("facts") or {}
    return AuditResult(
        job_id=job_id,
        ok=r.get("kind") == "audit",
        kind=str(r.get("kind") or "error"),
        text=str(r.get("text") or "I couldn't score that site. Please send the address again."),
        url=r.get("url"),
        host=r.get("host"),
        reachable=bool(r.get("reachable")),
        score=r.get("score"),
        grade=r.get("grade"),
        findings=[Finding(id=str(f.get("id")), severity=float(f.get("severity") or 0), evidence=str(f.get("evidence") or "")) for f in r.get("findings") or []],
        https=facts.get("https"),
        built_for_phones=facts.get("builtForPhones"),
        copyright_year=facts.get("copyrightYear"),
        load_ms=facts.get("loadMs"),
        image=r.get("image"),
        recheck_status=(r.get("recheck") or {}).get("status"),
        recheck_text=(r.get("recheck") or {}).get("text"),
    )


def update_from(job_id: str, r: dict, stage: str, price_fet: str = "") -> RedesignUpdate:
    email = r.get("email") or {}
    return RedesignUpdate(
        job_id=job_id,
        ok=bool(r.get("slug")),
        stage=stage,
        kind=str(r.get("kind") or ""),
        text=str(r.get("text") or ""),
        slug=r.get("slug"),
        link=r.get("link"),
        page_url=r.get("pageUrl"),
        name=r.get("name"),
        host=r.get("host"),
        before_image=r.get("before"),
        after_image=r.get("after"),
        readings=[str(x) for x in r.get("readings") or []],
        email_subject=email.get("subject"),
        email_body=email.get("body"),
        reused=bool(r.get("reused")),
        price_fet=price_fet or None,
        edit_link=r.get("edit"),
        download_link=r.get("download"),
        contact=r.get("contact"),
        contact_channels=[{"kind": str(c.get("kind") or ""), "value": str(c.get("value") or "")[:120]} for c in (r.get("contactChannels") or []) if isinstance(c, dict)][:8],
        outreach_channel=(r.get("outreach") or {}).get("channel"),
        outreach_text=(r.get("outreach") or {}).get("text"),
        kit_text=r.get("kit") if isinstance(r.get("kit"), str) else None,
    )
