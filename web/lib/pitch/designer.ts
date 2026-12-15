// Who sent a proof page: the designer's public profile (designer_profiles, written by the agent when the
// designer fills it in). Read defensively: until the table exists, or when a designer has no profile, the
// page falls back to the name the agent knows. Every address is checked here, so the page only ever links
// to an http(s) portfolio and only shows a logo through our own SSRF-safe image route.
import "server-only";
import { db } from "@/lib/db";

export type Designer = {
  name: string | null;
  portfolioUrl: string | null;
  priceFromUsd: number | null;
  timeline: string | null;
  paymentUrl: string | null;
  logoUrl: string | null; // the designer's own address; shown only through /p/<slug>/logo
};

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.replace(/\s+/g, " ").trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);

export function webUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 500) return null;
  try {
    const u = new URL(v.trim());
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}

export function designerFrom(row: Record<string, unknown> | null | undefined): Designer | null {
  if (!row) return null;
  const price = Number(row.price_from_usd);
  const d: Designer = {
    name: text(row.name, 80),
    portfolioUrl: webUrl(row.portfolio_url),
    priceFromUsd: Number.isFinite(price) && price > 0 && price < 1_000_000 ? Math.round(price) : null,
    timeline: text(row.timeline, 80),
    paymentUrl: webUrl(row.payment_url),
    logoUrl: webUrl(row.logo_url),
  };
  return Object.values(d).some((v) => v != null) ? d : null;
}

export async function getDesigner(senderId: string): Promise<Designer | null> {
  try {
    // the row as JSON, so a column the table does not have (yet) is simply absent
    const rows = (await db()`
      select to_jsonb(d) as j from designer_profiles d
      where coalesce(to_jsonb(d)->>'sender', to_jsonb(d)->>'sender_id') = ${senderId} limit 1`) as { j: Record<string, unknown> }[];
    return designerFrom(rows[0]?.j);
  } catch {
    return null;
  }
}

export const priceLine = (usd: number) => `From $${usd.toLocaleString("en-US")}`;
