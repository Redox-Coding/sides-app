-- Dentro schema v20 (6-dic-2026) · TEST DATABASE ONLY ("sides", app sides-preview). Never apply it to sides-main.
-- In-app notifications (the bell), offers between users and the simulated people of the test app (tools/simular_mercado.js).
-- All writes go through the API with the service role (api/_inbox.js), or the simulator on the server.
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('offer', 'offer_accepted', 'offer_declined', 'sold', 'chat', 'info')),
  title text not null check (char_length(title) between 1 and 140),
  body text check (body is null or char_length(body) <= 280),
  link text check (link is null or link ~ '^(#[A-Za-z0-9/_:.-]{1,120}|l:[0-9a-f-]{36})$'),
  ref text check (ref is null or char_length(ref) <= 80),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_profile on public.notifications(profile_id, id desc);

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount_usdc numeric(12,2) not null check (amount_usdc >= 1 and amount_usdc <= 10000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists offers_one_pending on public.offers(listing_id, buyer_id) where status = 'pending';
create index if not exists offers_seller on public.offers(seller_id, status);

-- Simulated people of the test app (privy_did 'sim:…'): the simulator only ever acts as them. Never selected by the API.
alter table public.profiles add column if not exists simulated boolean not null default false;

alter table public.notifications enable row level security;
alter table public.offers enable row level security;
revoke all on public.notifications, public.offers from anon, authenticated;
