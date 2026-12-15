// Capture server that runs INSIDE the Luxor sandbox (real Chrome via Playwright).
// It keeps one browser warm and answers POST /capture with what a phone visitor sees:
// a phone-size screenshot, load timings and concrete layout faults, plus the rendered HTML
// for the site-signal module. POST /render opens a draft of our own could-be page in the same Chrome
// and returns its audit (see render() below). Started by sandbox/provision.mjs; reached through a
// Luxor preview URL.
import http from "node:http";
import dns from "node:dns/promises";
import net from "node:net";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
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
export { assertPublicUrl, resolvePublic };

async function launchBrowser() {
  const { chromium } = await import("playwright"); // loaded only when a browser is needed (tests import the guards alone)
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

export function startEgressProxy(port = EGRESS_PORT) {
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
  proxy.listen(port, "127.0.0.1");
  return proxy;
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

// --- Render + audit of our own could-be drafts ----------------------------------------------
// The could-be studio (web/lib/studio) renders each draft of a redesigned page here, in the same
// real Chrome at phone size, and reads back what a visitor would get: contrast of every text and
// background pair, overflow and clipped text, words broken across lines, how many sizes and colours,
// what is on the first screen, broken images and tap target sizes, plus a screenshot.
// Only our own domain and only the could-be route are allowed; the page still goes through the
// egress guard like every capture.
const RENDER_HOSTS = new Set((process.env.RENDER_HOSTS || "lead-agent-mu.vercel.app").split(",").map((s) => s.trim()).filter(Boolean));
const RENDER_PATH = /^\/p\/[A-Za-z0-9_-]{10,40}\/could-be(\/raw)?$/; // raw: a studio-built page as its own sandboxed document

function renderTarget(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Object.assign(new Error("invalid_url"), { code: "invalid_url" });
  }
  if (u.protocol !== "https:" || !RENDER_HOSTS.has(u.hostname) || u.port || u.username || u.password || !RENDER_PATH.test(u.pathname))
    throw Object.assign(new Error("not_our_page"), { code: "invalid_url" });
  for (const k of u.searchParams.keys()) if (!["d", "e", "t"].includes(k)) throw Object.assign(new Error("bad_query"), { code: "invalid_url" });
  return u;
}

// Runs in the page at 390 x 844, scrolled to the top: what the first screen holds, layout faults,
// tap targets, images, and the distinct sizes and colours the page uses.
// `width` is the screen's real width: on a touch emulation Chrome widens the layout viewport to fit
// content that is too wide, so window.innerWidth would hide the very overflow being measured.
function foldPass(width) {
  const W = width || window.innerWidth, H = window.innerHeight;
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const short = (s, n = 60) => s.replace(/\s+/g, " ").trim().slice(0, n);
  const scroller = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const ox = getComputedStyle(e).overflowX;
      if (ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") return e;
    }
    return null;
  };
  const words = (s) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’&.-]*/gu) || []).length;

  // first screen: words, things, and where the main parts are
  let foldWords = 0, pageWords = 0;
  const foldThings = new Set();
  const foldText = [];
  const sizes = new Map(), colors = new Map(), families = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.replace(/\s+/g, " ").trim();
    const el = n.parentElement;
    if (!t || !el || !visible(el)) continue;
    const cs = getComputedStyle(el);
    const px = Math.round(parseFloat(cs.fontSize) * 2) / 2;
    sizes.set(px, (sizes.get(px) || 0) + t.length);
    colors.set(cs.color, (colors.get(cs.color) || 0) + t.length);
    families.add(cs.fontFamily.split(",")[0].replace(/["']/g, "").trim());
    const w = words(t);
    pageWords += w;
    const r = el.getBoundingClientRect();
    if (r.top < H && r.bottom > 0 && r.left < W) {
      // a block the fold cuts counts only with the part that is on the first screen
      const shownY = r.bottom <= H ? 1 : Math.max(0, (H - r.top) / r.height);
      const shownX = r.right <= W ? 1 : Math.max(0, (W - Math.max(0, r.left)) / r.width); // a card of a side-scrolling row
      foldWords += w * shownY * shownX;
      foldThings.add(el);
      foldText.push(t);
    }
  }
  for (const img of document.images) {
    const r = img.getBoundingClientRect();
    if (visible(img) && r.top < H && r.bottom > 0) foldThings.add(img);
  }
  const rectOf = (sel) => {
    const el = [...document.querySelectorAll(sel)].find(visible);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
  };
  const call = rectOf('a[href^="tel:"]');
  const action = rectOf("a[data-primary]") ?? rectOf('a[href^="tel:"], a.ft-cb__btn, button');
  const name = rectOf("h1");
  const proof = rectOf("[data-lead], .ft-cb__rating");
  // lines a text runs to, from the boxes of its glyph runs (padding does not count)
  const linesOf = (el) => {
    if (!el) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top / 4)));
    return tops.size || null;
  };
  const headlineLines = linesOf([...document.querySelectorAll(".ft-cb__headline, .ft-cb__tagline, .ft-cb__line")].find(visible));
  const nameLines = linesOf([...document.querySelectorAll("h1")].find(visible));

  // overflow wider than the phone, outside the side-scrolling rows that are meant to scroll
  const pageWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const overflow = [];
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (!r.width || (r.right <= W + 1 && r.left >= -1)) continue;
    if (scroller(el) || !visible(el)) continue;
    overflow.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 40), px: Math.round(Math.max(r.right - W, -r.left)), text: short(el.textContent || "", 40) });
    if (overflow.length >= 6) break;
  }

  // text that runs past the edge of the screen even where a wide wrapper hides the overflow
  // (overflow-x: hidden on the page or a full-width section cuts it instead of scrolling)
  const offscreen = [];
  const tw2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw2.nextNode(); n && offscreen.length < 6; n = tw2.nextNode()) {
    const t = n.textContent.trim();
    const el = n.parentElement;
    if (t.length < 2 || !el || !visible(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (!r.width || (r.right <= W + 1 && r.left >= -1)) continue;
    const sc = scroller(el);
    const cs = sc ? getComputedStyle(sc) : null;
    const meant = sc && (cs.overflowX === "auto" || cs.overflowX === "scroll" || sc.getBoundingClientRect().width < W - 2);
    if (!meant) offscreen.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 40), px: Math.round(Math.max(r.right - W, -r.left)), text: short(t, 40) });
  }

  // a short label squeezed into a column so narrow that every word sits on its own line ("Meet / the /
  // team"): small text of three to six words, wrapped into as many lines as it has words
  const squeezed = [];
  {
    const tw5 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw5.nextNode(); n && squeezed.length < 6; n = tw5.nextNode()) {
      const t = n.textContent.replace(/\s+/g, " ").trim();
      const el = n.parentElement;
      const words = t.split(" ").filter(Boolean).length;
      if (words < 3 || words > 6 || !el || !visible(el) || parseFloat(getComputedStyle(el).fontSize) >= 24) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
      if (tops.size >= words) squeezed.push({ text: short(t, 40), words, lines: tops.size, y: Math.round(range.getBoundingClientRect().top + window.scrollY) });
    }
  }

  // text touching the screen edge: a line of text that sits inside the screen but within 8 px of its left
  // or right edge (text needs side margins; a scrolled row's items cut by the edge are left alone)
  const edge = [];
  {
    const tw4 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw4.nextNode(); n && edge.length < 6; n = tw4.nextNode()) {
      const t = n.textContent.trim();
      const el = n.parentElement;
      if (t.length < 2 || !el || !visible(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 2 || r.left < 0 || r.right > W) continue;
        if (r.left < 8 || r.right > W - 8) {
          edge.push({ text: short(t, 30), side: r.left < 8 ? "left" : "right", px: Math.round(r.left < 8 ? r.left : W - r.right), y: Math.round(r.top + window.scrollY) });
          break;
        }
      }
    }
  }

  // texts that collide: two runs of text of different elements whose glyph boxes overlap on screen
  // (a large headline running into the phone number or the navigation)
  const overlaps = [];
  {
    const boxes = [];
    // a bar fixed or stuck to the screen passes over the page on purpose: it is not measured against the
    // text it floats over, but everything inside one bar is measured against itself (a button over the
    // name in a sticky header is a collision)
    const layerOf = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const pos = getComputedStyle(e).position;
        if (pos === "fixed" || pos === "sticky") return e;
      }
      return null;
    };
    const tw3 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw3.nextNode(); n && boxes.length < 400; n = tw3.nextNode()) {
      const t = n.textContent.trim();
      const el = n.parentElement;
      if (t.length < 2 || !el || !visible(el)) continue;
      const layer = layerOf(el);
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 2 && r.height > 2) boxes.push({ el, t, r, layer });
    }
    // buttons and links drawn as a solid box: a box laid over text hides it even where no letters meet
    const controls = [];
    for (const el of document.querySelectorAll("a, button, [role=button]")) {
      if (controls.length >= 120 || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const solid = (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) || parseFloat(cs.borderTopWidth) >= 1;
      const r = el.getBoundingClientRect();
      if (solid && r.width > 8 && r.height > 8) controls.push({ el, r, layer: layerOf(el), t: (el.textContent || el.getAttribute("aria-label") || "a button").trim() });
    }
    const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    for (let i = 0; i < boxes.length && overlaps.length < 6; i++)
      for (let j = i + 1; j < boxes.length && overlaps.length < 6; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.layer !== b.layer || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const area = inter(a.r, b.r);
        const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
        if (area > 0.12 * small && area > 30) overlaps.push({ a: short(a.t, 30), b: short(b.t, 30), y: Math.round(a.r.top + window.scrollY) });
      }
    for (const a of boxes) {
      if (overlaps.length >= 6) break;
      for (const k of controls) {
        if (a.layer !== k.layer || k.el.contains(a.el) || a.el.contains(k.el)) continue;
        // more than a letter's width of the text under the box, over most of its height
        const ix = Math.min(a.r.right, k.r.right) - Math.max(a.r.left, k.r.left);
        const iy = Math.min(a.r.bottom, k.r.bottom) - Math.max(a.r.top, k.r.top);
        if (ix >= 6 && iy >= 0.5 * a.r.height) {
          overlaps.push({ a: short(a.t, 30), b: short(k.t, 30), y: Math.round(a.r.top + window.scrollY) });
          break;
        }
      }
    }
  }

  // text cut off by its box (line-clamped quotes are meant to be cut and are counted apart)
  const clipped = [];
  let clamped = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (!el.textContent.trim() || !visible(el)) continue;
    const cs = getComputedStyle(el);
    const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== "none";
    const hideX = cs.overflowX === "hidden" || cs.overflowX === "clip";
    const hideY = cs.overflowY === "hidden" || cs.overflowY === "clip";
    if (clamp) {
      if (el.scrollHeight > el.clientHeight + 2) clamped++;
      continue;
    }
    if (el.querySelector("img")) continue; // a photo frame crops its photo on purpose
    const cutX = hideX && el.scrollWidth > el.clientWidth + 2;
    const cutY = hideY && el.scrollHeight > el.clientHeight + 2 && cs.overflowY !== "auto";
    if (cutX || cutY) clipped.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 40), text: short(el.textContent, 50) });
    if (clipped.length >= 6) break;
  }

  // a word broken across two lines in a name, heading, fact or button
  const broken = [];
  for (const el of document.querySelectorAll("h1, h2, h3, a, button, b, .ft-cb__fact, .ft-cb__sign, .ft-cb__band-name")) {
    if (!visible(el)) continue;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const re = /\S{4,}/g;
      let m;
      while ((m = re.exec(n.textContent))) {
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top / 4)));
        if (tops.size > 1) broken.push({ word: m[0].slice(0, 30), in: el.tagName.toLowerCase() });
        if (broken.length >= 6) break;
      }
    }
  }

  // tap targets
  const taps = [];
  let tapCount = 0;
  for (const el of document.querySelectorAll("a[href], button")) {
    if (!visible(el)) continue;
    tapCount++;
    const r = el.getBoundingClientRect();
    if (r.width < 44 || r.height < 44) taps.push({ text: short(el.textContent || el.getAttribute("aria-label") || "", 30), w: Math.round(r.width), h: Math.round(r.height) });
  }

  // images
  const imgs = [...document.images];
  const brokenImages = imgs.filter((i) => !i.getAttribute("src") || (i.complete && i.naturalWidth === 0)).map((i) => short(i.getAttribute("src") || "(none)", 80));
  const emptySections = [...document.querySelectorAll("section, ul, ol")].filter((s) => visible(s) && !s.textContent.trim() && !s.querySelector("img")).length;

  const backgrounds = new Set();
  for (const el of document.body.querySelectorAll("*")) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c) && visible(el)) backgrounds.add(c);
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  return {
    viewport: { width: W, height: H },
    pageHeight: Math.round(document.documentElement.scrollHeight),
    pageWidth,
    fold: {
      words: Math.round(foldWords),
      things: foldThings.size,
      text: foldText.join(" / ").slice(0, 1200),
      call,
      action,
      name,
      proof,
      headlineLines,
      nameLines,
    },
    pageWords,
    overflow,
    offscreen,
    overlaps,
    edge,
    squeezed,
    clipped,
    clamped,
    brokenWords: broken,
    taps: { count: tapCount, small: taps.slice(0, 12), smallCount: taps.length },
    images: { count: imgs.length, broken: brokenImages },
    emptySections,
    distinct: { sizes: sizes.size, colors: colors.size, backgrounds: backgrounds.size, families: [...families], sizeList: top(sizes, 16).sort((a, b) => a - b) },
    pageText: (document.body.innerText || "").replace(/\n{2,}/g, "\n").slice(0, 4000),
  };
}

