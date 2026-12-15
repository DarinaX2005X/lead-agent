// First lines for the designer's message to each business: the gift first (a free redesign, or a sample
// site for a business without one), then what its customers lose today, from the one story of the lead
// (lib/leads/story.ts). Written from the finding itself, never by a model, so the line can only say what
// was found, and it costs no time. Greets the owner by first name when their own site gives it.
import type { Lead } from "@/lib/contracts";
import { giftLine } from "@/lib/leads/story";

export function writeOpeners(leads: (Lead & { owner?: string | null })[]): string[] {
  return leads.map((l) => giftLine({ name: l.name, reasonId: l.reason.id, firstName: l.owner ?? null }));
}
