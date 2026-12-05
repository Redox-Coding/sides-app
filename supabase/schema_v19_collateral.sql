-- schema_v19 · 5-dic-2026 (Redox: optional seller collateral). Additive. docs/colateral.md · api/_collateral.js
-- The collateral itself lives ON-CHAIN in the escrow program (PDA "bond"); these columns only mirror it for the app.
-- listings.collateral_usdc = what buyers see (null = none / not locked); listings.collateral and orders.collateral = state,
-- amount, buyer share (bps), bond address, signatures and the settlement result. No keys.
alter table public.listings add column if not exists collateral_usdc numeric(14,6) check (collateral_usdc is null or (collateral_usdc >= 1 and collateral_usdc <= 10000));
alter table public.listings add column if not exists collateral jsonb;
alter table public.orders add column if not exists collateral jsonb;
create index if not exists listings_collateral_idx on public.listings (collateral_usdc) where collateral_usdc is not null;
