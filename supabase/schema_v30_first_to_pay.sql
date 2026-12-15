-- Dentro schema v30 (15-dic-2026) · TEST DATABASE ONLY ("sides", app sides-preview). Never apply it to sides-main yet.
-- "The first who pays takes it" (issue #665, feedback 92b95f9f): several buyers may open the payment of one listing at once;
-- the first payment CONFIRMED on-chain wins. api/orders.js turns this on by itself once the columns below exist; without
-- them everything works as before (the first who opens the payment reserves the listing for 150 s).
begin;
-- one PAID order per listing (was: one live order, unpaid ones included, so a second buyer could not even open the payment)
drop index if exists public.orders_one_live_per_listing;
create unique index if not exists orders_one_paid_per_listing on public.orders(listing_id) where state in ('paid','issue','dispute','released');
create index if not exists orders_pending_listing on public.orders(listing_id) where state = 'pending';
-- the payment being sent to Solana right now for this listing (server lock, api/orders.js submit)
alter table public.listings add column if not exists paying_order uuid, add column if not exists paying_until timestamptz;
-- 'refund_due' = paid into the escrow AFTER someone else (sent outside Dentro or the lock failed): the buyer gets it all back
alter table public.orders add column if not exists race jsonb;
alter table public.orders drop constraint if exists orders_state_check;
alter table public.orders add constraint orders_state_check check (state in ('pending','paid','issue','dispute','released','refunded','cancelled','expired','offer','refund_due'));
commit;
notify pgrst, 'reload schema';
