# Plan de pruebas en mainnet (dinero real pequeño) · NO ejecutado

Script: `programa/scripts/plan_pruebas_mainnet.py` (Python 3 + Playwright, con las sesiones de Privy guardadas).
Se niega a arrancar sin `--si-mainnet`. Tope duro: **20 $ en total**; con 4 casos de 1 $ son ≈ 4,1 $ + el swap del caso 4.

## Cuentas
| Papel | Dirección | Necesita |
|---|---|---|
| Comprador | `GDSstz484aT2tnav7iawqorpoaPXkSpb7w5vuLzWKHKP` | USDC para los casos 1–3 (3 × 1,025 $) y ≈0,012 SOL para el swap del caso 4. Nada de SOL para fees: las paga Sides |
| Vendedor (Test) | `7FKiQp6trCdmCfsSWNequMjpTBaGVg5TWUWPKaRL6LJh` | Un anuncio QR de 1–2 $ por caso (o uno que se clona con `--clonar-de`) |
| Operator (Sides) | el de `deploy_mainnet.cjs` | ≈0,1 SOL (fees + renta de cada pedido, que vuelve) |
| Árbitro | el de `deploy_mainnet.cjs` | Lo usa `/api/admin` (`action: resolve`) |

## Antes de empezar (lo comprueba el script)
1. `--si-mainnet`, `--precio` entre 1 y 2 $, `--max-total` ≤ 20 $ y presupuesto calculado ≤ máximo.
2. Config onchain del programa (escrow mínimo): tesorería = cuenta de USDC mainnet, sin pausa; comisiones leídas de la config. El mint va fijado en el binario (lo comprueba `deploy_mainnet.cjs`).
3. `/api/health` de la app declara **mainnet** (si no, no prueba con dinero real).
4. Saldos de partida del comprador (o `--fondear`: envía lo que falte desde `mainnet-pruebas.json`).
5. Antes de firmar cada compra decodifica la transacción del servidor: programa, `create_order`, vendedor = Test, precio exacto, comprador = GDSs y fee payer ≠ comprador. Si algo no cuadra, cancela el pedido y para.

## Casos y saldos esperados (en micro-USDC, P = precio, BF = SF = P × 2,5 %)
| # | Caso | Tras comprar | Tras liquidar |
|---|---|---|---|
| 1 | compra → «Report a problem» → el comprador la retira («Solved, it works now»: `resolve_dispute` 100 % firmado por él) | comprador −(P+BF); tras la queja nada se mueve | vendedor +(P−SF), tesorería +(BF+SF) |
| 2 | compra → «Report a problem» → árbitro 50 % | comprador −(P+BF); tras la queja nada se mueve | vendedor +(P/2 − SF/2), tesorería +(SF/2 + BF/2), comprador recibe el resto |
| 3 | compra → queja → árbitro 0 % | comprador −(P+BF) | comprador +(P+BF), vendedor 0, tesorería 0 (sin comisión) |
| 4 | swap SOL→USDC (Jupiter, desde la wallet del comprador) → compra → queja → retirada | comprador +USDC del swap, luego −(P+BF) | como el caso 1 |

En todos: el SOL de comprador y vendedor no cambia (salvo el swap del caso 4, que paga el comprador) y el operator gasta como mucho 0,003 SOL por caso.
Para la disputa: con `--estado-admin <sesión admin>` la resuelve el script por `/api/admin`; si no, imprime el pedido y espera (30 min) a que Redox la resuelva en el panel con el porcentaje indicado.

## Lanzar (cuando el programa esté en mainnet y la app en modo mainnet)
```bash
python3 programa/scripts/plan_pruebas_mainnet.py --si-mainnet --url https://<app principal> \
  --program-id <SIDES_PROGRAM_ID> --rpc "$HELIUS_MAINNET_RPC" \
  --anuncios <uuid1>,<uuid2>,<uuid3>,<uuid4> --precio 1 --max-total 20 \
  --estado-comprador ~/.local/share/sides-privado/flujo/estado_comprador.json [--estado-admin <sesión admin>] [--fondear]
```
Resultado: `plan_pruebas_mainnet_resultado.json` (firmas, deltas por paso, presupuesto, gasto neto del comprador).
Si algo falla: `configure` con `paused=true` firmado por ADMIN_WALLET (= upgrade authority); los pedidos abiertos se pueden seguir liquidando.
Nota: la liberación automática (24 h tras el evento) no se prueba aquí porque exige esperar al evento; está probada en devnet (`docs/escrow-minimo.md`).
