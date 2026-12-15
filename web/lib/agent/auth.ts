// The shared secret between the Agentverse agents and this API, compared in constant time.
import "server-only";
import { timingSafeEqual } from "node:crypto";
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
  if (!agentAuthorized(request)) return { error: Response.json({ error: "unauthorized" }, { status: 401 }) };
  try {
    const body = await request.json();
    if (!body || typeof body !== "object") throw new Error("not an object");
    return { body: body as Record<string, unknown> };
  } catch {
    return { error: Response.json({ error: "invalid_json" }, { status: 400 }) };
  }
}

export const SENDER_ID = /^u_[0-9a-f]{24}$/;
