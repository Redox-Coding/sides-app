# Colateral opcional del vendedor (5-dic-2026)

Petición de Redox (5-dic): al publicar, el vendedor puede (si quiere) depositar **colateral en USDC** para dar más confianza
al comprador de que la entrada es real. Hecho por Chain Detective **solo en la app de pruebas (devnet)**. App principal y
mainnet sin tocar: el programa de mainnet **no** se ha desplegado ni actualizado.

## 1. Cómo funciona (en una frase por paso)

1. **Publicar**: casilla «🛡️ Add collateral (optional)» con 25 % / 50 % / 100 % del precio u otro importe (1–10.000 USDC).
   Tras publicar, el vendedor aprueba **una** firma en su wallet de Dentro: el USDC sale de **su** wallet y queda bloqueado
   **en el programa de escrow** (cuenta PDA `bond`), no en una wallet de Dentro.
2. **Mercado**: insignia «🛡️ Collateral X USDC» en la tarjeta y explicación en la ficha y en el checkout; filtro
   «With collateral» y orden «Collateral first».
3. **No se vende / lo retira**: «Remove listing» o «Take it back» → el colateral vuelve a la wallet del vendedor
   (lo firma el operador de Dentro; el vendedor también puede sacarlo él mismo on-chain en cualquier momento mientras no se venda).
4. **Se vende**: en la **misma transacción** del pago, el colateral pasa a pertenecer al pedido (`lock_bond`). Si el vendedor lo
   hubiera sacado justo antes, la compra falla y el comprador ve el anuncio actualizado: nunca se compra «con colateral» que no existe.
5. **Al cerrarse el pedido**, el mismo paso del programa liquida el colateral:

| Cómo termina el pedido | Dinero de la entrada | Colateral |
|---|---|---|
| Venta completada sin queja (liberación automática tras el evento) | al vendedor | **vuelve al vendedor** |
| El comprador retira su queja («ya funciona») | al vendedor | **vuelve al vendedor** |
| Queja: Dentro decide **a favor del vendedor** (100 %) | al vendedor | **vuelve al vendedor** |
| Queja: Dentro decide **a favor del comprador** (reembolso 100 %) | reembolso al comprador | **al comprador** (el % configurado, hoy 100 %) |
| Queja: Dentro **reparte** (p. ej. 70 % vendedor) | reparto | al comprador la parte proporcional (30 % del % configurado); el resto al vendedor |
| Queja sin decisión en 30 días (red de seguridad) | reembolso al comprador | **vuelve al vendedor** (solo una decisión humana de Dentro mueve el colateral) |

La proporción para el comprador es **configurable** (`SIDES_COLLATERAL_TO_BUYER_BPS`, por defecto 10000 = 100 %) y queda
**fijada en cada anuncio** al depositarlo (el vendedor la ve antes de firmar; cambiarla no afecta a colaterales ya puestos).
Nunca es obligatorio.

## 2. Dónde vive el colateral y por qué (alternativas comparadas)

| Opción | Cambio de programa | Custodia | Seguridad | Decisión |
|---|---|---|---|---|
| **A. Cuenta PDA del programa de escrow** (`post_bond`/`withdraw_bond`/`lock_bond` + liquidación con el pedido) | Sí (3 instrucciones + 2 cuentas en `Settle`) | Nadie: lo controla el código | Reglas en el programa; atómico con la compra; probado on-chain 74/74 | **Elegida** (devnet) |
| B. Wallet de colaterales del servidor | No | Dentro (clave caliente) | Robo/pérdida de la clave = pérdida de todos los colaterales; Dentro custodia dinero de terceros | Descartada |
| C. Reutilizar `create_order` (el vendedor «se compra» a sí mismo) | No | Programa | El dinero iría a quien figure como vendedor del pedido ficticio al vencer; no puede devolverse al vendedor ni darse al comprador real (desconocido al publicar) | Descartada (no cumple las reglas) |
| D. Solo «prueba de fondos» (mostrar saldo) | No | — | No bloquea nada: el vendedor puede vaciar la wallet | Descartada (no protege) |

## 3. Programa (devnet `3cUV…`, actualizado 5-dic 17:09 UTC)

- `post_bond(listing_id, amount, to_buyer_bps)`: firma el vendedor (sale de su cuenta USDC) y co-firma el operador (paga la renta, que recupera).
  PDA `("bond", vendedor, listing_id)` + bóveda `("bond_vault", bond)`.
- `withdraw_bond()`: vendedor u operador; solo mientras no esté vendido; el dinero **siempre** va a la cuenta USDC del vendedor.
- `lock_bond()`: solo el operador, en la transacción de `create_order`; mueve el colateral a la PDA `("bond", pedido)`
  (el vendedor del pedido debe ser el del colateral; el pedido no puede estar en disputa).
- `Settle` (`auto_release`, `resolve_dispute`, `refund_stale_dispute`) recibe **siempre** las dos cuentas del colateral del
  pedido (vacías si no hay) y lo liquida en la misma instrucción (`settle_bond`, evento `BondSettled`). Pedidos antiguos sin
  colateral siguen funcionando (probado). Clientes antiguos (sin esas cuentas) fallan sin mover dinero.
- Tamaño: devnet 268.816 → **330.560 B** (+61.744 B); mainnet 294.904 → **359.624 B** (sha256 `f4fa4ba3…`, CI run 47543684162).
- Actualización devnet: `programa/scripts/upgrade_devnet.cjs` (ExtendProgram +61.744 B = 0,159 SOL devnet permanente; buffer temporal
  0,852 SOL devuelto en el Upgrade). Pagador `84eu…`: 1,528 → 1,365 SOL. Upgrade `4v6PUpMH…`.

