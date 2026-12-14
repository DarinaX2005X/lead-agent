// Capture server that runs INSIDE the Luxor sandbox (real Chrome via Playwright).
// It keeps one browser warm and answers POST /capture with what a phone visitor sees:
// a phone-size screenshot, load timings and concrete layout faults, plus the rendered HTML
// for the site-signal module. Started by sandbox/provision.mjs; reached through a Luxor preview URL.
import http from "node:http";
import dns from "node:dns/promises";
import net from "node:net";
import { chromium } from "playwright";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.CAPTURE_PORT || 8080);
const TOKEN = process.env.CAPTURE_TOKEN || "";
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

let browserPromise = null;
function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        args: [
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--disable-quic",
          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        ],
        // All traffic through the egress guard; "<-loopback>" removes Chrome's implicit localhost bypass.
        proxy: { server: `http://127.0.0.1:${EGRESS_PORT}`, bypass: "<-loopback>" },
      })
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

function isPrivateV4(ip) {
  const [a, b, c] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) ||
    (a === 198 && (b === 18 || b === 19)) // benchmarking
  );
}

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateV4(ip);
  if (!net.isIPv6(ip)) return true;
  const v = ip.toLowerCase();
  // IPv4-mapped / -compatible forms: ::ffff:a.b.c.d, ::ffff:7f00:1, ::a.b.c.d
  const mappedDotted = v.match(/^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDotted) return isPrivateV4(mappedDotted[1]);
  const mappedHex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
    return isPrivateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return (
    v === "::" || v === "::1" ||
    v.startsWith("64:ff9b:") || // NAT64 can embed any v4 address
    v.startsWith("fc") || v.startsWith("fd") || // unique local
    /^fe[89ab]/.test(v) || // link-local
    v.startsWith("ff") || // multicast
    v.startsWith("2001:db8") || v.startsWith("::ffff:")
  );
}

async function resolvePublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw Object.assign(new Error("private_address"), { code: "invalid_url" });
    return host;
  }
  const addrs = await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw Object.assign(new Error("dns_failed"), { code: "unreachable" });
  if (addrs.some((a) => isPrivateIp(a.address))) throw Object.assign(new Error("private_address"), { code: "invalid_url" });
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
      // share of visible text rendered smaller than 12px
      let small = 0, total = 0;
      const walker = document.createTreeWalker(document.body || doc, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(), i = 0; n && i < 4000; n = walker.nextNode(), i++) {
        const t = n.textContent.trim();
        if (t.length < 3 || !n.parentElement) continue;
        const cs = getComputedStyle(n.parentElement);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        total += t.length;
        if (parseFloat(cs.fontSize) < 12) small += t.length;
      }
      // tap targets smaller than 32px
      let tinyTaps = 0, taps = 0;
      for (const el of document.querySelectorAll("a[href], button, input[type=submit]")) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        taps++;
        if (r.width < 32 || r.height < 32) tinyTaps++;
      }
      return {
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
        return send(res, 200, { ok: true, browser: b.version() });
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
