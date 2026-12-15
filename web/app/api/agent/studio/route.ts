// The studio agent's job: a proof page for one business, its site on a phone in a real Chrome next to a
// redesign built from what the site holds. The capture answers within seconds; the redesign takes a few
// minutes and finishes after the response (the agent asks for the status later).
// Body: { senderId, op: "start", url } | { senderId, op: "start", target: PitchTarget } | { senderId, op: "status", slug }
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { studioStart, studioStatus } from "@/lib/agent/jobs";
import type { PitchTarget } from "@/lib/pitch/run";

export const maxDuration = 300; // the capture and the redesign continue after the reply (after())
export const preferredRegion = "iad1";

const WAIT_MS = 9_000;

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const senderId = String(r.body.senderId ?? "");
  if (!SENDER_ID.test(senderId)) return Response.json({ error: "invalid_sender" }, { status: 400 });
  if (r.body.op === "status") {
    const slug = String(r.body.slug ?? "");
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return Response.json({ error: "invalid_slug" }, { status: 400 });
    return Response.json(await studioStatus(senderId, slug));
  }
  const wait = Math.min(WAIT_MS, Math.max(2_000, Number(r.body.waitMs) || WAIT_MS));
  if (typeof r.body.url === "string" && r.body.url.trim()) return Response.json(await studioStart(senderId, { url: r.body.url.trim().slice(0, 500) }, Date.now() + wait));
  const t = r.body.target as PitchTarget | undefined;
  if (t && typeof t === "object" && typeof t.placeId === "string" && t.placeId)
    return Response.json(
      await studioStart(
        senderId,
        {
          target: {
            placeId: t.placeId.slice(0, 200),
            leadN: typeof t.leadN === "number" ? t.leadN : null,
            searchId: typeof t.searchId === "string" ? t.searchId : null,
            offer: t.offer ?? "website",
            niche: typeof t.niche === "string" ? t.niche : null,
            reason: t.reason ?? null,
            others: Array.isArray(t.others) ? t.others : [],
            opener: typeof t.opener === "string" ? t.opener : null,
          },
        },
        Date.now() + wait,
      ),
    );
  return Response.json({ error: "invalid_job" }, { status: 400 });
}
