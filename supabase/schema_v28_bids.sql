-- Dentro schema v28 (13-dic-2026) · TEST DATABASE ONLY ("sides", app sides-preview). Never apply it to sides-main.
-- Collection bids (Redox, dentro-seeker#18; api/_bids.js): "I'll pay $X for any <tier> ticket of <event>", only for events whose
-- main ticket is on Luma with transfer on. No money is locked (the escrow needs the seller at payment time): when a seller
-- accepts, their listing is held for the bidder for 30 min at the bid price and the bidder pays a normal escrow order.
-- status: active -> accepted (listing_id, seller_id, pay_until) -> filled (order_id) | lapsed ; active -> cancelled | expired
create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  event_id text not null check (char_length(event_id) between 1 and 40),
  tier text not null check (char_length(tier) between 1 and 60),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  amount_usdc numeric(12,2) not null check (amount_usdc >= 1 and amount_usdc <= 10000),
  status text not null default 'active' check (status in ('active', 'accepted', 'filled', 'lapsed', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  listing_id uuid references public.listings(id) on delete set null,
  seller_id uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  pay_until timestamptz,
  order_id uuid references public.orders(id) on delete set null,
  closed_at timestamptz
);
-- one live bid per buyer and tier; one accepted bid per listing at a time
create unique index if not exists bids_one_live on public.bids(buyer_id, event_id, tier) where status in ('active', 'accepted');
create unique index if not exists bids_one_per_listing on public.bids(listing_id) where status = 'accepted';
create index if not exists bids_event on public.bids(event_id, tier, amount_usdc desc) where status = 'active';
create index if not exists bids_due on public.bids(pay_until) where status = 'accepted';
-- server only (service role), like offers and notifications
alter table public.bids enable row level security;
notify pgrst, 'reload schema';
