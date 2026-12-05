-- Dentro · two custody flows · 5-dic-2026 (Redox) · additive and idempotent (safe to run twice). Needs schema_v16.
-- Applied with the Supabase Management API (POST /v1/projects/{ref}/database/query): test DB "sides" yes; main DB "sides-main"
-- only together with v14/v15/v16 when the main app opens custody (docs/custodia-dos-flujos.md).
--
-- FLOW A "platform": the ticket lives in an account tied to an email (Luma, the event's own ticket site). The seller TRANSFERS it
--   inside that platform to the listing's Dentro address; Dentro accepts it (claim) and owns it. Sold -> Dentro transfers it to the
--   buyer's email inside the platform. Cancelled -> Dentro transfers it back to the seller's email. Never a forwarded email.
-- FLOW B "upload": a loose QR / PDF / Wallet pass. The seller uploads it; Dentro keeps it; sold -> the buyer gets it in the app;
--   cancelled -> the file is deleted from Dentro (the seller still has their copy).
-- NULL = listings made before 5-dic (email pipeline that hands over the received files/link, docs/custodia-automatica.md §2c).

-- listings.custody gains "claim": a platform transfer email arrived and passed the checks, Dentro still has to accept it
alter table public.listings drop constraint if exists listings_custody_check;
alter table public.listings add constraint listings_custody_check check (custody is null or custody in ('send','check','held','review','claim'));
alter table public.listings
  add column if not exists custody_flow text,      -- platform | upload | null (legacy)
  add column if not exists custody_platform text,  -- flow A: luma | event
  add column if not exists return_email text;      -- flow A: the seller's email on that platform (where Dentro returns it). Private.
alter table public.listings drop constraint if exists listings_custody_flow_check;
alter table public.listings add constraint listings_custody_flow_check check (custody_flow is null or custody_flow in ('platform','upload'));
alter table public.listings drop constraint if exists listings_custody_platform_check;
alter table public.listings add constraint listings_custody_platform_check check (custody_platform is null or custody_platform in ('luma','event'));

-- flow A: the buyer's email on the platform (where Dentro transfers the ticket). Private: only the buyer and Dentro see it.
alter table public.orders add column if not exists ticket_email text;

-- the inbound log can now say "claim"
alter table public.custody_inbound drop constraint if exists custody_inbound_verdict_check;
alter table public.custody_inbound add constraint custody_inbound_verdict_check check (verdict in ('held','review','unmatched','ignored','claim'));

-- flow A work queue: every platform transfer Dentro must do (accept from the seller, send to the buyer, send back to the seller).
-- Done by the automation worker when it is on (SIDES_LUMA_AUTOMATION=1, tools/custodio_luma.py) or by an admin (Admin > Transfers).
create table if not exists public.custody_tasks (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  action text not null check (action in ('claim','deliver','return')),
  platform text not null,
  to_email text,                       -- deliver: buyer's email · return: seller's email · claim: null (Dentro's own account)
  status text not null default 'pending' check (status in ('pending','working','done','failed','cancelled')),
  attempts int not null default 0,
  last_error text,
  done_by text,                        -- admin name · "worker" · "simulator" (test app, sample tickets only)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);
-- one live task per (listing, action, order): a retry never transfers twice
create unique index if not exists custody_tasks_once on public.custody_tasks(listing_id, action, coalesce(order_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status <> 'cancelled';
create index if not exists custody_tasks_open on public.custody_tasks(created_at) where status in ('pending','working','failed');
alter table public.custody_tasks enable row level security; -- no policies: only the service role (server) reads/writes it
