/**
 * lib/editor/token.ts
 * Private edit link: HMAC-SHA256 token, 32-char base64url slice.
 */

import { createHmac, timingSafeEqual } from "crypto";

// The stable product address, the same rule as lib/pitch/run.ts baseUrl(): PUBLIC_BASE_URL when it is set
// (and not the retired lead-agent.vercel.app), else the project's production domain, else the live site.
// Never VERCEL_URL: it is the address of one deployment and changes with every deploy (changed on import).
export function siteUrl(): string {
  const fromEnv = process.env.PUBLIC_BASE_URL?.trim();
  if (fromEnv && !/lead-agent\.vercel\.app/.test(fromEnv)) return fromEnv.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "https://lead-agent-mu.vercel.app";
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

/** editLink(slug) = `${siteUrl()}/e/${encodeURIComponent(slug)}?k=${editToken(slug)}` */
export function editLink(slug: string): string {
  return `${siteUrl()}/e/${encodeURIComponent(slug)}?k=${editToken(slug)}`;
}

/** exportLink(slug) = GET URL for the zip download */
export function exportLink(slug: string): string {
  return `${siteUrl()}/api/editor/${encodeURIComponent(slug)}/export?k=${editToken(slug)}`;
}
