# Two apps: test app (devnet) and main app (mainnet)

Decision 3 Dec 2026 (Redox): no devnet/mainnet switch inside one app. Same code, **two Vercel projects**, so test money and real money never mix.

| | Test app | Main app |
|---|---|---|
| URL | https://sides-preview.vercel.app | https://sides-main.vercel.app (also sides-app-theta.vercel.app) |
| Vercel project | `sides-preview` | `sides-app` |
| Deploys from | `main` (every merge, ~5 min) | `release` only, and only a commit already deployed **and E2E-tested** on the test app |
| Network | Solana devnet, test USDC, faucet | Solana mainnet, real USDC, no faucet |
| Database | Supabase project `sides` | Supabase project `sides-main` (same schema: `supabase/*.sql`, private bucket `qr`) |
| Escrow keys | devnet operator / arbiter / faucet | new mainnet operator / arbiter (never the devnet ones: the main app refuses them) |

Full list of what differs (custody, sample QR, swap, caps…): [test-vs-real.md](test-vs-real.md).

Everything that differs comes from the project's env vars (`api/_net.js`):

| Var | Test app | Main app |
|---|---|---|
| `SIDES_NETWORK` | unset (= devnet) | `mainnet` |
| `SIDES_PROGRAM_ID` | `3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH` (minimal escrow, 3-dic; same as the code default) | **unset until the mainnet program exists → "Coming soon"**, then the deployed id, which must also be in `APPROVED_MAINNET_PROGRAMS` (`api/_net.js`, added by a PR both sides approve) |
| `SIDES_RPC` | unset (devnet RPC) | unset (Helius mainnet from `HELIUS_API_KEY`) |
| `SIDES_USDC_MINT` | unset (= Sides test USDC `4fWt…`, fixed in the devnet build) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (on-chain config must match) |
| `SIDES_TREASURY` | devnet config treasury `BzuJ…` | USDC account of the admin wallet (on-chain config must match; also published to the wallet guard) |
| `SIDES_NETWORK_FEE_USDC` | 0.05 | 0.05 · fixed network charge per purchase, paid to the treasury in the same transaction (not escrowed; DB column `orders.fee_network_usdc`, schema_v14) |
| `SIDES_MAX_ORDER_USDC` / `SIDES_MAX_OPEN_USDC` | no cap / no cap | no cap / no cap (Redox 4-dic: free market) |
| `SIDES_OPERATOR_KEY`, `SIDES_ARBITER_KEY` | devnet keys | mainnet keys from `programa/scripts/deploy_mainnet.cjs` |
| `SIDES_FAUCET_KEY` | devnet mint authority | never |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `sides` | `sides-main` |
| `CRON_SECRET` | its own | its own |
| `SIDES_CUSTODY_DOMAIN` | unset (= sample `custody.dentro.test`) | unset until Dentro has a domain (then e.g. `custody.dentro.events`) |
| `SIDES_CUSTODY_ADDRESS_MODE` / `SIDES_CUSTODY_MAILBOX` | `plus` / `getdentro@proton.me` (Proton + hydroxide, [custodia/proton-buzon.md](custodia/proton-buzon.md)); Gmail alternative: [custodia/gmail-buzon.md](custodia/gmail-buzon.md) | unset (domain mode) |
| `SIDES_CUSTODY_TRUST_MAILBOX` | `1` (accept Proton's own DKIM/DMARC verdict: hydroxide rebuilds the body, so our DKIM can't pass) | unset (Redox decides) |
| `SIDES_CUSTODY_INBOUND_SECRET` | set (inbound email webhook) | unset → no automatic custody yet ([custodia-automatica.md](custodia-automatica.md)) |

The browser learns the network from `/api/config` (`window.SIDES_NET`, served by `api/health.js`: the Hobby plan allows 12 functions). The main app never talks to devnet: `/api/rpc?net=devnet` → 403, no faucet, the wallet bridge refuses `solana:devnet`, every escrow call → `escrow_coming_soon` while there is no program id.

## Release flow
1. Merge to `main` → test app. Test there (`tools/probar_modo_v13.py`, a devnet purchase, the flows you changed).
2. Mark the commit as tested on the server: `desplegar_sides_main.py --marcar-probado <sha>`.
3. Move `release` to that commit: `git push origin <sha>:refs/heads/release` (fast-forward only).
4. The deployer publishes it on the main app within 5 min (smoke: `/api/health` must say `network: mainnet`; rollback otherwise).

Test of the main app before its escrow exists: `python3 tools/probar_app_principal.py` (local, SIDES_NETWORK=mainnet).
Program deployment and the real-money test plan: `programa/scripts/deploy_mainnet.cjs`, `programa/scripts/plan_pruebas_mainnet.md`.
