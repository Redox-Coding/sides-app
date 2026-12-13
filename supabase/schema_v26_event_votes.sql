-- 14-dic-2026 (Vacas, dentro-seeker#35) Likes / dislikes on events: one vote per profile per event.
-- TEST database only (sides-preview) first; the main app needs it before its next release (idempotent).
-- api/social.js: GET ?votes=1 -> counts per event (+ your votes); POST {action:"vote", event_id, vote:"up"|"down"|null}.
create table if not exists public.event_votes (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id text not null check (event_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  vote smallint not null check (vote in (-1, 1)),
  updated_at timestamptz not null default now(),
  primary key (profile_id, event_id)
);
create index if not exists event_votes_event_idx on public.event_votes (event_id);
alter table public.event_votes enable row level security;
revoke all on public.event_votes from anon, authenticated;
