// The auditor agent's job: one website scored 0-100 with the evidence a visitor's browser shows.
// Body: { url } | { url, senderId, recheckLead } (Frontage, right before a proof page: the lead's finding
// is checked again and the stored lead brought in line, lib/agent/recheck.ts)
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { auditSite } from "@/lib/agent/jobs";
import { recheckLead } from "@/lib/agent/recheck";

export const maxDuration = 20;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const url = typeof r.body.url === "string" ? r.body.url.trim().slice(0, 500) : "";
  if (!url) return Response.json({ error: "invalid_url" }, { status: 400 });
  const n = Number(r.body.recheckLead);
  const senderId = String(r.body.senderId ?? "");
  if (Number.isInteger(n) && n > 0 && n < 1000 && SENDER_ID.test(senderId)) {
    const audit = await auditSite(url);
    const { recheck } = await recheckLead(senderId, n, audit);
    return Response.json({ ...audit, recheck });
  }
  return Response.json(await auditSite(url));
}
