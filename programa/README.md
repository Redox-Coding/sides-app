# Sides · programa de escrow (Solana)

> ⚠️ **SIN AUDITAR.** Este programa NO debe usarse en mainnet ni con dinero real hasta que pase una **auditoría externa de seguridad**. Hoy solo vale para devnet y pruebas.

## Qué hace, en sencillo

Es la "caja fuerte" de cada compra. El dinero no lo guarda Sides ni el vendedor: lo guarda un programa en Solana con reglas fijas.

1. **Compra.** El comprador paga *precio + 2,5 %* en USDC. El dinero entra en una caja propia de ese pedido (un "vault": cuenta que solo el programa puede mover).
2. **Entrega.** El vendedor (o Sides, si la entrada está en su custodia) marca el pedido como entregado. Tiene un plazo; si no entrega a tiempo, cualquiera puede pedir el **reembolso completo** al comprador (sin comisiones).
3. **¿Funcionó?**
   - **Sí** → el vendedor recibe *precio − 2,5 %* y Sides cobra las dos comisiones (5 % en total).
   - **No** → el comprador abre una **disputa**: el dinero queda **congelado**. Si se arregla, el comprador puede confirmar igualmente ("ya funciona").
4. **Arbitraje.** En una disputa, solo la cuenta "árbitro" de Sides decide: todo al comprador, todo al vendedor o un reparto (por ejemplo 50/50). Las comisiones se cobran solo sobre la parte que va al vendedor: si se devuelve todo al comprador, Sides no cobra nada.
   - **Nadie queda colgado (2026-11-21):** al abrir la disputa el programa apunta dos fechas en el pedido: el **objetivo de respuesta** (72 h, compromiso de Sides) y la **fecha límite** (30 días). Si a los 30 días Sides no ha resuelto, **cualquiera** puede ejecutar el reembolso íntegro al comprador (sin comisiones) y el árbitro ya no puede decidir. Los dos plazos se configuran en la config (fecha límite: 1 s–90 días; por defecto 30 días) y cada disputa guarda los del momento en que se abrió.
   - Al abrir y al resolver una disputa el programa emite los eventos `DisputeOpened` / `DisputeResolved` y una línea de log `SIDES_DISPUTE_OPENED` / `SIDES_DISPUTE_RESOLVED` para que el panel de arbitraje las detecte.
5. **Si el comprador no contesta.** Pasadas **24 h desde el fin del evento**, cualquiera puede ejecutar la **liberación automática** y el vendedor cobra. Solo funciona si el pedido se marcó como entregado y no hay disputa abierta.
6. **El vendedor se echa atrás.** Puede cancelar en cualquier momento y el comprador recupera todo.

Cuando un pedido termina (de cualquier forma), su caja se cierra y el depósito de alquiler de Solana ("rent", unos céntimos en SOL) vuelve a quien lo pagó.

## Papeles (cuentas con permisos)

| Papel | Qué puede hacer | Qué NO puede hacer |
|---|---|---|
| **Admin** | Cambiar comisiones (máx. 10 % por lado), plazo de liberación (máx. 30 días), operador, árbitro, tesorería, pausar pedidos nuevos | Tocar el dinero de pedidos ya abiertos; los pedidos guardan sus condiciones |
| **Operador** (backend de Sides) | Firmar junto al comprador al crear el pedido (certifica precio, vendedor y fechas del anuncio); marcar entregas de entradas en custodia | Mover dinero |
| **Árbitro** | Repartir el dinero de un pedido **en disputa** | Tocar pedidos sin disputa |
| **Comprador** | Pagar, confirmar "funcionó", abrir disputa | Llevarse el dinero si ya se entregó y no abre disputa |
| **Vendedor** | Marcar entregado, cancelar (reembolso) | Cobrar sin confirmación o sin que pase el plazo |
| **Cualquiera** | Ejecutar la liberación automática, el reembolso por no entrega o el reembolso de una disputa sin resolver en 30 días (así no dependemos de un servidor) | Elegir a dónde va el dinero: siempre va a las cuentas del pedido |

La inicialización solo la puede hacer quien despliega el programa (su "upgrade authority"), para que nadie se adelante y se haga admin.

## Moneda

Solo USDC. La dirección del token (mint) se configura: USDC de devnet para pruebas, USDC oficial de mainnet en producción. Cualquier otro token se rechaza.

## Estado

