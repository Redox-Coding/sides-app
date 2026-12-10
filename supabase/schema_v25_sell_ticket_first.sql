-- 10-dic-2026 (Redox, feedback 230ba61b) Sell «ticket first» for Luma transfers + voice notes in the feedback bucket.
-- TEST database only (sides-preview). The main app needs it before its next release (both statements are idempotent).
-- 1) A listing can be a DRAFT: created when the seller asks for their own Dentro address (t-<code>@), before any price.
--    Drafts are never public, never buyable and never offered on (api/listings.js publicList/activity, api/orders.js,
--    api/_offers.js); PATCH /api/listings?id= {publish:true, price, currency, note} sets draft=false once custody is held.
alter table public.listings add column if not exists draft boolean not null default false;
create index if not exists listings_seller_draft_idx on public.listings (seller_id) where draft;
-- 2) Voice notes of the feedback bubble (api/_feedback.js) are stored in the private "qr" bucket: allow audio types.
update storage.buckets set allowed_mime_types = (
  select array(select distinct unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['audio/webm','audio/ogg','audio/mp4','audio/aac','audio/mpeg']))
) where id = 'qr';
