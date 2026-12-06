# Colateral opcional del vendedor (5-dic-2026)

Petición de Redox (5-dic): al publicar, el vendedor puede (si quiere) depositar **colateral en USDC** para dar más confianza
al comprador de que la entrada es real. Hecho por Chain Detective **solo en la app de pruebas (devnet)**. App principal y
mainnet sin tocar: el programa de mainnet **no** se ha desplegado ni actualizado.

## 1. Cómo funciona (en una frase por paso)

1. **Publicar**: casilla «🛡️ Add collateral (optional)» con 25 % / 50 % / 100 % del precio u otro importe (mínimo **5 USDC**, máximo **el precio del anuncio**; decisión de Redox 5-dic 22:00, antes 1–10.000 libre).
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
| Queja: Dentro decide **a favor del comprador** (reembolso 100 %) | reembolso al comprador | **50 % al comprador, 50 % vuelve al vendedor** (decisión de Redox 5-dic 22:00; antes 100 % al comprador) |
| Queja: Dentro **reparte** (p. ej. 70 % vendedor) | reparto | al comprador el 30 % × 50 % = 15 %; el resto (85 %) al vendedor |
| Queja sin decisión en 30 días (red de seguridad) | reembolso al comprador | **vuelve al vendedor** (solo una decisión humana de Dentro mueve el colateral) |

**5-dic 22:00 (Redox): la proporción para el comprador queda FIJA al 50 % (`BOND_TO_BUYER_BPS` en el programa, ya no es una variable
de entorno)**; el reparto se calcula además sobre, como mucho, el precio del pedido (`settle_bond` usa `min(vault_total, order.price)`:
un vault más grande que el precio nunca da más al comprador). Los bonos puestos ANTES de las 22:00 del 5-dic con el reparto antiguo
(100 %) mantienen su propio `to_buyer_bps` guardado (probado: `old devnet bond posted at 100 %… buyer 10`). Nunca es obligatorio.

## 2. Dónde vive el colateral y por qué (alternativas comparadas)

| Opción | Cambio de programa | Custodia | Seguridad | Decisión |
|---|---|---|---|---|
| **A. Cuenta PDA del programa de escrow** (`post_bond`/`withdraw_bond`/`lock_bond` + liquidación con el pedido) | Sí (3 instrucciones + 2 cuentas en `Settle`) | Nadie: lo controla el código | Reglas en el programa; atómico con la compra; probado on-chain 74/74 | **Elegida** (devnet) |
| B. Wallet de colaterales del servidor | No | Dentro (clave caliente) | Robo/pérdida de la clave = pérdida de todos los colaterales; Dentro custodia dinero de terceros | Descartada |
| C. Reutilizar `create_order` (el vendedor «se compra» a sí mismo) | No | Programa | El dinero iría a quien figure como vendedor del pedido ficticio al vencer; no puede devolverse al vendedor ni darse al comprador real (desconocido al publicar) | Descartada (no cumple las reglas) |
| D. Solo «prueba de fondos» (mostrar saldo) | No | — | No bloquea nada: el vendedor puede vaciar la wallet | Descartada (no protege) |

## 3. Programa (devnet `3cUV…`, actualizado 5-dic 17:09 UTC y de nuevo 22:14 UTC con las reglas de abajo)

- `post_bond(listing_id, amount, to_buyer_bps)`: firma el vendedor (sale de su cuenta USDC) y co-firma el operador (paga la renta, que recupera).
  PDA `("bond", vendedor, listing_id)` + bóveda `("bond_vault", bond)`.
- `withdraw_bond()`: vendedor u operador; solo mientras no esté vendido; el dinero **siempre** va a la cuenta USDC del vendedor (desde el 6-dic, exactamente su ATA: ver docs/revision-contrato-colateral.md H1).
- `lock_bond()`: solo el operador, en la transacción de `create_order`; mueve el colateral a la PDA `("bond", pedido)`
  (el vendedor del pedido debe ser el del colateral; el pedido no puede estar en disputa).
