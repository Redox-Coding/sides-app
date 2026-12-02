-- Sides schema v9 (2026-11-22). All writes go through Vercel functions with the service role.
create extension if not exists pgcrypto;
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  privy_did text not null unique,
  email text,
  solana_address text,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  client_id text,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  event_id text not null,
  kind text not null check (kind in ('qr','transfer')),
  side_id text,
  tier text,
  price_usdc numeric(12,2) not null check (price_usdc > 0 and price_usdc <= 100000),
  payout_wallet text,
  custody text,
  status text not null default 'active' check (status in ('active','sold','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (seller_id, client_id)
);
create index if not exists listings_event_status on public.listings(event_id, status);
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id),
  buyer_id uuid not null references public.profiles(id),
  seller_id uuid not null references public.profiles(id),
  price_usdc numeric(12,2) not null,
  fee_buyer_usdc numeric(12,2) not null default 0,
  fee_seller_usdc numeric(12,2) not null default 0,
  state text not null default 'pending',
  tx_sig text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  reviewee_id uuid not null references public.profiles(id),
  thumbs text not null check (thumbs in ('up','down')),
  comment text,
  created_at timestamptz not null default now(),
  unique (order_id, reviewer_id)
);
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.orders enable row level security;
alter table public.reviews enable row level security;
revoke all on public.profiles, public.listings, public.orders, public.reviews from anon, authenticated;
