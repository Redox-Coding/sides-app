# Revisión del contrato de escrow con colateral (Chain Detective, 6-dic-2026)

Revisión de seguridad tipo auditoría del programa Anchor `sides_escrow` (`programa/programs/sides_escrow/src/lib.rs`) antes de
pasarlo a mainnet: diff completo desde el escrow mínimo (`56c6e5d`, #118) hasta el colateral (#210 `45cc5b1` y #215 `869b00e`:
mínimo 5 USDC, reparto 50 %, tope = precio) y el resto del programa donde lo toca, más la parte de la API que construye las
transacciones del colateral (`api/_collateral.js`, `api/_chain.js`, `api/orders.js`, `api/admin.js`). **Mainnet no se ha tocado.**

## 1. Veredicto

- **Sin fallos críticos ni altos.** Ninguna forma encontrada de robar el dinero del pedido ni el colateral, ni de cobrarlo dos veces.
- **1 fallo medio en el programa, arreglado:** cualquiera podía ejecutar `auto_release` / `refund_stale_dispute` mandando el dinero
  del vendedor (o el reembolso del comprador) **y el colateral** a una cuenta USDC a su nombre que **no** es la normal (la ATA), donde
  ni Dentro ni la mayoría de wallets la muestran. No se pierde (sigue siendo del dueño), pero para un usuario normal queda «invisible».
  Demostrado en devnet con el programa anterior y bloqueado con el nuevo.
- **1 fallo medio en la API, arreglado:** si al comprar fallaba la lectura del colateral (error de RPC), la app **vendía sin bloquear
  el colateral** aunque el comprador lo había visto en el anuncio.
- 3 bajos arreglados, 3 avisos de clippy arreglados (binario idéntico) y 11 notas informativas que no requieren cambio.
- **Recomendación:** listo para el despliegue controlado de mainnet (pruebas propias de Redox ≤ 20 $ con los topes 50/500 activos).
  Antes de abrirlo a dinero de terceros sigue recomendada una revisión externa humana (esta es la segunda revisión propia).

## 2. Hallazgos

| # | Severidad | Dónde | Qué | Estado |
|---|---|---|---|---|
| H1 | **Media** | programa (`Settle`, `WithdrawBond`) | Pagos a cuentas USDC del vendedor/comprador que no son su ATA | **Arreglado** |
| H2 | **Media** | API (`orders.js`) | Compra «con colateral» sin `lock_bond` si falla el RPC (fail-open) | **Arreglado** |
| H3 | Baja | API (`_chain.js` readBond) | Un error de RPC al leer la bóveda se leía como «0 USDC» → colateral marcado «gone» | **Arreglado** |
| H4 | Baja | API (`_collateral.js` lockFor) | Colateral publicado desde una wallet distinta de la de cobro → todas las compras fallan | **Arreglado** |
| H5 | Baja | API (`admin.js`, `orders.js`) | Decisión del árbitro / «ya funciona» no creaban la ATA del comprador | **Arreglado** |
| H6 | Info | programa | 3 avisos de clippy (estilo) | **Arreglado** (binario byte a byte igual) |
| I1–I11 | Info | — | Ver §4 | Sin cambio |

### H1 · Media · pagos a cuentas que no son la ATA (programa)

**Qué pasaba.** `auto_release` y `refund_stale_dispute` los puede ejecutar **cualquiera** (a propósito: así el dinero nunca queda
atascado si Dentro desaparece). `Settle` solo exigía que `seller_token` / `buyer_token` fueran cuentas USDC **cuyo dueño** fuera
el vendedor / comprador. Pero cualquiera puede abrir una cuenta de token nueva (no ATA) y ponerle como dueño a otra persona
(`InitializeAccount3` no necesita la firma del dueño). Un tercero podía así, pasada la fecha de cobro, liquidar el pedido mandando el
precio **y el colateral** del vendedor a esa cuenta rara. Con el colateral el problema crece (también lo mueve), y `withdraw_bond`
(vendedor u operador) aceptaba lo mismo.

**Impacto.** No hay robo (la cuenta es del vendedor), pero la app y la wallet de Privy solo miran la ATA: el vendedor «no cobra» y
recuperar el dinero exige firmar una transferencia desde esa cuenta con herramientas que el usuario no tiene → soporte, quejas y
riesgo reputacional. Coste para el atacante: ~0,002 SOL por pedido.

