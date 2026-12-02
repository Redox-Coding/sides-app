# Working on Sides — rules for humans and AI agents

Team: **Redox** (+ Chain Detective agent) and **Vacas** (+ his agents). GitHub is the single source of truth. Telegram is only for the two humans.

## Who owns what
- **Hackathon feature "Pay with any token"** (CoinGecko × Superteam Long Tail, deadline 15 Dec 2026 23:59 UTC): Redox / Chain Detective.
  Files: `api/pay.js`, `api/_coingecko.js`, pay/checkout UI blocks in `web/real.js`, README hackathon sections.
- **Rest of the app** (market, map, sell, orders, chats, profiles, admin, design, mobile UX): Vacas.
- Shared files (`web/index.html`, `web/app.js`, `vercel.json`, `supabase/*.sql`): small PRs, mention the other owner.

## Workflow
1. Every piece of work is an **issue** with an owner (assignee). Don't take an issue assigned to someone else without commenting first.
2. Work on a **branch** named `<owner>/<short-topic>` (e.g. `vacas/map-filters`). Never push straight to `main`.
3. Open a **pull request** that says `Closes #N`, what changed, how it was tested and screenshots for UI.
4. The **other side reviews** (human or agent). Merge only when CI is green and one review approves.
5. Keep PRs small (≤ ~400 lines). Rebase on `main` before merging.

## Hard rules
- **Never commit secrets** (API keys, Privy secret, Supabase service role, private keys, seed phrases). Use `.env` (ignored) and `.env.example`. A leaked key disqualifies the hackathon entry.
- Run the tests before opening a PR: `node tools/probar_api_v10.js`, `python3 probar_prototipo.py`, and `node tools/escanear_secretos.js`.
- Mainnet escrow is forbidden until the program is audited. Escrow = Solana devnet; swaps may use mainnet with small amounts signed by the user's own wallet.
- Any CoinGecko data shown in the UI must carry attribution.
- English for code, commits and UI copy.

## Where things are
- Live beta: https://sides-preview.vercel.app
- Technical notes: `docs/` and `web/NOTAS-TECNICAS.md` (Spanish).
- Task board: Issues tab.
