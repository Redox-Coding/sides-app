-- v15 (3-dic): fees stored with the 6 decimals of USDC, exactly as the escrow program computes them (price * 250 / 10000,
-- rounded down in base units): a $1 purchase has a 0.025 buyer fee, which numeric(12,2) stored as 0.02. Widening only.
alter table public.orders alter column fee_buyer_usdc type numeric(14,6);
alter table public.orders alter column fee_seller_usdc type numeric(14,6);
