# Dentro · 3-minute demo video script

Long Tail hackathon (CoinGecko × Superteam) · Consumer Apps. Script by Chain Detective, updated 11 Dec to match `main`; recording and voice by the team.
Target length: 2:50–3:00. Record on a phone (screen recording) in the **test app** at https://sides-preview.vercel.app (Solana devnet, free test USDC), voice-over added after.

There is no Test/Real switch anymore (removed in #240): the test app is always devnet, and the main app keeps the escrow "Coming soon" until the program is audited. The video shows the test app and says so once.

## Before recording

1. Phone in dark mode, brightness up, notifications off (Do Not Disturb).
2. Sign in with a test account (Sign in or create an account → email). Account → **Get 100 test USDC**.
3. Have one listing ready to buy (any side event, priced in EUR), created from a second test account, with 🛡️ collateral.
4. To show "Pay with another token", use Account → read-only wallet address with a few liquid tokens (no signing, nothing moves).

## Shot list

| Time | On screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Market: event bar, side events with prices in € and "≈ USDC", map with today's pins | "Every crypto week has hundreds of side events. Spots fill up in minutes, and every one ends with empty ones. Dentro is a mobile marketplace for those QRs and tickets." |
| 0:15–0:35 | Sell: currency picker, "€25 ≈ 27.18 USDC", "Data by CoinGecko API"; upload the Luma QR (link optional) | "Sellers price in dollars, euros, dirhams or pounds, converted live with CoinGecko. Upload the QR or hand over the ticket; Dentro checks it against the event's rules and blocks duplicates." |
| 0:35–0:55 | Listing sheet: price, seller ratings, 🛡️ Collateral, Buy and Make offer | "Sellers can lock USDC collateral in the same program. If Dentro decides a ticket was bad, the buyer gets half of it on top of the refund." |
| 0:55–1:15 | Buy with test USDC → one approval → "Paid · money held by Dentro" | "Buy with just your email: your Solana wallet is created for you, no seed phrase. Your money doesn't go to the seller. It waits in an on-chain escrow." |
| 1:15–1:30 | My tickets: QR full screen, then airplane mode → "You're offline", QR still there | "The ticket unlocks straight away and is saved on the phone, so it opens even offline at the door." |
| 1:30–1:50 | Order timeline: Paid → Ticket unlocked → Event day → Seller paid; then ⚠️ Report a problem | "If it works, you do nothing: 24 hours after the event the escrow pays the seller. If not, report a problem and the money freezes until Dentro decides. No decision in 30 days, the buyer gets everything back." |
| 1:50–2:05 | Make offer → amount → locked; seller's 🔔 with Accept / Decline | "Make an offer and your money is locked too, so sellers know it's real. Accept and it's sold; declined or no answer, it comes straight back." |
| 2:05–2:40 | Checkout → "Pay with another token · preview": tokens valued by CoinGecko, "You can pay with…", one token too thin with the reason, a quote | "Here's how CoinGecko powers payments: Dentro reads the wallet, prices every token, checks liquidity and volume, and only offers tokens that won't lose you money. In the test app this is a live preview and nothing moves; the swap to USDC goes live in the main app with the audited escrow." |
| 2:40–3:00 | Logo + URL + "Data by CoinGecko API" | "Dentro. Held safe until you're in. Try it at sides-preview.vercel.app." |

## Must show (judging criteria)

- CoinGecko is visible: local-currency prices, token values, liquidity checks, the "Data by CoinGecko API" line.
- Solana is visible: email wallet, escrow and offers on devnet, labelled as the test app.
- Plain language for non-crypto users: "You can pay with…", why a token can't pay, the 4-step order timeline.
- Honest status: everything runs on devnet; the any-token swap is a preview in the test app; no real swap is shown.

## Don't

- Don't show email inboxes, codes or wallet balances of personal wallets.
- Don't claim a real swap, a mainnet escrow, Face ID or Apple Wallet.
