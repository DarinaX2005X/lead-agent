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

-- Pitch flow columns (added after the first version; idempotent).
alter table pitches add column if not exists step smallint not null default 0;          -- capture progress shown on the page: 0 opening, 2 checking
alter table pitches add column if not exists kind text not null default 'site';          -- site | no_site
alter table pitches add column if not exists readings jsonb;                             -- Reading[] (lib/pitch/readings.ts): what the page and chat say
alter table pitches add column if not exists lead jsonb;                                 -- {reason, others, opener} from the search, our own findings
alter table pitches add column if not exists booking_url text;                           -- booking link found on the business's own site
alter table pitches add column if not exists response text;                              -- want | not_interested (one per page, the latest tap)
alter table pitches add column if not exists response_at timestamptz;
alter table pitches add column if not exists response_from_sender boolean not null default false;
alter table pitches add column if not exists response_told_at timestamptz;               -- when the freelancer was told in chat
alter table pitches add column if not exists removed_at timestamptz;                     -- owner asked to remove the page
alter table pitches add column if not exists sender_visitor text;                        -- the freelancer's own browser (its opens are not counted)
alter table pitches add column if not exists site_text text;                             -- visible text of their homepage (our extraction), input for the could-be design
alter table pitches add column if not exists couldbe jsonb;                              -- CouldBeSpec designed per business by asi1 (lib/couldbe), no Places content
alter table pitches add column if not exists couldbe_source text;                        -- model | fallback
alter table pitches add column if not exists couldbe_status text not null default 'building'; -- building | ready
alter table pitches add column if not exists couldbe_started_at timestamptz;             -- lease for the design worker
alter table pitches add column if not exists showcase boolean not null default false;      -- shown on the landing: removal is a request we honour, not an instant delete
alter table pitches add column if not exists removal_requested_at timestamptz;           -- a visitor asked to take a showcase page down
alter table pitches add column if not exists response_contact text;                     -- how the owner asked to be reached ("I want this"): an email or phone they typed; shown only to the designer
alter table pitches add column if not exists response_comment text;                     -- the owner's optional comment or reason; shown only to the designer
alter table pitches add column if not exists response_visitor text;
alter table pitches add column if not exists display_name text;                         -- the name the business really goes by, when its listing name is stuffed with keywords                     -- the browser whose answer is the page's answer (the first "want" is kept)
alter table pitches add column if not exists inventory jsonb;                            -- the business's own site as the studio read it (lib/site/inventory.ts): its text, items, images, links
alter table pitches alter column place_id drop not null;                                 -- a pitch made from a bare URL has no Google listing
create index if not exists pitches_sender_place_idx on pitches (sender_id, place_id, created_at desc);
create index if not exists pitches_sender_url_idx on pitches (sender_id, site_url, created_at desc);

-- Each draft's first screen as the Luxor Chrome rendered it, at each width (390, 768, 1440): the published
-- draft is often not the last one rendered, so every draft keeps its own pictures.
create table if not exists studio_shots (
  slug text not null references pitches(slug) on delete cascade,
  draft int not null,
  width int not null,
  bytes bytea not null,
  primary key (slug, draft, width)
);

-- The studio's private design library, read at runtime and never part of the repository: reference
-- sheets (images) and the design knowledge the models are given (texts). Loaded by a private script.
create table if not exists studio_library (
  name text primary key,
  kind text not null,                -- sheet | example | knowledge
  mime text,
  bytes bytea,
  body text,
  updated_at timestamptz not null default now()
);

-- Every visitor's own answer on a proof page, one per browser: a later visitor can never overwrite the
-- answer and contact the page already holds; the designer sees the others apart. Shown only to the designer.
-- "Remind me in a month" from the owner of a proof page: one date per page, set again by a later ask.
-- The agent tells the designer once the date has come (told_at), never before.
create table if not exists owner_reminders (
  slug text primary key references pitches(slug) on delete cascade,
  due_at timestamptz not null,
  asked_at timestamptz not null default now(),
  told_at timestamptz
);
create index if not exists owner_reminders_due on owner_reminders (due_at) where told_at is null;

