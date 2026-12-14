// Short-lived signed links to a could-be draft, so the Luxor Chrome can open a draft that is not
// published. A link names the pitch, the draft ("1".."3", or "live" for the published page) and an
// expiry; without a valid signature the route answers 404. Server only.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

const TTL_S = 10 * 60;

export function draftToken(slug: string, draft: string, exp: number): string {
  return createHmac("sha256", env.agentToken ?? "")
    .update(`couldbe-draft:${slug}:${draft}:${exp}`)
    .digest("base64url")
    .slice(0, 27);
}

export function draftPath(slug: string, draft: string, ttlS = TTL_S): string {
  const exp = Math.floor(Date.now() / 1000) + ttlS;
  return `/p/${slug}/could-be?d=${encodeURIComponent(draft)}&e=${exp}&t=${draftToken(slug, draft, exp)}`;
}

export function verifyDraft(slug: string, draft: unknown, exp: unknown, token: unknown): string | null {
  if (!env.agentToken || typeof draft !== "string" || typeof exp !== "string" || typeof token !== "string") return null;
  if (!/^(live|[1-9])$/.test(draft) || !/^\d{9,11}$/.test(exp)) return null;
  const e = Number(exp);
  const now = Date.now() / 1000;
  if (e < now || e > now + 24 * 3600) return null;
  const want = Buffer.from(draftToken(slug, draft, e));
  const given = Buffer.from(token);
  return want.length === given.length && timingSafeEqual(want, given) ? draft : null;
}

// The same signed link to the generated page's own document (app/p/[slug]/could-be/raw), served with a
// sandboxing CSP: what the Luxor Chrome renders and measures for a studio-built draft.
export function rawDraftPath(slug: string, draft: string, ttlS = TTL_S): string {
  return draftPath(slug, draft, ttlS).replace("/could-be?", "/could-be/raw?");
}
