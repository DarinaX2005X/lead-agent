// Copies the product's keys from a KEY=VALUE file kept outside the repository into the Vercel
// project (production, preview, development) without printing values. Then pulls them into .env.local.
//   node scripts/push-env.mjs ../../.env
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const KEYS = [
  "GOOGLE_MAPS_API_KEY",
  "ASI_ONE_API_KEY",
  "AGENT_API_TOKEN",
  "LUXOR_API_KEY",
  "LUXOR_SESSION_ID",
  "LUXOR_SNAPSHOT_ID",
  "CAPTURE_URL",
  "CAPTURE_TOKEN",
];
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/push-env.mjs <path to .env outside the repo>");
  process.exit(1);
}
const values = {};
for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && m[2].trim()) values[m[1]] = m[2].trim();
}
const shell = process.platform === "win32";
for (const key of KEYS) {
  if (!values[key]) {
    console.log(`skip ${key} (empty)`);
    continue;
  }
  for (const target of ["production", "preview", "development"]) {
    const r = spawnSync("vercel", ["env", "add", key, target, "--force", "--yes"], { input: values[key], encoding: "utf8", shell });
    console.log(`${key} -> ${target}: ${r.status === 0 ? "ok" : "failed " + (r.stderr || "").split("\n").filter(Boolean).pop()}`);
  }
}
spawnSync("vercel", ["env", "pull", ".env.local", "--yes"], { stdio: "inherit", shell });
