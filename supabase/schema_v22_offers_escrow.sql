-- Dentro schema v22 (8-dic-2026) · TEST DATABASE ONLY ("sides", app sides-preview). Never apply it to sides-main.
-- Offers with the money locked in the escrow (Redox, feedback 280de1d2; api/_offers.js, devnet program create_offer/accept_offer/cancel_offer).
-- orders.state 'offer' = the buyer's offer is locked on-chain and waits for the seller. It is outside orders_one_live_per_listing,
-- so several people can offer on the same listing; accepting turns it into 'paid' (inside the index: one sale per listing).
alter table public.orders drop constraint if exists orders_state_check;
alter table public.orders add constraint orders_state_check check (state in ('pending','paid','issue','dispute','released','refunded','cancelled','expired','offer'));
create index if not exists orders_offer_listing on public.orders(listing_id) where state = 'offer';

alter table public.offers add column if not exists order_id uuid references public.orders(id) on delete set null;
alter table public.offers add column if not exists expires_at timestamptz;
create unique index if not exists offers_order on public.offers(order_id) where order_id is not null;
alter table public.offers drop constraint if exists offers_status_check;
alter table public.offers add constraint offers_status_check check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired', 'closed'));

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('offer', 'offer_accepted', 'offer_declined', 'offer_expired', 'sold', 'chat', 'info'));

-- offers made before this change had no money behind them: they can't become a sale any more
update public.offers set status = 'expired', decided_at = now() where status = 'pending' and order_id is null;
notify pgrst, 'reload schema';
