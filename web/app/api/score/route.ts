// The landing's "Score a site": the Site Auditor's own check (auditSite, the same one /api/agent/audit runs
// for the agent), open to visitors without the agent token. Each fresh score reads a stranger's site from
// our server, so it is held to hard limits, in this order:
//   1. only a public homepage (lib/site/homepage.ts), then the fetch itself refuses private addresses
//      at connect time (lib/safe-fetch.ts);
//   2. the same homepage scored in the last hour is answered from memory and counts toward nothing;
//   3. SCORES_PER_IP fresh scores a day per network address (as Vercel saw it, kept only as a keyed hash
//      that changes every day, like the proof page events);
//   4. SCORES_PER_DAY fresh scores a day for everyone together.
// A counter the database cannot confirm says no (takeQuota fails closed). Nothing is stored but the counts.
import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";
import { auditSite } from "@/lib/agent/jobs";
import { scoreView, type ScoreView } from "@/lib/agent/public-score";
import { publicHomepage } from "@/lib/site/homepage";

export const maxDuration = 20;
export const preferredRegion = "iad1";

const SCORES_PER_IP = 5;
const SCORES_PER_DAY = 300;
const REMEMBER_MS = 60 * 60 * 1000;

// per instance: a repeat within the hour on a warm instance costs no fetch and no count
const recent = new Map<string, { at: number; view: ScoreView }>();

function remembered(origin: string): ScoreView | null {
  const hit = recent.get(origin);
  if (!hit) return null;
  if (Date.now() - hit.at > REMEMBER_MS) {
    recent.delete(origin);
    return null;
  }
  return hit.view;
}

function remember(origin: string, view: ScoreView) {
  if (recent.size >= 500) recent.delete(recent.keys().next().value!);
  recent.set(origin, { at: Date.now(), view });
}

function clientKey(req: Request): string {
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  return createHmac("sha256", `${env.agentToken ?? "frontage"}:score:${day}`).update(ip).digest("base64url").slice(0, 16);
}

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  let raw = "";
  try {
    const body = (await req.json()) as { url?: unknown };
    raw = typeof body?.url === "string" ? body.url.slice(0, 300) : "";
  } catch {
    return fail("invalid_json", 400);
  }
  const origin = publicHomepage(raw);
  if (!origin) return fail("invalid_url", 400);

  const known = remembered(origin);
  if (known) return Response.json({ ...known, cached: true }, { headers: { "cache-control": "no-store" } });

  const ipKey = clientKey(req);
  if (!(await takeQuota(`score-ip:${ipKey}`, SCORES_PER_IP))) {
    console.warn(`public score refused ip=${ipKey} reason=ip_limit`);
    return fail("ip_limit", 429);
  }
  if (!(await takeQuota("score-all", SCORES_PER_DAY))) {
    console.warn(`public score refused ip=${ipKey} reason=day_limit`);
    return fail("day_limit", 429);
  }

  const audit = await auditSite(origin);
  const view = scoreView(audit);
  console.log(`public score ${origin} ip=${ipKey} kind=${audit.kind} score=${audit.score ?? "-"} ms=${audit.elapsedMs}`);
  if (!view) return fail(audit.kind === "clarify" ? "not_public" : "failed", audit.kind === "clarify" ? 400 : 502);
  if (view.reachable) remember(origin, view); // a site that was down gets a fresh try next time
  return Response.json({ ...view, cached: false }, { headers: { "cache-control": "no-store" } });
}
