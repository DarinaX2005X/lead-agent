// ASI:One (Fetch.ai) chat completions, OpenAI-compatible. One small adapter for every model call.
// Measured from Astana: asi1-mini answers a short JSON extraction in 0.7-0.9 s.
import "server-only";
import { env } from "@/lib/env";

export class LlmError extends Error {
  constructor(public code: "not_configured" | "timeout" | "upstream" | "bad_output", message?: string) {
    super(message ?? code);
  }
}

export async function chatJson<T>(opts: {
  system: string;
  user: string;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
}): Promise<T> {
  if (!env.asiKey) throw new LlmError("not_configured");
  let res: Response;
  try {
    res = await fetch("https://api.asi1.ai/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 6000),
      headers: { "content-type": "application/json", authorization: `Bearer ${env.asiKey}` },
      body: JSON.stringify({
        model: opts.model ?? env.asiModel,
        temperature: 0.2,
        max_tokens: opts.maxTokens ?? 400,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
      }),
    });
  } catch (e) {
    throw new LlmError((e as Error).name === "TimeoutError" ? "timeout" : "upstream");
  }
  if (!res.ok) throw new LlmError("upstream", `asi1 ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = json.choices?.[0]?.message?.content ?? "";
  return parseJsonLoose<T>(content);
}

// Models sometimes wrap JSON in prose or code fences; take the outermost object.
export function parseJsonLoose<T>(text: string): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new LlmError("bad_output", "no json object");
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    throw new LlmError("bad_output", "invalid json");
  }
}
