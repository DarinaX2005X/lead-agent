-- Neon Postgres (Vercel integration "lead-agent-db"). Applied by `npm run db:migrate` (idempotent).
-- Google Places content (names, ratings, reviews, photos, phone) is NOT stored: only place ids,
-- which the Places terms allow keeping, plus what we measured ourselves on the business's own site.

create table if not exists searches (
  id text primary key,
  sender_id text not null,           -- "u_" + 24 hex, HMAC of the ASI:One sender; no personal data
  session_id text,
  offer text not null,
  offer_text text not null,
  niche text not null,
  city text not null,
  -- [{n, placeId, reason, others, fit, opener}] : our own findings per place id
  leads jsonb not null,
  shown int not null default 0,
  next_page_token text,
  created_at timestamptz not null default now()
);
create index if not exists searches_sender_idx on searches (sender_id, created_at desc);

create table if not exists pitches (
  slug text primary key,             -- public proof page /p/<slug>
  sender_id text not null,
  search_id text references searches(id) on delete set null,
  lead_n int,
  place_id text not null,
  site_url text not null,
  site_title text,
  offer text not null,
  status text not null default 'capturing',   -- capturing | ready | failed
  capture jsonb,                     -- measured facts from the Luxor capture (no screenshot bytes)
  signals jsonb,                     -- SiteSignals from the rendered HTML
  headline text,
  email jsonb,                       -- {subject, body}
  makeover jsonb,                    -- {tagline, services[], cta} extracted from the business's own site
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pitches_sender_idx on pitches (sender_id, created_at desc);

create table if not exists pitch_shots (
  slug text primary key references pitches(slug) on delete cascade,
  mime text not null,
  width int not null,
  height int not null,
  bytes bytea not null
);

create table if not exists proof_events (
  id bigserial primary key,
  slug text not null references pitches(slug) on delete cascade,
  type text not null,                -- open | time_on_page | want | not_interested
  value_ms int,
  visitor text,                      -- random per-browser id, to count unique opens; no IP stored
  at timestamptz not null default now()
);
create index if not exists proof_events_slug_idx on proof_events (slug, at desc);

-- Daily cost guards (Google Places calls, captures), incremented atomically.
create table if not exists usage_counters (
  day date not null,
  key text not null,
  count int not null default 0,
  primary key (day, key)
);
