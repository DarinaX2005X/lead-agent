// The Frontage orchestrator's planner. It reads one chat turn with what the conversation established
// and answers either with a reply to show (help, a question, pitch status) or with the job a specialist
// agent should do (scout, auditor, studio). The orchestrator then hires that agent over Fetch messages.
import { AgentMessageSchema } from "@/lib/contracts";
import { agentBody } from "@/lib/agent/auth";
import { planMessage, type Selection } from "@/lib/agent/handle";

export const maxDuration = 25;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const parsed = AgentMessageSchema.safeParse(r.body);
  if (!parsed.success) return Response.json({ error: "invalid_message" }, { status: 400 });
  const sel = r.body.selection as Record<string, unknown> | undefined;
  const selection: Selection | null =
    sel && typeof sel === "object" && sel.action === "search"
      ? { action: "search", offer: str(sel.offer), offerText: str(sel.offerText), niche: str(sel.niche), city: str(sel.city) }
      : null;
  return Response.json(await planMessage(parsed.data, selection));
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null);
