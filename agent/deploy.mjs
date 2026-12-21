// Deploys the four Frontage agents to Agentverse (hosted agents) through the Agentverse Hosting API.
//
//   node deploy.mjs create <agent>            create the hosted agent if .env has no address yet; appends <AGENT>_ADDRESS to the env file
//   node deploy.mjs code <agent|all>          stop, upload <agent>.py as agent.py plus the shared modules, start
//   node deploy.mjs secrets <agent|all>       set the agent's secrets (values are never printed)
//   node deploy.mjs profile <agent|all>       name, ASI:One handle, profiles/<agent>.md as README, description, avatar, starter prompts
//   node deploy.mjs logs <agent> [n]          latest log lines
//   node deploy.mjs status                    running state, wallet and testnet balance of each agent
//
// Agents: frontage (orchestrator, AGENT_ADDRESS), scout (SCOUT_ADDRESS), auditor (AUDITOR_ADDRESS), studio (STUDIO_ADDRESS).
// Env: AGENTVERSE_API_KEY and the values below; `--env <file>` loads a KEY=VALUE file (the project's .env).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
let envFile = null;
const envIdx = argv.indexOf("--env");
if (envIdx >= 0) {
  envFile = path.resolve(argv[envIdx + 1]);
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
  argv.splice(envIdx, 2);
}
const API = "https://agentverse.ai/v1/hosting";
const V2 = "https://agentverse.ai/v2/agents";
const H = { Authorization: `Bearer ${process.env.AGENTVERSE_API_KEY}`, "content-type": "application/json" };
if (!process.env.AGENTVERSE_API_KEY) {
  console.error("AGENTVERSE_API_KEY is required");
  process.exit(1);
}

const WEB = (process.env.BRAIN_BASE || (process.env.BRAIN_URL ? new URL(process.env.BRAIN_URL).origin : "https://lead-agent-mu.vercel.app")).replace(/\/$/, "");
const SHARED = ["common.py", "models.py", "cards.py", "payments.py", "wire.py", "jobbook.py"];

