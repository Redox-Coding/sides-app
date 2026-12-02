-- Sides v12 (hackathon "Pay with any token", 2026-12-02). Idempotent. Same model as v9/v10:
-- RLS on, no policies, revoke all from anon/authenticated: only the serverless functions (service role) read/write.
alter table public.listings add column if not exists currency text;
alter table public.listings add column if not exists price_fiat numeric(12,2);
alter table public.listings drop constraint if exists listings_currency_check;
alter table public.listings add constraint listings_currency_check check (currency is null or currency in ('USD','EUR','AED','GBP'));
alter table public.listings drop constraint if exists listings_price_fiat_check;
alter table public.listings add constraint listings_price_fiat_check check (price_fiat is null or (price_fiat > 0 and price_fiat <= 100000));
alter table public.orders add column if not exists currency text;
alter table public.orders add column if not exists price_fiat numeric(12,2);
alter table public.orders add column if not exists usdc_rate numeric(18,8);
create table if not exists public.swaps (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete set null,
  wallet text not null,
  network text not null default 'mainnet',
  input_mint text not null,
  input_symbol text,
  in_amount numeric,
  usdc_out numeric(12,2),
  usdc_received numeric(18,6),
  sig text not null unique,
  status text not null default 'sent' check (status in ('sent','pending','confirmed','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists swaps_profile on public.swaps(profile_id, created_at desc);
alter table public.swaps enable row level security;
revoke all on public.swaps from anon, authenticated;
