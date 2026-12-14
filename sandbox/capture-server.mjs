// Capture server that runs INSIDE the Luxor sandbox (real Chrome via Playwright).
// It keeps one browser warm and answers POST /capture with what a phone visitor sees:
// a phone-size screenshot, load timings and concrete layout faults, plus the rendered HTML
// for the site-signal module. Started by sandbox/provision.mjs; reached through a Luxor preview URL.
import http from "node:http";
import dns from "node:dns/promises";
import net from "node:net";
import { chromium } from "playwright";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import ipaddr from "ipaddr.js";

const PORT = Number(process.env.CAPTURE_PORT || 8080);
// The shared secret lives in a file readable only by this user (chmod 600), written by provision.mjs.
// It is never put in Chrome's environment, and no API keys exist inside the sandbox at all.
const TOKEN_FILE = process.env.CAPTURE_TOKEN_FILE || "/home/tenki/cap/.token";
const TOKEN = (() => {
  try {
    return fs.readFileSync(TOKEN_FILE, "utf8").trim();
  } catch {
    return process.env.CAPTURE_TOKEN || "";
  }
})();
delete process.env.CAPTURE_TOKEN;
const MAX_HTML = 400_000;
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  locale: "en-US",
};

// Chrome gets a minimal environment (no tokens). Its own sandbox is used when the kernel allows it
// (the capture server runs as the unprivileged "tenki" user); --no-sandbox is a logged fallback only.
const CHROME_ENV = { PATH: process.env.PATH || "/usr/bin:/bin", HOME: process.env.HOME || "/home/tenki", LANG: "en_US.UTF-8" };
const CHROME_ARGS = ["--disable-dev-shm-usage", "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"];
export let chromeSandboxed = null;

async function launchBrowser() {
  const common = {
    env: CHROME_ENV,
    // All traffic through the egress guard; "<-loopback>" removes Chrome's implicit localhost bypass.
    proxy: { server: `http://127.0.0.1:${EGRESS_PORT}`, bypass: "<-loopback>" },
  };
  try {
    const b = await chromium.launch({ ...common, chromiumSandbox: true, args: CHROME_ARGS });
    chromeSandboxed = true;
    return b;
  } catch (e) {
    console.error("Chrome sandbox unavailable, falling back to --no-sandbox:", String(e.message || e).split("\n")[0]);
    const b = await chromium.launch({ ...common, chromiumSandbox: false, args: CHROME_ARGS });
    chromeSandboxed = false;
    return b;
  }
}

let browserPromise = null;
function getBrowser() {
  if (!browserPromise) {
    browserPromise = launchBrowser()
      .then((b) => {
        b.on("disconnected", () => (browserPromise = null));
        return b;
      })
      .catch((e) => {
        browserPromise = null;
        throw e;
      });
  }
  return browserPromise;
}

// --- Egress guard -------------------------------------------------------------------------
// Every byte Chrome sends goes through a local forward proxy (EGRESS_PORT). The proxy resolves
// each hostname once, refuses the connection if ANY resolved address is non-public, and then
// connects to that exact address. This covers the first URL, redirects, subresources, websockets
// and DNS rebinding (Chrome never resolves names itself), so a hostile page cannot reach the
// sandbox's metadata service, loopback or private networks.
const EGRESS_PORT = Number(process.env.EGRESS_PORT || 8081);

// Allowlist, parsed by ipaddr.js: IPv4 only when its range is plain "unicast"; IPv6 only when it is
// global unicast (2000::/3) and not a special range. IPv4-mapped IPv6 is judged by its embedded IPv4;
// other embedded forms (NAT64 64:ff9b::/96, 6to4 2002::/16, Teredo 2001::/32, ::/96) are refused.
export function isPublicIp(ip) {
  if (!ipaddr.isValid(ip)) return false;
  let addr = ipaddr.parse(ip);
  if (addr.kind() === "ipv6" && addr.isIPv4MappedAddress()) addr = addr.toIPv4Address();
  if (addr.kind() === "ipv4") return addr.range() === "unicast";
  if (addr.range() !== "unicast") return false;
  return (addr.parts[0] & 0xe000) === 0x2000;
}

