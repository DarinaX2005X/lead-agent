-- What the conversation with one sender has already established, so a follow-up ("Phoenix", "yes",
-- "what about Tucson", "only ones without a website") is read with it. Applied once to Neon (idempotent);
-- fold into lib/db/schema.sql with lib/pitch/schema.sql.
create table if not exists conversations (
  sender_id text primary key,
  offer text,                 -- website | seo | booking | reviews | other
  offer_text text,            -- the sender's own words: "websites", "SEO"
  niche text,                 -- "plumbers"
  city text,                  -- "Phoenix, AZ"
  proposed_niche text,        -- what the agent offered to start with, taken on "yes" or a bare city
  updated_at timestamptz not null default now()
);