| Hito | Estado |
|---|---|
| M1 programa | Hecho — `programs/sides_escrow/src/lib.rs` |
| M2 tests | Hecho — 38 pruebas en verde (`tests/sides_escrow.ts`), incluidas red de seguridad de disputas y «Sides paga fees y rent» (CI run 44955476493) |
| Disputas sin cuelgue | Hecho (2026-11-21) — plazo de arbitraje, reembolso permissionless a los 30 días, eventos. CI verde: run 44899769967 |
| M3 CI | Hecho — `.github/workflows/programa.yml` compila y prueba en cada push que toque `programa/` |
| M4 devnet | **Desplegado 2026-11-21** ([programa](https://explorer.solana.com/address/5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2?cluster=devnet)). Config inicializada con USDC devnet; demo onchain OK: compra completa + disputa resuelta 50/50 (13 firmas verificadas). Demo v2 (22:16 UTC): Sides paga todas las fees y el rent; comprador y vendedor 0 SOL gastados; disputa 100 % comprador y cancelación sin comisión. Enlaces en `TECNICO.md` § Devnet |

Program ID (devnet / local): `5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2`

## Riesgos conocidos (leer antes de usarlo de verdad)

1. **Sin auditoría.** Puede tener fallos que hagan perder fondos. Obligatoria una auditoría externa antes de mainnet.
2. **Poder del árbitro.** En una disputa, la clave del árbitro decide a dónde va el dinero. Si la roban, puede desviar el dinero **de los pedidos en disputa** (no de los demás). Recomendación: que el árbitro sea un multisig (varias firmas, p. ej. Squads).
3. **Poder del admin.** No toca pedidos abiertos, pero sí puede cambiar el árbitro, y el nuevo árbitro decidiría las disputas abiertas. Además, quien tenga la "upgrade authority" puede **reemplazar el programa entero**. Para producción: admin y upgrade authority en multisig y, más adelante, programa inmutable o con retardo.
4. **Disputa sin resolver.** Resuelto (Redox 2026-11-21): a los 30 días cualquiera puede devolver el dinero al comprador. Riesgo residual: un vendedor honesto pierde la venta si Sides no arbitra a tiempo; por eso el compromiso operativo es 72 h y el panel marca en rojo lo que pasa de ese plazo.
5. **El comprador puede mentir ("no funcionó").** El programa solo congela; la verdad la decide el árbitro con pruebas (chat, check-in de Luma…).
6. **El operador puede negarse a firmar pedidos** (censura), pero no puede robar. Si su clave se filtra, alguien podría crear pedidos con datos falsos *solo con el dinero de un comprador que también firme*.
7. **USDC puede congelarse.** Circle puede congelar cuentas USDC; si congela la del vendedor, el pago falla hasta resolverlo.
8. **Hora de la red.** Los plazos usan el reloj de Solana, que puede desviarse unos segundos/minutos. Irrelevante con plazos de 24 h.
9. **Regulación.** Aunque Sides no custodie, cobrar comisiones y arbitrar puede tener implicaciones legales (MiCA). Decisión de Redox.

## Decisiones de Redox

- **Plazo máximo de disputa (2026-11-21):** 30 días y reembolso íntegro al comprador. Implementado.
- **Sin comisión al devolver todo al comprador (2026-11-21 22:09 UTC):** si el dinero vuelve entero al comprador, Sides no cobra nada y el comprador recupera también el 2,5 % que pagó. Se cumple en las cuatro vías: cancelación del vendedor, no entrega a tiempo, disputa resuelta 100 % a favor del comprador y red de seguridad de 30 días. En un reparto (p. ej. 50/50) la comisión se cobra solo sobre la parte del vendedor. Lo comprueban los tests (comisión 0 en el saldo de Sides y en el evento `OrderSettled`) y la demo en devnet.
- **Las comisiones de red y el rent los paga Sides (2026-11-21 22:09 UTC):** comprador y vendedor no necesitan SOL. Cada transacción la prepara el backend con la wallet de Sides como pagadora de la comisión de red, y el usuario solo añade su firma. Esa misma wallet adelanta el depósito de alquiler ("rent") del pedido y de su caja, y lo recupera entero al cerrarse el pedido. El programa no tuvo que cambiar: ya separaba quién paga el rent (`payer`, guardado como `rent_payer`) de comprador y vendedor. Coste real para Sides: unos 0,00001 SOL por transacción (≈ 0,00003 SOL por compra completa: 3 transacciones) y, si el vendedor aún no tiene cuenta USDC, 0,002 SOL por crearla (ese depósito no vuelve, la cuenta queda del vendedor). Probado con comprador y vendedor a 0 SOL (tests) y en devnet (demo v2: comprador y vendedor 0 lamports gastados). Detalle: `TECNICO.md` § Quién paga.

## Decisiones pendientes para Redox

- **Plazo de entrega por defecto** (hasta cuándo puede el vendedor entregar). Lo fija el backend en cada pedido.

Detalle técnico (instrucciones, cuentas, cómo probar y desplegar): `TECNICO.md`.

## Mainnet deployment (prepared, not run)
`scripts/deploy_mainnet.cjs` deploys the same binary that runs on devnet (sha256 35ffcf5d…, CI artifact) without solana CLI/anchor: BPF upgradeable loader by hand, `initialize_config`, new operator/arbiter keys (600, outside the repo), `update_config(new_admin = ADMIN_WALLET)` and the upgrade authority handed to ADMIN_WALLET (irreversible: the address is typed twice). `--dry-run` sends nothing; mainnet also needs `--si-mainnet`.
Rehearsed for real on devnet on 3 Dec 2026 (program C9MEpvZkJkhnmpLSU4MuQhJdANLUc2QgHBCm721U1ttP, declare_id patched in a copy only for the rehearsal): all 10 final checks OK, cost ≈1.02 SOL devnet. Mainnet dry-run: peak 3.71 SOL, final ≈1.91 SOL (the buffer rent comes back).
Real-money test plan (max $20, 1–2 $ per case): `scripts/plan_pruebas_mainnet.md` / `.py`. See also docs/two-apps.md.
