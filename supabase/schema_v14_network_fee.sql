-- v14 (3-dic, Redox): fixed network charge per purchase (SIDES_NETWORK_FEE_USDC, default 0.05 USDC). The buyer pays it to
-- the treasury in the same transaction as the escrow payment; it is not escrowed. Additive: old orders keep 0.
-- Apply to the test app database first; the main app database needs it before its escrow goes live.
alter table public.orders add column if not exists fee_network_usdc numeric(12,2) not null default 0;