**Prueba (devnet, programa ANTERIOR, `programa/pruebas/colateral-devnet-2026-12-06-antes-del-arreglo.json`, 118/127):** las tres
pruebas nuevas dieron SUCCESS donde debían fallar:
- W2c (el operador devuelve el colateral a una cuenta no-ATA del vendedor): [2uWb9FQK…](https://explorer.solana.com/tx/2uWb9FQKFx4xvL31tT4jyPaZLLqjjJnEWf5wviDW2TX7XxaPjg7DYKhjjCznwYJUtzBnXcTnMctvGSjE1WDYwP95?cluster=devnet)
- G1 (un tercero ejecuta `auto_release` pagando precio + colateral a una cuenta no-ATA del vendedor): [3EDbC4ET…](https://explorer.solana.com/tx/3EDbC4ETwbyLWrx6kQwsvpU1JSMT51PbjdnyZjxQQRo59buksfcFJeHdimuH4HgQVBi7km7sajmYF8Vdwwexjsdz?cluster=devnet)
- G3 (un tercero ejecuta `refund_stale_dispute` pagando el reembolso a una cuenta no-ATA del comprador): [4pA3TsLV…](https://explorer.solana.com/tx/4pA3TsLVWnYUmmnbWuh3Gs1gcsbTMaYUbopBeXJ8gqcm2zgyRaV89kocpQveJLJ8dtdoa8vJM8KjXr62i2Nf3n1g?cluster=devnet)

(Los otros 6 fallos de esa pasada son consecuencia: esos pedidos ya estaban liquidados → `AccountNotInitialized`.)

**Arreglo.** `buyer_token` y `seller_token` (en `Settle`) y `seller_token` (en `WithdrawBond`) deben ser exactamente la ATA USDC
del dueño: `key == find_program_address([dueño, Token, USDC], AToken)`, con el mismo error `WrongOwner` de antes (clientes y pruebas
existentes no cambian). La API ya usaba siempre ATAs (y el barrido las crea si faltan). Coste: +824 B devnet / +872 B mainnet
(+0,0044 SOL de renta) y unos miles de CU por liquidación.

**Cobertura.** Batería devnet: W2c, G1, G1b, G3 esperan `WrongOwner`; G2/G4 comprueban que la liquidación normal sigue pagando lo
correcto a la ATA.

### H2 · Media · compra con colateral «fail-open» (API)

**Qué pasaba.** En `api/orders.js` la compra hacía `try { lk = await lockFor(...) } catch (_) { lk = null; }`. Si leer el colateral
fallaba (RPC caído, límite de peticiones), `lk` quedaba en `null` y la transacción se construía **sin `lock_bond`**: el comprador
pagaba creyendo que había colateral (lo veía en el anuncio) y luego `reconcile` lo devolvía al vendedor como «sold_without_lock».

**Arreglo.** Falla cerrado: si `lockFor` lanza, se anula la reserva y se responde `503 escrow_unavailable` (mensaje ya existente en
la web: «Escrow unavailable · try again later»). Nunca se vende con colateral sin bloquearlo.

**Prueba.** `tools/probar_colateral.js`, caso «REVISION 6-dic: api/orders.js refuses the purchase…»: falla con el código anterior y
pasa con el nuevo (y «chain unreadable while buying»: el anuncio conserva su colateral).

### H3 · Baja · error de RPC leído como «0 USDC» (API)

`readBond` hacía `try { amount = saldo de la bóveda } catch (_) {}` → con RPC caído, `amount = 0` y `lockFor` marcaba el colateral
como «gone» (desaparecía la insignia y se rechazaba la compra; se arreglaba solo más tarde). Ahora el error se propaga (la bóveda
existe siempre que existe el bono: el programa las crea y cierra juntas) y la compra responde 503 (H2).

### H4 · Baja · colateral de otra wallet bloquea el anuncio (API)

Si el vendedor cambia su wallet de cobro después de publicar el colateral, el pedido se crea con la wallet nueva y `lock_bond` falla
(`WrongOwner`: el bono es de la antigua) → **todas** las compras de ese anuncio fallaban. Ahora `lockFor` lo detecta, devuelve el
colateral a su dueño (operador, `withdraw_bond`, siempre al vendedor) y rechaza esa compra con `collateral_changed`; el anuncio sigue
vendiéndose sin colateral. Prueba: «bond posted from another wallet…» (falla antes, pasa ahora).

### H5 · Baja · ATA del comprador en la decisión del árbitro (API)

La decisión del árbitro (Admin) y «ya funciona» solo creaban la ATA del vendedor; si el comprador había cerrado su cuenta USDC, el
reembolso fallaba hasta que alguien la creara (el barrido diario sí las crea). Ahora se crean ambas (idempotente, paga el operador).

### H6 · Info · clippy

`cargo clippy --no-deps --all-targets`: 3 avisos de estilo (`&ctx.accounts` innecesario ×2, rango manual) → 0. El binario
resultante es **byte a byte idéntico** (mismo sha256): no cambia nada en cadena.

## 3. Herramientas ejecutadas

- **CI** (`.github/workflows/programa.yml`, ahora con clippy + cargo audit en cada push; run final 47634010660): compila devnet
  (SBPF v3) y mainnet; «mainnet rebuild is byte-identical».
  - devnet `331.392 B`, sha256 `e81d2dab0cbe8afff25e5ba96e36f69740e0fc480aa7c56b30a0928ac037ec35`
  - **mainnet `360.504 B`, sha256 `339619639b004d3598aa2428e25a287d49ad8f85406a6c847016e9269d009a17`**
  - clippy: 0 avisos, 0 errores.
  - cargo audit: 2 avisos de vulnerabilidad + 5 de mantenimiento/unsound, todos en dependencias de Anchor/Solana 0.32.3 y ninguno
    alcanzable desde el programa en cadena: `curve25519-dalek` (fallo en el backend AVX-512, que no existe en SBF), `hashbrown`
    (serialización borsh de HashMap; el programa no usa HashMap), `borsh 0.10` ZST, `keccak` ARMv8, `rand`, `anyhow`, `bincode` sin
    mantener. Se revisan al subir de versión de Anchor; no bloquean.
- **Batería devnet de colateral** (`programa/scripts/pruebas_devnet_colateral.cjs`, ampliada de 108 a 127 comprobaciones: ataques no-ATA, sus pedidos de prueba y medición de CU).
- **Regresión del escrow** (`programa/scripts/pruebas_devnet_escrow.cjs`).
- **Pruebas offline** de la API: colateral 36/36, txguard 26/26, flujos 24/24, custodia 51/51, entrega 14/14, revisor QR 27/27,
  fechas OK, Luma 28/28.

Resultados tras el arreglo: §6.

## 4. Revisado sin cambios (informativo)

- **I1 · Quién puede llamar a cada instrucción.** `configure`: solo la upgrade authority. `create_order`: comprador + operador.
  `open_dispute`: solo el comprador, antes de la fecha de cobro. `resolve_dispute`: árbitro (cualquier reparto) o comprador (solo
  100 % al vendedor = retirar la queja). `auto_release` / `refund_stale_dispute`: cualquiera, solo en su ventana. `post_bond`:
  vendedor + operador. `withdraw_bond`: vendedor u operador, solo sin vender, siempre al vendedor. `lock_bond`: solo el operador.
  Probado con firmas falsas en devnet (W1, P3, L4, R1, S9, S9b).
- **I2 · Validación de cuentas.** Todas las PDAs con seeds + bump (guardado o canónico), `has_one` de tesorería y receptor de renta,
  mint USDC fijo en compilación, programa de token clásico fijo, `Account<>` comprueba dueño y discriminador. Sin colisiones de PDA:
  «bond»+vendedor+id (44 B) y «bond»+pedido (36 B) tienen longitudes distintas; «bond_vault», «vault» y «order» tienen prefijos distintos.
- **I3 · Doble ejecución / reentrada.** Cada salida cierra pedido, bóveda, bono y bóveda del bono en la MISMA instrucción; repetirla da
  `AccountNotInitialized` (S1c, S6c, S8, S8b, W5). Solo hay CPIs al programa de token (no hay reentrada posible).
- **I4 · Estados imposibles.** Un pedido no puede tener dos colaterales (`init` de la PDA «bond»+pedido, L5); un colateral bloqueado
  no se puede retirar (L2, L3); no se puede bloquear en un pedido de otro vendedor (L6) ni en uno en disputa.
- **I5 · Aritmética.** `overflow-checks = true`, intermedios en u128, `bps ≤ 10000` comprobado. El 50 % redondea hacia abajo dos
  veces (como mucho 1–2 unidades de 0,000001 USDC a favor del vendedor); la API usa exactamente la misma fórmula (1.000 casos
  aleatorios en `probar_colateral.js`). Precios con decimales: la API los pasa a céntimos exactos (`units`); el programa trabaja en
  unidades de 6 decimales.
- **I6 · Tope = precio.** El programa no conoce el precio del anuncio al publicar el colateral (tope en cadena 1.000.000 USDC); el tope
  «≤ precio» lo pone la API y, además, `settle_bond` calcula la parte del comprador sobre `min(colateral, precio del pedido)`: lo que
  sobre (o lo donado por terceros) vuelve al vendedor (S12, S13, S14). El comprador nunca cobra más del 50 % del precio.
- **I7 · Carrera retirar vs comprar.** El vendedor puede retirar en cadena sin Dentro, pero `lock_bond` va en la misma transacción que
  el pago: si el colateral ya no está, la compra entera falla (no se cobra nada). Tras el bloqueo ya no se puede retirar.
- **I8 · Colateral atrapado.** No hay caminos: sin vender → vendedor u operador lo devuelven (también con el escrow en pausa);
  vendido → se liquida en la misma instrucción que el pedido, y las salidas por tiempo las puede ejecutar cualquiera. Si el operador
  se rota, el nuevo puede devolver colaterales antiguos; la renta vuelve al pagador anotado.
- **I9 · Confianza en el operador.** `lock_bond` confía en que el operador junte el anuncio con su pedido (solo comprueba mismo vendedor
  y sin disputa). Con la clave del operador robada se podría mover un colateral sin vender a otro pedido del mismo vendedor; para
  sacar dinero haría falta además el árbitro. Mantener operador y árbitro como claves separadas (ya lo son).
- **I10 · Diseño acordado.** Si nadie decide en 30 días, el comprador recupera todo pero el colateral vuelve al vendedor (anti-queja
  falsa, decisión de Redox). Solo una decisión del árbitro a favor del comprador mueve colateral. USDC tiene autoridad de congelación
  (Circle): inherente al token. `post_bond` / `withdraw_bond` / `lock_bond` no emiten evento (solo `BondSettled` al liquidar): la app
  lee las cuentas; añadirlos costaría renta sin necesidad.
- **I11 · Compatibilidad y renta.** En mainnet no existe aún el programa (`D6xp…`: `getAccountInfo` = null en el slot 478.134.182):
  no hay pedidos ni anuncios antiguos. En devnet los layouts (`Config`, `Order`, `Bond`) no cambian; los pedidos antiguos sin
  colateral se liquidan con las cuentas vacías (S10, S11). Cada colateral cuesta al operador ~0,0027 SOL de renta en mainnet (bono
  116 B + bóveda 165 B), que recupera al devolverse o liquidarse: vigilar su saldo si muchos vendedores dejan colaterales abiertos.

## 5. Coste exacto de mainnet (getMinimumBalanceForRentExemption en mainnet, 6-dic 09:39 UTC, slot 478.134.182)

Binario mainnet 360.504 B (sha256 `339619…9a17`), mismo procedimiento sin custodia del 3-dic (3 páginas de firma):

| | lamports | SOL |
|---|---|---|
| ProgramData (45 + 360.504 B) | 1.832.239.160 | 1,83223916 |
| Programa (36 B) | 833.120 | 0,00083312 |
| Config (125 B) | 1.285.240 | 0,00128524 |
| ATA USDC de tesorería (165 B) | 1.488.440 | 0,00148844 |
| **Depósitos de renta** | **1.835.845.960** | **1,83584596** |
| Comisiones de las 3 firmas (A 6.000 + B 19.000 + C 7.000, las medidas el 3-dic) | 32.000 | 0,000032 |
| **Total que sale de 7Z2r…** | **1.835.877.960** | **1,83587796** |
| Paso A: buffer (37 + 360.504 B), vuelve en el paso B | 1.832.198.520 | 1,83219852 |
| Saldo mínimo exacto en 7Z2r (total + mínimo exento de una cuenta vacía, 650.240) | 1.836.528.200 | 1,8365282 → **tener 1,84 SOL** |
| 8YfL (servidor): 418 escrituras de 864 B × 10.200 + nonce (vuelve) + suelo | — | **enviar 0,007 SOL** (igual que antes) |

Comparación: el binario de colateral anterior (359.632 B) costaba 1,82780940 SOL de ProgramData; el arreglo H1 añade 0,00443 SOL.
Renta de mainnet hoy: 5.080 lamports por byte. La cifra «≈1,85 SOL» del checklist anterior era una estimación; esta es la medida.

## 6. Resultados tras el arreglo (devnet, programa 3cUV… actualizado)

- **Upgrade de devnet** (`3cUV…`, binario 331.392 B, sha256 `e81d2dab…`): ExtendProgram +10.240 B ([JuxLbrTb…](https://explorer.solana.com/tx/JuxLbrTbWwstbbvdtSHSeNhsRBjjSMUFaTAZZdQNmTU8vBZmZBDqzEG9wxogM95VZpbJzrDtCAVNhkeYa4ppUQX?cluster=devnet), 0,026 SOL devnet permanentes) y Upgrade ([GQhY1eVW…](https://explorer.solana.com/tx/GQhY1eVWvvc5ineAuxTvqxh1oWEZbT9JUVx2Zfkpz3C8DXMbxgEmseLTDETjhzhSSCaYpoDrrhvzAVq5HVbGNAR?cluster=devnet)); buffer verificado byte a byte y devuelto. Log: `programa/pruebas/upgrade-devnet-2026-12-06-revision.json`.
- **Batería de colateral: 127/127** (`programa/pruebas/colateral-devnet-2026-12-06-revision.json`; config temporal restaurada y comprobada campo a campo). Los ataques de H1 ahora fallan con `WrongOwner`: W2c [4WF3B26t…](https://explorer.solana.com/tx/4WF3B26tgBnPCuK2CpWHEkdjZpjYuDUKUfu1VbB6xcXzDzSxWjfvsZ3vZFcTvnfCAAaqV7q3isdKn34xD724G1ZY?cluster=devnet), G1 [2q9WpVeJ…](https://explorer.solana.com/tx/2q9WpVeJFF5hcZFHguBbAUubKGHsH6EFnz71mZUwQ9L3XDSBsB9U87SXHutgSz1E21uJgTZgNseSJgq4eeFHstjE?cluster=devnet), G3 [3euQaN1x…](https://explorer.solana.com/tx/3euQaN1xuBFEs2MQ4g4uPVV2T19WLFZUZ7gEsrhsQptq9LRQSzmUcmTM7s8M8u3NhECcXgn4U8YugYG8ML8AfCXE?cluster=devnet); y la liquidación normal sigue pagando a la ATA: G2 (vendedor 9,75 + colateral 5) [2ZMfPmMc…](https://explorer.solana.com/tx/2ZMfPmMcesXajYvKMi8xrdMVsfcyvbzRGtqejC4WqwoyyC1gij8ZHwfWCmLqL57i6qCH9jYBJ5QpEpMtactXggsg?cluster=devnet), G4 (reembolso 10,25, colateral 5 al vendedor) [21Ru6YDn…](https://explorer.solana.com/tx/21Ru6YDnaDoYXJPEbPuiU6FUtwuF1YkN4De4ueB2McznGYqVKemiQSnG2Jv6fbFrYpV7YK8AYxoKszMNUkjwQJKM?cluster=devnet). Todos los casos anteriores (vendido, retirado, queja ganada por comprador/vendedor, repartos 50 % y 70 %, «ya funciona», 30 días, tope = precio, donaciones, doble ejecución, robos) siguen igual.
- **Regresión del escrow:** pasada 1 = 96/98 (`devnet-2026-12-06-regresion-revision-pasada1.json`). Las 2 diferencias, explicadas: **B29b** (reembolso a una cuenta del comprador de un mint falso) ahora lo rechaza antes el propio programa con `WrongOwner` (comprobación de ATA) en vez del `MintMismatch` del programa de token — sigue rechazado, la prueba se actualizó; **B31** leyó los saldos justo tras confirmar y el RPC aún no los tenía (la transacción B30 [26APnDg7…](https://explorer.solana.com/tx/26APnDg746xH57szbeJNFyJTVS8BRL7LxygxM12mPmFNZ5TxVRyyRw2kz6ZPvvEDhDQxN1CwMVhA6rSaftVFXsmq?cluster=devnet) pagó exactamente lo esperado: vendedor +401.195, tesorería +20.572, comprador +843.664 unidades; el evento B31b ya lo daba bien) — la prueba ahora reintenta la lectura. Pasada 2 con la batería corregida: **98/98** (`programa/pruebas/devnet-2026-12-06-regresion-revision.json`).
- **Cómputo (CU) medido en devnet** (límite por defecto 200.000 por instrucción): compra + `lock_bond` en la misma transacción 67.907–81.407 CU; liquidación con colateral 37.086–52.620 CU (antes del arreglo 31.819–38.846: el arreglo añade ~6–14k por las dos derivaciones de ATA). Holgura amplia.
- **Pruebas offline de la API** (sin red): colateral 36/36 (4 nuevas, 2 de ellas fallan con el código anterior), txguard 26/26, flujos 24/24, custodia 51/51, entrega 14/14, revisor QR 27/27, fechas OK, Luma 28/28.

## 7. Qué queda (no bloquea el despliegue controlado)

1. Revisión externa humana antes de aceptar dinero de terceros (recomendado).
2. Caso 5 de `plan_pruebas_mainnet.py`: colateral de 5 USDC en mainnet dentro del tope de 20 $.
3. Avisar al vendedor cuando su colateral va al comprador (C5 de CEREBRO).
4. Al subir de versión de Anchor, repasar `cargo audit` (dependencias).
5. Vigilar el SOL del operador mainnet (paga ~0,0027 SOL de renta por colateral abierto; lo recupera al cerrarse).
