-- Dentro · automatic ticket custody · 4-dic-2026 · additive and idempotent (safe to run twice).
-- Applied with the Supabase Management API (POST /v1/projects/{ref}/database/query): test DB "sides" yes; main DB "sides-main"
-- only when the main app turns automatic custody on (see docs/custodia-automatica.md).
-- listings.custody: send (waiting for the ticket) | check (legacy: seller said "sent", manual flow) | held (Dentro holds it:
--   listed) | review (an email arrived but didn't pass the automatic check: NOT listed; custody_reason says why)
alter table public.listings drop constraint if exists listings_custody_check;
alter table public.listings add constraint listings_custody_check check (custody is null or custody in ('send','check','held','review'));
alter table public.listings
  add column if not exists custody_reason text,   -- sender_not_allowed | dkim_failed | dkim_missing | dkim_not_aligned | wrong_event | no_ticket_found | duplicate_ticket
  add column if not exists custody_fp text,       -- sha256 fingerprint of the ticket (QR text / file / claim link); set only when held
  add column if not exists custody_check jsonb,   -- what the pipeline saw: provider, from, dkim, spf, proof kind, private file paths
  add column if not exists custody_at timestamptz;
-- one live listing per ticket (race-proof; the pipeline checks first and falls back to review on conflict)
create unique index if not exists listings_custody_fp_held on public.listings(custody_fp)
  where custody_fp is not null and custody = 'held' and status in ('active','reserved','sold');
create index if not exists listings_custody_review on public.listings(custody_at) where custody = 'review';

-- every inbound custody email (idempotency per Message-ID + audit log). No ticket links/QR texts in here.
create table if not exists public.custody_inbound (
  id bigint generated always as identity primary key,
  msg_key text not null unique,          -- sha256 of the Message-ID (or of the message when it has none)
  provider text,
  alias text,                            -- t-<code>@<domain> it was sent to
  listing_id uuid references public.listings(id) on delete set null,
  from_addr text, from_domain text, subject text,
  dkim text, spf text,                   -- e.g. "pass:token2049.com" / "fail:x.com(body_hash_mismatch)"
  verdict text not null check (verdict in ('held','review','unmatched','ignored')),
  reason text,
  fp text,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists custody_inbound_listing on public.custody_inbound(listing_id, id);
alter table public.custody_inbound enable row level security;
revoke all on public.custody_inbound from anon, authenticated;

-- the private "qr" bucket also keeps the custody evidence (PDF / Wallet pass / claim link file / raw .eml)
update storage.buckets set allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf','application/vnd.apple.pkpass','text/plain','message/rfc822'],
  file_size_limit = 5000000 where id = 'qr';
