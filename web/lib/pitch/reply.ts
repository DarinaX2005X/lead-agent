// The owner's answer on the proof page: how they want to be reached and what they add. Plain text only,
// validated before it is stored; it is shown to the designer and never on a public page. Pure.

// Control characters and markup characters out, whitespace collapsed, length capped.
export const cleanText = (s: string | undefined | null, max: number): string | null =>
  (s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null;

// A plain email: letters, digits and . + - in the local part (single underscores allowed, no runs),
// letters, digits, dots and hyphens in the domain. Nothing that Markdown, HTML or a URL could use.
const EMAIL = /^(?!.*__)[A-Za-z0-9](?:[A-Za-z0-9._+-]{0,62}[A-Za-z0-9])?@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;

// An email address or a phone number; null when it is neither. A phone keeps only digits, + - and
// spaces (brackets and dots people type are turned into spaces).
export function validContact(raw: string | undefined | null): string | null {
  const c = cleanText(raw, 120);
  if (!c) return null;
  if (c.includes("@")) return EMAIL.test(c) && !/\.\./.test(c) ? c : null;
  const phone = c.replace(/[().]/g, " ").replace(/\s+/g, " ").trim();
  if (!/^\+?[\d -]{7,24}$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15 ? phone : null;
}

export const COMMENT_MAX = 600;

// Whether a new answer becomes the page's answer. The page's answer is kept once given, except by the
// same browser changing its own answer, or a "want" taking the place of another browser's "not interested"
// (the warm lead is what the designer needs to see). Everything else is stored apart.
export type HeldAnswer = { type: "want" | "not_interested"; visitor: string | null } | null;
export function takesThePage(held: HeldAnswer, type: "want" | "not_interested", visitor: string | null): boolean {
  if (!held) return true;
  if (visitor && held.visitor === visitor) return true;
  return held.type === "not_interested" && type === "want";
}
