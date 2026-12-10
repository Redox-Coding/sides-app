-- Dentro · feedback v2 + Test guide · 10-dic-2026 (Redox, encargo B) · additive, idempotent (safe to run twice).
-- TEST DB "sides" only (SIDES_FEEDBACK=1). The main app never runs this (api/_feedback.js answers 404 without SIDES_FEEDBACK=1).
alter table public.feedback add column if not exists point text;            -- Test guide point it was sent from (web/guide.js), e.g. "offer-make"
alter table public.feedback add column if not exists kind text;             -- bug | idea | text (null = not said)
alter table public.feedback add column if not exists priority text;         -- low | normal | high (optional)
alter table public.feedback add column if not exists meta jsonb not null default '{}'::jsonb; -- app version, account, last errors, element pointed at, voice length
alter table public.feedback add column if not exists extra_images jsonb not null default '[]'::jsonb; -- more screenshots: ["feedback/<yyyy-mm>/<id>-2.jpg", ...]
alter table public.feedback add column if not exists audio_path text;       -- voice note in the private "qr" bucket (feedback/<yyyy-mm>/<id>.webm|m4a|ogg)
alter table public.feedback add column if not exists state_text text;       -- the Estado line of FEEDBACK.md, written back by the server job (volcar_feedback_a_documento.py)
alter table public.feedback add column if not exists state_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'feedback_kind_chk') then
    alter table public.feedback add constraint feedback_kind_chk check (kind is null or kind in ('bug','idea','text'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'feedback_priority_chk') then
    alter table public.feedback add constraint feedback_priority_chk check (priority is null or priority in ('low','normal','high'));
  end if;
end $$;
create index if not exists feedback_profile_idx on public.feedback (profile_id, created_at);
notify pgrst, 'reload schema';
