// The owner's answer on the proof page: how they want to be reached and what they add. Plain text only,
// validated before it is stored; it is shown to the designer and never on a public page. Pure.

// Control characters and markup characters out, whitespace collapsed, length capped.
export const cleanText = (s: string | undefined | null, max: number): string | null =>
  (s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null;

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;

// An email address or a phone number, as typed; null when it is neither.
export function validContact(raw: string | undefined | null): string | null {
  const c = cleanText(raw, 120);
  if (!c) return null;
  if (EMAIL.test(c)) return c;
  const digits = c.replace(/\D/g, "");
  return /^\+?[\d\s().-]{7,24}$/.test(c) && digits.length >= 7 && digits.length <= 15 ? c : null;
}
