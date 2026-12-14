-- The could-be studio's working record per pitch (idempotent). Applied once to Neon; fold into
-- lib/db/schema.sql when the tech lead next touches it. Holds only our own work: design choices,
-- our words checked against the business's own site, measurements and the last rendered screen.
-- No Google Places content is written here.
create table if not exists studio_runs (
  slug text primary key references pitches(slug) on delete cascade,
  state jsonb not null default '{}'::jsonb,   -- StudioState (lib/studio/store.ts): steps, direction, drafts, final
  shot bytea,                                  -- the last rendered first screen (JPEG 780x1688) from the Luxor Chrome
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
