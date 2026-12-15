// How the product is judged, as a command:
//   node scripts/check.mjs [baseUrl]        (default http://localhost:3417)
// - public pages answer HTTP 200 with no login (Luxor L3, Merry Shipmas "live link loads")
// - the agent API answers the judges' example request with real leads in under 20 s (Fetch F3)
// - vague input gets a clarifying answer, not an error; a wrong token is refused
// Exit code 1 on any failure. AGENT_API_TOKEN comes from the environment or .env.local.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", "../../.env"]) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)="?([^"]*)"?$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const base = (process.argv[2] || "http://localhost:3417").replace(/\/$/, "");
const EXAMPLE = process.env.CHECK_EXAMPLE || "I sell websites, find plumbers in Phoenix who need one";
const LIMIT_MS = 20_000;
let failed = 0;
const pass = (name, detail = "") => console.log(`PASS ${name}${detail ? `: ${detail}` : ""}`);
const fail = (name, detail = "") => {
  failed++;
  console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
};

async function timed(fn) {
  const t = performance.now();
  const v = await fn();
  return [v, Math.round(performance.now() - t)];
}

const CHECK_SENDER = "u_7e57" + [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function agent(text, token = process.env.AGENT_API_TOKEN) {
  return fetch(`${base}/api/agent/message`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-agent-token": token ?? "" },
    // a new sender per run: the per-sender daily cap on Google lookups must not fail repeated checks
    body: JSON.stringify({ senderId: CHECK_SENDER, text }),
    signal: AbortSignal.timeout(30_000),
  }).catch((e) => ({ ok: false, status: 0, error: e }));
}

for (const p of ["/", "/api/health", ...(process.env.CHECK_PAGES ? process.env.CHECK_PAGES.split(",") : [])]) {
  const [r, ms] = await timed(() => fetch(base + p, { redirect: "manual" }).catch((e) => ({ status: 0, e })));
  r.status === 200 ? pass(`GET ${p} 200`, `${ms} ms`) : fail(`GET ${p}`, `status ${r.status}`);
}

// Luxor: the real-Chrome capture server inside the sandbox answers on its public preview URL.
if (process.env.CAPTURE_URL) {
  const [r, ms] = await timed(() => fetch(`${process.env.CAPTURE_URL}/health`, { signal: AbortSignal.timeout(8000) }).catch(() => ({ ok: false, status: 0 })));
  const j = r.ok ? await r.json() : null;
  j?.ok ? pass("Luxor capture sandbox up", `${ms} ms, Chrome ${j.browser}, chrome sandbox ${j.chromeSandboxed}`) : fail("Luxor capture sandbox", `status ${r.status}`);
}

