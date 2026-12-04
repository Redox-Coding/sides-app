# Dentro · 3-minute demo video script

Long Tail hackathon (CoinGecko × Superteam) · Consumer Apps. Script by Chain Detective, recording and voice by the team.
Target length: 2:50–3:00. Record on a real phone (screen recording) at https://sides-preview.vercel.app, voice-over added after.

## Before recording

1. Phone in dark mode, brightness up, notifications off (Do Not Disturb).
2. Sign in with a real account (email) that holds a few dollars of USDC and SOL on Solana mainnet.
3. Have one listing ready to buy for about $1 (any side event), created from a second account.
4. Payment mode: **Real · beta** (Account → Payment mode → Change).
5. Have the swap transaction ready to open on Solscan afterwards (the app shows the link).

## Shot list

| Time | On screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Market: ETHDenver 2027, side events with prices in EUR/USD | "Every crypto event has dozens of side events. Free QRs get wasted, and people who need one can't find it. Dentro is a marketplace for those QRs and tickets, made for your phone." |
| 0:15–0:35 | Open a listing priced in EUR: "€25 ≈ 27.16 USDC" + CoinGecko attribution | "Sellers price in their own currency: dollars, euros, dirhams or pounds. CoinGecko converts it live to USDC, and the escrow locks exactly that amount." |
| 0:35–0:55 | Account → **Your tokens · Solana mainnet** card, switch USD → EUR | "Your account comes with a Solana wallet. Dentro shows what's in it, valued by CoinGecko in your currency, and tells you in plain words which tokens can pay." |
| 0:55–1:25 | Buy → checkout: "You can pay with USDC, SOL", one token marked "Can't use · only $928 of liquidity" | "Here's the core of Pay with any token. Dentro reads your wallet, prices every token with CoinGecko, checks on-chain liquidity from GeckoTerminal, and only lets you pay with tokens that won't lose you money. If a token is too thin, it says why." |
| 1:25–1:50 | Tap SOL → quote: you swap ~0.014 SOL, you get 1.03 USDC, worth (CoinGecko), price impact | "Tap a token and you get a Jupiter quote, checked against the CoinGecko price before anything happens: how much you swap, what you get, and the price impact." |
| 1:50–2:15 | Approve in the wallet → "Swap confirmed" → open Solscan | "You approve it with your own wallet. Dentro simulates the swap on mainnet first and only sends the exact transaction it built. Here it is on Solscan: real tokens, swapped to USDC." |
| 2:15–2:35 | Step 2: lock in escrow (labelled Test · devnet) → QR unlocked | "The payment then waits in an on-chain escrow. The seller is paid only when the buyer confirms the QR worked. For the beta the escrow runs on devnet until it's audited, and the app says so clearly." |
| 2:35–2:50 | Order chat + "I got in" / "It didn't work" | "If something goes wrong, the buyer opens a dispute and the escrow freezes until Dentro decides." |
| 2:50–3:00 | Logo + URL + "Price data by CoinGecko" | "Dentro. Pay for event tickets with any Solana token. Try it at sides-preview.vercel.app." |

## Must show (judging criteria)

- CoinGecko is visible: local-currency rates, token values, liquidity checks, attribution line.
- Solana is visible: real mainnet swap link on Solscan, escrow on devnet labelled as test.
- Plain language for non-crypto users: "You can pay with…", "Can't use · why".
- Honest status: swap is real (mainnet, max $50 in beta), escrow is devnet.

## Don't

- Don't show email inboxes, codes or wallet balances of personal wallets beyond the demo account.
- Don't claim the escrow is on mainnet.
