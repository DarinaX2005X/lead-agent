// First lines for cold outreach, each built only on the evidence found for that business.
// One ASI:One call for all shown leads; if it is slow or fails, a plain template is used instead,
// so the reply always lands in time.
import "server-only";
import type { Lead } from "@/lib/contracts";
import { chatJson } from "@/lib/llm";

const SYSTEM = `You write the first line of a cold email from a freelancer to a local business owner.
Rules:
- One or two sentences, at most 35 words, plain friendly English, no greeting line, no sign-off.
- Mention the business by name and state the one concrete finding you are given, exactly as given; never add facts, numbers or claims that are not in the finding.
- Then, in a few words, say what the freelancer offers to fix it. You may name a likely cost as a possibility ("can cost you calls"), never as a fact about this business.
- No hype words (amazing, revolutionary, boost, skyrocket), no questions about "how are you".
Return ONLY JSON: {"openers": [{"n": <number>, "text": "<opener>"}]} with one item per business in the same order.`;

export function templateOpener(lead: Lead, offerText: string): string {
  const f = lead.reason.evidence.replace(/\.$/, "");
  return `I came across ${lead.name} and noticed one thing: ${f.charAt(0).toLowerCase()}${f.slice(1)}. I help local businesses fix exactly this with ${offerText}, and I can show you what it would look like.`;
}

export async function writeOpeners(leads: Lead[], offerText: string, timeoutMs: number): Promise<string[]> {
  if (!leads.length) return [];
  const fallback = leads.map((l) => templateOpener(l, offerText));
  try {
    const input = leads.map((l) => ({ n: l.n, business: l.name, type: l.primaryType, finding: l.reason.evidence }));
    const out = await chatJson<{ openers?: { n: number; text: string }[] }>({
      system: SYSTEM,
      user: `The freelancer sells: ${offerText}.\nBusinesses:\n${JSON.stringify(input)}`,
      maxTokens: 90 * leads.length + 60,
      timeoutMs,
    });
    return leads.map((l, i) => {
      const t = out.openers?.find((o) => o.n === l.n)?.text?.trim();
      // keep the model's line only if it is a sane length and names the business
      return t && t.length > 20 && t.length < 320 && t.toLowerCase().includes(l.name.toLowerCase().split(/[\s,&-]+/)[0]) ? t : fallback[i];
    });
  } catch {
    return fallback;
  }
}
