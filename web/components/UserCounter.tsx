"use client";
// The Merry Shipmas web user counter (the hackathon's project link is this site). Loaded after the page is
// interactive on the public pages: the landing, /work and the proof pages. A third-party script can read
// the whole address, so it is never loaded where the address carries something private:
//   - the designer editor (/e/...), whose address holds the edit key;
//   - any page with a private parameter: the designer's own preview link (?you=), an edit key (?k=), or any
//     value that looks like a token;
//   - the could-be page route (/p/<slug>/could-be) that the studio's Chrome renders and measures.
// The could-be pages shown on the proof page are sandboxed srcdoc iframes and never get it either.
import Script from "next/script";
import { useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const PRIVATE_KEYS = /^(you|k|key|token|t|sig|signature|secret|auth|code|d|e)$/i;
const TOKEN_LIKE = /^[A-Za-z0-9_.~-]{16,}$/;

const noop = () => () => {};

export function privateAddress(path: string, params: Iterable<[string, string]>): boolean {
  if (path.startsWith("/e/") || path === "/e" || /^\/p\/[^/]+\/could-be/.test(path)) return true;
  for (const [k, v] of params) if (PRIVATE_KEYS.test(k) || TOKEN_LIKE.test(v)) return true;
  return false;
}

// Decided in the browser after the page mounts, from the real address: the server never puts the script
// in the HTML (a prerendered shell does not know the query, so a server-side check let ?you= through).
export function UserCounter() {
  // read so the check runs again on a client-side navigation
  usePathname();
  useSearchParams();
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  if (!inBrowser || privateAddress(window.location.pathname, new URLSearchParams(window.location.search).entries())) return null;
  return <Script src="https://app.merryshipmas.com/u.js" data-project="frontage" strategy="afterInteractive" />;
}
