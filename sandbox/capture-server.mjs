// Capture server that runs INSIDE the Luxor sandbox (real Chrome via Playwright).
// It keeps one browser warm and answers POST /capture with what a phone visitor sees:
// a phone-size screenshot, load timings and concrete layout faults, plus the rendered HTML
// for the site-signal module. POST /render opens a draft of our own could-be page in the same Chrome
// and returns its audit (see render() below). Started by sandbox/provision.mjs; reached through a
// Luxor preview URL.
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
function foldPass() {
  const W = window.innerWidth, H = window.innerHeight;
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
  const action = rectOf('a[href^="tel:"], a.ft-cb__btn, button');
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
  return { pairs: list.slice(0, 24), pairCount: list.length, failing: list.filter((p) => p.ratio < p.need), photoText, minRatio: list.length ? list[0].ratio : null };
}

async function render({ url }) {
  const started = Date.now();
  const target = renderTarget(url);
  const browser = await getBrowser();
  const context = await browser.newContext({ ...PHONE });
  const page = await context.newPage();
  let consoleErrors = 0;
  page.on("console", (m) => m.type() === "error" && consoleErrors++);
  try {
    const response = await page.goto(target.href, { waitUntil: "load", timeout: 12000 }).catch((e) => {
      throw Object.assign(new Error(String(e.message || e).split("\n")[0]), { code: /timeout/i.test(String(e)) ? "timeout" : "unreachable" });
    });
    const status = response ? response.status() : null;
    if (status !== 200) return { ok: false, error: "bad_status", status, elapsedMs: Date.now() - started };
    const loadedMs = Date.now() - started;
    // the draft streams in after the shell: wait for the page itself (a refused link renders "not found")
    if (!(await page.waitForSelector(".ft-cb", { timeout: 6000 }).catch(() => null))) return { ok: false, error: "not_rendered", status, elapsedMs: Date.now() - started };
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    // bring lazy images in, then wait for every image to settle (bounded)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(250);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page
      .evaluate(() => Promise.race([Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))), new Promise((r) => setTimeout(r, 3000))]))
      .catch(() => {});
    await page.waitForTimeout(120);
    const fold = await page.evaluate(foldPass);
    const shot = await page.screenshot({ type: "jpeg", quality: 72, fullPage: false });
    await page.setViewportSize({ width: PHONE.viewport.width, height: Math.min(Math.max(fold.pageHeight, PHONE.viewport.height), 9000) });
    await page.waitForTimeout(80);
    const contrast = await page.evaluate(contrastPass);
    return {
      ok: true,
      status,
      ...fold,
      contrast,
      consoleErrors,
      loadedMs,
      screenshot: { type: "image/jpeg", width: PHONE.viewport.width * PHONE.deviceScaleFactor, height: PHONE.viewport.height * PHONE.deviceScaleFactor, base64: shot.toString("base64") },
      browser: browser.version(),
      renderedAt: new Date().toISOString(),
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
      if (req.method === "POST" && req.url === "/render") {
        if (!tokenOk(req.headers["x-capture-token"])) return send(res, 401, { ok: false, error: "unauthorized" });
        let raw = "";
        for await (const c of req) {
          raw += c;
          if (raw.length > 4_000) return send(res, 413, { ok: false, error: "too_large" });
        }
        const body = JSON.parse(raw || "{}");
        return send(res, 200, await render({ url: String(body.url || "") }));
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