// Runs with the viewport as tall as the page, so every text has a point on screen: the colour of each
// text against what is really behind it (the stack of backgrounds, or a photo).
function contrastPass() {
  const parse = (c) => {
    if (!c) return null;
    let m = c.match(/^rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    m = c.match(/^color\(srgb ([^)]+)\)/);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
    }
    return null;
  };
  const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const lum = (c) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    let base = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
    return base;
  };
  // is a photo the first thing painted under this point (before any solid background)?
  const overPhoto = (x, y, el) => {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    for (const e of document.elementsFromPoint(x, y)) {
      if (e === el || el.contains(e)) continue;
      if (e.tagName === "IMG" || e.tagName === "VIDEO") return true;
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] >= 1) return false;
    }
    return false;
  };
  // the part of the could-be page a text sits in (its nearest ft-cb__ class), so a fault can be named
  const where = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const m = String(e.className || "").match(/ft-cb__([a-z-]+)/);
      if (m) return m[1] + (e.dataset && e.dataset.kind ? ":" + e.dataset.kind : "");
    }
    return el.tagName.toLowerCase();
  };
  const pairs = new Map();
  let photoText = 0;
  const photoRects = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.replace(/\s+/g, " ").trim();
    const el = n.parentElement;
    if (!t || !el) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (overPhoto(r.left + Math.min(r.width, 40) / 2, r.top + r.height / 2, el)) {
      photoText++;
      // measured against the photo's own pixels afterwards (photoContrast)
      const fg0 = parse(cs.color);
      if (fg0 && photoRects.length < 24 && r.width >= 4 && r.height >= 4)
        photoRects.push({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, fg: fg0.slice(0, 3), size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400, sample: t.slice(0, 40), where: where(el) });
      continue;
    }
    const bg = bgOf(el);
    let fg = parse(cs.color);
    if (!fg) continue;
    if (fg[3] < 1) fg = over(fg, bg);
    const size = parseFloat(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const q = ratio(fg, bg);
    const key = hex(fg) + "|" + hex(bg);
    const p = pairs.get(key);
    if (!p) pairs.set(key, { fg: hex(fg), bg: hex(bg), ratio: Math.round(q * 100) / 100, need: large ? 3 : 4.5, minSize: size, chars: t.length, sample: t.slice(0, 40), where: where(el) });
    else {
      p.chars += t.length;
      if (!large && p.need === 3) {
        p.need = 4.5;
        p.minSize = size;
        p.sample = t.slice(0, 40);
        p.where = where(el);
      }
    }
  }
  const list = [...pairs.values()].sort((a, b) => a.ratio / a.need - b.ratio / b.need);
  return { pairs: list.slice(0, 24), pairCount: list.length, failing: list.filter((p) => p.ratio < p.need), photoText, photoRects, minRatio: list.length ? list[0].ratio : null };
}

