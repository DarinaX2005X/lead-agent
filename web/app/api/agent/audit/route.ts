// The auditor agent's job: one website scored 0-100 with the evidence a visitor's browser shows.
// Body: { url }
import { agentBody } from "@/lib/agent/auth";
import { auditSite } from "@/lib/agent/jobs";

export const maxDuration = 20;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const url = typeof r.body.url === "string" ? r.body.url.trim().slice(0, 500) : "";
  if (!url) return Response.json({ error: "invalid_url" }, { status: 400 });
  return Response.json(await auditSite(url));
}
