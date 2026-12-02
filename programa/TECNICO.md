# Sides escrow — detalle técnico

Estado a 2026-11-21. Programa Anchor en `programs/sides_escrow`. **Sin auditar.**

## Versiones (fijadas)

| Pieza | Versión | Dónde |
|---|---|---|
| Anchor (crate y CLI) | 0.32.3 | `programs/sides_escrow/Cargo.toml`, workflow |
| Agave / Solana CLI | 4.1.2 (la misma con la que Anchor 0.32.3 prueba su CI) | workflow |
| Rust host | 1.89.0 | workflow |
| Cliente TS | @coral-xyz/anchor 0.32.1, @solana/web3.js 1.x, @solana/spl-token 0.4 | `package.json` |

`Cargo.lock` se partió del de Anchor v0.32.3 (las platform-tools no leen crates edition 2024) y se fijó el resuelto en CI. Si se cambia de versión, regenerar en CI (el workflow sube el lock como artefacto `cargo-lock`).

Nada se compila en el servidor: todo en GitHub Actions (`.github/workflows/programa.yml`).

## Program ID

`5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2` (mismo en localnet y devnet).

- Keypair del programa: secret del repo `SIDES_PROGRAM_KEYPAIR` (copia privada 600 en `~/.config/chain-detective/sides/program-keypair.json`, fuera del repo).
- Deployer/upgrade authority de devnet: `84euotsMCZRhYJnWkBPSvvBAQVGJNr2SL3kpbfzNjEjZ`, secret `SIDES_DEVNET_DEPLOYER` (copia privada en la misma carpeta). Solo devnet: no usar para mainnet.

## Cuentas (PDAs)

| Cuenta | Seeds | Contenido |
|---|---|---|
| Config | `["config"]` | admin, operator, arbiter, mint, treasury, buyer_fee_bps, seller_fee_bps, release_delay_secs, paused, dispute_sla_secs, dispute_timeout_secs |
| Order | `["order", buyer, order_id u64 LE]` | partes, mint, treasury, rent_payer, price, fees, plazos, estado, disputed_at, dispute_sla_at, dispute_refund_at |
| Vault | `["vault", order]` | token account SPL (mint = USDC), authority = Order PDA |

Estados: `Funded` → `Delivered` → (`Disputed`). Los estados finales no existen: liquidar = cerrar Order y Vault (por eso la doble liquidación es imposible: la cuenta ya no existe).

## Instrucciones

| Instrucción | Firma | Condiciones | Efecto |
|---|---|---|---|
| `initialize_config(args)` | upgrade authority del programa | una sola vez; treasury del mint; fees ≤ 1000 bps; delay ≤ 30 d; 1 s ≤ dispute_timeout ≤ 90 d; 1 s ≤ dispute_sla ≤ timeout | crea Config |
| `update_config(args, new_admin, paused)` | admin | mismas validaciones | cambia Config; no afecta pedidos abiertos |
| `create_order(order_id, seller, price, delivery_deadline, event_end)` | buyer + operator (+ payer de rent) | no pausado; 0 < price ≤ 1e12; seller ≠ buyer; now < delivery_deadline ≤ event_end ≤ now+400 d; saldo suficiente | transfiere price + buyer_fee al vault; release_at = event_end + release_delay |
| `mark_delivered` | seller u operator | Funded y now ≤ delivery_deadline | → Delivered |
| `confirm_received` | buyer | Funded/Delivered/Disputed | seller: price − seller_fee; treasury: ambas fees; buyer: resto |
| `open_dispute` (cuentas: buyer, config, order) | buyer | Funded/Delivered y now < release_at | → Disputed (congelado); guarda disputed_at, dispute_sla_at = now + sla, dispute_refund_at = now + timeout; evento `DisputeOpened` + log `SIDES_DISPUTE_OPENED` |
| `resolve_dispute(seller_share_bps)` | arbiter | Disputed; bps ≤ 10000; **now < dispute_refund_at** (si no, `DisputeTimedOut`) | seller: share·price − share·seller_fee; treasury: share·(fees); buyer: resto |
| `refund_stale_dispute` | cualquiera | Disputed y now ≥ dispute_refund_at (si no, `DisputeTimeoutNotReached`) | todo al buyer (razón `DisputeTimedOut`) |
| `auto_release` | cualquiera | Delivered y now ≥ release_at | como confirm |
| `refund_undelivered` | cualquiera | Funded y now > delivery_deadline | todo al buyer |
| `cancel_by_seller` | seller | cualquier estado abierto | todo al buyer |

