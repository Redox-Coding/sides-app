# Dentro — pay for event tickets with any Solana token

Dentro is a mobile-first web app for people going to crypto events: hand over a side-event QR you can't use (or resell a main ticket),
with the buyer's money held in a Solana escrow until they confirm they got in.

> **Name:** the app was renamed from *Sides* to **Dentro** on 4 Dec 2026. Only the visible name changed: the repo (`sides-app`), Vercel projects/domains (`sides-preview`, `sides-main`), env vars (`SIDES_*`), database tables, browser storage keys and program ids keep the old name on purpose.

**Long Tail hackathon (CoinGecko × Superteam) · Consumer Apps track.**
Test app: https://sides-preview.vercel.app (browse without an account; to buy or sell, tap "Sign in or create an account": email code or a Solana wallet).

**Try it in 60 s:** open the test app → **Sign in or create an account** (email code) → Account › **Get 100 test USDC** → open any listing → **Pay**. All on devnet, free test money.

> Status, honestly: same code, two Vercel projects ([docs/test-vs-real.md](docs/test-vs-real.md)).
> **Test app** (`sides-preview`): Solana **devnet**, free test USDC ("Get 100 test USDC"), no real money. "Pay with any token" reads your
> wallet and shows the real CoinGecko valuation and Jupiter quote, but it is a **preview**: it never builds or sends a swap.
> **Main app** (`sides-main`): Solana **mainnet**; the swap to USDC is ready (beta cap $50), and payments say **"Coming soon"** until the
> escrow program is audited.

## What was built from 1 Dec 2026

Everything below is new for the hackathon (the marketplace, escrow program, login and chats existed before 1 Dec):