if (!process.env.AGENT_API_TOKEN) fail("agent token", "AGENT_API_TOKEN not set");
else {
  const [r, ms] = await timed(() => agent(EXAMPLE));
  const j = r.ok ? await r.json() : null;
  if (!j) fail("example request", `HTTP ${r.status}`);
  else {
    const leads = (j.text.match(/^\*\*\d+\. /gm) || []).length;
    const reasons = (j.text.match(/\*\*Why:\*\* /g) || []).length;
    const openers = (j.text.match(/\*\*First line:\*\* "/g) || []).length;
    const ok = j.kind === "leads" && leads >= 3 && reasons === leads && openers === leads && ms < LIMIT_MS;
    (ok ? pass : fail)("example request", `${ms} ms (server ${j.elapsedMs} ms), kind=${j.kind}, leads=${leads}, reasons=${reasons}, openers=${openers}`);
    if (process.env.CHECK_VERBOSE) console.log(j.text);
  }
  const [r2, ms2] = await timed(() => agent("find me some clients"));
  const j2 = r2.ok ? await r2.json() : null;
  j2?.kind === "clarify" && ms2 < LIMIT_MS ? pass("vague request asks back", `${ms2} ms`) : fail("vague request", `HTTP ${r2.status} kind=${j2?.kind}`);
  const r3 = await agent("hi", "wrong-token");
  r3.status === 401 ? pass("wrong token refused") : fail("wrong token", `status ${r3.status}`);

  // The pitch (v2): a fresh sender searches, says "pitch 1", and gets a public proof page in < 20 s;
  // the page, its share image and today's phone screen open without sign-in; a wrong number asks back;
  // "how are my pitches?" lists the page with the open the check itself made.
  const fresh = "u_7e57" + [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const say = (text) =>
    fetch(`${base}/api/agent/message`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-token": process.env.AGENT_API_TOKEN },
      body: JSON.stringify({ senderId: fresh, text }),
      signal: AbortSignal.timeout(30_000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  // A partial first message is read for what it says: no canned help, one short question for what is
  // missing, then a bare city runs the search with what was said before (conversation state per sender).
  {
    const conv = "u_7e57" + [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const talk = (text) =>
      fetch(`${base}/api/agent/message`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-agent-token": process.env.AGENT_API_TOKEN },
        body: JSON.stringify({ senderId: conv, text }),
        signal: AbortSignal.timeout(30_000),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const [a, ams] = await timed(() => talk("i am full stack dev build web sites for companies but cant find clients"));
    const short = a?.kind === "clarify" && /city|where/i.test(a.text) && !/pitch 3/.test(a.text) && a.text.length < 260 && ams < LIMIT_MS;
    (short ? pass : fail)("partial first message asks only for the city", `${ams} ms: ${a?.text?.slice(0, 140)}`);
    const [b, bms] = await timed(() => talk("Phoenix"));
    const used = b?.kind === "leads" && /in Phoenix/i.test(b.text) && /websites/.test(b.text) && bms < LIMIT_MS;
    (used ? pass : fail)("a bare city runs the search with what was said before", `${bms} ms: ${b?.text?.split("\n")[0]}`);
    const [c, cms] = await timed(() => talk("only the ones without a website"));
    c?.kind === "leads" && /without a website/.test(c.text) && cms < LIMIT_MS ? pass("filter on the shown search", `${cms} ms: ${c.text.split("\n")[0]}`) : fail("filter on the shown search", `kind=${c?.kind}`);
    const [d] = await timed(() => talk("another city"));
    d?.kind === "clarify" && /city/i.test(d.text) ? pass("another city asks which one") : fail("another city", `kind=${d?.kind} ${d?.text?.slice(0, 80)}`);
  }

  const [early] = await timed(() => say("pitch 2"));
  early?.kind === "clarify" ? pass("pitch before any search asks to search first") : fail("pitch before search", `kind=${early?.kind}`);
  const [s] = await timed(() => say(process.env.CHECK_PITCH_SEARCH || "I sell websites, find dentists in Tucson who need one"));
  if (s?.kind !== "leads") fail("pitch: search first", `kind=${s?.kind}`);
  else {
    // the first lead that has a website, so the real-Chrome capture in Luxor is part of the check
    const withSite = [...s.text.matchAll(/^\*\*(\d+)\. [^\n]*$/gm)].find((m) => !/no website/.test(m[0]))?.[1] ?? "1";
    const [pj, pms] = await timed(() => say(`make the pitch for #${withSite}`));
    const slug = pj?.text?.match(/\/p\/([A-Za-z0-9_-]{10,40})/)?.[1];
    const okPitch = (pj?.kind === "pitch" || pj?.kind === "pitch_pending") && slug && pms < LIMIT_MS && /\*\*Subject:\*\*/.test(pj.text);
    (okPitch ? pass : fail)(`pitch #${withSite} (a lead with a website)`, `${pms} ms (server ${pj?.elapsedMs} ms), kind=${pj?.kind}, page=${slug ? `/p/${slug}` : "none"}`);
    if (process.env.CHECK_VERBOSE && pj) console.log(pj.text);
    if (slug) {
      const page = await fetch(`${base}/p/${slug}`).catch(() => ({ status: 0, text: async () => "" }));
      const html = await page.text();
      page.status === 200 && /Would you like a site like this\?|has your answer|Thanks for letting/.test(html)
        ? pass(`GET /p/${slug} 200 with the owner's answer panel`)
        : fail("proof page", `status ${page.status}`);
      const og = await fetch(`${base}/p/${slug}/og.png`).catch(() => ({ status: 0, headers: new Headers() }));
      og.status === 200 && /image\/png/.test(og.headers.get("content-type") || "") ? pass("share image 200") : fail("share image", `status ${og.status}`);
      // a capture that outlived the chat reply lands on the page by itself: wait for it
      let cap = null;
      for (let i = 0; i < 25; i++) {
        cap = await fetch(`${base}/api/p/${slug}/status`).then((r) => r.json()).catch(() => null);
        if (cap && cap.status !== "capturing") break;
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!cap || cap.status === "capturing") fail("capture landed on the page", "still capturing after 40 s");
      else if (cap.status === "ready" && cap.kind === "site") {
        const shot = await fetch(`${base}/p/${slug}/shot.jpg`).catch(() => ({ status: 0, headers: new Headers() }));
        shot.status === 200 && /image\/jpeg/.test(shot.headers.get("content-type") || "") ? pass("today's phone screen 200") : fail("today's phone screen", `status ${shot.status}`);
      }
      const ev = await fetch(`${base}/api/p/${slug}/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "open" }) }).catch(() => ({ status: 0 }));
      ev.status === 204 || ev.status === 200 ? pass("open recorded") : fail("open event", `status ${ev.status}`);
      const [st, sms] = await timed(() => say("how are my pitches?"));
      st?.kind === "status" && st.text.includes(slug) && /opened it once|still being prepared/.test(st.text) && sms < LIMIT_MS
        ? pass("pitch status", `${sms} ms, lists the page with its open`)
        : fail("pitch status", `kind=${st?.kind} ${st?.text?.slice(0, 120)}`);

      // The could-be studio (lib/studio): after the reply it drafts the page, renders each draft in the
      // Luxor Chrome, measures it, has a critic revise it and publishes the best within its budget. The
      // page shows its real steps meanwhile and the line under the result once it is rendered and checked.
      const t0 = Date.now();
      let des = null;
      let sawSteps = false;
      // the studio reads the site, plans, builds for three screens and revises: minutes, not seconds
      while (Date.now() - t0 < 720_000) {
        des = await fetch(`${base}/api/p/${slug}/design`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (des?.design === "building" && des.view?.steps?.some((x) => x.state === "done")) sawSteps = true;
        if (des?.design === "ready") break;
        await new Promise((r) => setTimeout(r, 2000));
      }
      const labels = (des?.view?.steps ?? []).map((x) => x.label).join(" | ");
      if (des?.design !== "ready") fail("could-be studio", `not ready after ${Math.round((Date.now() - t0) / 1000)} s: ${labels}`);
      else {
        const rendered = /Rendered draft \d in Chrome/.test(labels) || /measured best/.test(labels);
        des.note && rendered
          ? pass("could-be studio drafted, rendered in Luxor and checked", `${Math.round((Date.now() - t0) / 1000)} s after the capture, steps shown while working: ${sawSteps}; ${labels}`)
          : fail("could-be studio", `note=${Boolean(des.note)} rendered=${rendered}: ${labels}`);
        const cs = await fetch(`${base}/p/${slug}/could-be/shot.jpg`).catch(() => ({ status: 0, headers: new Headers() }));
        cs.status === 200 && /image\/jpeg/.test(cs.headers.get("content-type") || "") ? pass("could-be as Luxor Chrome rendered it 200") : fail("could-be render shot", `status ${cs.status}`);
        const again = await fetch(`${base}/p/${slug}`).then((r) => r.text()).catch(() => "");
        /Made for you from your own details and photos, then tried on a phone/.test(again) ? pass("proof page says how the could-be was made") : fail("proof page could-be note", "line missing");
      }
      const open = await fetch(`${base}/p/${slug}/could-be?d=1`).then((r) => r.text()).catch(() => "");
      !/class="ft-cb"/.test(open) ? pass("a could-be draft without a signed link is not shown") : fail("could-be draft link", "rendered without a signature");
    }
    const [bad] = await timed(() => say("pitch 99"));
    bad?.kind === "clarify" ? pass("pitch number that does not exist asks back") : fail("pitch 99", `kind=${bad?.kind}`);
  }
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
