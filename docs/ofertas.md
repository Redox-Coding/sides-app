# Ofertas con el dinero bloqueado (8-dic-2026, app de pruebas / devnet)

Pedido de Redox (feedback 280de1d2): «las ofertas tienen que ser como en OpenSea: se bloquea el dinero de la oferta y si el vendedor
la acepta, se ejecuta la venta». Antes, aceptar una oferta solo bajaba el precio del anuncio para todos.

## Cómo funciona ahora

1. **Ofertar.** El comprador elige cantidad (mínimo la mitad del precio, por debajo del precio, nunca por debajo del colateral) y
   firma una transacción como en una compra: **oferta + 2,5 % de comisión de comprador + cargo de red de 0,05 $** quedan bloqueados en
   el escrow, en un pedido propio (PDA «order»). El vendedor recibe 💬 en la campana (una línea: «Diego A. offers $250 · General
   Admission»; el detalle al abrir la notificación).
   **9-dic (Redox): el cargo de red de 0,05 $ se cobra SOLO si la oferta se acepta.** Va en la misma bóveda del pedido (una transferencia
   SPL a la bóveda, en la misma transacción que create_offer); si no hay venta vuelve con todo lo demás (100 %).
2. **El vendedor acepta** (campana → «Accept $X» → **paso de confirmación** «Sell for $X?» con entrada, tu precio, oferta, lo que
   recibe y «no se puede deshacer» → «Yes, sell for $X»; 9-dic, feedback 03ff076d: nunca se vende con el primer toque): el servidor (operator, como en toda compra) ejecuta 'accept_offer' y,
   si el anuncio tiene colateral, 'lock_bond' en la misma transacción. Desde ese instante es una **compra normal**: anuncio vendido,
   entrada al comprador (My tickets / custodia), cobro del vendedor 24 h después del evento salvo queja, quejas y colateral igual.
   Las demás ofertas pendientes sobre ese anuncio se devuelven solas.
3. **Rechaza, caduca (24 h), el comprador la retira, o el anuncio se vende/retira:** 'cancel_offer' devuelve **todo** (oferta +
   comisión) a la wallet del comprador. Aviso en la campana (rechazada / caducada / vendido a otro). La caducidad la ejecuta el
   barrido del servidor (cada 5 min); en cadena, tras la caducidad **cualquiera** puede devolverla, aunque Dentro esté caído.

Un comprador solo tiene una oferta pendiente por anuncio (para cambiarla: retirar y volver a ofertar).

## 9-dic · Cargo de red solo si se acepta (cambio de contrato, SOLO devnet)

Decisión de Redox (9-dic): el cargo de red de 0,05 $ de una oferta se cobra únicamente si el vendedor la acepta.

- **Bloqueo:** la transacción de la oferta lleva create_offer + **una** TransferChecked de exactamente SIDES_NETWORK_FEE_USDC (0,05)
  de la cuenta USDC del comprador a la **bóveda del pedido** (PDA «vault» + order). El servidor lo comprueba antes de enviar
  (api/orders.js submit → hasExactNetworkFee con destino = bóveda) y la wallet del navegador también (privy-login/src/txguard.js: solo
  acepta esa bóveda si es la cuenta 6 de un create_offer del escrow en la misma transacción; el programa valida que es la PDA).
- **accept_offer** (offers.rs, compilado solo sin feature mainnet) recibe ahora también vault, treasury (has_one con el pedido) y
  token_program. Mueve a la tesorería lo que haya en la bóveda **por encima de precio + comisión de comprador**, con un máximo de
  MAX_OFFER_NET_FEE = 1 USDC. Después la bóveda queda exactamente como un pedido normal.
- **cancel_offer** no cambia: settle al 0 % da al comprador **toda** la bóveda (to_buyer = vault.amount − 0 − 0), cargo incluido.
- Ofertas hechas antes del cambio: sin extra en la bóveda → accept_offer no mueve nada.
- Orden de despliegue: primero la API (con el programa anterior las cuentas extra se ignoran y el extra vuelve al comprador al
  liberar), luego el upgrade del programa devnet.

**Para la revisión externa:**
- El extra se calcula con vault.amount: si alguien «dona» tokens a la bóveda de una oferta antes de aceptarla, hasta 1 USDC iría a la
  tesorería (pérdida del donante, no del comprador ni del vendedor). Alternativa más estricta para mainnet: guardar el cargo en el
  propio Order (cambia su tamaño) o pasarlo como argumento de create_offer.
- El operator sigue aceptando por el vendedor; con su clave robada, lo máximo extra que se puede mover es el cargo (≤ 1 USDC) a la
  tesorería configurada en el pedido.
- Mainnet sin cambios byte a byte (CI 9-dic: mainnet 360.504 B, sha256 339619639b00…9a17, «mainnet rebuild is byte-identical»,
  clippy 0). Devnet: 342.608 B, sha256 3933192b05e4…e7e4.

## Por qué hizo falta tocar el contrato (solo devnet)

El escrow anterior solo devolvía dinero sin firma del comprador por la vía de disputa (open_dispute la firma el comprador), y un pedido
sin disputa se paga solo al vendedor tras el evento (auto_release, ejecutable por cualquiera). Una oferta rechazada habría quedado
expuesta a pagarse al vendedor. Por eso: tres instrucciones nuevas en **programa/programs/sides_escrow/src/offers.rs**:

| Instrucción | Quién | Qué hace |
|---|---|---|
| create_offer(order_id, seller, price, event_end, expires_at) | comprador + operator | Igual que create_order, pero el pedido queda «en oferta»: refund_at = −expires_at (≤ 7 días) |
| accept_offer | operator (por el vendedor) | refund_at = 0 → pedido normal (antes de caducar y de la hora de liberación) |
| cancel_offer | comprador, operator o árbitro; cualquiera tras caducar | Todo al comprador (settle al 0 %, sin comisiones); razón 6 (cancelada) / 7 (caducada) |

Mientras refund_at < 0 todas las salidas antiguas siguen cerradas: open_dispute y auto_release exigen refund_at == 0,
resolve_dispute exige now < refund_at (imposible), lock_bond exige refund_at == 0 y refund_stale_dispute exige refund_at > 0
(comprobación añadida en el build devnet).

**Mainnet sin cambios, byte a byte:** el módulo y las tres instrucciones van con cfg(not(feature = "mainnet")), y en lib.rs solo se
añadió texto al FINAL de líneas existentes (Anchor guarda fichero y línea en cada error: insertar líneas cambiaba el binario aunque
tuviera el mismo tamaño). CI del 8-dic: mainnet 360.504 B, sha256 339619639b00…9a17, idéntico al revisado el 6-dic; «mainnet rebuild
is byte-identical»; clippy 0.

Devnet 3cUV… actualizado el 8-dic (binario 339.496 B, sha256 80b4f7fb…f9d8, ExtendProgram +10.240 B ≈ 0,026 SOL devnet; log en
programa/pruebas/upgrade-devnet-2026-12-08-ofertas.json). Pruebas en cadena: programa/scripts/pruebas_devnet_ofertas.cjs **34/34**
(bloqueo exacto, salidas antiguas cerradas, extraños/comprador no pueden aceptar, extraño no puede cancelar antes de caducar, aceptar
tras caducar falla, cualquiera devuelve tras caducar, aceptada = pedido normal con quejas, compras normales no se pueden cancelar
como oferta).

### Para la revisión externa pendiente (antes de llevarlo a mainnet)

- El operator acepta en nombre del vendedor (sin firma del vendedor), igual que ya avala vendedor/precio/fecha en cada compra. Con la
  clave del operator robada se podría aceptar una oferta pendiente: el comprador acabaría con un pedido normal al precio que él mismo
  ofreció, al vendedor que eligió, y con su derecho a queja intacto. No se mueve dinero a terceros.
- refund_at negativo como marca de «oferta» (sin cambiar el tamaño de Order: los pedidos abiertos siguen leyéndose).
- Lectores fuera de cadena: api/_chain.js parseOrder devuelve status "offer" y offer_expires_at; el barrido decodifica las razones 6 y 7.

## Piezas

- API: api/_offers.js (make / confirmed / decide / withdraw / refund / closeForListing / sweep), rutas POST /api/listings?offer=1 |
  decide | withdraw; orders.js (submit «offer» sin cargo de red, cancelar la firma, cerrar ofertas al vender); _escrow_sweep.js (paso
  1b ofertas + cancel_offer tras caducar para huérfanas). SIDES_OFFER_TTL_S solo para pruebas (por defecto 24 h).
- BD (SOLO pruebas): supabase/schema_v22_offers_escrow.sql — orders.state 'offer' (fuera del índice «un pedido vivo por anuncio»,
  así varias personas pueden ofertar), offers.order_id / expires_at / estado 'closed', notificación 'offer_expired'. Las ofertas
  viejas sin dinero quedaron 'expired'.
- Web: web/inbox.js (hoja «Make an offer» con lo que se bloquea, firma, «Withdraw offer» en la ficha, campana «Accept · sell now»).
- Simulador: las personas simuladas firman sus ofertas (tools/simular_mercado.js).
- Pruebas del backend con dinero de prueba real: tools/probar_ofertas_devnet.js.
- App principal: nada (sin SIDES_INBOX y el programa de mainnet no tiene estas instrucciones).

## 13-dic · Pujas de colección (dentro-seeker#18, Redox)

«Pujar» = «pago $X por cualquier entrada General Admission de Breakpoint», como las *collection offers* de OpenSea.

- **Solo** en eventos cuya entrada principal está en Luma con transferencia activada (catálogo LUMA_MAIN transfer:true: hoy
  Breakpoint y DAS NYC), y solo casan con anuncios cuya entrada **ya tiene Dentro** por esa transferencia (custody held, flujo
  platform, mismo evento de Luma). QR de side events, eventos fuera de Luma o sin transferencia: solo ofertas a un anuncio (arriba).
- **Sin dinero bloqueado** (api/_bids.js): el escrow escribe el vendedor en el pedido cuando el comprador paga, y una puja de
  colección aún no tiene vendedor; bloquearlo exigiría cambiar el programa. Así que la puja es una intención: al pujar se comprueba
  que la wallet tiene precio + comisión + cargo de red; cuando un vendedor acepta, su anuncio queda reservado **30 min** para ese
  comprador al precio de la puja (nadie más puede comprarlo: api/orders.js) y el comprador paga una compra normal con escrow.
- Si no paga a tiempo (o retira la puja ya aceptada) la puja queda «lapsed», el anuncio vuelve a la venta y se avisa a los dos;
  2 en 30 días bloquean sus pujas. Caducan a los 7 días (1/3/7/30 a elegir), nunca después del evento.
- Riesgo asumido: un vendedor puede aceptar y quedarse 30 min sin vender si el comprador no paga. Alternativa con dinero bloqueado =
  instrucción nueva en el programa (p. ej. create_bid sin vendedor + fill_bid que lo fija), solo devnet y con revisión externa.
- BD (solo pruebas): supabase/schema_v28_bids.sql. Sin la tabla todo responde bids_unavailable. Prueba: tools/probar_pujas.js (sin red).
