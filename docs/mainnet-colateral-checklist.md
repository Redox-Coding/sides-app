> ⛔ SUSTITUIDO el 22-dic-2026 por docs/contrato-final.md: binario, hash y coste de este documento ya no valen.

# Mainnet prep · colateral + reglas 5-dic 22:00 (Chain Detective, 6-dic-2026) · NADA EJECUTADO EN MAINNET

> **Actualizado 6-dic tras la revisión de seguridad** (`docs/revision-contrato-colateral.md`): 2 fallos medios y 3 bajos
> arreglados, binario nuevo (§2) y coste MEDIDO (§3). Las cifras de abajo sustituyen a las del primer borrador.

Este documento prepara el paso a mainnet del escrow con colateral (min 5 USDC, reparto 50/50) para que Redox
firme cuando quiera. No se ha enviado ni una transacción real a mainnet. Programa mainnet: `D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5`
(aún no desplegado; sigue sin existir en mainnet).

## 1. Checklist de seguridad del programa (revisión de código, 6-dic)

- [x] `post_bond`: exige `amount >= MIN_BOND (5 USDC)` y `to_buyer_bps == BOND_TO_BUYER_BPS (5000)` — un cliente no puede
  posear un colateral con otro reparto o por debajo del mínimo.
- [x] La app (api/_collateral.js) además topa el máximo al precio del anuncio (`top = min(MAX, price)`), así que
  nunca se puede publicar/aceptar un colateral mayor que el precio (el programa no conoce el precio del anuncio al
  postear el bono: el tope de precio se aplica en `settle_bond`, no en `post_bond`).
  Build de Redox cuando se desplace tope de precio a tope al postear: fuera de alcance hoy, no es owner.
- [x] `settle_bond`: el reparto al comprador se calcula sobre `min(vault_total, order.price)` — un vault "inflado"
  (p. ej. alguien manda tokens de más al vault) nunca da más al comprador que el 50 % del precio pactado.
- [x] `lock_bond` es atómico con `create_order` (misma tx): si el vendedor retiró el colateral fuera de Dentro justo
  antes, la compra falla entera (nunca se vende "con colateral" si no está).
- [x] `withdraw_bond`: solo vendedor u operador, solo mientras el anuncio no está vendido, siempre devuelve al vendedor.
- [x] Reparto por defecto fijo (no configurable por variable de entorno): `BOND_TO_BUYER_BPS` y `MIN_BOND` son
  constantes del binario, no se pueden cambiar sin un nuevo despliegue — ventaja de seguridad (nadie cambia el reparto
  a mitad de sesión).
- [x] 108/108 batería de ataques de colateral + 98/98 regresión de escrow, ejecutadas HOY contra el programa devnet YA
  actualizado (`3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH`, binario idéntico byte a byte al que se desplegaría en
  mainnet salvo el mint fijado — mismo sha256 de origen, mismo `lib.rs`).
- [x] Revisión de seguridad propia a fondo (6-dic, `docs/revision-contrato-colateral.md`): H1 (media, programa: pagos solo a la
  ATA USDC del comprador/vendedor) y H2 (media, API: compra con colateral falla cerrada si el RPC falla) arreglados y probados en
  devnet; H3–H5 bajos arreglados; clippy 0 avisos.
- [x] `cargo clippy` y `cargo audit`: ahora en el CI (`programa.yml`) en cada push. Clippy 0 avisos; audit: 2 vulnerabilidades y 5
  avisos en dependencias de Anchor 0.32.3, ninguno alcanzable en cadena (detalle en la revisión §3).
- [ ] Auditoría externa (humana, de alguien que no sea Chain Detective): NO hecha. Recomendado antes de aceptar
  dinero real de terceros (no solo las pruebas de Redox con 20 $).


## 2. Build verificado

**Vigente (6-dic, tras la revisión; CI run 47634010660):** mainnet **360.504 B**, sha256
`339619639b004d3598aa2428e25a287d49ad8f85406a6c847016e9269d009a17`; devnet 331.392 B, sha256
`e81d2dab0cbe8afff25e5ba96e36f69740e0fc480aa7c56b30a0928ac037ec35` (desplegado en `3cUV…` el 6-dic,
`programa/pruebas/upgrade-devnet-2026-12-06-revision.json`). La tabla de abajo es la del primer borrador (ya NO se usa).

Histórico (CI run 47594370055, commit 441a3df):