// Playwright screenshots are 8-bit, non-interlaced RGB or RGBA PNGs.
function decodePng(buf) {
  let off = 8, w = 0, h = 0, ch = 0;
  const data = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString("ascii", off + 4, off + 8), body = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      ch = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !ch || body[12]) throw new Error("png");
    } else if (type === "IDAT") data.push(body);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = w * ch, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[dst + x - ch] : 0, b = y ? px[dst - stride + x] : 0, c = x >= ch && y ? px[dst - stride + x - ch] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[dst + x] = v & 255;
    }
  }
  return { w, h, ch, px };
}

// The colours a screenshot is painted with, as a designer would name them: how light the field is, the
// colours by area, and the saturated ones (the brand's colours are usually the saturated ones).
function paletteOf(png) {
  const { w, h, ch, px } = decodePng(png);
  const buckets = new Map();
  let n = 0, lightSum = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * ch;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const e = buckets.get(k) || { r: 0, g: 0, b: 0, n: 0 };
      e.r += r; e.g += g; e.b += b; e.n++;
      buckets.set(k, e);
      lightSum += (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
      n++;
    }
  const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const cols = [...buckets.values()].map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, share: e.n / n }));
  // merge near colours (within 28 in RGB) so a gradient counts as one colour
  cols.sort((a, b) => b.share - a.share);
  const merged = [];
  for (const c of cols) {
    const m = merged.find((x) => Math.hypot(x.r - c.r, x.g - c.g, x.b - c.b) < 28);
    if (m) m.share += c.share;
    else merged.push({ ...c });
  }
  const chroma = (c) => (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
  const top = merged.slice(0, 8).map((c) => ({ c: hex(c), share: Math.round(c.share * 1000) / 1000 }));
  const saturated = merged.filter((c) => chroma(c) > 0.28 && c.share > 0.004).slice(0, 5).map((c) => ({ c: hex(c), share: Math.round(c.share * 1000) / 1000 }));
  return { light: Math.round((lightSum / n) * 100) / 100, field: top[0]?.c ?? null, top, saturated };
}

const lumOf = (r, g, b) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

