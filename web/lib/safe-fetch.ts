// Fetches a business's public web page from the server without letting a hostile URL or redirect
// reach private networks: every connection (including each redirect hop) resolves the name and
// refuses non-public addresses at connect time, so DNS rebinding cannot slip past the check.
import "server-only";
import dns from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";

export function isPublicIp(ip: string): boolean {
  if (!ipaddr.isValid(ip)) return false;
  let addr = ipaddr.parse(ip);
  if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) addr = (addr as ipaddr.IPv6).toIPv4Address();
  if (addr.kind() === "ipv4") return addr.range() === "unicast";
  if (addr.range() !== "unicast") return false;
  return ((addr as ipaddr.IPv6).parts[0] & 0xe000) === 0x2000;
}

const guardedLookup: typeof dns.lookup = ((hostname: string, options: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => !isPublicIp(a.address))) {
      return cb(Object.assign(new Error(`blocked non-public address for ${hostname}`), { code: "EBLOCKED" }));
    }
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}) as typeof dns.lookup;

// redirects are followed by hand below (redirect: "manual"), each hop through the same guarded agent
const agent = new Agent({ connect: { lookup: guardedLookup, timeout: 4000 } });

// Every hop (first URL and each redirect) passes this before any connection: only http(s), only the
// default web ports, and an IP-literal host must itself be public (literals never reach the DNS
// lookup above). WHATWG URL has already normalised decimal/octal/hex IPv4 forms at this point.
export function allowedUrl(u: URL): boolean {
  if (!/^https?:$/.test(u.protocol)) return false;
  if (u.username || u.password) return false;
  if (u.port && !["80", "443", "8080", "8443"].includes(u.port)) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return false;
  if (ipaddr.isValid(host)) return isPublicIp(host);
  return true;
}

export type PageFetch = {
  url: string;
  finalUrl: string;
  status: number | null;
  html: string | null;
  error: "timeout" | "unreachable" | "dns_failed" | "http_error" | "not_html" | "blocked" | null;
  ms: number;
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function fetchPage(rawUrl: string, { timeoutMs = 3500, maxBytes = 600_000 } = {}): Promise<PageFetch> {
  const started = Date.now();
  let url: URL;
  try {
    url = new URL(rawUrl);
    if (!allowedUrl(url)) throw new Error("not allowed");
  } catch {
    return { url: rawUrl, finalUrl: rawUrl, status: null, html: null, error: "blocked", ms: 0 };
  }
  const signal = AbortSignal.timeout(timeoutMs);
  let current = url.href;
  try {
    for (let hop = 0; hop < 5; hop++) {
      const res = await undiciFetch(current, {
        dispatcher: agent,
        redirect: "manual",
        signal,
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-US,en;q=0.9" },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const next = new URL(res.headers.get("location")!, current);
        await res.body?.cancel();
        if (!allowedUrl(next)) return done(null, res.status, "blocked");
        current = next.href;
        continue;
      }
      const type = res.headers.get("content-type") || "";
      if (!/html|xml/i.test(type)) {
        await res.body?.cancel();
        return done(null, res.status, res.ok ? "not_html" : "http_error");
      }
      const html = await readCapped(res.body as ReadableStream<Uint8Array> | null, maxBytes);
      return done(html, res.status, res.ok ? null : "http_error");
    }
    return done(null, null, "unreachable");
  } catch (e) {
    const err = e as { name?: string; code?: string; cause?: { code?: string } };
    if (err.name === "TimeoutError" || err.name === "AbortError") return done(null, null, "timeout");
    if (err.code === "EBLOCKED" || err.cause?.code === "EBLOCKED") return done(null, null, "blocked");
    if (err.cause?.code === "ENOTFOUND" || err.code === "ENOTFOUND") return done(null, null, "dns_failed");
    return done(null, null, "unreachable");
  }

  function done(html: string | null, status: number | null, error: PageFetch["error"]): PageFetch {
    return { url: url.href, finalUrl: current, status, html, error, ms: Date.now() - started };
  }
}

async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks).subarray(0, maxBytes));
}

// An image of a business's own site, fetched for our photo route under the same guards as a page: every
// hop resolved and refused if not public, only raster images and SVG, capped in size and time.
export type AssetFetch = { ok: true; type: string; bytes: Buffer } | { ok: false; error: string };
const IMAGE_TYPES = /^image\/(jpeg|jpg|pjpeg|png|webp|gif|avif|svg\+xml)$/i;

// Some sites' firewalls drop a request that claims to be Chrome from a client that is not, and some refuse
// unknown clients: an honest identity is tried first, the browser's second.
const HONEST_UA = "FrontagePreview/1.0 (image for a site preview)"; // no browser prefix: firewalls drop a "Mozilla" that is not a browser
export async function fetchImage(rawUrl: string, opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<AssetFetch> {
  const first = await fetchImageAs(rawUrl, HONEST_UA, opts);
  if (first.ok || first.error === "blocked" || first.error === "too_large" || first.error === "not_image") return first;
  return fetchImageAs(rawUrl, UA, opts);
}

async function fetchImageAs(rawUrl: string, ua: string, { timeoutMs = 6000, maxBytes = 6_000_000 } = {}): Promise<AssetFetch> {
  let current: URL;
  try {
    current = new URL(rawUrl);
    if (!allowedUrl(current)) return { ok: false, error: "blocked" };
  } catch {
    return { ok: false, error: "blocked" };
  }
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const res = await undiciFetch(current.href, {
        dispatcher: agent,
        redirect: "manual",
        signal,
        headers: { "user-agent": ua, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", referer: `${current.protocol}//${current.host}/` },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const next = new URL(res.headers.get("location")!, current);
        await res.body?.cancel();
        if (!allowedUrl(next)) return { ok: false, error: "blocked" };
        current = next;
        continue;
      }
      const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!res.ok || !IMAGE_TYPES.test(type)) {
        await res.body?.cancel();
        return { ok: false, error: res.ok ? "not_image" : "http_error" };
      }
      const len = Number(res.headers.get("content-length") || 0);
      if (len > maxBytes) {
        await res.body?.cancel();
        return { ok: false, error: "too_large" };
      }
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, error: "too_large" };
        }
        chunks.push(value);
      }
      return { ok: true, type: type === "image/jpg" || type === "image/pjpeg" ? "image/jpeg" : type, bytes: Buffer.concat(chunks) };
    }
    return { ok: false, error: "unreachable" };
  } catch (e) {
    const err = e as { name?: string; code?: string; cause?: { code?: string } };
    if (err.name === "TimeoutError" || err.name === "AbortError") return { ok: false, error: "timeout" };
    if (err.code === "EBLOCKED" || err.cause?.code === "EBLOCKED") return { ok: false, error: "blocked" };
    return { ok: false, error: "unreachable" };
  }
}
