# Build in public on X (issue #9)

Drafts for the team account. Tag @coingecko_api and @superteam. Post from the team's X account (a person posts, not the bot).
Each post goes with one real screenshot from the app (listed under it).

## Post 1 · the idea (day 1)
Every crypto event has dozens of side events. Free QRs get wasted, and people who need one can't find it.

We're building Dentro: hand over a side-event QR you can't use, the money waits in a Solana escrow until the buyer gets in.

Building it for the Long Tail hackathon by @coingecko_api × @superteam 🧵
Image: market screen (docs/screenshots/80_market_eur_android.png)

## Post 2 · pay with any token
New in Dentro: pay with any token in your Solana wallet.

We read your wallet, price every token with @coingecko_api, check on-chain liquidity, and tell you in plain words which ones can pay, and why the others can't.
Image: checkout token list (docs/screenshots/80_checkout_tokens_iphone.png)

## Post 3 · first real payment
First real payment done ✅

0.0141 SOL → 1.02 USDC, swapped on Solana mainnet from the buyer's own wallet, quote checked against the CoinGecko price before signing.
Then the payment is locked in our escrow (devnet while it's being audited).
Image: quote screen (docs/screenshots/80_cotizacion_iphone.png) · link: https://solscan.io/tx/5vCJzxojQ22crVqudLiaf9LSMSSuvSqMTmvUUveMwkXrYjX12mDNRA2XE3e6FMMFuVqqFNHcHADtbh5o53eU2Kv3

## Post 4 · your currency
Sellers price in USD, EUR, AED or GBP. Buyers see their currency plus the live USDC amount from @coingecko_api, and the escrow locks exactly that.

Your wallet, valued in your currency, in one screen.
Image: wallet view (docs/screenshots/92_wallet_view_iphone.png)

## Post 5 · try it
Dentro is live in beta: https://sides-preview.vercel.app

Test mode is free (devnet USDC). Real mode swaps real tokens, max $50 in beta.
Built for @superteam × @coingecko_api Long Tail · Consumer Apps.
Image: real mode switch (docs/screenshots/91_modo_real.png)