| | devnet | mainnet |
|---|---|---|
| bytes | 330.568 | **359.632** |
| sha256 | `c787db1c7b2ab4d88eddf93424f97f5c9cb6fa09990dfefc0b6bf810cc364d0a` | `180678a1ac463fe421e3585a77ced9c11728721dc8e3b89fac015e43dc16013f` |

El binario **devnet** de esta tabla es BYTE A BYTE el que ya está corriendo en `3cUVpJ7A…` (se comprobó: mismo
sha256 que `programa/pruebas/upgrade-devnet-2026-12-05-v2.json`). Es decir: lo que se ha probado en devnet hoy
(108/108 + 98/98) es exactamente la lógica que llevaría el binario de mainnet (`mainnet rebuild is byte-identical`
confirmado por el propio CI), solo cambia qué mint USDC lleva fijado y el program id.

## 3. Coste en SOL — MEDIDO (6-dic 09:39 UTC, getMinimumBalanceForRentExemption en mainnet, binario 360.504 B)

- ProgramData 1,83223916 + programa 0,00083312 + config 0,00128524 + ATA de tesorería 0,00148844 = **1,83584596 SOL de depósitos**.
- + comisiones de las 3 firmas 0,000032 = **1,83587796 SOL salen de 7Z2r** (el buffer del paso A, 1,83219852, vuelve en el paso B).
- **Saldo mínimo exacto en 7Z2r: 1,8365282 SOL → tener 1,84 SOL.** Servidor 8YfL: enviar 0,007 SOL (comisiones de 418 escrituras).
- Tabla completa: `docs/revision-contrato-colateral.md` §5.

### 3b. Estimación del primer borrador (sustituida por la medida de arriba)

Referencia real medida el 3-dic (antes del colateral): binario mainnet 294.904 B → renta ProgramData 1,498991160 SOL
(`despliegue/sin-custodia/mainnet/estado.json`). El binario de HOY es 359.632 B (+21,96 %). Escalando linealmente
(la renta de una cuenta es ~proporcional a su tamaño, el overhead fijo es pequeño):

- ProgramData (renta, permanente mientras exista el programa): **≈1,83 SOL** (antes 1,499; +≈0,33 SOL por el colateral).
- Programa (36 B) + config + ATA USDC de tesorería: igual que el 3-dic, ≈0,0028 SOL (no cambia con el tamaño del binario).
- **Total que debe tener 7Z2rNew3tcNVBdj4sKFKeGf6EUJVUiZbMTgPPTJSuwUS antes de empezar: ≈1,85 SOL** (margen sobre 1,83 + 0,003 de fees; recomendado 2 SOL para no quedarse corto por 1–2 lamports de redondeo).
- Servidor (8YfL…, solo paga comisiones de escritura del buffer, nunca custodia el depósito): ≈0,007–0,008 SOL (casi
  igual que el 3-dic; el buffer crece un poco más, unos pocos cientos de escrituras más de 864 B).
- Esta cifra de 1,83 SOL es una ESTIMACIÓN por escala; antes de que Redox firme, el servidor debe volver a correr
  `sides_sin_custodia.cjs` en modo `--dry-run`/preparar con el binario nuevo para medir la renta exacta (una llamada
  RPC, sin firmar nada) y actualizar este número.

## 4. Plan de upgrade (reutiliza el diseño "sin custodia" ya probado, con el binario nuevo)

El diseño de 3 páginas de firma (A: Redox crea+llena el buffer con su wallet · B: Redox firma el deploy con nonce
duradero + firmas parciales del programa · C: Redox firma configure + crea la ATA de tesorería) está DISEÑADO,
ENSAYADO 10/10 en devnet real y DOCUMENTADO en `proyectos/sides/despliegue/sin-custodia/README.md`. Lo que cambia
hoy respecto al 3-dic es solo el binario (ahora con colateral) y sus cifras de renta (§3). Pasos para que el
servidor prepare las páginas (nada se ejecuta todavía):

1. Servidor: `node sides_sin_custodia.cjs preparar --red mainnet --so out/sides_escrow_mainnet.so --sha256 339619639b004d3598aa2428e25a287d49ad8f85406a6c847016e9269d009a17`
   (descarga el artefacto del run 47634010660 —o el del último commit de main que toque programa/, con el mismo sha256—, mide la renta real, genera las 3 transacciones sin firmar).