### Pruebas on-chain (devnet, 5-dic)
- `programa/scripts/pruebas_devnet_colateral.cjs` → **74/74** (`programa/pruebas/colateral-devnet-2026-12-05.json`, con firma de cada tx):
  depósito, duplicado, operador falso, importe 0, bps > 100 %, pagar desde cuenta ajena, retirada por atacante / a cuenta ajena /
  renta a atacante, **retirado por el vendedor y por Dentro**, **doble retirada**, bloqueo atómico con la compra, retirar el bloqueado,
  bloquear por no-operador, doble colateral en un pedido, colateral en pedido de otro vendedor, liquidar con el colateral de otro pedido,
  **vendido OK** (auto_release), **queja ganada por el comprador** (precio+comisión+colateral), **queja ganada por el vendedor**, reparto 50 %,
  «ya funciona», bps 50 %, red de seguridad de 30 días (aquí 25 s), **doble ejecución** (arbitraje y auto_release repetidos), pedido sin colateral.
- Regresión de la batería del escrow mínimo sobre el programa actualizado: **98/98** (`programa/pruebas/devnet-2026-12-05-regresion.json`).

## 4. App (servidor y web)

- `api/_collateral.js` (estado), rutas `POST /api/listings?collateral=prepare|submit|withdraw`; `DELETE` del anuncio devuelve el colateral;
  `api/orders.js` añade `lock_bond` a la compra (409 `collateral_changed` si ya no existe); Admin, ejecutor y «ya funciona» registran el resultado.
- BD: `supabase/schema_v19_collateral.sql` (aplicada **solo** en la BD de pruebas «sides»).
- Interruptor: `SIDES_COLLATERAL=1` (puesto en Vercel **sides-preview**; la principal no lo tiene → rutas 404, sin columnas nuevas en consultas).
- Web: `web/collateral.js` (Vender, insignia, ficha, checkout, filtro/orden, Ventas, pedido, caso de Admin). SW v16.130.
- Tests: `tools/probar_colateral.js` 27/27 (estado, 7 desenlaces, doble ejecución, aritmética = programa en 1.000 casos, app principal sin la función).
- E2E Playwright (móvil 390 + escritorio 1280, cuentas Test y comprador, devnet): proyecto `auditoria/capturas-colateral/`.

## 5. Riesgos y cómo se mitigan

| Riesgo | Mitigación |
|---|---|
| Vendedor con poco saldo | Se comprueba antes de preparar la firma (402 con «tienes X»); el anuncio se publica igual sin colateral y puede añadirlo luego desde Ventas. |
| **Queja falsa para robar el colateral** | El colateral **solo** va al comprador por una **decisión del árbitro** (persona de Dentro) con las pruebas de ambos; ni el plazo de 30 días ni el comprador pueden moverlo hacia sí mismo (probado S9/S6). Siguen activos los frenos anti-abuso de quejas (foto obligatoria tras 2 quejas perdidas, «repeat complainer»). Opción a decidir: tope (p. ej. colateral ≤ 100 % del precio) para que el premio de una queja falsa no supere el precio. |
| Vendedor saca el colateral justo antes de una compra | La compra incluye `lock_bond`: si ya no está, la compra falla entera y el anuncio pierde la insignia (`collateral_changed`). |
| Insignia que miente | La insignia se basa en la BD; el comprador está protegido igualmente por el punto anterior (la transacción no pasa si no existe). |
| Clave del operador robada | No puede quedarse el colateral: `withdraw_bond` paga siempre al vendedor y `lock_bond` solo lo ata a un pedido del mismo vendedor; el árbitro sigue siendo la pieza de confianza (igual que hoy con el precio). |
| Programa más grande / nuevo código | +0,16 SOL de renta en devnet; en mainnet ≈ +0,33 SOL (≈1,83 SOL en lugar de 1,50 con la tarifa medida el 3-dic; recalcular). Requiere revisar el código nuevo antes de mainnet. |
| Clientes antiguos durante la actualización | Las liquidaciones del código anterior fallan sin mover dinero hasta desplegar este código (ventana 5-dic 17:09 → despliegue de este PR). |

## 6. Plan para mainnet (NO ejecutado)

1. Decisión de Redox sobre las cifras (§7). 2. Revisión externa del código nuevo (`post_bond`, `withdraw_bond`, `lock_bond`, `settle_bond`).
3. Desplegar mainnet con el binario del CI (`sides_escrow_mainnet.so`, 359.624 B) siguiendo el runbook sin custodia (`despliegue/sin-custodia`):
   como el programa de mainnet aún no existe, es un despliegue nuevo (no un upgrade), con ~0,33 SOL más de renta en `7Z2r…` (recalcular).
   Alternativa: desplegar el binario sin colateral y dejar `SIDES_COLLATERAL` apagado (el cliente nuevo también funciona con el binario
   antiguo: Anchor ignora las dos cuentas extra).
4. `schema_v19` en sides-main + `SIDES_COLLATERAL=1` en sides-app + plan de pruebas ≤ 20 USDC con un colateral real pequeño.

## 7. Qué decide Redox

1. ¿Proporción del colateral para el comprador si gana la queja? (hoy 100 %; alternativa: 50 % comprador / 50 % Dentro o vendedor).
2. ¿Tope del colateral? (hoy 1–10.000 USDC libre; propuesta: máximo 100 % del precio, para no incentivar quejas falsas).
3. ¿Mínimo? (hoy 1 USDC).
4. ¿Llevarlo a mainnet (con revisión externa) o dejarlo solo en pruebas por ahora?
5. ¿Dentro cobra algo por el colateral? (hoy nada).