// Text laid over a photo: the text is hidden, the photo behind each line is photographed, and the
// text colour is compared with its pixels. The ratio held by 90% of the pixels behind the letters counts.
async function photoContrast(page, rects) {
  if (!rects?.length) return [];
  const style = await page.addStyleTag({ content: "*{color:transparent!important;text-shadow:none!important;-webkit-text-stroke:0!important;caret-color:transparent!important}" }).catch(() => null);
  const out = [];
  try {
    for (const r of rects) {
      const clip = { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.max(2, Math.min(r.w, 390)), height: Math.max(2, Math.min(r.h, 400)) };
      const png = await page.screenshot({ type: "png", clip, fullPage: true }).catch(() => null);
      if (!png) continue;
      const { w, h, ch, px } = decodePng(png);
      const fl = lumOf(...r.fg);
      const ratios = [];
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * ch;
        const bl = lumOf(px[i], px[i + 1], px[i + 2]);
        const [hi, lo] = fl > bl ? [fl, bl] : [bl, fl];
        ratios.push((hi + 0.05) / (lo + 0.05));
      }
      if (!ratios.length) continue;
      ratios.sort((a, b) => a - b);
      const q = ratios[Math.floor(ratios.length * 0.1)];
      const large = r.size >= 24 || (r.size >= 18.66 && r.weight >= 700);
      out.push({ fg: "#" + r.fg.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""), bg: "photo", ratio: Math.round(q * 100) / 100, need: large ? 3 : 4.5, minSize: r.size, chars: r.sample.length, sample: r.sample, where: r.where + ":photo" });
    }
  } finally {
    if (style) await style.evaluate((n) => n.remove()).catch(() => {});
  }
  return out;
}

// A draft is opened either by its signed URL on our own domain, or as the document itself (the studio
// sends the sanitized page it is about to show). A document is loaded with setContent: its own CSP
// meta still applies, and every request it makes still goes through the egress guard. A responsive page
// is rendered and measured at a phone, a tablet and a desktop width at once.
const VIEWS = {
  390: { ...PHONE },
  768: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", locale: "en-US" },
  1440: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "en-US" },
};

async function renderAt(browser, target, width) {
  const started = Date.now();
  const view = VIEWS[width];
  const context = await browser.newContext({ ...view });
  const page = await context.newPage();
  let consoleErrors = 0;
  page.on("console", (m) => m.type() === "error" && consoleErrors++);
  try {
    let status = 200;
    const fail = (e) => {
      throw Object.assign(new Error(String(e.message || e).split("\n")[0]), { code: /timeout/i.test(String(e)) ? "timeout" : "unreachable" });
    };
    if (target.html) await page.setContent(target.html, { waitUntil: "load", timeout: 12000 }).catch(fail);
    else {
      const response = await page.goto(target.url.href, { waitUntil: "load", timeout: 12000 }).catch(fail);
      status = response ? response.status() : null;
      if (status !== 200) return { ok: false, error: "bad_status", status, elapsedMs: Date.now() - started };
    }
    const loadedMs = Date.now() - started;
    if (!(await page.waitForSelector(".ft-cb", { timeout: 6000 }).catch(() => null))) return { ok: false, error: "not_rendered", status, elapsedMs: Date.now() - started };
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 700) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
    });
    await page
      .evaluate(() => Promise.race([Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))), new Promise((r) => setTimeout(r, 5000))]))
      .catch(() => {});
    await page.waitForTimeout(150);
    const fold = await page.evaluate(foldPass, width);
    const shot = await page.screenshot({ type: "jpeg", quality: width === 390 ? 72 : 62, fullPage: false });
    const palette = await page.screenshot({ type: "png", fullPage: false }).then(paletteOf).catch(() => null);
    const H = view.viewport.height;
    const fullH = Math.min(Math.max(fold.pageHeight, H), 9000);
    // the whole page for the critic's eye (one device pixel, capped), before the tall viewport for contrast
    let full = null;
    if (target.html) {
      const cap = width === 1440 ? 4800 : 5600;
      const png = await page.screenshot({ type: "jpeg", quality: 55, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(fullH, cap) }, scale: "css" }).catch(() => null);
      if (png) full = { width, height: Math.min(fullH, cap), base64: png.toString("base64") };
    }
    await page.setViewportSize({ width, height: fullH });
    await page.waitForTimeout(80);
    const contrast = await page.evaluate(contrastPass);
    const overPhotos = await photoContrast(page, contrast.photoRects).catch(() => []);
    delete contrast.photoRects;
    contrast.photo = overPhotos;
    for (const p of overPhotos) if (p.ratio < p.need) contrast.failing.push(p);
    return {
      ok: true,
      width,
      status,
      palette,
      ...fold,
      contrast,
      consoleErrors,
      loadedMs,
      screenshot: { type: "image/jpeg", width: width * (view.deviceScaleFactor || 1), height: H * (view.deviceScaleFactor || 1), base64: shot.toString("base64") },
      full,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function render({ url, html, widths }) {
  const started = Date.now();
  const target = html ? { html } : { url: renderTarget(url) };
  const browser = await getBrowser();
  const list = Array.isArray(widths) && widths.length ? widths.filter((w) => VIEWS[w]) : [390];
  const results = await Promise.all(list.map((w) => renderAt(browser, target, w).catch((e) => ({ ok: false, error: e.code || "render_failed", detail: String(e.message || e).slice(0, 160) }))));
  const phone = results[list.indexOf(390)] ?? results[0];
  if (!phone?.ok) return phone ?? { ok: false, error: "render_failed" };
  const views = {};
  list.forEach((w, i) => {
    if (w !== phone.width && results[i]?.ok) views[w] = results[i];
  });
  return { ...phone, views, browser: browser.version(), renderedAt: new Date().toISOString(), elapsedMs: Date.now() - started };
}

// --- Gather: what a site really holds, for the could-be studio ----------------------------------
// The studio redesigns a site from what is on it. POST /gather opens the home page in a desktop window
// (through the same egress guard), screenshots it as it looks today, reads its content in reading order
// (headings, paragraphs, lists, tables, repeated items such as products, dishes or projects with their
// prices, images, links, the colours and type it paints with), follows up to five pages of its own
// navigation and reads those too, then lays the site's images (and any listing photos passed in) out on
// one labelled contact sheet so a model can see them. Nothing is stored here.
// The browser's own identity: a desktop user agent that does not match the real Chrome is refused by
// some sites' firewalls (an HTTP/2 protocol error), so the desktop and tablet readings do not spoof one.
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "en-US" };

