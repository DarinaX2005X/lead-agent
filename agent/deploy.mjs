// Deploys agent.py to the Agentverse-hosted agent through the Agentverse Hosting API.
//   node deploy.mjs code      upload agent.py and (re)start the agent
//   node deploy.mjs secrets   set BRAIN_URL, AGENT_API_TOKEN, MS_PROJECT_ID, MS_INGEST_KEY (values never printed)
//   node deploy.mjs profile   name, ASI:One handle, PROFILE.md as README, description, starter prompts
//   node deploy.mjs logs      latest agent logs
//   node deploy.mjs status
// Env: AGENTVERSE_API_KEY, AGENT_ADDRESS (+ the secrets above for `secrets`). `--env <file>` loads a KEY=VALUE file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const API = "https://agentverse.ai/v1/hosting";
const ADDRESS = process.env.AGENT_ADDRESS;
const H = { Authorization: `Bearer ${process.env.AGENTVERSE_API_KEY}`, "content-type": "application/json" };
if (!process.env.AGENTVERSE_API_KEY || !ADDRESS) {
  console.error("AGENTVERSE_API_KEY and AGENT_ADDRESS are required");
  process.exit(1);
}

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url.replace(API, "")} -> ${r.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const [cmd] = argv;
if (cmd === "code") {
  const src = fs.readFileSync(path.join(here, "agent.py"), "utf8");
  const code = JSON.stringify([{ language: "python", name: "agent.py", value: src }]);
  // A running hosted agent refuses a code update, so stop it first.
  await call("POST", `${API}/agents/${ADDRESS}/stop`).catch(() => {});
  await call("PUT", `${API}/agents/${ADDRESS}/code`, { code });
  await call("POST", `${API}/agents/${ADDRESS}/start`);
  const a = await call("GET", `${API}/agents/${ADDRESS}`);
  console.log(`uploaded agent.py (${src.length} chars); running=${a.running} compiled=${a.compiled} digest=${a.code_digest}`);
} else if (cmd === "secrets") {
  for (const name of ["BRAIN_URL", "AGENT_API_TOKEN", "MS_PROJECT_ID", "MS_INGEST_KEY"]) {
    const secret = process.env[name];
    if (!secret) {
      console.log(`skip ${name} (empty)`);
      continue;
    }
    await call("POST", `${API}/secrets`, { address: ADDRESS, name, secret });
    console.log(`set ${name}`);
  }
  console.log("restart the agent (node deploy.mjs code) so it reads new secrets");
} else if (cmd === "profile") {
  // Name, ASI:One handle (direct link https://asi1.ai/ai/<handle>), README, description, starter prompts.
  const readme = fs.readFileSync(path.join(here, "PROFILE.md"), "utf8");
  const name = process.env.AGENT_NAME || "Frontage";
  const handle = process.env.AGENT_HANDLE || "frontage";
  const description = process.env.AGENT_SHORT_DESCRIPTION ||
    "Finds local businesses that need your website, SEO or booking service, with one checkable reason and a ready first line each.";
  const starter_prompts = [
    "I sell websites, find plumbers in Phoenix who need one",
    "I do SEO, find dentists in Austin, TX",
    "Find hair salons in Denver without online booking",
  ];
  await call("PUT", `${API}/agents/${ADDRESS}`, { name, readme, short_description: description });
  const v2 = "https://agentverse.ai/v2/agents";
  await call("PUT", `${v2}/${ADDRESS}`, { address: ADDRESS, name, handle, profile: { description, readme, starter_prompts } });
  const a = await call("GET", `${v2}/${ADDRESS}`);
  console.log(`profile updated: name=${a.name} handle=${a.handle} prompts=${(a.profile?.starter_prompts || []).length}`);
} else if (cmd === "logs") {
  const logs = await call("GET", `${API}/agents/${ADDRESS}/logs/latest`);
  for (const l of (Array.isArray(logs) ? logs : []).slice(-40)) console.log(l.log_timestamp ?? "", l.log_entry ?? JSON.stringify(l));
} else {
  const a = await call("GET", `${API}/agents/${ADDRESS}`);
  console.log(JSON.stringify({ name: a.name, address: a.address, running: a.running, compiled: a.compiled, revision: a.revision }, null, 1));
}
