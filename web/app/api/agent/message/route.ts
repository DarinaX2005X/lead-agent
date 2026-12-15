// The brain behind the Fetch agent's single-agent path: the text of one chat turn in, a Markdown reply
// out. The Frontage orchestrator uses it as its fallback when a specialist agent does not answer in time.
import { AgentMessageSchema } from "@/lib/contracts";
import { agentBody } from "@/lib/agent/auth";
import { handleMessage } from "@/lib/agent/handle";

export const maxDuration = 25;
export const preferredRegion = "iad1"; // next to Google and the Luxor US sandbox

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const parsed = AgentMessageSchema.safeParse(r.body);
  if (!parsed.success) return Response.json({ error: "invalid_message" }, { status: 400 });
  return Response.json(await handleMessage(parsed.data));
}
