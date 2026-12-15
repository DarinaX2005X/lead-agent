// Applies lib/db/schema.sql to DATABASE_URL (idempotent). `npm run db:migrate`
// Reads DATABASE_URL from the environment or from .env.local (pulled with `vercel env pull`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "@neondatabase/serverless";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.DATABASE_URL && fs.existsSync(path.join(root, ".env.local"))) {
  for (const line of fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^DATABASE_URL="?([^"]*)"?$/);
    if (m) process.env.DATABASE_URL = m[1];
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(fs.readFileSync(path.join(root, "lib/db/schema.sql"), "utf8"));
// Pages the landing shows are showcase pages: visitors can only ask to remove them (components/landing/config.ts).
const cfg = fs.readFileSync(path.join(root, "components/landing/config.ts"), "utf8");
const slugs = [...cfg.matchAll(/(?:HERO_SLUG\s*=\s*|(?:PROOF|MORE)_SLUGS\s*=\s*\[)([^;\]]+)/g)].flatMap((m) => [...m[1].matchAll(/"([A-Za-z0-9_-]{10,40})"/g)].map((x) => x[1]));
if (slugs.length) {
  await pool.query("update pitches set showcase = true where slug = any($1) and not showcase", [slugs]);
  const { rows: sc } = await pool.query("select slug, status, removed_at from pitches where slug = any($1)", [slugs]);
  console.log("showcase:", JSON.stringify(sc));
}
const { rows } = await pool.query("select table_name from information_schema.tables where table_schema='public' order by 1");
console.log("tables:", rows.map((r) => r.table_name).join(", "));
await pool.end();
