-- FlipSeak database schema. Paste into Supabase: SQL Editor -> New query -> Run.
-- Step 1 (Deal Checker) only needs comp_cache. The flip log tables come in step 2.

create table if not exists comp_cache (
  key text primary key,            -- normalized eBay search query
  comps jsonb not null,            -- array of comps found for that query
  created_at timestamptz not null default now()
);

-- Only the server (service role key) touches this table. Row Level Security on
-- with no policies means the public anon key can't read or write it.
alter table comp_cache enable row level security;
