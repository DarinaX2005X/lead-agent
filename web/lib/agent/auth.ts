// The shared secret between the Agentverse agents and this API, compared in constant time.
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

export function agentAuthorized(request: Request): boolean {
  const header = request.headers.get("x-agent-token");
  if (!env.agentToken || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(env.agentToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

// The body of an agent call, or a ready error response.
export async function agentBody(request: Request): Promise<{ body: Record<string, unknown> } | { error: Response }> {
  const path = new URL(request.url).pathname;
  if (!agentAuthorized(request)) {
    // which key arrived, never the key itself: its length and a short fingerprint
    const h = request.headers.get("x-agent-token") ?? "";
    const fp = h ? createHash("sha256").update(h).digest("hex").slice(0, 8) : "none";
    const want = env.agentToken ? createHash("sha256").update(env.agentToken).digest("hex").slice(0, 8) : "unset";
    console.warn(`agent call refused ${path} key_len=${h.length} key_fp=${fp} expected_fp=${want} ua=${request.headers.get("user-agent") ?? ""}`);
    return { error: Response.json({ error: "unauthorized" }, { status: 401 }) };
  }
  try {
    const body = await request.json();
    if (!body || typeof body !== "object") throw new Error("not an object");
    const b = body as Record<string, unknown>;
    console.log(`agent call ${path} op=${String(b.op ?? "start")} sender=${String(b.senderId ?? "-")}`);
    return { body: b };
  } catch {
    console.warn(`agent call bad json ${path}`);
    return { error: Response.json({ error: "invalid_json" }, { status: 400 }) };
  }
}

export const SENDER_ID = /^u_[0-9a-f]{24}$/;
