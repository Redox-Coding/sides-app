-- schema_v18 · 5-dic-2026 (Redox: Dentro only admits events that work with Luma). Additive. docs/luma.md
-- The Luma event a listing is for (from the catalogue or a Luma link the seller pasted, read from its PUBLIC page) and whether
-- that event had Luma ticket transfer on when it was published (decides the custody flow). No keys, no guest data.
alter table public.listings add column if not exists luma_evt text check (luma_evt is null or luma_evt ~ '^evt-[A-Za-z0-9]{6,40}$');
alter table public.listings add column if not exists luma_name text check (luma_name is null or length(luma_name) <= 140);
alter table public.listings add column if not exists luma_url text check (luma_url is null or luma_url ~ '^https://luma\.com/[A-Za-z0-9_-]{1,80}$');
alter table public.listings add column if not exists luma_transfer boolean;
create index if not exists listings_luma_evt_idx on public.listings (luma_evt) where luma_evt is not null;