Todas las liquidaciones: `transfer_checked` desde el vault firmado por el PDA, el **resto del vault va al comprador** (así un "polvo" enviado por terceros no bloquea el cierre), cierre del vault y de Order con el rent a `order.rent_payer`. Eventos: `OrderCreated`, `OrderDelivered`, `DisputeOpened{buyer,seller,opened_at,sla_at,refund_at}`, `DisputeResolved{reason,by,opened_at,resolved_at,to_*}` (se emite en cualquier liquidación de un pedido en disputa: árbitro, red de seguridad, "ya funciona" del comprador o cancelación del vendedor), `OrderSettled{reason,to_seller,to_buyer,to_treasury}`, `ConfigUpdated` (para indexar el historial, ya que las cuentas se cierran). Además, líneas `msg!` `SIDES_DISPUTE_OPENED …` / `SIDES_DISPUTE_RESOLVED …` fáciles de buscar con `logsSubscribe`/webhook de Helius.

**Red de seguridad de disputas (2026-11-21, decisión Redox):** la fecha límite se fija al abrir la disputa con la config vigente; cambiar la config después no la mueve (probado). Pasada la fecha, el árbitro ya no puede repartir: solo cabe el reembolso íntegro, que puede lanzar cualquiera (cron del backend, el propio comprador o un tercero). El comprador sigue pudiendo cerrar su disputa con `confirm_received` ("ya funciona").

Aritmética: u128 + `checked_*`, `overflow-checks = true` en release. Fees con redondeo hacia abajo (favorece al usuario).

Cada pedido guarda mint, treasury, fees y plazos del momento de creación: cambiar la config no altera pedidos abiertos (probado).

## Sin comisión en reembolsos íntegros (decisión Redox 2026-11-21)

Toda vía que devuelve el pedido entero al comprador llama a `settle(a, 0, 0, …)`: `to_seller = 0`, `to_treasury = 0` y el comprador recibe todo el vault (precio + su 2,5 %). Vías: `cancel_by_seller`, `refund_undelivered`, `resolve_dispute(0)` (fees pro rata con share 0 → 0) y `refund_stale_dispute`. Tests: cada una comprueba `treasury +0` / `buyer ±0`; además el bloque «Sides pays…» comprueba `OrderSettled.to_treasury == 0` en cancelación, no entrega y disputa 100 % comprador, y la red de seguridad comprueba `to_buyer = 102,5`.

## Quién paga: Sides paga fees de red y rent (decisión Redox 2026-11-21)

No hizo falta cambiar el programa ni redesplegar:

