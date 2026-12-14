-- Pitch flow additions on top of lib/db/schema.sql (idempotent). Applied once to Neon; fold into
-- lib/db/schema.sql when the tech lead next touches it.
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
create index if not exists pitches_sender_place_idx on pitches (sender_id, place_id, created_at desc);

-- The freelancer's own name and contact, given by them in chat to sign their pages and emails.
create table if not exists senders (
  sender_id text primary key,
  name text,
  contact text,
  updated_at timestamptz not null default now()
);