// Runs in a site's page. Pure DOM reading, bounded in count and size.
function inventoryPass(isHome) {
  const clip = (s, n) => (s || "").replace(/\s+/g, " ").trim().slice(0, n);
  const vis = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const abs = (h) => {
    try {
      const u = new URL(h, location.href);
      return /^https?:$/.test(u.protocol) || /^(mailto|tel):$/.test(u.protocol) ? u.href : null;
    } catch {
      return null;
    }
  };
  const PRICE = /(?:[$£€]\s?\d[\d,]*(?:\.\d{2})?|\d[\d,]*(?:\.\d{2})?\s?(?:USD|GBP|EUR|AUD|CAD)\b)/;
  const chrome = (el) => Boolean(el.closest("header, nav, footer, [role=navigation], [role=banner], [role=contentinfo], .header, .footer, #header, #footer, .menu, .navbar"));
  const out = { title: document.title || "", lang: document.documentElement.lang || "", meta: {}, nav: [], actions: [], blocks: [], items: [], tables: [], images: [], links: [], footer: [], colors: {}, fonts: [], contact: { tel: [], email: [] }, social: [] };
  const metaOf = (sel, attr = "content") => document.querySelector(sel)?.getAttribute(attr) || null;
  out.meta = {
    description: clip(metaOf('meta[name="description"]'), 300),
    siteName: clip(metaOf('meta[property="og:site_name"]'), 80),
    ogImage: abs(metaOf('meta[property="og:image"]') || ""),
    themeColor: metaOf('meta[name="theme-color"]'),
    viewport: metaOf('meta[name="viewport"]'),
    generator: clip(metaOf('meta[name="generator"]'), 60),
  };
  // links: navigation (the site's own structure), actions that look like buttons, documents, social, contact
  const seenLink = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    const href = abs(a.getAttribute("href"));
    const label = clip(a.innerText || a.getAttribute("aria-label") || a.title || "", 60);
    if (!href) continue;
    if (href.startsWith("tel:")) {
      const n = href.slice(4).replace(/[^\d+]/g, "");
      if (n.length >= 7 && !out.contact.tel.includes(n)) out.contact.tel.push(n);
      continue;
    }
    if (href.startsWith("mailto:")) {
      const m = href.slice(7).split("?")[0];
      if (/^[^@\s]+@[^@\s]+$/.test(m) && !out.contact.email.includes(m)) out.contact.email.push(m);
      continue;
    }
    const u = new URL(href);
    if (/(^|\.)(facebook|instagram|twitter|x|linkedin|youtube|tiktok|pinterest|yelp|tripadvisor)\.com$/i.test(u.hostname)) {
      if (!out.social.some((s) => s.href === href)) out.social.push({ label: u.hostname.replace(/^www\./, "").split(".")[0], href });
      continue;
    }
    if (!label || label.length < 2) continue;
    const key = label.toLowerCase() + "|" + u.href.replace(/#.*$/, "");
    if (seenLink.has(key)) continue;
    seenLink.add(key);
    const inNav = Boolean(a.closest("nav, header, [role=navigation], .menu, .navbar, #menu, #nav"));
    const cs = getComputedStyle(a);
    const bg = cs.backgroundColor;
    const buttonish = (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) || /btn|button|cta/i.test(a.className) || a.getAttribute("role") === "button";
    const doc = /\.(pdf|docx?|xlsx?)(\?|$)/i.test(u.pathname);
    const same = u.hostname.replace(/^www\./, "") === location.hostname.replace(/^www\./, "");
    const kind = doc ? "doc" : inNav && same ? "nav" : buttonish ? "action" : same ? "page" : "out";
    if (out.links.length < 160) out.links.push({ label, href: u.href, kind, inNav });
  }
  // colours as painted: background by visible area (first three screens), text by characters
  const bgArea = new Map();
  const H = Math.max(window.innerHeight * 3, 2400);
  const all = [...document.body.querySelectorAll("*")].slice(0, 6000);
  for (const el of [document.body, ...all]) {
    const cs = getComputedStyle(el);
    const c = cs.backgroundColor;
    if (!c || /rgba\(0, 0, 0, 0\)|transparent/.test(c)) continue;
    const r = el.getBoundingClientRect();
    const top = Math.max(0, r.top + scrollY), bottom = Math.min(H, r.bottom + scrollY);
    const a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(0, r.left)) * Math.max(0, bottom - top);
    if (a > 0 && vis(el)) bgArea.set(c, (bgArea.get(c) || 0) + a);
  }
  const textColor = new Map(), fontChars = new Map(), headFonts = new Map();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(), i = 0; n && i < 4000; n = tw.nextNode(), i++) {
    const t = n.textContent.trim();
    const el = n.parentElement;
    if (t.length < 2 || !el || !vis(el)) continue;
    const cs = getComputedStyle(el);
    textColor.set(cs.color, (textColor.get(cs.color) || 0) + t.length);
    const fam = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    fontChars.set(fam, (fontChars.get(fam) || 0) + t.length);
    if (el.closest("h1,h2,h3") || parseFloat(cs.fontSize) >= 28) headFonts.set(fam, (headFonts.get(fam) || 0) + t.length);
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const totalBg = [...bgArea.values()].reduce((s, v) => s + v, 0) || 1;
  out.colors = {
    background: top(bgArea, 8).map(([c, a]) => ({ c, share: Math.round((a / totalBg) * 100) / 100 })),
    text: top(textColor, 6).map(([c, n]) => ({ c, chars: n })),
    buttons: [...new Set([...document.querySelectorAll("a, button")].filter((e) => vis(e)).map((e) => getComputedStyle(e).backgroundColor).filter((c) => c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)))].slice(0, 6),
  };
  out.fonts = [...top(fontChars, 4).map(([f, n]) => ({ family: f, chars: n, role: "text" })), ...top(headFonts, 2).map(([f, n]) => ({ family: f, chars: n, role: "headings" }))];
  // images: <img> and large CSS backgrounds, with where they sit and what they show
  const seenImg = new Set();
  const contextOf = (el) => {
    const fig = el.closest("figure")?.querySelector("figcaption");
    if (fig) return clip(fig.innerText, 120);
    for (let e = el.parentElement, d = 0; e && d < 4; e = e.parentElement, d++) {
      const h = e.querySelector("h1,h2,h3,h4,h5,strong,b");
      if (h && clip(h.innerText, 100)) return clip(h.innerText, 100);
    }
    return "";
  };
  const addImg = (src, el, w, h, alt) => {
    const s = abs(src);
    if (!s || !/^https?:/.test(s) || seenImg.has(s)) return;
    const r = el.getBoundingClientRect();
    const logo = /logo/i.test(s + " " + (alt || "") + " " + el.className + " " + (el.parentElement?.className || "")) || (Boolean(el.closest("header")) && r.top + scrollY < 200);
    if (!logo && (w < 220 || h < 160) && r.width * r.height < 60000) return;
    seenImg.add(s);
    out.images.push({ src: s, alt: clip(alt, 140), w, h, shownW: Math.round(r.width), shownH: Math.round(r.height), y: Math.round(r.top + scrollY), logo, context: contextOf(el) });
  };
  for (const img of document.images) {
    if (out.images.length >= 60) break;
    // a lazy image that has not loaded yet still names its real source and size in its attributes
    const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original") || (img.getAttribute("data-srcset") || "").split(/\s+/)[0];
    const src = (img.currentSrc && !/^data:/.test(img.currentSrc) ? img.currentSrc : "") || (img.src && !/^data:/.test(img.src) ? img.src : "") || lazy;
    if (!src || /^data:/.test(src) || /\b(pixel|spacer|blank|tracking)\b/i.test(src)) continue;
    // an image that finished loading with no pixels is broken on their own site: never a candidate
    if (img.complete && !img.naturalWidth && !lazy) continue;
    const w = img.naturalWidth || Number(img.getAttribute("width")) || Math.round(img.getBoundingClientRect().width) || 0;
    const h = img.naturalHeight || Number(img.getAttribute("height")) || Math.round(img.getBoundingClientRect().height) || 0;
    addImg(src, img, w, h, img.alt || "");
  }
  for (const el of all) {
    if (out.images.length >= 70) break;
    const bi = getComputedStyle(el).backgroundImage;
    if (!bi || bi === "none" || !/url\(/.test(bi)) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 90000) continue;
    const m = bi.match(/url\(["']?([^"')]+)["']?\)/);
    if (m && !/^data:/.test(m[1])) addImg(m[1], el, Math.round(r.width), Math.round(r.height), el.getAttribute("aria-label") || "");
  }
  // repeated items: a parent with 3+ children of one shape, each with an image, a title or a price
  const itemSeen = new Set();
  const sig = (e) => e.tagName + "." + [...e.classList].filter((c) => !/active|odd|even|first|last|\d/.test(c)).slice(0, 2).join(".");
  const parents = [...document.body.querySelectorAll("ul, ol, div, section, tbody, dl")].slice(0, 3000);
  for (const p of parents) {
    if (out.items.length >= 80) break;
    const kids = [...p.children].filter(vis);
    if (kids.length < 3 || kids.length > 80) continue;
    const s0 = sig(kids[0]);
    const same = kids.filter((k) => sig(k) === s0);
    if (same.length < 3 || same.length / kids.length < 0.6) continue;
    if (chrome(p) && !p.closest("main")) continue;
    const rich = same.filter((k) => k.querySelector("img") || PRICE.test(k.innerText) || k.querySelector("h2,h3,h4,h5,strong,b"));
    if (rich.length < 3) continue;
    const group = (() => {
      for (let e = p, d = 0; e && d < 6; e = e.parentElement, d++) {
        let prev = e.previousElementSibling;
        for (let k = 0; prev && k < 3; prev = prev.previousElementSibling, k++) if (/^H[1-4]$/.test(prev.tagName) || prev.querySelector?.("h1,h2,h3,h4")) return clip((/^H/.test(prev.tagName) ? prev : prev.querySelector("h1,h2,h3,h4")).innerText, 80);
      }
      return "";
    })();
    for (const k of rich.slice(0, 40)) {
      const text = clip(k.innerText, 400);
      if (!text && !k.querySelector("img")) continue;
      const key = text.slice(0, 80);
      if (itemSeen.has(key)) continue;
      itemSeen.add(key);
      const t = k.querySelector("h1,h2,h3,h4,h5,h6,strong,b,a,dt") || k;
      const title = clip(t.innerText, 90);
      const price = (text.match(PRICE) || [null])[0];
      const img = k.querySelector("img");
      const a = k.querySelector("a[href]");
      const rest = clip(text.replace(title, "").replace(price || "\u0000", ""), 260);
      out.items.push({ group, title, text: rest, price, img: img ? abs(img.currentSrc || img.src) : null, href: a ? abs(a.getAttribute("href")) : null });
      itemSeen.add(text);
    }
  }
  // tables (menus, price lists, timetables)
  for (const t of document.querySelectorAll("table")) {
    if (out.tables.length >= 6 || !vis(t)) continue;
    const rows = [...t.rows].slice(0, 40).map((r) => [...r.cells].slice(0, 8).map((c) => clip(c.innerText, 80)));
    const filled = rows.filter((r) => r.some(Boolean) && r.length >= 2);
    if (filled.length < 2) continue;
    // a layout table (the whole page in cells) is not a table of content
    if (filled.some((r) => r.some((c) => c.length > 78)) && filled.length < 4) continue;
    if (t.querySelector("table") || t.innerText.length > 4000) continue;
    const cap = t.caption?.innerText || "";
    out.tables.push({ heading: clip(cap, 80), rows: filled });
  }
  // text in reading order: headings, paragraphs, list items, quotes; chrome (header, nav, footer) apart
  const seenText = new Set();
  const nodes = document.body.querySelectorAll("h1, h2, h3, h4, h5, p, li, blockquote, dt, dd, figcaption, address, td, div, span");
  for (const el of nodes) {
    if (out.blocks.length >= 400) break;
    if (!vis(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "div" || tag === "span" || tag === "td") {
      // a div or cell that holds text directly (old sites put paragraphs in bare divs and table cells)
      const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" ");
      if (clip(own, 400).length < 40) continue;
      if (el.querySelector("p, h1, h2, h3, li, table")) continue;
    } else if (tag === "li" && el.querySelector("li, p")) continue;
    if (el.closest("table") && tag !== "td" && el.closest("table").rows?.length > 1 && out.tables.length) {
      // already read as a table
    }
    const text = clip(el.innerText, 900);
    if (text.length < 2 || seenText.has(text)) continue;
    seenText.add(text);
    const kind = /^h[1-5]$/.test(tag) ? "h" + tag[1] : tag === "li" || tag === "dd" || tag === "dt" ? "li" : tag === "blockquote" ? "quote" : "p";
    if (el.closest("footer, [role=contentinfo], .footer, #footer")) {
      if (out.footer.length < 20 && text.length > 3) out.footer.push(text);
      continue;
    }
    if (el.closest("nav, [role=navigation]") || (kind === "li" && el.closest("header"))) continue;
    out.blocks.push({ kind, text });
  }
  return out;
}

