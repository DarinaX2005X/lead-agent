// The scout agent's job: local businesses by niche and city whose websites let them down.
// Body: { senderId, job: { op: "search", offer, offerText, niche, city, count?, filter? } | { op: "more" } |
//         { op: "filter", filter } | { op: "text", text }, sessionId? }
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { parseScoutJob, scoutJob } from "@/lib/agent/jobs";

export const maxDuration = 60;
export const preferredRegion = "iad1";

const BUDGET_MS = 11_000;
// a planned search (several kinds and cities) answers as a later message, so it may take longer
const PLAN_BUDGET_MS = 42_000;

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const senderId = String(r.body.senderId ?? "");
  const job = parseScoutJob(r.body.job);
  if (!SENDER_ID.test(senderId) || !job) return Response.json({ error: "invalid_job" }, { status: 400 });
  const sessionId = typeof r.body.sessionId === "string" ? r.body.sessionId.slice(0, 100) : undefined;
  return Response.json(await scoutJob(senderId, job, Date.now() + (job.op === "plan" ? PLAN_BUDGET_MS : BUDGET_MS), sessionId));
}
