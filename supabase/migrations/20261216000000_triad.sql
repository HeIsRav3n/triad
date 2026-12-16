-- TRIAD account sync schema. The app works fully without Supabase using
-- device local persistence. Apply this migration only when enabling
-- account sync. Centaur remains the source of trading intelligence;
-- these tables store user owned research state only. Never store a
-- Centaur API key in any user accessible table.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index watchlists_user_idx on public.watchlists (user_id);

create table public.watchlist_items (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('asset', 'trader', 'thesis')),
  item_key text not null,
  label text not null,
  created_at timestamptz not null default now(),
  unique (watchlist_id, kind, item_key)
);
create index watchlist_items_user_idx on public.watchlist_items (user_id);

create table public.saved_traders (
  user_id uuid not null references auth.users (id) on delete cascade,
  trader_key text not null,
  label text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, trader_key)
);
create table public.saved_assets (
  user_id uuid not null references auth.users (id) on delete cascade,
  asset_key text not null,
  label text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, asset_key)
);
create table public.saved_theses (
  user_id uuid not null references auth.users (id) on delete cascade,
  thesis_key text not null,
  label text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, thesis_key)
);

create table public.alert_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  crowded boolean not null default true,
  disagreement boolean not null default true,
  verdict boolean not null default true,
  thesis boolean not null default true,
  poll_seconds integer not null default 120 check (poll_seconds >= 30),
  updated_at timestamptz not null default now()
);

create table public.alerts (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  title text not null,
  detail text not null,
  href text not null,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index alerts_user_created_idx on public.alerts (user_id, created_at desc);

create table public.intelligence_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  report_type text not null check (report_type in ('combined', 'asset', 'positioning', 'thesis', 'trader')),
  title text not null,
  asset_key text,
  trader_key text,
  mode text not null check (mode in ('live', 'sample')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index intelligence_reports_user_idx on public.intelligence_reports (user_id, created_at desc);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  records jsonb not null default '[]'::jsonb,
  grounded boolean,
  created_at timestamptz not null default now()
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

-- Row level security: every row belongs to exactly one user.
alter table public.profiles enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.saved_traders enable row level security;
alter table public.saved_assets enable row level security;
alter table public.saved_theses enable row level security;
alter table public.alert_preferences enable row level security;
alter table public.alerts enable row level security;
alter table public.intelligence_reports enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

create policy profiles_own on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
create policy watchlists_own on public.watchlists
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy watchlist_items_own on public.watchlist_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy saved_traders_own on public.saved_traders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy saved_assets_own on public.saved_assets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy saved_theses_own on public.saved_theses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy alert_preferences_own on public.alert_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy alerts_own on public.alerts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy intelligence_reports_own on public.intelligence_reports
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy ai_conversations_own on public.ai_conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy ai_messages_own on public.ai_messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
