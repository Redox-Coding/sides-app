-- Dentro · Feedback section for the team · 10-dic-2026 (Redox 22:13) · additive, idempotent (safe to run twice).
-- TEST DB "sides" only (SIDES_FEEDBACK=1). The main app never runs this (api/_feedback.js answers 404 without SIDES_FEEDBACK=1).
-- feedback.track is written ONLY by the server job tools/estado_feedback.py (no AI): status, owner, PRs, CEO verdicts, history,
-- one-line summary and a small JPEG thumbnail (data URL). feedback_audit holds the last "nothing got lost" check
-- (tools/auditar_feedback.py): the alerts the Feedback section shows on top.
alter table public.feedback add column if not exists track jsonb not null default '{}'::jsonb;
create table if not exists public.feedback_audit (
  id smallint primary key default 1 check (id = 1),
  at timestamptz not null default now(),
  alerts jsonb not null default '[]'::jsonb,   -- [{kind, text, ids[]}]
  info jsonb not null default '{}'::jsonb      -- counts per status, checks run, Direction queue
);
-- RLS on, no policies: only the service role (the API and the server jobs) reads/writes.
alter table public.feedback_audit enable row level security;
notify pgrst, 'reload schema';
