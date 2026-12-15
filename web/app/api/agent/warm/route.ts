// Prepares the searches behind the suggested prompts (the agents' profiles and the landing example) so a
// tester or judge who taps one gets the list at once, with no Google Maps lookup. Built from earlier
// searches; the only Places calls are basic details for names not yet cached, taken from the free budget.
// Frontage calls it once a day; Body: {} or { force: true }.
import { after } from "next/server";
import { agentBody } from "@/lib/agent/auth";
import { findMemory, prepareMemory, usable } from "@/lib/leads/memory";
import { runSearch } from "@/lib/leads/search";
import { budgetLeft } from "@/lib/places-budget";

// the searches made to refresh kept ones belong to no designer
const WARM_SENDER = "u_000000000000000000000000";
import type { Offer } from "@/lib/contracts";

export const maxDuration = 120;
export const preferredRegion = "iad1";

// Every search a suggested prompt asks for (the landing example is the first)
const SUGGESTED: { niche: string; city: string; offer: Offer; offerText: string }[] = [
  { niche: "plumbers", city: "Phoenix", offer: "website", offerText: "websites" },
  { niche: "roofers", city: "Mesa, AZ", offer: "website", offerText: "websites" },
  { niche: "dentists", city: "Austin, TX", offer: "website", offerText: "websites" },
  { niche: "hair salons", city: "Denver", offer: "booking", offerText: "online booking" },
  { niche: "hair salons", city: "Denver", offer: "website", offerText: "websites" },
  { niche: "dentists", city: "Tucson", offer: "website", offerText: "websites" },
];

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const deadline = Date.now() + 100_000;
  const out: Record<string, number | string> = {};
  const prepared = Promise.all(
    SUGGESTED.map(async (s) => {
      const key = `${s.offer} ${s.niche} in ${s.city}`;
      const kept = await findMemory(s.niche, s.city, s.offer).catch(() => null);
      if (kept && kept.leads.length >= 5 && r.body.force !== true && Date.now() - new Date(kept.prepared_at).getTime() < 20 * 3600_000) {
        out[key] = kept.leads.length;
        return;
      }
      out[key] = await prepareMemory(s, deadline).catch((e) => `failed: ${(e as Error).message}`);
    }),
  );
  // then the weakest kept searches are refreshed with a real search, one full Maps page each, only while
  // today's share of full lookups lasts (lib/places-budget.ts)
  const work = prepared.then(async () => {
    const weak = (
      await Promise.all(SUGGESTED.map(async (s) => ({ s, n: usable(await findMemory(s.niche, s.city, s.offer, 30).catch(() => null)) })))
    )
      // in the order above: the landing example first
      .filter((x) => x.n < 5);
    for (const { s } of weak) {
      const left = await budgetLeft().catch(() => null);
      if (!left || left.text_enterprise.today < 1 || Date.now() > deadline - 30_000) break;
      const o = await runSearch({ senderId: WARM_SENDER, offer: s.offer, offerText: s.offerText, niche: s.niche, city: s.city, count: 8, deadline: Date.now() + 25_000, maxCalls: 1, mainOnly: true }).catch(() => null);
      out[`refreshed ${s.offer} ${s.niche} in ${s.city}`] = o ? o.totalQualified : "failed";
    }
  });
  // Frontage does not wait for it (r.body.wait: a person running it by hand does)
  if (r.body.wait !== true) {
    after(() => work);
    return Response.json({ started: true });
  }
  await work;
  return Response.json({ prepared: out });
}