export function isPrivateIp(ip) {
  return !isPublicIp(ip);
}

async function resolvePublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw Object.assign(new Error("private_address"), { code: "invalid_url" });
    return host;
  }
  const addrs = await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw Object.assign(new Error("dns_failed"), { code: "unreachable" });
  if (addrs.some((a) => !isPublicIp(a.address))) throw Object.assign(new Error("private_address"), { code: "invalid_url" });
  return addrs[0].address;
}

async function assertPublicUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Object.assign(new Error("invalid_url"), { code: "invalid_url" });
  }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error("invalid_url"), { code: "invalid_url" });
  await resolvePublic(u.hostname);
  return u;
}

const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);

function startEgressProxy() {
  const proxy = http.createServer(async (req, res) => {
    // Plain HTTP: Chrome sends an absolute URL.
    try {
      const u = new URL(req.url);
      if (u.protocol !== "http:") throw new Error("scheme");
      const port = Number(u.port || 80);
      if (!ALLOWED_PORTS.has(port)) throw new Error("port");
      const ip = await resolvePublic(u.hostname);
      const headers = { ...req.headers, host: u.host };
      delete headers["proxy-connection"];
      const up = http.request({ host: ip, port, method: req.method, path: u.pathname + u.search, headers, timeout: 15000 }, (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
      });
      up.on("error", () => res.destroy());
      up.on("timeout", () => up.destroy());
      req.pipe(up);
    } catch {
      res.writeHead(403).end();
    }
  });
  // HTTPS and websockets: CONNECT host:port, pinned to the checked address.
  proxy.on("connect", async (req, client, head) => {
    try {
      const [host, portStr] = req.url.split(/:(?=\d+$)/);
      const port = Number(portStr || 443);
      if (!ALLOWED_PORTS.has(port)) throw new Error("port");
      const ip = await resolvePublic(host);
      const up = net.connect({ host: ip, port, timeout: 15000 }, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head?.length) up.write(head);
        up.pipe(client);
        client.pipe(up);
      });
      up.on("error", () => client.destroy());
      up.on("timeout", () => up.destroy());
      client.on("error", () => up.destroy());
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    }
  });
  proxy.listen(EGRESS_PORT, "127.0.0.1");
}

// Runs in the page before any site script: records LCP and CLS as the page loads.
const OBSERVERS = `
  window.__lcp = 0; window.__cls = 0;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; })
      .observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
      .observe({ type: "layout-shift", buffered: true });
  } catch {}
`;