async function readPage(context, url, budgetMs, isHome) {
  const page = await context.newPage();
  try {
    // a slow site is read with whatever it has drawn by the deadline
    const t0 = Date.now();
    const resp = await page.goto(url, { waitUntil: "commit", timeout: Math.max(2500, budgetMs - 1500) });
    await page.waitForLoadState("domcontentloaded", { timeout: Math.max(800, budgetMs - 1500 - (Date.now() - t0)) }).catch(() => {});
    await page.waitForLoadState("load", { timeout: Math.max(300, Math.min(budgetMs / 3, budgetMs - 1200 - (Date.now() - t0))) }).catch(() => {});
    // lazy content: scroll through once
    await page.evaluate(async () => {
      const h = Math.min(document.documentElement.scrollHeight, 12000);
      for (let y = 0; y < h; y += 900) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    }).catch(() => {});
    await page.waitForTimeout(250);
    const inv = await page.evaluate(inventoryPass, isHome);
    let shot = null;
    let fold = null;
    let brand = null;
    if (isHome) {
      const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 900);
      shot = (await page.screenshot({ type: "jpeg", quality: 55, clip: { x: 0, y: 0, width: 1440, height: Math.min(Math.max(h, 900), 2400) } }).catch(() => null))?.toString("base64") ?? null;
      // today's first screen on a desktop, as a visitor sees it (the proof page's desktop comparison)
      fold = (await page.screenshot({ type: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 1440, height: 900 } }).catch(() => null))?.toString("base64") ?? null;
      // the brand as it is painted: the first screen, the header strip and the logo
      try {
        const foldPng = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1440, height: 900 }, timeout: 8000 });
        const headPng = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1440, height: 180 }, timeout: 8000 });
        const logoBox = await page.evaluate(() => {
          const im = [...document.images].find((i) => /logo/i.test(i.src + i.alt + i.className + (i.parentElement?.className || "")) && i.getBoundingClientRect().width > 30);
          const r = im?.getBoundingClientRect();
          return r && r.width > 20 && r.height > 10 && r.top < 900 ? { x: Math.max(0, r.left), y: Math.max(0, r.top + window.scrollY), width: Math.min(r.width, 700), height: Math.min(r.height, 300) } : null;
        });
        const logoPng = logoBox ? await page.screenshot({ type: "png", clip: logoBox }).catch(() => null) : null;
        brand = { page: paletteOf(foldPng), header: paletteOf(headPng), logo: logoPng ? paletteOf(logoPng) : null };
      } catch {
        brand = null;
      }
    }
    return { url: page.url(), status: resp ? resp.status() : null, inv, shot, fold, brand };
  } catch (e) {
    return { url, error: String(e.message || e).split("\n")[0].slice(0, 160) };
  } finally {
    await page.close().catch(() => {});
  }
}

