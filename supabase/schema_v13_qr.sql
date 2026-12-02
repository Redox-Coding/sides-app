-- Sides · QR reviewer (layer 1) · 2-dec-2026 · additive and idempotent (safe to run twice).
-- Applied with the Supabase Management API (POST /v1/projects/{ref}/database/query).
-- What is stored per side-event QR listing (data minimisation):
--   qr_hash      sha256("sides-qr-v1|evt|pk") of the DECODED QR: one-way, only used to block the same QR being sold twice
--   qr_luma_evt  the public Luma event id (evt-…) read from the QR
--   qr_verdict   match (QR is for the chosen side event) | review (waiting for Sides) | approved (approved by a Sides admin)
--   qr_check     reviewer notes: reason for review, decoded QR size in px, Luma event name/dates, admin decision
--   qr_orig_path private bucket path of the seller's screenshot (evidence for admins; never sent to buyers)
--   qr_path      now points to the CLEAN regenerated QR (what the buyer gets). The check-in key itself is not in any table.
alter table public.listings
  add column if not exists qr_hash text,
  add column if not exists qr_luma_evt text,
  add column if not exists qr_verdict text,
  add column if not exists qr_check jsonb,
  add column if not exists qr_orig_path text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles(id);

alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check check (status in ('active','reserved','sold','removed','review'));
alter table public.listings drop constraint if exists listings_qr_verdict_check;
alter table public.listings add constraint listings_qr_verdict_check check (qr_verdict is null or qr_verdict in ('match','review','approved'));

-- one live listing per decoded QR (race-proof; the API also blocks QRs that were sold or removed by a moderator)
create unique index if not exists listings_qr_hash_live on public.listings(qr_hash)
  where qr_hash is not null and status in ('active','reserved','review','sold');
create index if not exists listings_qr_hash on public.listings(qr_hash) where qr_hash is not null;
create index if not exists listings_review_queue on public.listings(created_at) where status = 'review';
