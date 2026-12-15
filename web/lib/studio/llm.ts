// The studio's model calls: ASI:One chat completions returning text (a brief as JSON, a page as HTML).
// asi1 runs with low reasoning effort: measured Dec 15, a brief in about 7 s and a whole page in about
// 12 s, where its default reasoning spent minutes and returned nothing. Server only.
import "server-only";
import { env } from "@/lib/env";
import { LlmError } from "@/lib/llm";

// An image the model looks at with the text (asi1 reads images): a JPEG as base64.
export type Seen = { label: string; jpeg: string };

export async function chatText(opts: { system: string; user: string; model: string; maxTokens: number; timeoutMs: number; temperature?: number; images?: Seen[]; effort?: "low" | "medium" | "high" }): Promise<string> {
  const content = opts.images?.length
    ? [...opts.images.flatMap((i) => [{ type: "text", text: i.label }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${i.jpeg}` } }]), { type: "text", text: opts.user }]
    : opts.user;
  if (!env.asiKey) throw new LlmError("not_configured");
  let res: Response;
  try {
    res = await fetch("https://api.asi1.ai/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(opts.timeoutMs),
      headers: { "content-type": "application/json", authorization: `Bearer ${env.asiKey}` },
      body: JSON.stringify({
        model: opts.model,
        temperature: opts.temperature ?? 0.6,
        max_tokens: opts.maxTokens,
        ...(opts.model === "asi1" ? { reasoning_effort: opts.effort ?? "low" } : {}),
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content },
        ],
      }),
    });
  } catch (e) {
    throw new LlmError((e as Error).name === "TimeoutError" ? "timeout" : "upstream");
  }
  if (!res.ok) throw new LlmError("upstream", `asi1 ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  const text = json.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new LlmError("bad_output", "empty");
  return text;
}

// The HTML document inside a model's answer (it sometimes wraps it in a fence or a sentence).
export function htmlOf(text: string): string | null {
  const t = text.replace(/```(?:html)?/gi, "");
  const start = t.search(/<!doctype html|<html[\s>]/i);
  const end = t.toLowerCase().lastIndexOf("</html>");
  if (start < 0) return /<body[\s>]/i.test(t) ? t : null;
  return t.slice(start, end > start ? end + 7 : undefined);
}