// Picks the pages a visitor would open from the home page's own navigation, in its order. A pitch for one
// section of a larger site (one location of a company, /phoenix/) reads only pages inside that section,
// so another location's text never mixes in.
function pagesToRead(home, max, start) {
  const base = new URL(home.url);
  const scope = (() => {
    try {
      const seg = new URL(start || home.url).pathname.split("/").filter(Boolean)[0];
      return seg && !/\.(php|html?|aspx?)$/i.test(seg) ? `/${seg.toLowerCase()}/` : null;
    } catch {
      return null;
    }
  })();
  const skip = /(^|\/)(cart|basket|checkout|login|log-in|signin|sign-in|account|register|privacy|terms|cookie|policy|legal|sitemap|search|feed|wp-admin|wp-login|tag|category\/uncategorized)(\/|$|\.)/i;
  const out = [];
  const norm = (h) => h.replace(/[#?].*$/, "").replace(/^(https?:\/\/)www\./, "$1").replace(/\/(index|default|home)\.(php|html?|aspx?)$/i, "").replace(/\/$/, "").toLowerCase();
  const seen = new Set([norm(base.href)]);
  const cands = [...home.inv.links.filter((l) => l.kind === "nav"), ...home.inv.links.filter((l) => l.kind === "page" || (l.kind === "action" && l.href.includes(base.hostname.replace(/^www\./, ""))))];
  for (const l of cands) {
    if (out.length >= max) break;
    let u;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    if (skip.test(u.pathname) || /\.(pdf|jpe?g|png|gif|zip|docx?)$/i.test(u.pathname)) continue;
    if (scope && !(u.pathname.toLowerCase() + "/").startsWith(scope)) continue;
    const key = norm(u.href);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u.href.replace(/#.*$/, ""));
  }
  return out;
}

// One labelled sheet of images (site images m1.., listing photos g1..), so a model can see them.
async function contactSheet(context, imgs) {
  if (!imgs.length) return null;
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 1200, height: 800 });
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#888;font:600 15px/1.2 sans-serif;color:#fff}main{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:8px}figure{margin:0;background:#666;height:250px;display:flex;flex-direction:column}img{flex:1;min-height:0;width:100%;object-fit:contain}figcaption{padding:4px 6px;background:#222}</style><main>${imgs
      .map((i) => `<figure><img src="${esc(i.src)}" referrerpolicy="no-referrer"><figcaption>${esc(i.id)}${i.w ? ` ${i.w}x${i.h}` : ""}</figcaption></figure>`)
      .join("")}</main>`;
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 4000 });
    await page.evaluate(() => Promise.race([Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))), new Promise((r) => setTimeout(r, 5000))])).catch(() => {});
    const broken = await page.evaluate(() => [...document.images].map((i, n) => (i.naturalWidth ? null : n)).filter((n) => n !== null));
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    const shot = await page.screenshot({ type: "jpeg", quality: 60, clip: { x: 0, y: 0, width: 1200, height: Math.min(h, 2400) } });
    return { base64: shot.toString("base64"), broken };
  } catch {
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

async function gather({ url, photos = [], budgetMs = 20000, maxPages = 5 }) {
  const started = Date.now();
  const browser = await getBrowser();
  const context = await browser.newContext({ ...DESKTOP, ignoreHTTPSErrors: true });
  try {
    let home = null;
    if (url) {
      const target = await assertPublicUrl(url);
      home = await readPage(context, target.href, Math.min(12000, budgetMs * 0.5), true);
      if (home.error) home = { ...home, inv: null };
    }
    let pages = [];
    let tablet = null;
    if (home?.inv) {
      const list = pagesToRead(home, maxPages, url);
      const left = budgetMs - (Date.now() - started) - 5000;
      const tab = async () => {
        const tc = await browser.newContext({ ...DESKTOP, viewport: { width: 768, height: 1024 }, ignoreHTTPSErrors: true });
        try {
          const tp = await tc.newPage();
          await tp.goto(home.url, { waitUntil: "commit", timeout: Math.max(2500, Math.min(9000, left)) });
          await tp.waitForLoadState("load", { timeout: Math.max(1500, Math.min(7000, left - 1000)) }).catch(() => {});
          await tp.waitForTimeout(300);
          return (await tp.screenshot({ type: "jpeg", quality: 70 })).toString("base64");
        } catch {
          return null;
        } finally {
          await tc.close().catch(() => {});
        }
      };
      if (left > 3000) [pages, tablet] = await Promise.all([Promise.all(list.map((u) => readPage(context, u, Math.min(9000, left), false))), tab()]);
    }
    // the images to show: listing photos first (they are the business itself), then the site's by size
    const siteImgs = [];
    const seen = new Set();
    for (const p of [home, ...pages]) {
      for (const i of p?.inv?.images ?? []) {
        if (seen.has(i.src)) continue;
        seen.add(i.src);
        siteImgs.push(i);
      }
    }
    const listed = photos.filter((p) => typeof p === "string" && /^https:\/\//.test(p)).slice(0, 6).map((src, i) => ({ id: `g${i + 1}`, src }));
    const sheetImgs = [...listed, ...siteImgs.slice(0, 20 - listed.length).map((i, n) => ({ id: `m${n + 1}`, src: i.src, w: i.w, h: i.h }))];
    const sheet = Date.now() - started < budgetMs - 2000 ? await contactSheet(context, sheetImgs) : null;
    return {
      ok: true,
      home: home ? { url: home.url, status: home.status, error: home.error ?? null, inv: home.inv } : null,
      pages: pages.filter((p) => p.inv).map((p) => ({ url: p.url, status: p.status, inv: p.inv })),
      images: siteImgs.slice(0, 40),
      screenshot: home?.shot ?? null,
      today: { 1440: home?.fold ?? null, 768: tablet },
      brand: home?.brand ?? null,
      sheet: sheet ? { ids: sheetImgs.map((i) => i.id), broken: sheet.broken.map((n) => sheetImgs[n]?.id).filter(Boolean), base64: sheet.base64 } : null,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

// --- References: the first screens of other sites of the same kind ------------------------------
// For the studio's moodboard: up to eight public sites opened at once on a desktop, each one's first
// screen and its painted palette. Through the same egress guard; nothing is stored here.
async function references({ urls, budgetMs = 20000 }) {
  const started = Date.now();
  const browser = await getBrowser();
  const list = urls.slice(0, 8);
  const one = async (url) => {
    const ctx = await browser.newContext({ ...DESKTOP, ignoreHTTPSErrors: true });
    try {
      const target = await assertPublicUrl(url);
      const page = await ctx.newPage();
      await page.goto(target.href, { waitUntil: "commit", timeout: Math.max(3000, budgetMs - 4000) });
      await page.waitForLoadState("load", { timeout: Math.max(1500, budgetMs - 3000 - (Date.now() - started)) }).catch(() => {});
      await page.waitForTimeout(400);
      const title = await page.title().catch(() => "");
      const png = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1440, height: 900 }, timeout: 8000 });
      const jpeg = await page.screenshot({ type: "jpeg", quality: 55, clip: { x: 0, y: 0, width: 1440, height: 900 }, timeout: 8000 });
      return { url: page.url(), title: title.slice(0, 120), palette: paletteOf(png), jpeg: jpeg.toString("base64") };
    } catch (e) {
      return { url, error: String(e.message || e).split("\n")[0].slice(0, 120) };
    } finally {
      await ctx.close().catch(() => {});
    }
  };
  const shots = await Promise.all(list.map(one));
  return { ok: true, shots, elapsedMs: Date.now() - started };
}

// The palette of images we already hold (a site's phone capture, its listing photos): each is drawn in a
// blank page and photographed, so the same measure applies as to a live page. No network is used.
async function palettes({ images }) {
  const browser = await getBrowser();
  const ctx = await browser.newContext({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    const out = [];
    for (const b64 of images.slice(0, 6)) {
      await page.setContent(`<body style="margin:0"><img id="i" style="display:block;max-width:800px;max-height:800px" src="data:image/jpeg;base64,${b64}"></body>`);
      await page.waitForFunction(() => document.getElementById("i")?.complete, null, { timeout: 3000 }).catch(() => {});
      const el = await page.$("#i");
      const png = el ? await el.screenshot({ type: "png", timeout: 5000 }).catch(() => null) : null;
      out.push(png ? paletteOf(png) : null);
    }
    return { ok: true, palettes: out };
  } finally {
    await ctx.close().catch(() => {});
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

// Started as a program (not when a test imports the guards).
const isMainModule = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMainModule) http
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
      if (req.method === "POST" && req.url === "/render") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 400_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        if (typeof body.html === "string" && body.html.length > 200) return send(res, 200, await render({ html: body.html, widths: body.widths }));
        return send(res, 200, await render({ url: String(body.url || "") }));
      }
      if (req.method === "POST" && req.url === "/palette") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 4_000_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        const images = Array.isArray(body.images) ? body.images.filter((b) => typeof b === "string" && /^[A-Za-z0-9+/=]+$/.test(b)) : [];
        return send(res, 200, await palettes({ images }));
      }
      if (req.method === "POST" && req.url === "/references") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 20_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        const urls = Array.isArray(body.urls) ? body.urls.filter((u) => typeof u === "string" && u.length < 500) : [];
        return send(res, 200, await references({ urls, budgetMs: Math.min(Math.max(Number(body.budgetMs) || 20000, 6000), 30000) }));
      }
      if (req.method === "POST" && req.url === "/gather") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 20_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        const budgetMs = Math.min(Math.max(Number(body.budgetMs) || 20000, 6000), 40000);
        const photos = Array.isArray(body.photos) ? body.photos.filter((p) => typeof p === "string" && p.length < 2000) : [];
        return send(res, 200, await gather({ url: body.url ? String(body.url) : null, photos, budgetMs, maxPages: Math.min(Number(body.maxPages) || 5, 6) }));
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

if (isMainModule) for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
