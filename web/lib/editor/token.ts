/**
 * lib/editor/token.ts
 * Private edit link: HMAC-SHA256 token, 32-char base64url slice.
 */

import { createHmac, timingSafeEqual } from "crypto";

function baseUrl(): string {
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/** base64url encode a Buffer */
function toBase64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * editToken(slug) = base64url(HMAC-SHA256(key=EDITOR_SECRET, message="edit:"+slug)).slice(0,32)
 */
export function editToken(slug: string): string {
  const secret = process.env.EDITOR_SECRET;
  if (!secret || secret.length < 32) throw new Error("EDITOR_SECRET not set or too short");
  const mac = createHmac("sha256", secret).update(`edit:${slug}`).digest();
  return toBase64url(mac).slice(0, 32);
}

/** BASE64URL_RE: exactly 32 chars of [A-Za-z0-9_-] */
const BASE64URL_32 = /^[A-Za-z0-9_-]{32}$/;

/**
 * checkEditToken(slug, k): boolean
 * - false when secret is unset or shorter than 32 chars
 * - false when k is not a 32-char base64url string
 * - false when HMAC doesn't match (uses timingSafeEqual)
 */
export function checkEditToken(slug: string, k: unknown): boolean {
  const secret = process.env.EDITOR_SECRET;
  if (!secret || secret.length < 32) return false;
  if (typeof k !== "string") return false;
  if (!BASE64URL_32.test(k)) return false;

  let expected: string;
  try {
    expected = editToken(slug);
  } catch {
    return false;
  }

  if (expected.length !== k.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "ascii"), Buffer.from(k, "ascii"));
  } catch {
    return false;
  }
}

/** editLink(slug) = `${baseUrl()}/e/${encodeURIComponent(slug)}?k=${editToken(slug)}` */
export function editLink(slug: string): string {
  return `${baseUrl()}/e/${encodeURIComponent(slug)}?k=${editToken(slug)}`;
}

/** exportLink(slug) = GET URL for the zip download */
export function exportLink(slug: string): string {
  return `${baseUrl()}/api/editor/${encodeURIComponent(slug)}/export?k=${editToken(slug)}`;
}
