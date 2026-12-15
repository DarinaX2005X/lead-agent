// Polled by the Frontage agent: owner answers and first opens on its designers' proof pages.
// Body: { senderIds: string[] } (at most 50) -> { events: NewsEvent[] }
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { newsFor } from "@/lib/agent/news";

export const maxDuration = 20;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const ids = (Array.isArray(r.body.senderIds) ? r.body.senderIds : []).map(String).filter((s) => SENDER_ID.test(s)).slice(0, 50);
  return Response.json({ events: ids.length ? await newsFor(ids) : [] });
}