- **Comisión de red:** en Solana la paga la primera firma de la transacción (fee payer), que no tiene por qué ser una cuenta de la instrucción. El backend construye cada transacción con `feePayer = wallet de Sides` (hoy la clave `operator`; puede ser otra hot wallet dedicada), la firma y se la pasa al usuario para que añada su firma (comprador en `create_order`/`confirm_received`/`open_dispute`; vendedor en `mark_delivered`/`cancel_by_seller`; árbitro en `resolve_dispute`). Las permissionless (`auto_release`, `refund_undelivered`, `refund_stale_dispute`) las lanza el cron de Sides como `caller` y fee payer (desde 2-dic: `api/_escrow_sweep.js`, llamado una vez al día por Vercel Cron en `GET /api/orders?action=sweep` con `CRON_SECRET`; también sincroniza Supabase con el evento `OrderSettled` si el pedido se cerró fuera de la app).
- **Rent:** `create_order` ya tenía una cuenta `payer` (Signer, mut) separada de buyer/seller; paga el rent de Order (~0,0027 SOL) y Vault (~0,0020 SOL) y queda guardada como `order.rent_payer`. Toda liquidación cierra ambas cuentas y devuelve el rent a `rent_payer` (constraint `address = order.rent_payer`, no redirigible). El backend pasa `payer = wallet de Sides`.
- **Cuenta USDC del vendedor:** si no existe, se antepone `createAssociatedTokenAccountIdempotent(payer = Sides, …)` en la transacción de liquidación (probado). Ese rent (0,00204 SOL) no vuelve: la cuenta es del vendedor.
- **Seguridad del patrocinio:** el backend solo firma como fee payer transacciones que él mismo ha construido (programa Sides + ATA idempotente + compute budget) y en las que la wallet de Sides no aparece como signer de ninguna otra instrucción (p. ej. un `SystemProgram.transfer`). Como el usuario firma después, no puede alterar el mensaje sin invalidar la firma de Sides. Saldo de la wallet: alerta si baja de ~0,5 SOL en mainnet (cada pedido abierto inmoviliza ~0,0047 SOL de rent hasta cerrarse).
- **No se fuerza en el programa** (`payer == operator`) a propósito: evita redesplegar y deja usar una wallet pagadora distinta del operador. Si se quisiera garantizar onchain, bastaría añadir `#[account(mut, address = config.operator)]` a `payer` (cambio de una línea, requiere upgrade).

Coste medido (tests y devnet): 5 000 lamports por firma; las transacciones de usuario llevan 2 firmas (Sides + usuario) → 10 000 lamports. Compra completa (create + delivered + confirm) ≈ 0,00003–0,00005 SOL; el rent vuelve entero.

## Notas para integrar (backend / app)

- El backend genera `order_id` (u64) y co-firma con la clave operator tras comprobar el anuncio; es también el fee payer y `payer` del rent (ver § Quién paga).
- La app del comprador firma con su wallet embebida (passkey). El comprador y el vendedor no necesitan SOL.
- La liberación automática y el reembolso son permissionless: un cron del backend (o cualquiera) los ejecuta. Si el vendedor no tiene cuenta USDC, añadir antes `createAssociatedTokenAccountIdempotent` en la misma transacción.
- Mints USDC: devnet `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, mainnet `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. Solo SPL Token clásico (USDC no es Token-2022).

## Tests (`tests/sides_escrow.ts`, 38 casos, todos en verde en CI)

- Config: init solo por upgrade authority, treasury de otro mint, fee > tope, doble init, update por no-admin.
- Camino feliz: 100 USDC → vault 102,5; vendedor +97,5; Sides +5; cuentas cerradas y rent devuelto. Entrega marcada por operador. Polvo en el vault.
- Disputas: a favor del comprador (reembolso íntegro, sin fees), a favor del vendedor, 50/50 (48,75 / 2,5 / 51,25), "ya funciona", firmantes inválidos, share > 100 %, congelación tras el plazo.
- Red de seguridad de disputas: validación de plazos (0, > 90 d, SLA > timeout); al abrir se guardan SLA y fecha límite y salen `DisputeOpened`/`DisputeResolved` + logs; antes del plazo `refund_stale_dispute` falla (tercero y comprador); después el árbitro ya no puede (`DisputeTimedOut`), no se puede redirigir el reembolso y un tercero devuelve el 100 % al comprador; no aplica a pedidos sin disputa; cambiar la config no mueve la fecha de una disputa abierta.
- Auto-liberación: antes de tiempo falla; después la ejecuta un tercero; disputa fuera de plazo falla; nunca libera sin entrega.
- Reembolsos: por no entrega (antes falla; entrega tardía falla), no reembolsa entregados, cancelación por vendedor.
- Sides paga fees y rent (2026-11-21): comprador y vendedor con 0 SOL durante todo el flujo; wallet de Sides como fee payer de todas las transacciones y `payer` del rent (`order.rent_payer` = Sides); compra completa creando además la cuenta USDC del vendedor; cancelación, no entrega y disputa 100 % comprador con `to_treasury = 0`; auto-liberación lanzada por el cron de Sides; al final Sides solo ha gastado `Σ fees + rent de la ATA del vendedor` (el rent de los 5 pedidos volvió).
- Ataques: doble liquidación (todas las vías), reutilizar order_id, firmantes equivocados, operador falso o sin firma, mint falso (creación y liquidación), redirigir pagos (cuenta del vendedor ajena, tesorería falsa, rent a otro, resto del comprador a otro, vault de otro pedido), validación de parámetros, pausa, cambio de config.

