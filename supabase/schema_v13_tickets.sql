-- Sides v13 · My tickets, QR open log, "Report a problem" with evidence (2026-12-02). Additive and idempotent.
-- Same model as v10/v12: RLS on, no policies, nothing granted to anon/authenticated; only the API (service role) reads/writes.

-- Orders: when the escrow pays the seller (event end + release delay, copied from the chain at purchase time),
-- the review deadline Sides promises (7 days), the seller's evidence deadline (72 h) and an abuse flag on the complaint.
alter table public.orders add column if not exists release_at timestamptz;
alter table public.orders add column if not exists review_due timestamptz;
alter table public.orders add column if not exists evidence_due timestamptz;
alter table public.orders add column if not exists claim_flag text;
alter table public.orders drop constraint if exists orders_claim_flag_check;
alter table public.orders add constraint orders_claim_flag_check check (claim_flag is null or claim_flag in ('repeat_complainer'));

-- Every time the buyer's QR is shown (server time; client time too when it was opened offline and sent later).
create table if not exists public.qr_opens (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  client_at timestamptz,
  source text not null default 'view' check (source in ('view','full','offline')),
  ua text check (ua is null or char_length(ua) <= 160)
);
create index if not exists qr_opens_order on public.qr_opens(order_id, at);

-- Complaint ("report") from the buyer and evidence from either side. Photos live in the private "qr" bucket under claims/.
create table if not exists public.order_claims (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  role text not null check (role in ('buyer','seller')),
  kind text not null check (kind in ('report','evidence')),
  reason text check (reason is null or char_length(reason) <= 80),
  body text check (body is null or char_length(body) <= 1000),
  photo_path text check (photo_path is null or photo_path ~ '^claims/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  created_at timestamptz not null default now()
);
create index if not exists order_claims_order on public.order_claims(order_id, created_at);

alter table public.qr_opens enable row level security;
alter table public.order_claims enable row level security;
revoke all on public.qr_opens, public.order_claims from anon, authenticated;
