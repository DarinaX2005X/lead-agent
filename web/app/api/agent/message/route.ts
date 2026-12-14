// The brain behind the Fetch agent. The Agentverse-hosted agent forwards each chat text here.
import { timingSafeEqual } from "node:crypto";
import { AgentMessageSchema } from "@/lib/contracts";
import { env } from "@/lib/env";
import { handleMessage } from "@/lib/agent/handle";

export const maxDuration = 25;
export const preferredRegion = "iad1"; // next to Google and the Luxor US sandbox

function authorized(header: string | null): boolean {
  if (!env.agentToken || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(env.agentToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorized(request.headers.get("x-agent-token"))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = AgentMessageSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_message" }, { status: 400 });
  const reply = await handleMessage(parsed.data);
  return Response.json(reply);
}