create table if not exists owner_answers (
  slug text not null references pitches(slug) on delete cascade,
  visitor text not null,
  type text not null,                -- want | not_interested
  contact text,
  comment text,
  at timestamptz not null default now(),
  primary key (slug, visitor)
);

-- Today's site at the tablet and desktop widths (first screen, JPEG), from the studio's reading of the
-- site; the phone capture stays in pitch_shots. The business's own public site, as visitors see it.
create table if not exists site_views (
  slug text not null references pitches(slug) on delete cascade,
  width int not null,
  bytes bytea not null,
  primary key (slug, width)
);

-- The freelancer's own name and contact, given by them in chat to sign their pages and emails.
create table if not exists senders (
  sender_id text primary key,
  name text,
  contact text,
  updated_at timestamptz not null default now()
);

-- What the conversation with one sender has already established, so a follow-up is read with it.
create table if not exists conversations (
  sender_id text primary key,
  offer text,                 -- website | seo | booking | reviews | other
  offer_text text,            -- the sender's own words: "websites", "SEO"
  niche text,                 -- "plumbers"
  city text,                  -- "Phoenix, AZ"
  proposed_niche text,        -- what the agent offered to start with, taken on "yes" or a bare city
  updated_at timestamptz not null default now()
);

-- The could-be studio's working record per pitch: our own design choices, words checked against the
-- business's own site, measurements and the last rendered screen. No Google Places content.
create table if not exists studio_runs (
  slug text primary key references pitches(slug) on delete cascade,
  state jsonb not null default '{}'::jsonb,   -- StudioState (lib/studio/store.ts): steps, direction, drafts, final
  shot bytea,                                  -- the last rendered first screen (JPEG 780x1688) from the Luxor Chrome
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- FET payments for all agents (lib/agent/payment-ledger.ts, /api/agent/payment). One registry because on
-- mainnet every agent receives to the same wallet. A quote holds its amount (price + random tag) while it
-- can be paid and for a day after it expires, so a transfer of that exact amount belongs to one quote only.
create table if not exists payment_quotes (
  reference text primary key,            -- agent prefix (fr, au, st) + 24 random hex, drawn by the registry
  agent text not null,                   -- frontage | auditor | studio
  requester text not null,               -- the agent address that asked for the quote
  net text not null,                     -- mainnet | testnet
  amount_atto numeric(40,0) not null,    -- the exact amount to pay, in afet / atestfet
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  paid_tx text,                          -- the claimed transaction, once paid
  open boolean not null default true,    -- kept for older rows; holds are decided by held
  held boolean not null default true     -- reserves amount_atto until expires_at + 24 h
);
create unique index if not exists payment_quotes_held_amount on payment_quotes (net, amount_atto) where held;

-- A transaction hash is claimed once across all agents (single INSERT, primary key).
create table if not exists payment_claims (
  tx_hash text primary key,
  agent text not null,
  reference text not null,
  status text not null default 'paid',
  claimed_at timestamptz not null default now()
);

-- Transfers that reached the wallet but could belong to more than one quote (a wallet that rounded the
-- amount, or a payment after its quote expired): written down for a manual check, claimed by nobody.
create table if not exists payment_reviews (
  tx_hash text primary key,
  net text not null,
  paid_atto numeric(40,0) not null,
  candidates text[] not null,            -- quote references the amount could be for
  reported_by text not null,             -- agent:reference that saw it
  seen_at timestamptz not null default now(),
  resolved_reference text
);

-- Where a designer can reach the business behind a proof page: only what the business published on its
-- own site (email, contact form, social accounts, WhatsApp). The listing's phone is read live, not kept.
create table if not exists pitch_contacts (
  slug text primary key,
  contacts jsonb not null,               -- { channels: [{ kind, value, url }], checked: [urls] }
  updated_at timestamptz not null default now()
);
