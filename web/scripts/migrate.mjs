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

// The designer's own profile, asked once by Frontage when the first proof page is made and changed any
// time in chat ("set my price to $900"). Proof pages show it, the Closer agent uses payment_url for the
// deposit. Written only by the agent API, which checks every value (lib/agent/profile.ts); the bounds here
// hold even if it did not.
await pool.query(`
  create table if not exists designer_profiles (
    sender text primary key check (sender ~ '^u_[0-9a-f]{24}$'),
    name text check (char_length(name) <= 80),
    portfolio_url text check (char_length(portfolio_url) <= 300 and portfolio_url ~ '^https://'),
    price_from_usd integer check (price_from_usd between 1 and 1000000),
    timeline text check (char_length(timeline) <= 80),
    payment_url text check (char_length(payment_url) <= 300 and payment_url ~ '^https://'),
    logo_url text check (char_length(logo_url) <= 300 and logo_url ~ '^https://'),
    asked_at timestamptz,
    updated_at timestamptz not null default now()
  )`);

// What only the designer knows about a pitch: when they sent it (and how), and that they won the job.
await pool.query(`
  create table if not exists pitch_pipeline (
    slug text primary key references pitches(slug) on delete cascade,
    sent_at timestamptz,
    sent_channel text check (char_length(sent_channel) <= 40),
    won_at timestamptz,
    updated_at timestamptz not null default now()
  )`);

// Searches kept for later (lib/leads/memory.ts): the suggested prompts answer at once, and a designer whose
// day of Google lookups is spent gets the closest earlier search instead of a wall.
await pool.query(`
  create table if not exists search_memory (
    key text primary key,
    niche text not null,
    city text not null,
    offer text not null,
    offer_text text not null,
    leads jsonb not null,
    prepared_at timestamptz not null default now(),
    searched_at timestamptz not null default now()
  )`);
await pool.query(`alter table search_memory add column if not exists searched_at timestamptz not null default now()`);
// rows kept before the shared memory held only canonical words: rewritten from their key, or removed
await pool.query(`
  update search_memory set niche = split_part(key, '|', 2), city = initcap(split_part(key, '|', 3)),
    offer_text = case offer when 'booking' then 'online booking' when 'seo' then 'SEO' when 'reviews' then 'review management' when 'other' then 'your service' else 'websites' end`);
await pool.query(`
  delete from search_memory
  where niche !~ '^[[:alnum:]][[:alnum:] &''-]{1,59}$' or city !~ '^[[:alnum:]][[:alnum:] &''-]{1,59}$'
     or niche ~* '(\\.[a-z]{2,}|www)' or city ~* '(\\.[a-z]{2,}|www)'`);

// Google Places results kept so a repeated search or page costs no call (lib/places-budget.ts).
await pool.query(`
  create table if not exists places_cache (
    key text primary key,
    value jsonb not null,
    fetched_at timestamptz not null default now()
  )`);
await pool.query(`create index if not exists places_cache_fetched on places_cache (fetched_at)`);
// The month's Google calls made before the budget existed (December 2026, counted per day then), so the
// free allowance is measured from the first call of the month. Set once; later months start at zero.
{
  const owner = (process.env.OWNER_SENDER_IDS ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => `places:${x}`);
  await pool.query(
    `insert into usage_counters (day, key, count)
     select date '2026-12-01', k, n from (values
       ('gmaps-month:text_enterprise', (select coalesce(sum(least(count, 450)), 0) from usage_counters where key = 'places:all' and day >= date '2026-12-01' and day < date '2027-01-01')
                                       + (select coalesce(sum(count), 0) from usage_counters where key = any($1) and day >= date '2026-12-01' and day < date '2027-01-01')),
       ('gmaps-month:details_atmosphere', (select coalesce(sum(count), 0) from usage_counters where key = 'places:details' and day >= date '2026-12-01' and day < date '2027-01-01'))
     ) as v(k, n)
     where (now() at time zone 'America/Los_Angeles')::date < date '2027-01-01'
     on conflict (day, key) do nothing`,
    [owner],
  );
  const { rows: seeded } = await pool.query("select key, count from usage_counters where key like 'gmaps-month:%' order by key");
  console.log("google month counters:", JSON.stringify(seeded));
}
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
