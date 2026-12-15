import type { PitchRow } from "@/lib/pitch/store";
import { parseInventory } from "@/lib/site/inventory";

// A number seen in body text is often a fax or an unrelated identifier.
// Only reuse a plain-text number the capture verified against the business
// listing (see pitch/readings.ts), still present verbatim in the site's copy.
export function websitePhone(p: Pick<PitchRow, "inventory" | "readings" | "site_text">): string | null {
  const links = parseInventory(p.inventory)?.contact?.tel ?? [];
  const tel = links[0]?.trim();
  if (tel && /^\+?[\d ().-]+$/.test(tel) && /^\d{7,15}$/.test(tel.replace(/\D/g, ""))) return tel;
  if (links.length || !p.site_text) return null;
  const facts = p.readings?.filter((r) => r.id === "phone_not_tappable");
  if (facts?.length !== 1) return null;
  const number = /^((?:\+?1[ .-])?(?:\([2-9]\d{2}\) ?|[2-9]\d{2}[ .-])[2-9]\d{2}[ .-]\d{4}) is plain text on the page, not a call link\.$/.exec(facts[0].fact)?.[1];
  if (!number) return null;
  const escaped = number.replace(/[+().]/g, "\\$&");
  return new RegExp('(?<![\\d+])' + escaped + '(?!\\d)').test(p.site_text) ? number : null;
}