const AGENTS = {
  frontage: {
    file: "frontage.py",
    addressVar: "AGENT_ADDRESS",
    name: "Frontage",
    handle: "frontage",
    avatar: `${WEB}/brand/avatar-512.png`,
    description:
      "Finds local businesses whose website is losing them customers, scores each site with evidence, and makes a proof page with a redesign you can send as your pitch. For freelance web designers and small studios.",
    prompts: [
      "I'm a freelance web designer and I need more clients. Where do I start?",
      "I sell websites, find roofers in Mesa, AZ who need one",
      "Score johnsonroofingaz.com and show me what a redesign could look like",
      "How are my pitches doing?",
    ],
  },
  scout: {
    file: "scout.py",
    addressVar: "SCOUT_ADDRESS",
    name: "Frontage Scout",
    handle: "frontage-scout",
    avatar: `${WEB}/api/agent/avatar/scout`,
    description:
      "Finds local businesses by niche and city whose website is losing them customers: no website, not built for phones, outdated, no online booking. Each lead comes with one checkable reason and a first line for your email.",
    // every search prompt here is kept ready in search memory (web /api/agent/warm), so a tap answers at once
    prompts: ["Find dentists in Tucson with weak websites", "Plumbers in Phoenix that need a new website", "Roofers in Mesa, AZ whose websites need work"],
  },
  auditor: {
    file: "auditor.py",
    addressVar: "AUDITOR_ADDRESS",
    name: "Frontage Site Auditor",
    handle: "site-auditor",
    avatar: `${WEB}/api/agent/avatar/auditor`,
    description:
      "Scores any website from 0 to 100 with evidence you can check: load time, HTTPS, built for phones, outdated footer, missing Google title and description, online booking, tap-to-call. Other agents can hire it per audit in FET.",
    prompts: ["Audit ilovemydentaloffice.com", "How good is the website of azroofbusters.com?", "Score https://lacholladental.com"],
  },
  studio: {
    file: "studio.py",
    addressVar: "STUDIO_ADDRESS",
    name: "Frontage Studio",
    handle: process.env.STUDIO_HANDLE || "frontage-studio",
    avatar: `${WEB}/api/agent/avatar/studio`,
    description:
      "Makes a proof page for any business website: the site today on a phone, captured in a real browser, next to a redesign built from the business's own content, with the email to send the owner. Agents can hire it per page in FET.",
    prompts: ["Redesign ilovemydentaloffice.com", "Make a proof page for azroofbusters.com", "What could https://lacholladental.com look like?"],
  },
};

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url.replace(API, "").replace(V2, "v2")} -> ${r.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function pick(which) {
  if (which === "all") return Object.keys(AGENTS);
  if (!AGENTS[which]) {
    console.error(`unknown agent "${which}"; use ${Object.keys(AGENTS).join(", ")} or all`);
    process.exit(1);
  }
  return [which];
}

const addr = (key) => process.env[AGENTS[key].addressVar];
const allAddresses = () => Object.keys(AGENTS).map(addr).filter(Boolean);

function secretsFor(key) {
  const common = {
    BRAIN_BASE: WEB,
    AGENT_API_TOKEN: process.env.AGENT_API_TOKEN,
    MS_PROJECT_ID: process.env.MS_PROJECT_ID,
    MS_INGEST_KEY: process.env.MS_INGEST_KEY,
    // our own agents and our test clients are never counted as users
    MS_IGNORE_SENDERS: [...allAddresses(), ...(process.env.E2E_CLIENT_ADDRESSES || "").split(",")].filter(Boolean).join(","),
    // customer payments: mainnet only with FET_NETWORK=mainnet and a public FET_RECEIVE_ADDRESS (the owner's wallet)
    FET_NETWORK: process.env.FET_NETWORK || "testnet",
    FET_RECEIVE_ADDRESS: process.env.FET_RECEIVE_ADDRESS,
    // the owner's own ASI:One address(es): everything free, never counted as users
    OWNER_SENDERS: process.env.OWNER_SENDERS,
  };
  if (key === "frontage")
    return {
      ...common,
      SCOUT_ADDRESS: addr("scout"),
      AUDITOR_ADDRESS: addr("auditor"),
      STUDIO_ADDRESS: addr("studio"),
      STRIPE_ENABLED: process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") ? "true" : "false",
      FREE_PITCHES: process.env.FREE_PITCHES,
      PACK_PRICE_USD: process.env.PACK_PRICE_USD,
      PACK_PRICE_TESTFET: process.env.PACK_PRICE_TESTFET,
    };
  const prices =
    key === "auditor"
      ? { AUDIT_PRICE_USD: process.env.AUDIT_PRICE_USD, AUDIT_PRICE_TESTFET: process.env.AUDIT_PRICE_TESTFET }
      : key === "studio"
        ? { STUDIO_PRICE_USD: process.env.STUDIO_PRICE_USD, STUDIO_PRICE_TESTFET: process.env.STUDIO_PRICE_TESTFET }
        : {};
  return { ...common, ...prices, PARTNER_AGENTS: addr("frontage"), STUDIO_HANDLE: AGENTS.studio.handle };
}

const [cmd, which = "all", extra] = argv;

if (cmd === "create") {
  for (const key of pick(which)) {
    if (addr(key)) {
      console.log(`${key}: already exists at ${addr(key)}`);
      continue;
    }
    const a = await call("POST", `${API}/agents`, { name: AGENTS[key].name });
    process.env[AGENTS[key].addressVar] = a.address;
    if (envFile) fs.appendFileSync(envFile, `\n${AGENTS[key].addressVar}=${a.address}\n`);
    console.log(`${key}: created ${a.address} (wallet ${a.wallet_address})${envFile ? `; ${AGENTS[key].addressVar} appended to ${path.basename(envFile)}` : ""}`);
  }
} else if (cmd === "code") {
  for (const key of pick(which)) {
    const address = addr(key);
    if (!address) throw new Error(`${key}: no address, run create first`);
    const files = [
      { language: "python", name: "agent.py", value: fs.readFileSync(path.join(here, AGENTS[key].file), "utf8") },
      ...SHARED.map((f) => ({ language: "python", name: f, value: fs.readFileSync(path.join(here, f), "utf8") })),
    ];
    // A running hosted agent refuses a code update, so stop it first.
    await call("POST", `${API}/agents/${address}/stop`).catch(() => {});
    await call("PUT", `${API}/agents/${address}/code`, { code: JSON.stringify(files) });
    await call("POST", `${API}/agents/${address}/start`);
    const a = await call("GET", `${API}/agents/${address}`);
    console.log(`${key}: uploaded ${files.length} files; running=${a.running} digest=${String(a.code_digest).slice(0, 12)}`);
  }
} else if (cmd === "secrets") {
  for (const key of pick(which)) {
    const address = addr(key);
    if (!address) throw new Error(`${key}: no address, run create first`);
    const set = [];
    for (const [name, secret] of Object.entries(secretsFor(key))) {
      if (!secret) continue;
      await call("POST", `${API}/secrets`, { address, name, secret });
      set.push(name);
    }
    console.log(`${key}: set ${set.join(", ")}`);
  }
  console.log("restart the agents (node deploy.mjs code ...) so they read new secrets");
} else if (cmd === "profile") {
  for (const key of pick(which)) {
    const a = AGENTS[key];
    const address = addr(key);
    const readme = fs.readFileSync(path.join(here, "profiles", `${key}.md`), "utf8");
    await call("PUT", `${API}/agents/${address}`, { name: a.name, readme, short_description: a.description, avatar_url: a.avatar });
    await call("PUT", `${V2}/${address}`, { address, name: a.name, handle: a.handle, profile: { description: a.description, readme, starter_prompts: a.prompts, avatar_url: a.avatar } });
    const got = await call("GET", `${V2}/${address}`);
    console.log(`${key}: name=${got.name} handle=${got.handle} prompts=${(got.profile?.starter_prompts || []).length} avatar=${Boolean(got.profile?.avatar_url)}`);
  }
} else if (cmd === "logs") {
  const n = Number(extra) || 40;
  const logs = await call("GET", `${API}/agents/${addr(pick(which)[0])}/logs/latest`);
  for (const l of (Array.isArray(logs) ? logs : []).slice(0, n).reverse()) console.log(l.log_timestamp ?? "", l.log_entry ?? JSON.stringify(l));
} else {
  for (const key of Object.keys(AGENTS)) {
    if (!addr(key)) {
      console.log(`${key}: not created`);
      continue;
    }
    const a = await call("GET", `${API}/agents/${addr(key)}`);
    let balance = "?";
    try {
      const r = await fetch(`https://rest-dorado.fetch.ai/cosmos/bank/v1beta1/balances/${a.wallet_address}/by_denom?denom=atestfet`);
      balance = (Number((await r.json()).balance?.amount ?? 0) / 1e18).toFixed(2);
    } catch {
      // balance is informational
    }
    console.log(`${key}: ${a.name} ${a.address} running=${a.running} wallet=${a.wallet_address} testFET=${balance}`);
  }
}
