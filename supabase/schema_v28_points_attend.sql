-- 14-dic-2026 (Vacas, dentro-seeker#33) Points for attending (and later organizing) events.
-- TEST database only (sides-preview) first; the main app needs it before its next release (idempotent).
-- api/_points.js grant(): the buyer of a released order with no complaint gets 10 points once per event (pair_key "ev:<event_id>").
-- "organize" is allowed now so claimed organizers (sides-app#258) need no new migration.
alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason in ('purchase', 'sale', 'daily', 'attend', 'organize'));
create unique index if not exists points_attend_once on public.points_ledger (profile_id, pair_key) where reason = 'attend';
