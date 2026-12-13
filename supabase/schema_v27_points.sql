-- 13-dic-2026 (R, dentro-seeker#32) Dentro points. Append-only. No cash value.
-- TEST database only (sides-preview) first. Idempotent.
-- 1 point per USDC on a released order (buyer: purchase, seller: sale). Daily claim is one row per profile per UTC day.
create table if not exists public.points_ledger (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  points integer not null check (points > 0),
  reason text not null check (reason in ('purchase', 'sale', 'daily')),
  order_id uuid,
  pair_key text,
  day date,
  created_at timestamptz not null default now()
);
create unique index if not exists points_order_once on public.points_ledger (order_id, profile_id, reason) where order_id is not null;
create unique index if not exists points_daily_once on public.points_ledger (profile_id, day) where reason = 'daily';
create index if not exists points_profile_idx on public.points_ledger (profile_id, created_at desc);
create index if not exists points_pair_idx on public.points_ledger (pair_key, created_at desc);
alter table public.points_ledger enable row level security;
revoke all on public.points_ledger from anon, authenticated;
