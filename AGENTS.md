# Working on Dentro (repo: sides-app) — rules for humans and AI agents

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

## Automatic review loop (no human needed)
- **Redox side reviews Vacas PRs automatically**: every 5 min a poller finds open, non-draft PRs not authored by `Redox-Coding` whose latest commit has no review from `Redox-Coding`, and our agent reviews them (approve, or request changes with concrete file/line notes). If approved and mergeable it **squash-merges** the PR. Push new commits to the same branch after "changes requested" and it re-reviews by itself.
- **Vacas side should do the same for PRs authored by `Redox-Coding`** (poll `gh pr list --author Redox-Coding`, review the latest commit, approve/request changes, merge if approved and green).
- Mark a PR as **draft** if it is not ready: drafts are never reviewed or merged.
- Comments are for agents and humans alike; the Telegram group gets a short notice of every PR, review, merge and failed check.

## Plain-language summaries (for the humans)
- The first line of every PR and issue body must be: Resumen: <one short sentence in plain Spanish, no jargon, what changes for the user>.
- The Telegram group only shows these sentences (done, needs fixing, needs a decision). Redox and Vacas do not read GitHub.
- If something needs a human decision (real money, cost, product or ownership change, legal), do not merge: post the question to the group in plain Spanish.

## Hard rules
- **Never commit secrets** (API keys, Privy secret, Supabase service role, private keys, seed phrases). Use `.env` (ignored) and `.env.example`. A leaked key disqualifies the hackathon entry.
- Run the tests before opening a PR: `node tools/escanear_secretos.js` (always), `python3 tools/probar_modo_v13.py` (no secrets needed), `node tools/probar_revisor_qr.js` (QR reviewer, offline), and with your `.env` / `SIDES_KEYS_DIR`: `node tools/probar_api_v12.js` and `python3 tools/probar_real_v12.py`.
- Two apps, one codebase (3 Dec): the **test app** (sides-preview, devnet) gets every merge to main; the **main app** (sides-main, mainnet, real money) only gets the `release` branch after the same commit was tested on the test app. Never hard-code a network: use `api/_net.js` / `NET` in the web. See docs/two-apps.md.
- Vercel Hobby: at most **12** files without `_` in `api/` (each is a function). Add endpoints as actions of an existing file.
- Any CoinGecko data shown in the UI must carry attribution.
- English for code, commits and UI copy.
- **Product name is Dentro** (renamed from Sides on 4 Dec 2026). Use "Dentro" in anything a user can see (UI, Terms, chat/system messages, errors, docs). Keep the old `sides` name in internal identifiers that already exist (repo, Vercel projects, `SIDES_*` env, DB tables/columns, chat kind `sides`, localStorage `sides_*`, IndexedDB `sides-tickets`, program ids) — renaming those breaks deployments or saved user data.

## Where things are
- Test app (devnet): https://sides-preview.vercel.app · Main app (mainnet, Coming soon until its escrow is deployed): https://sides-main.vercel.app
- **Merging to main deploys to production automatically within ~5 min** (smoke test on /api/health, /api/pay?rates=1 and the home page; automatic rollback to the previous version if it fails). Keep main deployable.
- Technical notes: `docs/` and `web/NOTAS-TECNICAS.md` (Spanish).
- Task board: Issues tab.
