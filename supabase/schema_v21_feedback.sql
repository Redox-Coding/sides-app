-- Dentro · in-app feedback · 6-dic-2026 (Redox: "como en el juego Hookthrone") · additive, idempotent (safe to run twice).
-- Applied with the Supabase Management API (POST /v1/projects/{ref}/database/query): TEST DB "sides" only (SIDES_FEEDBACK=1).
-- The main app never runs this (api/_feedback.js answers 404 without SIDES_FEEDBACK=1, no 13th bucket needed).
-- Screenshots reuse the existing private bucket "qr" (path "feedback/<yyyy-mm>/<id>.<ext>"): no new bucket to create.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  profile_id uuid references public.profiles(id) on delete set null, -- null = visitor (not signed in)
  user_name text not null,          -- display name at send time, or "visitor"
  visitor boolean not null default false,
  body text not null default '',   -- the comment (may be empty if marked is true)
  screen text not null default '', -- e.g. "market › Buy ticket"
  url text not null default '',
  device jsonb not null default '{}'::jsonb, -- ua, w, h, dpr, touch, standalone, lang, tz
  image_path text,                 -- path inside the "qr" bucket, or null (no screenshot)
  marked boolean not null default false, -- the sender drew on the screenshot
  status text not null default 'new' check (status in ('new','done')),
  notified_at timestamptz,         -- set by tools/avisar_feedback_telegram.py once posted to Telegram (pending bot/channel, see docs)
  ip_hash text not null,
  client_at timestamptz             -- sender's clock (api/_feedback.js), null if missing or more than 7 days off
);
create index if not exists feedback_status_idx on public.feedback (status, created_at);
create index if not exists feedback_notify_idx on public.feedback (notified_at) where notified_at is null;

-- 6-dic fix: the first run lacked client_at (every POST failed with db_error) and left RLS off. RLS on, no policies:
-- only the service role (the API) reads/writes; without it the anon key could read every feedback row via PostgREST.
alter table public.feedback add column if not exists client_at timestamptz;
alter table public.feedback enable row level security;
notify pgrst, 'reload schema';