1. **Prices in your own currency** (issue #3). Sellers price in **USD, EUR, AED or GBP**. Buyers see the price in that currency plus the live
   USDC equivalent, using CoinGecko's USDC rates. The amount locked in escrow is recomputed at the live rate when the order is created,
   so a "€25" listing always costs €25 worth of USDC.
2. **Pay with any token: checkout** (issue #1). At checkout Dentro reads the buyer's Solana wallet, values every token with CoinGecko,
   checks on-chain liquidity, and says in plain words which tokens can pay (e.g. *"You can pay with USDC, SOL"*) and why others can't
   (*"Only $928 of liquidity. Swapping could lose you money."*, *"CoinGecko has no price for this token"*). Tapping a token shows a quote:
   how many tokens, what you get, what it's worth according to CoinGecko, price impact and a 1% margin.
3. **Swap to USDC on mainnet** (issue #2, in progress). One tap builds a Jupiter swap for the buyer's own wallet (Privy embedded wallet or
   Phantom/Solflare/Backpack), **simulates it on mainnet first**, then asks the wallet to approve. The server only forwards the exact
   transaction it built (HMAC ticket + message hash + ed25519 signature check). Then the buyer locks the payment in the escrow (devnet, beta).
4. **CoinGecko attribution** wherever prices are shown (issue #6): market, listing, sell form, checkout and wallet view, with the
   wording the listing asks for: "Data by CoinGecko API" (#407).
5. **Wallet view** (issue #4). The account sheet shows the tokens in your Solana wallet (mainnet), each valued with CoinGecko in
   USD, EUR, AED or GBP, the total, and in plain words which ones can pay ("You can pay with USDC, SOL"). Read-only, nothing is signed.
6. **Read-only wallet preview**: anyone can paste a Solana address at checkout and see which of its tokens could pay, without signing in a wallet.

Around the CoinGecko feature, the rest of the app was rebuilt in the same two weeks (~375 commits on `main` since 1 Dec; PR numbers in brackets):

- **Offers like OpenSea**: the offer's money is locked in the escrow, accepting it is the sale, otherwise it's refunded; Withdraw and a bell with notifications (#267).
- **Seller collateral**: optional bond locked by the seller, "🛡️ Collateral" badge, filter and sort, visible also signed out (#211, #217).
- **Ticket custody, Luma only**: two flows (transfer the ticket to Dentro on Luma, or upload the Luma QR / Wallet pass), per-event ticket profiles,
  Luma link optional to publish, and a QR reviewer that blocks duplicates and QRs of other events (#66, #202, #204, #257).
- **Escrow program**: automatic release after the event, disputes frozen on-chain, full refund if a dispute isn't decided in 30 days, payouts
  only to the parties' USDC accounts, daily executor cron (#56, #58, #231). Test app on devnet and main app on mainnet ("Coming soon") (#101).
- **My tickets**: QR full screen and saved on the phone so it opens offline at the door, the escrow steps as a plain-language timeline,
  report a problem (#45, #65).
- **Market**: OpenSea-style filters and an Activity tab with real sales (#284), a map of side events by day (#275), shareable listing,
  profile and event links with link previews (#46, #347), seller trust signals (#42 → #50).
- **Quality**: mobile passes on iPhone, Android and 320 px; accessibility (keyboard, screen readers, high contrast; #51, #214, #224);
  CI with secret scanner, syntax checks and a full-order E2E on devnet (#245); an in-app feedback tool with screenshots and voice notes (#396).

## How CoinGecko API is used

CoinGecko is the source of every price, value and liquidity check in the feature. All calls are server-side (`api/_coingecko.js`), cached
for 60 s, and the key never reaches the browser.

| What the user sees | CoinGecko endpoint |
|---|---|
| "€25 ≈ 27.16 USDC", escrow amount for local-currency listings | `GET /simple/price?ids=usd-coin&vs_currencies=usd,eur,aed,gbp&include_last_updated_at=true` |
| Value of each token in the buyer's wallet, cross-check of DEX prices | `GET /simple/token_price/solana?contract_addresses=…&vs_currencies=usd&include_last_updated_at=true` |
| SOL value and network-fee hint | `GET /simple/price?ids=solana&vs_currencies=usd` |
| 24 h price change under each token (Account › Your tokens, checkout › Pay with any token) | `GET /simple/token_price/solana?…&include_24hr_change=true` and `GET /simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` |
| Liquidity, 24 h volume, deepest pool, on-chain price, token logo | `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` |

Where users see CoinGecko data, each with the "Data by CoinGecko API" attribution (`web/pay.js`):

- **Market**: cards of local-currency listings show "≈ USDC" at the live rate; attribution under the grid.
- **Listing sheet**: the converted price next to the seller's price.
- **Sell form**: "today €25 ≈ 27.16 USDC" while you type the price.
- **Checkout · Pay with any token**: value of each token, which ones can pay and why, the quote (plus GeckoTerminal on-chain data and the Jupiter route).
- **Wallet view** (Account): each token and the total valued in USD, EUR, AED or GBP.

Safety rules applied with that data (`api/pay.js`): a token can pay only if CoinGecko prices it; DEX price and CoinGecko aggregated price
differ by less than 10%; total liquidity ≥ $25k and some volume in the last 24 h; the payment is under 2% of the deepest pool; and Jupiter's
quote costs at most 5% more than the CoinGecko value with price impact under 2%. Otherwise the token is blocked with a plain-language reason.

API plans: set `COINGECKO_API_KEY` and `COINGECKO_PLAN=demo|pro` (header `x-cg-demo-api-key` or `x-cg-pro-api-key`). Without a key the app
uses CoinGecko's public API for prices and GeckoTerminal's public API (CoinGecko's on-chain data, same schema) for pools.

## How Solana is used

- **Wallets**: Privy embedded Solana wallet (email login) or Phantom / Solflare / Backpack.
- **Balances**: SPL Token and Token-2022 accounts + SOL read from mainnet RPC (Helius).
- **Swap**: Jupiter Swap API (ExactOut to USDC), versioned transaction, simulated with `simulateTransaction` before the user signs, sent by the server only if it is byte-identical to what it built.
- **Escrow**: minimal Anchor program `programa/programs/sides_escrow` (devnet `3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH`): pay into an order vault, auto release to the seller 24 h after the event, dispute → arbiter split (or the buyer withdraws), full refund if a dispute is not decided in 30 days. USDC fixed in the binary. See docs/escrow-minimo.md.
- **Luma only (5-dic-2026)**: Dentro only takes events that work with Luma. The custody flow follows the event's public Luma page (ticket transfer on → the seller transfers it to Dentro, which accepts it and checks it shows in its Luma account; off → the seller uploads the Luma QR / Wallet pass, checked against that event and rebuilt clean). See docs/luma.md and docs/eventos-luma.md.

## Architecture

```
web/            vanilla JS PWA (index.html, app.js demo, real.js accounts, pay.js "Pay with any token")
privy-login/    small React bundle for Privy login + signing (built to web/privy/)
api/            Vercel serverless functions (Node): pay.js (CoinGecko + Jupiter), listings, orders (escrow), wallet, chat…
programa/       Anchor escrow program + tests
supabase/       SQL schema (RLS on, service role only)
tools/          local dev server, API + mobile browser tests, secret scanner
```

## Run it

```
cp .env.example .env    # fill what you have; see comments in api/_coingecko.js and api/_chain.js
npm ci && (cd privy-login && npm ci && npm run build)
node tools/dev_server.js            # http://127.0.0.1:18795
node tools/probar_api_v12.js        # API tests for this feature (real CoinGecko, Jupiter, mainnet simulation; nothing signed)
python3 tools/probar_real_v12.py    # mobile browser E2E (Playwright), screenshots in referencia/
node tools/escanear_secretos.js     # secret scanner (no keys in the repo)
python3 tools/probar_modo_v13.py    # test app vs main app checks (no secrets needed)
```

## Screenshots

Test app (https://sides-preview.vercel.app) on an iPhone 13, 11 Dec 2026. Signed-in state simulated (no real account, nothing signed); listings, events and CoinGecko prices are live; wallet balances are sample values.

| Market: events + side-event QRs | Listing: what was checked, who sells | Pay with any token (CoinGecko prices) |
|---|---|---|
| ![](docs/screenshots/dec11/market.png) | ![](docs/screenshots/dec11/sheet.png) | ![](docs/screenshots/dec11/tokens.png) |

| My tickets: protected until the event | Your QR, saved offline | Your Dentro wallet + tokens |
|---|---|---|
| ![](docs/screenshots/dec11/tickets.png) | ![](docs/screenshots/dec11/ticket.png) | ![](docs/screenshots/dec11/wallet.png) |

| Sell a side-event QR (Luma) | Map of side events | Make an offer: the money is locked in escrow |
|---|---|---|
| ![](docs/screenshots/dec11/sell.png) | ![](docs/screenshots/dec11/map.png) | ![](docs/screenshots/dec11/offer.png) |

| Bell: your offers + offers on your tickets | Demo video script | |
|---|---|---|
| ![](docs/screenshots/dec11/offers.png) | [docs/demo-video-script.md](docs/demo-video-script.md) | |

## Attribution

Data by [CoinGecko API](https://www.coingecko.com/?utm_source=sides&utm_medium=referral) · On-chain data by
[GeckoTerminal](https://www.geckoterminal.com/?utm_source=sides&utm_medium=referral) · Swap routes by [Jupiter](https://jup.ag).
