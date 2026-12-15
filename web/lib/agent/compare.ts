// Check public homepages only. No search, proof page, or model call.
import type { AuditResult } from "./jobs";
import { md } from "./format";
import { publicHomepage } from "@/lib/site/homepage";

export const COMPARE_HINT = 'Try "compare johnsonroofingaz.com azroofbusters.com" to check up to five websites without Maps.';

export function comparisonSites(text: string): string[] | null {
  const match = text.trim().match(/^(?:compare|сравни(?:ть)?)(?:\s+|:\s*|$)([\s\S]*)$/iu);
  if (!match) return null;
  const pieces = match[1].split(/[\s,;]+/).filter(x => x && !/^(?:and|vs\.?|и|sites|websites|сайты)$/i.test(x));
  const sites = new Map<string, string>();
  for (const part of pieces) {
    const request = publicHomepage(part);
    if (!request) return [];
    const url = new URL(request);
    const key = url.hostname.replace(/^www\./, "");
    if (!sites.has(key)) sites.set(key, url.href);
  }
  return sites.size >= 2 && sites.size <= 5 ? [...sites.values()] : [];
}

export async function compareSites(sites: string[], audit: (url: string) => Promise<AuditResult>): Promise<string> {
  const rows = await Promise.all(sites.map(async url => {
    const host = new URL(url).hostname;
    const result = await audit(url).catch(() => null);
    const score = result?.reachable && result.kind === "audit" ? result.score : null;
    return { host, score, evidence: result?.findings[0]?.evidence };
  }));
  rows.sort((a,b) => (a.score ?? 101) - (b.score ?? 101));
  const first = rows.find(row => row.score !== null && row.evidence);
  const lines = rows.map(({ host, score, evidence }) => score === null
    ? "**" + host + "** — couldn't verify this homepage. No score."
    : "**" + host + "** · " + score + "/100 — " + (evidence ? md(evidence) : "No clear issue in the checks I ran."));
  const next = first
    ? 'Start with **' + first.host + '**. For a closer look, say "audit ' + first.host + '".'
    : "I couldn't verify a specific problem worth pitching. Try another shortlist.";
  return ["**Homepage checks** · Lower scores mean more issues. No Maps lookup or proof page used.", ...lines, next].join("\n\n");
}