2. Servidor: `node generar_paginas.cjs --red mainnet --desplegar` → URL pública de las 3 páginas en Vercel
   (consume 1 proyecto del cupo Vercel, no cuenta como deploy de sides-preview/sides-app).
3. Redox revisa la página 1 (debe decir claramente "deploy del programa de escrow, red mainnet, cuenta 7Z2r…,
   solo paga gas + el depósito de renta", nunca un importe oculto) y firma cuando quiera.
4. Igual que el 3-dic: A → servidor escribe el buffer → B y C los firma Redox → servidor cierra el nonce y
   comprueba 10/10 (operator/árbitro/tesorería/comisiones/plazos/no pausado/upgrade authority = 7Z2r).

**Quién es la autoridad de upgrade en mainnet, al terminar: 7Z2rNew3tcNVBdj4sKFKeGf6EUJVUiZbMTgPPTJSuwUS (la wallet
de Redox), no el servidor.** Solo esa wallet puede pausar el escrow, rotar operator/árbitro/tesorería o subir un
nuevo binario después. El servidor nunca tiene esa llave.

## 5. Compatibilidad con anuncios/pedidos existentes

- La app ya probado (HECHOS-APRENDIDOS 5-dic): un **cliente nuevo** (con las 2 cuentas de colateral) funciona contra
  un **binario antiguo** sin colateral (Anchor ignora cuentas extra al final → remaining_accounts); un cliente
  antiguo contra el binario nuevo SÍ falla si faltan cuentas (por eso el código de la API se despliega siempre
  justo después del upgrade del programa, nunca antes).
- Mainnet hoy no tiene ningún programa en `D6xp…` ni ningún pedido u anuncio real: no hay compatibilidad retro que
  resolver, es un despliegue desde cero. El riesgo de compatibilidad solo existe para devnet (ya resuelto: el
  upgrade de devnet y el despliegue de la API fueron en el mismo PR).

## 6. Release de la app principal (sides-app / sides-main), aparte del programa

Para que la app principal use este programa y estas reglas hace falta, ADEMÁS del deploy del programa (§4):
1. **Base de datos `sides-main` al día** (§6.1). No basta con `schema_v19_collateral.sql`: `release` se quedó en la v13 y el
   código de `main` lee, por ejemplo, `orders.fee_network_usdc` (v14) en cada pedido.
2. Variables en el proyecto Vercel `sides-app`: `SIDES_PROGRAM_ID=D6xp…`, `SIDES_TREASURY`, `SIDES_OPERATOR_KEY`,
   `SIDES_ARBITER_KEY` (igual que el resto del escrow mínimo, documentado ya en `M1` de CEREBRO.md) y
   `SIDES_COLLATERAL=1` (nueva; sin ella el colateral queda apagado en producción aunque el programa lo soporte).
3. Mover la rama de release de sides-main al commit probado de esta rama (igual mecanismo que `desplegar_sides_main.py --marcar-probado`).
4. Nada de esto se ha tocado hoy: la app principal (sides-app) sigue en "Coming soon" sin programa configurado.

### 6.1 Qué esquemas le faltan a `sides-main` (23-dic, lado de Vacas)

`release` (3-dic) solo trae los esquemas hasta la v13. De ahí a `main` hay **17 ficheros: v14 a v30, en orden de número**. Lo que tenga
ya aplicado `sides-main` lo dice esta consulta, que solo lee:

```sql
with c(v, t, col) as (values
  ('v13','orders','release_at'), ('v14','orders','fee_network_usdc'), ('v16','custody_inbound','msg_key'), ('v17','custody_tasks','action'),
  ('v18','listings','luma_evt'), ('v19','listings','collateral_usdc'), ('v20','offers','amount_usdc'), ('v21','feedback','body'),
  ('v22','offers','order_id'), ('v23','feedback','point'), ('v24','feedback','track'), ('v25','listings','draft'),
  ('v26','event_votes','vote'), ('v27','points_ledger','points'), ('v30','listings','paying_order'), ('v31','profiles','luma_email'))
select v, exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.t and i.column_name = c.col) as aplicada from c
union all select 'v15', coalesce((select numeric_scale = 6 from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'fee_buyer_usdc'), false)
union all select 'v28', exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'points_attend_once')
union all select 'v29', exists (select 1 from pg_constraint where conname = 'chat_messages_room_check' and pg_get_constraintdef(oid) like '%dm%')
union all select 'v32', coalesce((select prosrc like '%2 days%' from pg_proc where proname = 'rl_hit' and pronamespace = 'public'::regnamespace), false)
order by 1;
```

Ensayado en una base local (PGlite, no en Supabase) que parte de los esquemas de `release` con anuncios y un pedido pagado:

| Caso | Resultado |
|---|---|
| v14 a v30 en orden | Sin errores. El pedido antiguo queda con cargo de red 0 |
| Los 17 otra vez, sin uso entre medias | Sin errores y sin cambios |
| Los 17 otra vez, **con la app ya en uso** | Fallan v16 (anuncio en `claim`) y v22 (pedido en `refund_due`). Aplicar solo los que falten, nunca toda la lista otra vez |
| Sin v21, v23 y v24 (feedback, solo app de pruebas) | El resto entra sin errores |
| Sin v20, v22 y v30 tampoco | El resto entra sin errores, pero **no vale para abrir**: ver la v30, debajo |

Cada fichero, en una sola transacción: v16 y v22 quitan una regla y la vuelven a poner, y si fallan a medias la tabla se queda sin ella.

**La v30 es obligatoria antes de abrir con dinero real**, aunque su cabecera diga «nunca en sides-main». Las protecciones de #759 la
necesitan: sin ella, un pago que llega cuando el pedido ya ha caducado deja el pedido en `expired` y el anuncio en `sold`, así que el
comprador ha pagado y no tiene entrada. Con ella, el pedido queda en `paid`. Probado con el código real de `api/orders.js`.

**La v32** (`schema_v32_daily_limits.sql`, #761) va en las dos bases cuando se una esa PR: hoy los límites «por día» se borran a las 2 horas.

**La v31** (`schema_v31_profile_link.sql`, #585) es del correo enlazado con código. Va primero en la base de pruebas. No admite dos cuentas
de wallet con el mismo correo: si ya las hubiera, no se aplica y no cambia nada. Con el código de `main` no debería haber ninguna,
porque esas cuentas nacen sin correo. Se comprueba antes con esta consulta, que solo lee y tiene que salir vacía:

```sql
select email, count(*) from public.profiles where privy_did like 'wallet:%' and email is not null group by email having count(*) > 1;
```

La v31 y la v32 entran en cualquier orden después de la v30 y se pueden repetir con datos (ensayado en PGlite, no en Supabase).

**Por decidir (Redox):** las cabeceras de v20 y v22 también dicen «nunca en sides-main», pero el contrato final lleva las ofertas y la app
principal las enciende con `SIDES_INBOX=1` y `SIDES_OFFERS=1` (#743). Para encenderlas hacen falta las dos.

## 7. Pruebas con dinero real (tope 20 $, solo tras la firma de Redox)

`programa/scripts/plan_pruebas_mainnet.py` ya cubre 4 casos (retirada de queja, reparto 50 %, queja ganada por el
comprador, swap+compra) con comprador/vendedor de prueba y tope duro de 20 $ codificado. **No cubre colateral
todavía** (los 4 casos son sin bono): antes de usarlo con dinero real conviene añadir un 5º caso con colateral de
5 USDC (el mínimo nuevo) sobre un anuncio de ≥5 $, para probar el reparto 50/50 real en mainnet dentro del mismo
tope de 20 $. Pendiente de escribir ese caso 5 (no es código complejo: mismo patrón que los otros 4, con
`collateral=prepare`/`submit` antes de comprar) — lo puedo añadir si Redox quiere antes de la firma.

## 8. Resumen para firmar

Lo único que falta para que Redox pueda firmar el despliegue de mainnet (6-dic, tras la revisión):
(a) el coste ya está medido: **1,84 SOL en 7Z2r** (salen exactamente 1,83587796; casi todo es depósito de renta) + **0,007 SOL a 8YfL**;
    el servidor lo vuelve a medir al preparar las páginas (paso 1 de §4, sin firmar nada) por si cambia la renta de la red;
(b) decir cuándo generar las páginas de firma (paso 2–3 de §4);
(c) recomendado, no bloqueante para las pruebas propias ≤ 20 $: revisión externa humana antes de abrir a terceros, y añadir el caso 5
    (colateral 5 USDC) a `plan_pruebas_mainnet.py` (§7).
Nada de esto mueve fondos hasta que él firme la página 1.
