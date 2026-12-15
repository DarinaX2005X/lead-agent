// Right before a proof page is made, the Site Auditor opens the lead's site again and checks the one
// finding the list gave. The stored lead is brought in line with what it finds now, so the list, the
// proof page and the message tell the same story: the same finding holds (its wording refreshed), a
// stronger one now leads, or the site was fixed and nothing worth a page is left (no page, no charge).
import "server-only";
import type { Signal } from "@/lib/contracts";
import { db } from "@/lib/db";
import { auditSite, type AuditResult } from "@/lib/agent/jobs";
import { latestSearch, rankSignals, type StoredLead } from "@/lib/leads/search";
import { giftLine } from "@/lib/leads/story";
import { knownPlace } from "@/lib/places";
import { bare, md } from "@/lib/agent/format";

export type Recheck = {
  status: "holds" | "changed" | "fixed" | "unverified" | "none";
  reason: string | null; // the finding the page will lead with, as the list says it
  text: string; // one or two sentences for the designer
};

const SITE_FINDINGS = new Set(["site_unreachable", "no_viewport_meta", "stale_copyright", "no_https", "flash_or_legacy", "no_title", "no_meta_description", "builder_template", "no_click_to_call"]);
const lower1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export async function recheckLead(senderId: string, n: number, audit?: AuditResult): Promise<{ recheck: Recheck; audit: AuditResult | null }> {
  const s = await latestSearch(senderId).catch(() => null);
  const lead = s?.leads.find((l) => l.n === n);
  if (!s || !lead) return { recheck: { status: "none", reason: null, text: "" }, audit: null };
  const name = lead.brand ?? (await knownPlace(lead.placeId))?.name ?? "This business";
  // only what the site itself shows can be checked again (not a rating, reviews or a missing site)
  if (!SITE_FINDINGS.has(lead.reason.id)) return { recheck: { status: "none", reason: bare(lead.reason.evidence), text: "" }, audit: null };
  const site = (await knownPlace(lead.placeId))?.website;
  if (!site) return { recheck: { status: "none", reason: bare(lead.reason.evidence), text: "" }, audit: null };
  const a = audit ?? (await auditSite(site));
  // our own visit failed in a way any visitor would not see (a timeout, a firewall): nothing to contradict
  const faults = a.findings.map((f): Signal => ({ id: f.id as Signal["id"], severity: f.severity, evidence: f.evidence, offers: f.for }));
  if (a.kind !== "audit" || (!a.reachable && !faults.length)) {
    return { recheck: { status: "unverified", reason: bare(lead.reason.evidence), text: `${md(name)}'s site did not answer the recheck just now, so the page goes ahead with what the list found.` }, audit: a };
  }
  const now = rankSignals(faults, s.offer);
  if (!now.reason) {
    return {
      recheck: { status: "fixed", reason: null, text: `${md(name)} seems to have fixed what the list found ("${md(bare(lead.reason.evidence))}"), and nothing else on the site is worth a pitch. I didn't make a page and nothing was charged.` },
      audit: a,
    };
  }
  const same = now.reason.id === lead.reason.id;
  const next: StoredLead = { ...lead, reason: now.reason, others: now.others, opener: giftLine({ name, reasonId: now.reason.id, firstName: lead.owner ?? null }) };
  await save(s.id, next);
  return {
    recheck: same
      ? { status: "holds", reason: bare(now.reason.evidence), text: `Rechecked just now, and it still holds: ${md(lower1(bare(now.reason.evidence)))}.` }
      : {
          status: "changed",
          reason: bare(now.reason.evidence),
          text: `Rechecked just now: what the list found ("${md(bare(lead.reason.evidence))}") no longer holds, but this does: ${md(lower1(bare(now.reason.evidence)))}. The proof page and your message lead with that instead.`,
        },
    audit: a,
  };
}

async function save(searchId: string, lead: StoredLead): Promise<void> {
  const rows = (await db()`select leads from searches where id = ${searchId}`.catch(() => [])) as { leads: StoredLead[] }[];
  if (!rows[0]) return;
  const leads = rows[0].leads.map((l) => (l.placeId === lead.placeId ? lead : l));
  await db()`update searches set leads = ${JSON.stringify(leads)}::jsonb where id = ${searchId}`.catch((e) => console.error("recheck not stored", (e as Error).message));
}
