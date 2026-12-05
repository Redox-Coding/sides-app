# Compra estilo TicketSwap · My tickets, quejas y cobro (2-dic-2026)

Diseño pedido por Redox (`DISENO-COMPRA-TICKETSWAP.md` en las notas privadas). Código: `web/tickets.js` (UI), `api/orders.js` (`report`, `evidence`, `qr_open`), `api/admin.js` (`view=case`), `api/listings.js` (topes de vendedor nuevo), migración `supabase/schema_v13_tickets.sql`.

## Flujo
1. **Pagar.** El dinero queda bloqueado en el escrow (devnet) y la entrada aparece en **My tickets** (antes «Orders»). Ya no hay paso «¿funcionó el QR?».
2. **My tickets.** Activas y pasadas. Cada entrada: QR grande y botón de pantalla completa, datos del evento con cómo llegar, estado del dinero en palabras sencillas («Seller gets paid 24 h after the event unless you report a problem») y, plegado, el detalle técnico.
3. **Sin conexión.** El QR de cada entrada activa se guarda en el móvil (IndexedDB `sides-tickets`, clave perfil:pedido) en cuanto se sincroniza, sin contar como apertura. Al cerrar sesión se borra. La app (service worker) y la entrada se abren sin internet.
4. **Registro de aperturas.** Cada vez que el QR se muestra (página de la entrada, como mucho 1 cada 2 min, y pantalla completa siempre) se manda `POST /api/orders?action=qr_open` con la hora del móvil. Sin conexión va a una cola (`localStorage.sides_qrq`) que se envía al volver; el servidor guarda su hora y la del móvil (Admin marca «offline, sent …» si llegó >90 s tarde).
5. **Cobro.** Si nadie se queja, el escrow paga al vendedor al llegar `release_at` (fin del evento + 24 h, leído del contrato al pagar). Ejecutor: cron del servidor **cada hora** (`proyectos/sides/tools/sweep_horario.py`, minuto 25) + el cron diario de Vercel (06:10 UTC) de respaldo.
6. **⚠️ Report a problem** (hasta `release_at`): motivo de lista + texto + foto opcional → el comprador firma `open_dispute` (una aprobación en su wallet de Dentro) → dinero congelado en el contrato. `evidence_due` = +72 h (el vendedor aporta pruebas: texto + foto), `review_due` = +7 días (plazo de Dentro). La red de seguridad del contrato (reembolso íntegro a los 30 días del congelado) sigue igual.
7. **Admin** (`#admin/<pedido>`): plazos, pruebas de ambas partes con fotos, el QR vendido, todas las aperturas del QR (con horas relativas al fin del evento), historial de quejas del comprador (perdidas) e historial del vendedor. Decide con los botones de siempre: reembolso, pago o reparto (`resolve_dispute` firmado por el árbitro).

## Anti-abuso (decisión)
- Queja **perdida** = Dentro paga el 100 % al vendedor (`resolution.complaint = "lost"`; `"won"` = reembolso, `"split"` = reparto). Retirar la queja uno mismo («ya funciona») no cuenta.
- Con **2 o más perdidas**, la queja nueva **sigue congelando** el dinero pero **exige foto** y llega a Admin marcada «Repeat complainer».
- Por qué no «sin congelar»: el programa solo deja congelar con la firma del comprador y `auto_release` lo puede lanzar cualquiera al vencer el plazo; si no se congela, Dentro no puede devolver el dinero aunque el comprador tenga razón. Congelar + marcar protege al comprador honrado y el coste para el vendedor es esperar como mucho 7 días.
- Límite extra: 6 quejas al día por cuenta.

## Vendedores nuevos
Sin tope para vendedores nuevos (retirado el 4-dic por decisión de Redox: mercado libre). Tampoco hay topes de precio por pedido ni de escrow abierto (`SIDES_MAX_ORDER_USDC` / `SIDES_MAX_OPEN_USDC` por defecto 0 = sin tope, Redox 4-dic). Solo queda el límite anti-spam de 50 anuncios vivos por usuario.

## Límites
- Sin el organizador no se sabe si el QR entró por la puerta; las aperturas prueban que el comprador lo tuvo y cuándo lo miró, no que lo usara.
- La hora del móvil (aperturas sin conexión) la pone el comprador: Admin ve también la hora de llegada al servidor.
- La primera sincronización tras abrir la app sin conexión puede tardar; la entrada y el QR salen igualmente de la copia local. Las aperturas sin conexión se envían la siguiente vez que la app arranca con internet.

## Fecha de referencia de los side events (3-dic, Redox)
- La entrada de un **side event** usa la fecha del propio side event, no la del evento principal: `api/_catalog.js` `SIDE_WHEN` (día + zona horaria; espejo `day`/`tz` en `web/app.js`). El `event_end` del escrow es el **final de ese día en hora local (23:59:59)**, así un cambio de hora el mismo día no mueve el cobro. Entradas del evento principal: fin del evento (`EVENTS[].end`).
- Cobro del vendedor = `event_end` + 24 h (`release_delay` del programa, sin cambios). `orders.release_at` se rellena al crear el pedido y se relee de la cadena al pagarse. My tickets muestra la fecha y hora exactas («Seller gets paid on …», con zona horaria).
- Prueba offline: `node tools/probar_fechas_side.js` (horario de verano, otras zonas, espejo web = servidor).

## Entradas en custodia (General Admission, 4-dic)
Si la entrada la guardaba Dentro (custodia automática), al pagar pasa al comprador y aparece aquí: el QR como cualquier otro; un PDF, pase Wallet o enlace de reclamación en un recuadro «Your ticket is here» / «Your ticket is ready to claim» (guardado en el móvil, también sin conexión). Si el pedido se reembolsa vuelve al vendedor y desaparece de este móvil. Detalle: [custodia-automatica.md §2c](custodia-automatica.md).

## Visitantes sin cuenta (4-dic, Redox)
- Sin sesión, el mercado muestra los **anuncios reales** (`GET /api/listings`, lectura pública) en vez de los de ejemplo; los de ejemplo
  solo salen si no hay ningún anuncio real (web/visitor.js). Esa lectura NO lleva client_id, wallet de cobro, QR, email de custodia ni
  detalle de custodia; del vendedor solo id, nombre, alta y valoraciones (comprobado en tools/probar_entrega_custodia.js).
- Comprar, ofertar, guardar, chatear, alertas y vender abren el inicio de sesión con un mensaje claro («Sign in to buy», «Sign in to
  make an offer», «Sign in to save tickets», «Sign in to chat», «Sign in to get alerts», «Sign in to sell») y sin la vía «demo».
  El servidor ya exigía sesión en todas esas acciones (`requireUser`). Sin Privy (demo local) todo sigue como antes.

## Dos flujos de custodia (5-dic, Redox)
- **Flujo A (Luma / web del evento)**: en el checkout el comprador escribe **su correo en esa plataforma**; tras pagar, My tickets muestra
  «Dentro is transferring your ticket» → «Sent to <correo> on Luma» con los pasos para reclamarla («Claim Your Tickets», cualquier cuenta).
  Se puede cambiar el correo mientras no se haya transferido. No hay fichero ni enlace: la entrada pasa a su cuenta de la plataforma.
  Avisos también en el chat del pedido.
- **Flujo B (archivo)**: igual que las entradas en custodia de antes (QR limpio regenerado, PDF o pase; guardado en el móvil). Si se
  reembolsa, Dentro borra el archivo.
- Detalle: [custodia-dos-flujos.md](custodia-dos-flujos.md).