- `Settle` (`auto_release`, `resolve_dispute`, `refund_stale_dispute`) recibe **siempre** las dos cuentas del colateral del
  pedido (vacías si no hay) y lo liquida en la misma instrucción (`settle_bond`, evento `BondSettled`). Pedidos antiguos sin
  colateral siguen funcionando (probado). Clientes antiguos (sin esas cuentas) fallan sin mover dinero.
- Tamaño: devnet 268.816 → 330.560 → **330.568 B** (tras 22:14, +8 B); mainnet 294.904 → **359.632 B** (sha256 `180678a1ac463fe421e3585a77ced9c11728721dc8e3b89fac015e43dc16013f`, CI run 47594370055; byte a byte igual con `--features mainnet` reconstruido, confirmado por el propio CI).
- **5-dic 22:00 (Redox): mínimo 5 USDC (`MIN_BOND`) y reparto fijo 50 % (`BOND_TO_BUYER_BPS`), ambos constantes del binario** (ya no
  configurables por variable de entorno); el tope al precio del anuncio se aplica en la app al postear (`api/_collateral.js`, `top =
  min(MAX, price)`) y en el programa al liquidar (`settle_bond`, `min(vault_total, order.price)`).
- Actualización devnet: `programa/scripts/upgrade_devnet.cjs` (ExtendProgram +10.240 B de margen = 0,0264 SOL devnet permanente extra;
  buffer temporal devuelto en el Upgrade). Pagador `84eu…`: 1,365 → 1,361 SOL. Upgrade `4Kz247Ab…` (22:14 UTC, segunda pasada del 5-dic).

### Pruebas on-chain (devnet, 5-dic)
- `programa/scripts/pruebas_devnet_colateral.cjs` → 74/74 (17:09, reparto antiguo 100 %) → **108/108 (22:28, con el binario de las reglas
  nuevas)** (`programa/pruebas/colateral-devnet-2026-12-05-v2.json`, con firma de cada tx): todo lo del 17:09 + límites 5 USDC/precio
  exactos y fuera de rango, anuncio por debajo de 5 USDC sin colateral, `post_bond` con otro bps distinto de 5000 rechazado, reparto
  50/50 exacto en queja ganada por el comprador, reparto proporcional con el tope del 50 %, vault inflado por encima del precio (tope),
  y un bono viejo posteado a 100 % antes de las 22:00 que conserva su reparto.
- Regresión de la batería del escrow mínimo sobre el programa actualizado: 98/98 → **98/98 de nuevo (22:28)**
  (`programa/pruebas/devnet-2026-12-05-regresion-v2.json`).

## 4. App (servidor y web)

- `api/_collateral.js` (estado), rutas `POST /api/listings?collateral=prepare|submit|withdraw`; `DELETE` del anuncio devuelve el colateral;
  `api/orders.js` añade `lock_bond` a la compra (409 `collateral_changed` si ya no existe); Admin, ejecutor y «ya funciona» registran el resultado.
- BD: `supabase/schema_v19_collateral.sql` (aplicada **solo** en la BD de pruebas «sides»).
- Interruptor: `SIDES_COLLATERAL=1` (puesto en Vercel **sides-preview**; la principal no lo tiene → rutas 404, sin columnas nuevas en consultas).
- Web: `web/collateral.js` (Vender, insignia, ficha, checkout, filtro/orden, Ventas, pedido, caso de Admin). SW v16.130.
- Tests: `tools/probar_colateral.js` 27/27 → **32/32** con las reglas nuevas (+ límites 5/precio exactos, bps 50 % fijo, bono viejo al
  100 %, vault por encima del precio, aritmética con el tope en 1.000 casos). `tools/probar_luma.js` 28/28 (incluye Consensus fuera y
  ETHConf solo Luma, ver docs/perfiles-entrada.md).
- E2E Playwright (móvil 390 + escritorio 1280, cuentas Test y comprador, devnet): capturas del 5-dic (reparto 100 %) en
  `auditoria/capturas-colateral/`. **Pendiente repetir con las reglas nuevas** (50 %/mínimo 5 USDC): el intento de hoy con el login demo
  automatizado no llegó a abrir el formulario de venta en el entorno de pruebas (queda documentado como pendiente, no bloquea: la
  lógica de servidor y programa que decide los importes y el reparto está probada 32/32 + 108/108 on-chain).