Los tests de tiempo usan `release_delay = 2 s`; producción: 86400 s (24 h).

Ejecutar: push que toque `programa/` o *Run workflow* en Actions. Resultado de referencia: run 44955476493 (verde, 38 passing, 2026-11-21 22:15 UTC). Nota: en los tests no pasar `{commitment:"confirmed"}` a `.rpc()` (dio un "Blockhash not found" intermitente en la simulación).

## Devnet

**Desplegado (2026-11-21, 16:17 UTC).** Program ID `5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2` · [programa](https://explorer.solana.com/address/5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2?cluster=devnet) · ProgramData `8TqvXM766vGgjH1W3SrNVrB2k1Q8m83PuX1eyTrHZQxb` · upgrade authority = deployer `84euotsMCZRhYJnWkBPSvvBAQVGJNr2SL3kpbfzNjEjZ` · binario 354 304 bytes (rent 1,80 SOL) · slot 524769498 · run 44923469096.

- Deploy: [tx 4S2YhYJ8…](https://explorer.solana.com/tx/4S2YhYJ8cGur3ooG3nwtoa1FRL2SJNbaJjtGyRh5aR1sCPLAF4T5cT5Qp1ahSsDaTs4vLQUM7g6iy7Vandzk3XMp?cluster=devnet)
- `initialize_config` (admin = deployer, operator, arbiter, treasury = ATA USDC devnet, fees 2,5 % + 2,5 %, liberación 24 h, SLA 72 h, red de seguridad 30 d): [tx](https://explorer.solana.com/tx/353A5z4HofvgbbiBjDoYFFyR696t9yMBvK8Grahg9bKffte5Qf4VecrrYz4C2RCwjkoh1vQ9cgHJbitCq4KhSgr9?cluster=devnet) · config [`FiXBNxyfzguhQGHedTWzZdr4j2DDktH4yCgdfFFUH7G5`](https://explorer.solana.com/address/FiXBNxyfzguhQGHedTWzZdr4j2DDktH4yCgdfFFUH7G5?cluster=devnet)
- Pedido A, compra completa (10 USDC de prueba): [create_order](https://explorer.solana.com/tx/2ApttLoFzvuaR8dePa7Fn1opY5QPFguHdAWKSRWeuH34sqftk6AGUkGe9kYn6Mzski5W3Vj4wsPxgakU3UFnAXqu?cluster=devnet) → [mark_delivered](https://explorer.solana.com/tx/4eLzRs6g6bmqaX8u2doWywAAVicowwtMUibwH3g91G3YQ8aFFRjUNVF6PA1xuRDu7AgTKtQWa7wD5nNcDtHwNEyZ?cluster=devnet) → [confirm_received](https://explorer.solana.com/tx/eRS4QZz3VkNLdENkUKp6a5nA1PTYDmWoEcJZBzX9tqDWSTQGAMx8TpLcEA5Wgc4JKUsr6W6gcECUzU9utar9AJt?cluster=devnet). Resultado: comprador −10,25 · vendedor +9,75 · Sides +0,50 · pedido y vault cerrados.
- Pedido B, disputa resuelta 50/50 (20 USDC de prueba): [create_order](https://explorer.solana.com/tx/5DXKFdpi6rr3t7Zy5oxPsMSmcoSAzGUyncZzcnTK8yUkMvXgbcTsKXxHZriPkR7D5a2DiULJeYz9Dz6ykXy1ADbw?cluster=devnet) → [mark_delivered](https://explorer.solana.com/tx/4H7vFQtmvHREpBkUyKtXTAG5ew5iPszDfqt2PLfed19VQbCg7useYYssLy7vnJqv6TmWFwu6QQH9MJsPqfW95mPb?cluster=devnet) → [open_dispute](https://explorer.solana.com/tx/5iSyTxBDud3dvxqf6hpKxFMWAV6MGhcUb95DAdfXzw9EppxRMWiRAhx8UQ5RVSXr6AfSHp5ht7WQhiYBYRCJ935i?cluster=devnet) → [resolve_dispute 50/50](https://explorer.solana.com/tx/3T4UbJNNZNkm3HzMyV2PHBXEe3qnKH9F1oJ6YYGyhQXZrb6kfNH4Y4WWTX1VGsyE9fDQwcUZyEAXEwHYv8Lc2pz5?cluster=devnet). Resultado: comprador −10,25 (recupera 10,25 de 20,50) · vendedor +9,75 · Sides +0,50 · cerrado.
- Config devuelta a USDC devnet: [update_config](https://explorer.solana.com/tx/46js3BAbrrRPGJE1aSM2oZe8bDYiJ6kdBhha6a7RXmJXyQbK3TyVfVRUwXKLhwSdHBkAiynGn1ua6ZL7Fve9Kp8Y?cluster=devnet). Config final: mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, treasury `9gu7xowh2ohCnRgJm1jPbNEPfdSS5Wo6D1Qfa5T6uoxb`, operator `CLfufvH4Tj2CWL7Wbzv8x2Q9Ke2Dv7ZjmenPaZfVRDq9`, arbiter `4xYQi2ntu1d9GyoVG5j6YrnBgziGmJP2ME626CuFjxbF`.
- Las 13 firmas (deploy + demo) comprobadas con `getTransaction` en devnet: todas confirmadas y sin error. Detalle completo: `programa/devnet_demo_result_v1_2026-11-21.json`.
- Roles de la demo (claves solo en `~/.config/chain-detective/sides/`, 600): comprador `6JGDPZyYU1v7ddnc477niPRztkYwTRWoyRyD7vk6egx5`, vendedor `D687JP52JatFGb8ZsbEc5QeuXRWCnsnWvzsanQeyZZn5`, mint de prueba `EExBwijzKWernyAEZuNyjX35yuXbpyAjwM5wzoWNBe5C`.


**Demo v2 · Sides paga fees y rent (2026-11-21 22:16 UTC, sin redeploy: el programa no cambió).** Fee payer de todas las transacciones de comprador, vendedor y árbitro = wallet operator de Sides `CLfufvH4Tj2CWL7Wbzv8x2Q9Ke2Dv7ZjmenPaZfVRDq9`, que también es `payer` del rent. El script comprueba en cada firma que la cuenta 0 (fee payer) es Sides.
- Pedido A, compra completa 10 USDC: [create_order](https://explorer.solana.com/tx/2vpP5YZ8VfMT3tWtiwmJbwmiAfhhaAMi7EpR8T7kspapCKt8uSNmMCWS8fJ3K9eqscq8LM2neRBK5nC7uYrekQnz?cluster=devnet) → [mark_delivered](https://explorer.solana.com/tx/3TQcVjKHF3FR8zxDhrmc3cQmnJPSTTtrVfoA2PbpxGbmwaRqxrX1N8nYvPWG3xkKa9HEFTpi5n4gUW3J1HuqRtou?cluster=devnet) → [confirm_received](https://explorer.solana.com/tx/3ME3eecsDNGvxFNyDZudxnP3h1bTLGVkFWwsEws9Mfe8NdVuyGTLKwm7vbwNengrn9r5zFVhoDHj3FbD9CfRSXbt?cluster=devnet). Comprador −10,25 · vendedor +9,75 · Sides +0,50.
- Pedido B, disputa resuelta 100 % comprador: [create_order](https://explorer.solana.com/tx/5fPBWhogDhw6rswJqGUb6uYQdwWWWv57Z6EUgfEbiw2h9n7d1Mjo6sszzrWqHPfvaaBodyy5VbRdro7j8popJ3Ye?cluster=devnet) → [mark_delivered](https://explorer.solana.com/tx/3bG2mT9DBJXiPYMaztqTJRNdFYpqC4grzfSbUgaqWqUW1F88EGCn65R7KbWY4URUiXGevrQguRzgSYq4xdC4uFV2?cluster=devnet) → [open_dispute](https://explorer.solana.com/tx/3zpZ74CC34ghkNaXahNzecoXUA1tPekYnKU3CRoHWc4re1xf2gQptM6sXMvwVL5jU6fRXSJMK8RvsYqN9YMdd3f3?cluster=devnet) → [resolve_dispute(0)](https://explorer.solana.com/tx/4FaRJnBXhFWdfTVSxhfDaDdgmcYH4fr3LS865Jp5VBWuQZFQy9ry8nNzHcpERD612hyeHxjUqjgCeHq2AfdLmyW5?cluster=devnet). Comprador ±0 · vendedor 0 · **Sides 0**.
- Pedido C, cancelación del vendedor: [create_order](https://explorer.solana.com/tx/4kze1wmiCx4bFs9tXnwju4bF1wVxHM4e4TLsULDj5UYpZiBG76Ph9askhDXmYRUacSS4iWbU6PKY2oqoeBzb2uHr?cluster=devnet) → [cancel_by_seller](https://explorer.solana.com/tx/h5mfonLGhGWGSuAtH2YAo9L8WXrRHS5qJKWSydt6YCqWNLdGWzZst4ntggS3tThvFyEPAFjMSGCqdUmtmFsJpwo?cluster=devnet). Comprador ±0 · **Sides 0**.
- Config devuelta a USDC devnet: [update_config](https://explorer.solana.com/tx/3RPQ7Eu17NadvMCNbzP8paiUUx1rJbnwH1zx8pMEJYVBEAxhAsjuM6qxzAxgPZWPzxkywCWccAaaeiUMT4jiyYiH?cluster=devnet).
- SOL: comprador 50000000 → 50000000 lamports (**0 gastados**), vendedor 50000000 → 50000000 (**0 gastados**), Sides gastó 90000 lamports = exactamente sus 90000 de fees (9 transacciones × 10 000): el rent de los 3 pedidos volvió entero. Resultado: `programa/devnet_demo_result.json` (la v1 queda en `devnet_demo_result_v1_2026-11-21.json`).

Saldo del deployer tras todo: ≈ 3,99 SOL (de 6: 1,80 en ProgramData, recuperable cerrando el programa; 0,20 repartidos a los 4 roles para fees; el resto, rent de config/ATAs y fees).

Workflow manual: Actions → *programa* → Run workflow → `deploy_devnet = true`. Usa los secrets (`SIDES_PROGRAM_KEYPAIR`, `SIDES_DEVNET_DEPLOYER`, `SIDES_DEVNET_RPC`); no imprime claves ni la URL del RPC (enmascarada). Necesita ~1,8 SOL para el programa más otro tanto temporal para el buffer (≈ 3,7 SOL libres en el deployer; un upgrade también necesita el buffer temporal).

Incidencia del primer intento (run 44921384317): con el RPC público de devnet la subida del buffer se quedó parada tras 13 transacciones (18 min sin actividad). Se canceló, se cerró el buffer huérfano `9WJ9NB948YPdZuwtyubrcYqSEEbwbU5S9DmkPR9EeQFL` (recuperados 1,80 SOL, [tx](https://explorer.solana.com/tx/53qWEeDu85QxpKoUDS2TgHKeUv2Dr5xzdXPtZForrubNFaHL4kPxfP5HXR5RS2xeoC9AosXLLUMbf4c2VkohmyFN?cluster=devnet)) y el workflow pasó a usar un RPC dedicado de Helius devnet (secret `SIDES_DEVNET_RPC`), con timeout de 20 min en el paso y un paso que cierra buffers huérfanos si el deploy falla o se cancela. Con eso, el deploy tardó 37 s.

Demo de extremo a extremo: `programa/scripts/devnet_demo.cjs` (inicializa la config con USDC devnet, compra completa y disputa resuelta; guarda firmas y enlaces en `devnet_demo_result.json`). Claves solo desde `~/.config/chain-detective/sides/` (600), nunca impresas. Como el USDC de devnet solo se obtiene en el faucet de Circle, la compra de prueba cambia temporalmente la config a un mint de prueba propio y la devuelve a USDC devnet al acabar (los pedidos guardan su mint, así que no hay mezcla). Para repetirla: descargar el IDL (`gh run download <run> -n sides-escrow-build`) y, en una carpeta con @coral-xyz/anchor 0.32.1 + @solana/web3.js 1 + @solana/spl-token 0.4 (en el servidor: `~/.cache/sides-demo`): `IDL=…/idl/sides_escrow.json KEYDIR=~/.config/chain-detective/sides RPC=<rpc devnet> node devnet_demo.cjs`. Si la config ya existe, se salta `initialize_config`.

Historial del bloqueo (resuelto): el airdrop RPC público (410) y el de Helius (500) no daban SOL y los faucets PoW de devnet estaban vacíos (workflow `devnet-pow.yml`, runs 44918832204 y 44919128901, 0 SOL minados). Redox envió 5 SOL de devnet al deployer el 2026-11-21 y se desplegó.

Mainnet: mismo coste en SOL real (~1,8 SOL de rent, recuperable si se cierra el programa, más el buffer temporal) → decisión y gasto de Redox, y solo tras auditoría.

## Antes de mainnet (checklist)

1. Auditoría externa (p. ej. OtterSec, Neodyme, Sec3, Zellic…) y corregir hallazgos.
2. Admin, arbiter y upgrade authority en multisig (Squads); operator en KMS/HSM del backend.
3. ~~Decidir plazo máximo de disputa y política de fees en reembolso~~ → decididos (30 días; sin comisión en reembolsos íntegros; Sides paga fees y rent).
4. Build verificable (`solana-verify`) y publicar el IDL.
5. Fuzzing / pruebas de propiedades (invariante: to_seller + to_treasury + to_buyer = saldo del vault).

**v10 (2026-11-22): config apuntando a la mint de pruebas de la app.** `update_config` ([tx](https://explorer.solana.com/tx/2kjDUi1MXApLvH8J1JZBC5Cq9d1sSZZMK3eyDvSdxKk3MaCnkTmtkRVkCyNzp2eD6u7AArnnkLUoQw24xoqHefNe?cluster=devnet)) cambia mint a «Sides test USDC» `4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn` (autoridad: clave faucet dedicada, `devnet-faucet.json`) y tesorería a `BzuJxxQiaJ9oN1TCPXiKnRovHMP1GnAmP2mo5e6nyEmj`; fees, plazos, operador y árbitro sin cambios. La app (beta) la usa para que los testers tengan saldo con un botón. Script: `tools/devnet_v10_setup.cjs`. Para volver al USDC de devnet de Circle: `update_config` con `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` y su tesorería. Pedidos de prueba de la app: `referencia/60_api_resultado.json` (create+deliver, dispute, resolve 50/50, confirm).
