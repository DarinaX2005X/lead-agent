"use client";
// The Merry Shipmas web user counter (the hackathon's project link is this site). Loaded after the page is
// interactive on the public pages: the landing, /work and the proof pages. Never on the designer editor
// (/e/...), which is private, and never on the could-be page route (/p/<slug>/could-be) that the studio's
// Chrome renders and measures; the could-be pages shown on the proof page are srcdoc iframes and never
// get this script either.
import Script from "next/script";
import { usePathname } from "next/navigation";

export function UserCounter() {
  const path = usePathname() ?? "/";
  if (path.startsWith("/e/") || /^\/p\/[^/]+\/could-be/.test(path)) return null;
  return <Script src="https://app.merryshipmas.com/u.js" data-project="frontage" strategy="afterInteractive" />;
}
