"use client";

// Vercel Web Analytics. Addresses are sent without their query or hash: proof page links carry the designer's
// private ?you= key and editor links a ?k= key, and neither belongs in analytics.
import { Analytics } from "@vercel/analytics/next";

export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: event.url.split(/[?#]/)[0] })} />;
}
