// The visitor cookie "<id>.<signature>" set by the proof page's event route: only an id this server issued
// and signed is trusted. Shared by the event route and the proof page (to tell the freelancer's own browser).
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

export const VISITOR_COOKIE = "ft_v";

export const signVisitor = (id: string) => createHmac("sha256", `${env.agentToken ?? "frontage"}:visitor`).update(id).digest("base64url").slice(0, 16);

export function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function visitorFromCookieHeader(header: string | null): string | null {
  const m = header?.match(/(?:^|;\s*)ft_v=([A-Za-z0-9_-]{12,40})\.([A-Za-z0-9_-]{16})/);
  return m && sameString(m[2], signVisitor(m[1])) ? m[1] : null;
}
