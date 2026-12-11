-- FlipSeak database schema. Paste ALL of this into Supabase:
-- SQL Editor -> New query -> Run. Safe to run more than once.

-- Cache of sold-comp searches (saves API cost).
create table if not exists comp_cache (
  key text primary key,            -- normalized search query
  comps jsonb not null,
  created_at timestamptz not null default now()
);

-- Flip Log: one row per checked deal.
create table if not exists flips (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'watching'
    check (status in ('watching', 'bought', 'listed', 'sold', 'passed')),
  label text not null,
  item_type text,
  -- snapshot of the deal check
  items jsonb not null default '[]',
  comps jsonb not null default '{}',
  asking_price numeric,
  verdict text,
  est_resale numeric,
  est_net_proceeds numeric,
  max_buy numeric,
  -- lifecycle
  buy_price numeric,
  bought_at date,
  listed_price numeric,
  listed_at date,
  sale_price numeric,
  sale_fees numeric,
  sale_shipping numeric,
  sold_at date,
  notes text
);
create index if not exists flips_created_at_idx on flips (created_at desc);

-- App settings (fees, shipping, rules), shared by phone and laptop. One row.
create table if not exists app_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Automatic deal finding (Muse): spend per day, and listings already checked.
create table if not exists agent_spend (
  day date primary key,          -- local day (America/Los_Angeles by default)
  usd numeric not null default 0
);
create table if not exists agent_seen (
  key text primary key,          -- Marketplace item id, link, or title+price
  summary text,
  created_at timestamptz not null default now()
);

-- Only the server (service role key) touches these tables. Row Level Security
-- on with no policies means the public anon key can't read or write them.
alter table comp_cache enable row level security;
alter table flips enable row level security;
alter table app_settings enable row level security;
alter table agent_spend enable row level security;
alter table agent_seen enable row level security;

-- Let the server's service_role key use the tables even if "Grant API access to
-- new tables automatically" was turned off when the project was created.
grant all on table comp_cache, flips, app_settings, agent_spend, agent_seen to service_role;
