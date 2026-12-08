# Sides · programa de escrow (Solana) — versión mínima (3-dic-2026)

> Auditoría interna (agente), no externa. Topes en la app principal: 50 $ por compra y 500 $ de escrow abierto.
> Detalle de qué se quitó, tamaños y pruebas: [docs/escrow-minimo.md](../docs/escrow-minimo.md).

## Qué hace, en sencillo

Es la caja fuerte de cada compra. El dinero no lo guarda Sides ni el vendedor: lo guarda este programa con reglas fijas.

1. **Compra (`create_order`).** El comprador paga *precio + comisión de comprador* en USDC a una caja propia del pedido (vault).
   Sides (operator) firma a la vez para certificar vendedor, precio y fin del evento, y paga la renta, que recupera al cerrar.
   La entrada se entrega en el momento del pago: no hay paso de «entregado».
2. **Nadie se queja → `auto_release`.** Pasado *fin del evento + 24 h*, **cualquiera** puede ejecutar el pago: el vendedor recibe
   *precio − su comisión* y la tesorería las dos comisiones.
3. **El comprador se queja → `open_dispute`** (solo antes de esa hora). El dinero queda congelado.
   - **`resolve_dispute`**: el árbitro de Sides reparte (0 % = todo al comprador sin comisiones; 100 % = como una liberación).
     El propio comprador también puede firmarla, **solo al 100 %**: es retirar su queja («Solved, it works now»).
   - **`refund_stale_dispute`**: si nadie decidió en 30 días, **cualquiera** devuelve todo al comprador (sin comisiones);
     desde ese momento el árbitro ya no puede decidir.
4. **`configure`**: operador, árbitro, tesorería, comisiones (máx. 10 % por lado), plazo de liberación (máx. 30 días),
   red de seguridad de disputas (1 s–90 días) y pausa de pedidos nuevos. Solo la firma la **upgrade authority** del programa.

El dinero de un pedido solo puede salir hacia el comprador, el vendedor o la tesorería guardados en ese pedido. Cada pedido guarda
sus comisiones, su tesorería, su pagador de renta y su hora de liberación: cambiar la config no toca pedidos abiertos
(sí el árbitro, que es quien decide las disputas abiertas, y el plazo de las disputas que se abran después).

## Colateral opcional del vendedor (5-dic-2026, SOLO devnet)

Tres instrucciones nuevas (`post_bond`, `withdraw_bond`, `lock_bond`) y la liquidación del colateral dentro de las tres salidas del
pedido (`Settle` recibe siempre las cuentas `("bond", pedido)` y su bóveda; vacías si no hay colateral). El colateral solo va al
comprador si el **árbitro** decide a su favor; en cualquier otra salida vuelve al vendedor. Desplegado en devnet (3cUV…) el 5-dic;
mainnet NO. Pruebas: `scripts/pruebas_devnet_colateral.cjs` (74/74) + regresión `scripts/pruebas_devnet_escrow.cjs` (98/98).
Detalle, riesgos y plan de mainnet: `docs/colateral.md`. Actualizar devnet: `scripts/upgrade_devnet.cjs`.
Revisión de seguridad del 6-dic (`docs/revision-contrato-colateral.md`): los pagos al comprador y al vendedor (precio, reembolso y
colateral) van SOLO a su ATA USDC (antes valía cualquier cuenta USDC suya y un tercero podía desviarlos a una que su wallet no muestra).

## Ofertas con el dinero bloqueado (8-dic-2026, SOLO build devnet)

create_offer / accept_offer / cancel_offer en src/offers.rs, compiladas solo sin la feature mainnet (el binario de mainnet sigue
byte a byte igual: sha256 339619639b00…9a17). Una oferta es un pedido con refund_at = −caducidad: todas las salidas antiguas cerradas;
el operator la acepta (pasa a pedido normal) o cualquiera de comprador/operator/árbitro la cancela (todo al comprador); tras caducar,
cualquiera. Pruebas devnet: scripts/pruebas_devnet_ofertas.cjs (34/34). Detalle y puntos para la revisión externa: docs/ofertas.md.

## Papeles

| Papel | Puede | No puede |
|---|---|---|
| Admin = upgrade authority (mainnet: wallet de Redox) | `configure`; actualizar o cerrar el programa | — (es el poder máximo: por eso es una wallet fría) |
| Operator (backend) | Co-firmar compras y pagar su renta | Mover dinero de nadie |
| Árbitro | Repartir un pedido **en disputa** antes de su red de seguridad | Tocar pedidos sin disputa |
| Comprador | Pagar, quejarse, retirar su queja (100 % al vendedor) | Cobrar nada del vendedor sin el árbitro |
| Cualquiera | `auto_release` al vencer, `refund_stale_dispute` al vencer | Elegir destino: siempre las cuentas del pedido |

## Moneda

Solo USDC, **fijado en el binario** (no se configura): el build normal acepta el USDC de prueba de Sides en devnet
(`4fWtuA3C…`), el build `--features mainnet` solo el USDC de Circle (`EPjFWdd5…`). Solo el Token Program clásico.

## Dos builds (sin confusiones)

| Build | Comando | declare_id | Mint |
|---|---|---|---|
| devnet (app de pruebas) | `cargo build-sbf` | `3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH` | USDC de prueba `4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn` |
| mainnet | `cargo build-sbf --features mainnet` | `D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5` | USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |

El CI (`.github/workflows/programa.yml`) compila los dos en cada cambio y publica `sides_escrow_devnet.so`,
`sides_escrow_mainnet.so`, sus sha256 y los tamaños (artefacto `sides-escrow-build`). `programa/scripts/deploy_mainnet.cjs`
exige `--so` y `--sha256` y se niega si el binario no contiene el program id y el mint de la red elegida, así que un build
de devnet no se puede desplegar en mainnet por error (ni al revés). Los keypairs de los dos program ids están solo en el
servidor (`~/.config/chain-detective/sides/devnet-minimo-program.json` y `mainnet-program.json`, permisos 600).

## Despliegue

`programa/scripts/deploy_mainnet.cjs` (sin CLI de Solana): buffer → deploy → tesorería → `configure` → operator →
traspaso de la upgrade authority a ADMIN_WALLET → 10 comprobaciones. Plan de pruebas con dinero real:
`programa/scripts/plan_pruebas_mainnet.md`.