## 5. Riesgos y cómo se mitigan

| Riesgo | Mitigación |
|---|---|
| Vendedor con poco saldo | Se comprueba antes de preparar la firma (402 con «tienes X»); el anuncio se publica igual sin colateral y puede añadirlo luego desde Ventas. |
| **Queja falsa para robar el colateral** | El colateral **solo** va al comprador por una **decisión del árbitro** (persona de Dentro) con las pruebas de ambos; ni el plazo de 30 días ni el comprador pueden moverlo hacia sí mismo (probado S9/S6). Siguen activos los frenos anti-abuso de quejas (foto obligatoria tras 2 quejas perdidas, «repeat complainer»). Opción a decidir: tope (p. ej. colateral ≤ 100 % del precio) para que el premio de una queja falsa no supere el precio. |
| Vendedor saca el colateral justo antes de una compra | La compra incluye `lock_bond`: si ya no está, la compra falla entera y el anuncio pierde la insignia (`collateral_changed`). |
| Insignia que miente | La insignia se basa en la BD; el comprador está protegido igualmente por el punto anterior (la transacción no pasa si no existe). |
| Clave del operador robada | No puede quedarse el colateral: `withdraw_bond` paga siempre al vendedor y `lock_bond` solo lo ata a un pedido del mismo vendedor; el árbitro sigue siendo la pieza de confianza (igual que hoy con el precio). |
| Programa más grande / nuevo código | +0,16 SOL de renta en devnet; en mainnet ≈ +0,33 SOL (≈1,83 SOL en lugar de 1,50 con la tarifa medida el 3-dic; estimado por escala, falta medir el número exacto — ver `docs/mainnet-colateral-checklist.md`). Requiere revisar el código nuevo antes de mainnet. |
| Clientes antiguos durante la actualización | Las liquidaciones del código anterior fallan sin mover dinero hasta desplegar este código (ventana 5-dic 17:09 → despliegue de este PR). |

## 6. Plan para mainnet (NO ejecutado) — checklist completo en `docs/mainnet-colateral-checklist.md`

1. ~~Decisión de Redox sobre las cifras~~ **HECHO 5-dic 22:00**: reparto 50 %, mínimo 5 USDC, tope el precio (§7).
2. Revisión externa del código nuevo (`post_bond`, `withdraw_bond`, `lock_bond`, `settle_bond`): seguridad propia hecha por Chain
   Detective en `docs/mainnet-colateral-checklist.md` §1; falta una revisión humana ajena antes de aceptar dinero de terceros.
3. Desplegar mainnet con el binario del CI (`sides_escrow_mainnet.so`, 359.632 B, sha256 `180678a1…`, run 47594370055) siguiendo el
   runbook sin custodia (`proyectos/sides/despliegue/sin-custodia/`): como el programa de mainnet aún no existe, es un despliegue
   nuevo (no un upgrade), con ≈1,85 SOL en `7Z2r…` (estimado, ver checklist). Alternativa: desplegar el binario sin colateral y dejar
   `SIDES_COLLATERAL` apagado (el cliente nuevo también funciona con el binario antiguo: Anchor ignora las dos cuentas extra).
4. `schema_v19` en sides-main + `SIDES_COLLATERAL=1` en sides-app + plan de pruebas ≤ 20 USDC con un colateral real pequeño (falta
   añadir el caso de colateral a `plan_pruebas_mainnet.py`, hoy solo cubre pedidos sin bono).

## 7. Qué decidió Redox (5-dic 22:00)

1. ~~¿Proporción del colateral para el comprador si gana la queja?~~ **50 % al comprador, 50 % vuelve al vendedor** (antes 100 %).
2. ~~¿Tope del colateral?~~ **El precio del anuncio** (antes 1–10.000 libre).
3. ~~¿Mínimo?~~ **5 USDC** (antes 1 USDC).
4. ¿Llevarlo a mainnet (con revisión externa) o dejarlo solo en pruebas por ahora? — preparado, no ejecutado (`docs/mainnet-colateral-checklist.md`).
5. ¿Dentro cobra algo por el colateral? (hoy nada; sin cambios).
