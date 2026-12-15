# Sin custodia no hay anuncio · El primero que paga se la lleva (15-dic-2026, issue #665)

Pedido de Redox en el buzón (92cf4ade, 92b95f9f). Código: `api/listings.js` (mercado), `api/_race.js` (cerrojo y reembolso),
`api/orders.js` (submit / finalize / `op: "refund"`), `api/_escrow_sweep.js`. Migración: `supabase/schema_v30_first_to_pay.sql`
(**solo BD de pruebas**; sin ella la regla B queda apagada y todo funciona como antes). Pruebas: `tools/probar_primero_paga.js`
(sin red) y el bloque «race» de `tools/probar_api_v10.js` (devnet, dos compradores de prueba).

## Regla A
El mercado público y Actividad solo muestran entradas en custodia (`custody = held`) o QR ya comprobados (`kind = qr`, activos).
«Mis anuncios» (`GET ?mine=1`) trae `custody_state`: `pending_custody` · `review` · `ready` (borrador con la entrada ya en
custodia: falta poner precio) · `live` · `sold` · `removed`.

## Regla B
- Varios compradores pueden abrir el pago a la vez (el índice único pasa a ser «un pedido PAGADO por anuncio»).
- El servidor manda a Solana la transacción firmada. Antes coge el cerrojo del anuncio (`paying_order`, `paying_until`):
  solo un pago en camino por anuncio. El resto recibe `409 someone_paying` (+ `retry_after`, la app reintenta) o
  `409 listing_sold` con `charged: false` (su transacción no se manda: no se le cobra nada).
- Si el pago en camino falla o caduca, el cerrojo se suelta (y caduca solo `paying_until`, si el servidor se cae).
- Si aun así llega un segundo pago al escrow (mandado fuera de Dentro): pedido `refund_due`, sin entrada, el vendedor no lo
  ve como venta y el barrido no lo libera. El comprador toca «Get my money back» → firma `open_dispute` → el servidor firma
  como árbitro `resolve_dispute(0)` → le vuelve precio + comisión del comprador. El cargo fijo de red (0,05 USDC) fue a la
  tesorería en el mismo pago y no vuelve por el escrow.
- Sin clave del árbitro: queda `refund_due` con `race.refund = "arbiter"` (pendiente para el árbitro). Con la queja ya abierta,
  si nadie decide en 30 días el escrow devuelve el 100 % solo (`refund_stale_dispute`).
- ⚠️ Límite del programa actual: si el comprador no toca «Get my money back» antes de fin del evento + 24 h, cualquiera puede
  ejecutar `auto_release` y el vendedor cobraría ese pedido (Dentro no lo hace). Arreglo propuesto, NO hecho: instrucción
  `operator_refund` en el programa para pedidos sin entregar.
