// Generates a could-be spec for one business with the ASI:One model. Server only. Never throws.
import "server-only";
import { chatJson } from "@/lib/llm";
import { designerBrief, businessMessage } from "./brief";
import { groundSpec, fallbackCouldBeSpec } from "./validate";
import type { CouldBeSpec, CouldBeSpecInput } from "./spec";

export async function generateCouldBeSpec(
  input: CouldBeSpecInput,
  opts: { timeoutMs: number; model?: string },
): Promise<{ spec: CouldBeSpec; source: "model" | "fallback"; issues: string[] }> {
  const issues: string[] = [];
  const deadline = Date.now() + Math.max(2000, opts.timeoutMs);
  // Up to two attempts inside the budget: a second try only when the first output was unusable.
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now();
    if (left < 1500) break;
    try {
      const raw = await chatJson<unknown>({
        system: designerBrief(input.trade),
        user: businessMessage(input),
        maxTokens: 900,
        timeoutMs: Math.min(left, 25000),
        model: opts.model,
      });
      const r = groundSpec(raw, input);
      issues.push(...r.issues.map((i) => `attempt ${attempt + 1}: ${i}`));
      if (r.spec) return { spec: r.spec, source: "model", issues };
    } catch (e) {
      issues.push(`attempt ${attempt + 1}: ${(e as Error).message || "model error"}`);
      if ((e as { code?: string }).code === "not_configured") break;
    }
  }
  return { spec: fallbackCouldBeSpec(input), source: "fallback", issues };
}
