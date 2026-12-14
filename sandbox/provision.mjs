// Sets up and maintains the Luxor sandbox that runs real Chrome for the pitch capture.
//
//   node provision.mjs setup     create a sticky sandbox, install Chrome + Playwright, start the
//                                capture server, expose it, snapshot it (prints the env values to set)
//   node provision.mjs deploy    upload capture-server.mjs to the running sandbox and restart it
//   node provision.mjs snapshot  snapshot the running sandbox after a deploy (prints the new LUXOR_SNAPSHOT_ID)
//   node provision.mjs status    session state + capture server health over the public preview URL
//   node provision.mjs capture <url>   one capture through the preview URL, with timings
//
// Env: LUXOR_API_KEY, CAPTURE_TOKEN (required); LUXOR_SESSION_ID (deploy/status), CAPTURE_URL (status/capture).
// For local use, `--env <file>` loads KEY=VALUE lines from a file that is outside the repository.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LuxorSandbox } from "@luxorai/sandbox";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const envIdx = argv.indexOf("--env");
if (envIdx >= 0) {
  for (const line of fs.readFileSync(argv[envIdx + 1], "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
  argv.splice(envIdx, 2);
}
const [cmd, arg] = argv;
const CAP_DIR = "/home/tenki/cap";
const SLUG = process.env.CAPTURE_SLUG || "lead-capture";
const sb = new LuxorSandbox({ warningHandler: null });
const dec = (b) => new TextDecoder().decode(b);
const ms = (t) => `${Math.round(performance.now() - t)} ms`;

async function sh(session, script, opts = {}) {
  const r = await session.exec(["bash", "-c", script], { timeoutMs: 15 * 60_000, ...opts });
  const out = (dec(r.stdout) + dec(r.stderr)).trim();
  if (r.exitCode !== 0) throw new Error(`sandbox command failed (${r.exitCode}): ${script.slice(0, 80)}\n${out.slice(-1500)}`);
  return out;
}

// Writes the server and the token file, then (re)starts the server detached from the exec stream.
export async function startServer(session) {
  await session.writeFile(`${CAP_DIR}/capture-server.mjs`, fs.readFileSync(path.join(here, "capture-server.mjs"), "utf8"));
  await session.writeFile(`${CAP_DIR}/.token`, process.env.CAPTURE_TOKEN);
  await sh(session, `chmod 600 ${CAP_DIR}/.token`);
  // Separate exec: a pkill pattern inside the same command line would match its own shell.
  await sh(session, "pkill -9 -f '[c]apture-server.mjs' || true");
  return sh(
    session,
    `cd ${CAP_DIR}; setsid node capture-server.mjs >${CAP_DIR}/server.log 2>&1 </dev/null & ` +
      `for i in $(seq 1 100); do curl -sf localhost:8080/health && exit 0; sleep 0.1; done; cat ${CAP_DIR}/server.log; exit 1`,
  );
}

async function health(url, timeoutMs = 3000) {
  const t = performance.now();
  try {
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: r.ok, body: await r.text(), time: ms(t) };
  } catch (e) {
    return { ok: false, body: String(e.message || e), time: ms(t) };
  }
}

if (!process.env.LUXOR_API_KEY || !process.env.CAPTURE_TOKEN) {
  console.error("LUXOR_API_KEY and CAPTURE_TOKEN are required");
  process.exit(1);
}

if (cmd === "setup") {
  let t = performance.now();
  const session = await sb.create({ name: "lead-capture", cpuCores: 2, memoryMb: 4096, diskSizeGb: 10, sticky: true, tags: ["lead-capture"] });
  console.log(`created ${session.id} in ${ms(t)}; network ${session.networkMode}`);
  t = performance.now();
  await sh(session, `mkdir -p ${CAP_DIR} && cd ${CAP_DIR} && npm init -y >/dev/null && npm i playwright@1.66.0 ipaddr.js@2 >/dev/null 2>&1 && npx playwright install chromium >/dev/null 2>&1`);
  await sh(session, `cd ${CAP_DIR} && npx playwright install-deps chromium >/dev/null 2>&1`, { user: "root" });
  console.log(`chrome + playwright installed in ${ms(t)}`);
  t = performance.now();
  console.log("server:", await startServer(session), ms(t));
  // The slug is a stable public address: free it from an older sandbox before binding it here.
  for (const other of await sb.list()) {
    if (other.id === session.id) continue;
    const h = await sb.get(other.id);
    for (const p of await h.listExposedPorts().catch(() => [])) if (p.slug === SLUG) await h.unexposePort(p.port);
    h.release();
  }
  const port = await session.exposePort(8080, { slug: SLUG });
  console.log(`preview ${port.previewUrl}`);
  t = performance.now();
  const snap = await session.snapshot({ name: "lead-capture-ready" });
  console.log(`snapshot ${snap.id} in ${ms(t)}`);
  console.log(`\nSet on the web host:\nLUXOR_SESSION_ID=${session.id}\nLUXOR_SNAPSHOT_ID=${snap.id}\nCAPTURE_URL=${port.previewUrl}`);
  session.release();
} else if (cmd === "deploy") {
  const session = await sb.get(process.env.LUXOR_SESSION_ID);
  await sh(session, `cd ${CAP_DIR} && (test -d node_modules/ipaddr.js || npm i ipaddr.js@2 >/dev/null 2>&1)`);
  console.log("server:", await startServer(session));
  if (process.env.CAPTURE_URL) console.log("preview health:", await health(process.env.CAPTURE_URL));
  session.release();
} else if (cmd === "snapshot") {
  // After `deploy`: snapshot the running sandbox so a recovered copy runs the same server.
  const session = await sb.get(process.env.LUXOR_SESSION_ID);
  const t = performance.now();
  const snap = await session.snapshot({ name: `lead-capture-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}` });
  console.log(`snapshot ${snap.id} in ${ms(t)}\nSet on the web host: LUXOR_SNAPSHOT_ID=${snap.id}`);
  session.release();
} else if (cmd === "status") {
  const session = await sb.get(process.env.LUXOR_SESSION_ID);
  console.log(`session ${session.id} ${session.state} sticky=${session.sticky} network=${session.networkMode}`);
  console.log("ports:", (await session.listExposedPorts()).map((p) => p.previewUrl).join(", "));
  if (process.env.CAPTURE_URL) console.log("preview health:", await health(process.env.CAPTURE_URL));
  session.release();
} else if (cmd === "capture") {
  const t = performance.now();
  const r = await fetch(`${process.env.CAPTURE_URL}/capture`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-capture-token": process.env.CAPTURE_TOKEN },
    body: JSON.stringify({ url: arg, budgetMs: 8000 }),
  });
  const j = await r.json();
  if (j.screenshot) j.screenshot = `${Math.round((j.screenshot.base64.length * 0.75) / 1024)} KB jpeg`;
  if (j.html) j.html = `${j.html.length} chars`;
  console.log(`round trip ${ms(t)}`, JSON.stringify(j, null, 1));
} else {
  console.log("usage: node provision.mjs setup|deploy|snapshot|status|capture <url> [--env <file>]");
}
