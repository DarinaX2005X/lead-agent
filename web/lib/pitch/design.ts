// The could-be design for one business, made by the ASI:One model (lib/couldbe) AFTER the chat reply:
// the pitch record is complete, then its design runs in a request of its own with a 60 s budget and is
// stored on the pitch. The proof page shows the could-be window building until it lands. If the worker
// dies, the page's next poll takes the job over (lease in claimDesign).
import "server-only";
import { generateCouldBeSpec, type CouldBeSpecInput } from "@/lib/couldbe";
import { tradeOf } from "@/components/ui/CouldBe";
import { env } from "@/lib/env";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { claimDesign, saveDesign } from "@/lib/pitch/store";

export const DESIGN_BUDGET_MS = 60_000;

export async function runDesign(slug: string): Promise<void> {
  const p = await claimDesign(slug);
  if (!p) return;
  const place = await placeDetails(p.place_id, 3000).catch(() => null);
  const input: CouldBeSpecInput = {
    name: place?.name ?? p.site_title ?? hostOf(p.site_url),
    primaryType: place?.primaryType ?? null,
    trade: tradeOf(place?.primaryType),
    siteText: p.site_text,
    siteTitle: p.site_title,
    tagline: p.makeover?.tagline ?? null,
    services: p.makeover?.services ?? [],
    cta: p.makeover?.cta ?? null,
    has: {
      phone: Boolean(place?.phone),
      booking: Boolean(p.booking_url),
      maps: Boolean(place?.mapsUrl),
      address: Boolean(place?.address),
      rating: place?.rating != null,
      reviews: place?.reviews.length ?? 0,
      hours: Boolean(place?.hours.length),
      photo: Boolean(place?.photoName),
      open: Boolean(place?.open),
    },
  };
  const started = Date.now();
  const out = await generateCouldBeSpec(input, { timeoutMs: DESIGN_BUDGET_MS });
  if (out.issues.length) console.log("couldbe issues", slug, out.source, out.issues.slice(0, 8).join("; "));
  console.log("couldbe done", slug, out.source, `${Date.now() - started} ms`);
  await saveDesign(slug, out.spec, out.source);
}

// Starts the design in its own serverless request (so it has its own time limit), without waiting for it.
export async function triggerDesign(slug: string, base: string): Promise<void> {
  await fetch(`${base}/api/p/${slug}/design`, {
    method: "POST",
    headers: { "x-agent-token": env.agentToken ?? "" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  }).catch((e) => console.error("design trigger failed", slug, (e as Error).message));
}