async function capture({ url, budgetMs = 9000 }) {
  const started = Date.now();
  const target = await assertPublicUrl(url);
  const browser = await getBrowser();
  const context = await browser.newContext({ ...PHONE, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.addInitScript(OBSERVERS);
  let consoleErrors = 0;
  page.on("console", (m) => m.type() === "error" && consoleErrors++);
  let requests = 0;
  let failedRequests = 0;
  page.on("request", () => requests++);
  page.on("requestfailed", () => failedRequests++);
  const redirects = [];
  try {
    let response = null;
    let navError = null;
    const navStart = Date.now();
    try {
      response = await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: Math.max(2000, budgetMs - 2500) });
    } catch (e) {
      navError = String(e.message || e).split("\n")[0];
    }
    if (!response && navError) {
      return { ok: false, error: /timeout/i.test(navError) ? "timeout" : "unreachable", detail: navError, url: target.href, elapsedMs: Date.now() - started };
    }
    // Give the page the rest of the budget to finish loading, without blocking past it.
    const remaining = budgetMs - (Date.now() - started) - 1500;
    let loadedInBudget = true;
    if (remaining > 0) {
      await page.waitForLoadState("load", { timeout: remaining }).catch(() => (loadedInBudget = false));
    } else loadedInBudget = false;
    await page.waitForTimeout(250);

    for (let r = response?.request(); r; r = r.redirectedFrom()) redirects.unshift(r.url());

    const facts = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const res = performance.getEntriesByType("resource");
      const bytes = res.reduce((s, r) => s + (r.transferSize || 0), 0) + (nav?.transferSize || 0);
      const vp = document.querySelector('meta[name="viewport"]');
      const doc = document.documentElement;
      // Everything is measured as the visitor SEES it on the 390 x 844 screen: a page without a mobile
      // layout is shrunk by the browser (visualViewport.scale < 1), so its 16 px text shows at ~6 px.
      const vv = window.visualViewport;
      const scale = vv ? vv.scale : 1;
      const offX = vv ? vv.offsetLeft : 0;
      const offY = vv ? vv.offsetTop : 0;
      const SW = 390, SH = 844;
      // A rect in layout px -> fractions of the phone screen; null when it is not on the first screen.
      const onScreen = (r) => {
        const x = (r.left - offX) * scale, y = (r.top - offY) * scale, w = r.width * scale, h = r.height * scale;
        const cx = x + Math.min(w, 60) / 2, cy = y + Math.min(h, 60) / 2;
        if (w < 1 || h < 1 || cx < 0 || cy < 0 || cx > SW || cy > SH) return null;
        const f = (v, d) => Math.round(Math.max(0, Math.min(1, v / d)) * 1000) / 1000;
        return { x: f(x, SW), y: f(y, SH), w: f(Math.min(w, SW - Math.max(0, x)), SW), h: f(Math.min(h, SH - Math.max(0, y)), SH) };
      };
      const visible = (el) => {
        const cs = getComputedStyle(el);
        return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
      };
      const marks = {};
      // share of visible text rendered smaller than 12 px on the screen, and the typical size
      let small = 0, total = 0;
      const sizes = [];
      let smallBest = null;
      // written like a phone number (separators or brackets), never a bare run of digits such as an id
      const PHONE_RE = /(?:\+?1[\s.-])?(?:\([2-9]\d{2}\)\s?|\b[2-9]\d{2}[\s.-])\d{3}[\s.-]\d{4}\b|\+\d{1,3}[\s.-]\d[\d\s().-]{6,14}\d/;
      let phoneText = null, phoneRect = null, copyrightRect = null;
      const telLinks = [...document.querySelectorAll('a[href^="tel:"]')];
      const walker = document.createTreeWalker(document.body || doc, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(), i = 0; n && i < 5000; n = walker.nextNode(), i++) {
        const t = n.textContent.trim();
        const el = n.parentElement;
        if (t.length < 3 || !el || !visible(el)) continue;
        const px = parseFloat(getComputedStyle(el).fontSize) * scale;
        total += t.length;
        sizes.push([px, t.length]);
        const r = el.getBoundingClientRect();
        if (px < 12) {
          small += t.length;
          const at = onScreen(r);
          if (at && (!smallBest || t.length > smallBest.len)) smallBest = { len: t.length, at };
        }
        if (!phoneText && PHONE_RE.test(t) && !el.closest('a[href^="tel:"]')) {
          const num = t.match(PHONE_RE)[0].trim();
          const digits = num.replace(/\D/g, "").slice(-10);
          // only when no tel: link anywhere on the page dials this number
          if (!telLinks.some((a) => a.getAttribute("href").replace(/\D/g, "").endsWith(digits))) {
            phoneText = num;
            phoneRect = onScreen(r);
          }
        }
        if (!copyrightRect && /(©|&copy;|copyright)\s*(\d{4}\s*[-–]\s*)?(19|20)\d{2}/i.test(t)) copyrightRect = onScreen(r);
      }
      if (smallBest) marks.small_text = smallBest.at;
      if (phoneRect) marks.phone_not_tappable = phoneRect;
      if (copyrightRect) marks.stale_copyright = copyrightRect;
      // median text size, weighted by characters
      let textPx = null;
      if (sizes.length) {
        sizes.sort((a, b) => a[0] - b[0]);
        let acc = 0;
        for (const [px, len] of sizes) {
          acc += len;
          if (acc >= total / 2) { textPx = Math.round(px * 10) / 10; break; }
        }
      }
      // tap targets smaller than 32 px on the screen
      let tinyTaps = 0, taps = 0;
      for (const el of document.querySelectorAll("a[href], button, input[type=submit]")) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || !visible(el)) continue;
        taps++;
        if (r.width * scale < 32 || r.height * scale < 32) {
          tinyTaps++;
          if (!marks.tiny_tap) {
            const at = onScreen(r);
            if (at) marks.tiny_tap = at;
          }
        }
      }
      // with a mobile layout, the element that pushes the page wider than the phone
      if (vp) {
        let widest = null;
        const all = document.body ? document.body.querySelectorAll("*") : [];
        for (let i = 0; i < Math.min(all.length, 4000); i++) {
          const r = all[i].getBoundingClientRect();
          if (r.right > window.innerWidth + 8 && r.width > 0 && (!widest || r.right > widest.right)) widest = r;
        }
        if (widest) {
          const at = onScreen(widest);
          if (at) marks.overflow = at;
        }
      }
      return {
        visualScale: Math.round(scale * 1000) / 1000,
        textPx,
        phoneText,
        marks,
        title: document.title || null,
        ttfbMs: nav ? Math.round(nav.responseStart) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadMs: nav && nav.loadEventEnd ? Math.round(nav.loadEventEnd) : null,
        lcpMs: window.__lcp ? Math.round(window.__lcp) : null,
        cls: Math.round((window.__cls || 0) * 1000) / 1000,
        transferBytes: bytes,
        viewportMeta: vp ? vp.getAttribute("content") : null,
        pageWidthPx: Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0),
        viewportWidthPx: window.innerWidth,
        smallTextShare: total ? Math.round((small / total) * 100) / 100 : null,
        tapTargets: taps,
        tinyTapTargets: tinyTaps,
      };
    });
    const shot = await page.screenshot({ type: "jpeg", quality: 70, fullPage: false });
    let html = await page.content();
    const htmlTruncated = html.length > MAX_HTML;
    if (htmlTruncated) html = html.slice(0, MAX_HTML);
    return {
      ok: true,
      url: target.href,
      finalUrl: page.url(),
      status: response ? response.status() : null,
      redirects,
      https: page.url().startsWith("https://"),
      loadedInBudget,
      navigationMs: Date.now() - navStart,
      requests,
      failedRequests,
      consoleErrors,
      ...facts,
      // With isMobile, Chrome widens the layout viewport to fit wide content, so compare with the phone width itself.
      horizontalOverflowPx: Math.max(0, facts.pageWidthPx - PHONE.viewport.width),
      screenshot: { type: "image/jpeg", width: PHONE.viewport.width * PHONE.deviceScaleFactor, height: PHONE.viewport.height * PHONE.deviceScaleFactor, base64: shot.toString("base64") },
      html,
      htmlTruncated,
      browser: browser.version(),
      capturedAt: new Date().toISOString(),
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

function tokenOk(given) {
  if (!TOKEN || typeof given !== "string") return false;
  const a = Buffer.from(given), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res, code, body) {
  const s = JSON.stringify(body);
  res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(s) });
  res.end(s);
}

http
  .createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        const b = await getBrowser();
        return send(res, 200, { ok: true, browser: b.version(), chromeSandboxed });
      }
      if (req.method === "POST" && req.url === "/capture") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 10_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        const budgetMs = Math.min(Math.max(Number(body.budgetMs) || 9000, 3000), 15000);
        const out = await capture({ url: String(body.url || ""), budgetMs });
        return send(res, 200, out);
      }
      send(res, 404, { ok: false, error: "not_found" });
    } catch (e) {
      send(res, 200, { ok: false, error: e.code || "capture_failed", detail: String(e.message || e).slice(0, 200) });
    }
  })
  .listen(PORT, "0.0.0.0", () => {
    startEgressProxy();
    if (!TOKEN) console.error("CAPTURE_TOKEN is not set: every /capture request will be refused");
    console.log(`capture server on :${PORT}, egress guard on 127.0.0.1:${EGRESS_PORT}`);
    getBrowser().catch((e) => console.error("browser launch failed", e));
  });

for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
