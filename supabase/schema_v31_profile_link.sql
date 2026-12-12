-- Dentro schema v31 (23-dic-2026, was v26_profile_luma) · TEST DATABASE first ("sides", app sides-preview). Idempotent, additive.
-- Seeker app (Vacas-Coded/dentro-seeker#15 / #17): a profile can link the email of its Luma account, so a Luma ticket bought on
-- Dentro is transferred there without typing the email at every purchase. The address is saved only after its owner sends back
-- a 6-digit code (api/_link.js). Until this runs, POST /api/me {action:"link"} answers 503 luma_link_unavailable and
-- GET /api/me returns linked.luma_email = null; nothing else changes.
begin;
alter table public.profiles add column if not exists luma_email text check (luma_email is null or length(luma_email) <= 200);
-- a linked address belongs to one profile only (saved in lower case). Privy accounts are out of the second index: their email
-- is the one they sign in with, never typed here.
create unique index if not exists profiles_luma_email_once on public.profiles (luma_email) where luma_email is not null;
create unique index if not exists profiles_wallet_email_once on public.profiles (email) where email is not null and privy_did like 'wallet:%';
-- the code waiting for an answer: one per profile (a new request replaces it), 10 min, 5 attempts. Only an HMAC of the code is kept.
create table if not exists public.link_codes (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  address text not null check (length(address) <= 200),
  fields text[] not null check (fields <@ array['email', 'luma_email']::text[] and cardinality(fields) > 0),
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.link_codes enable row level security; -- no policies: only the server (service role) reads or writes
revoke all on public.link_codes from anon, authenticated;
commit;
notify pgrst, 'reload schema';
