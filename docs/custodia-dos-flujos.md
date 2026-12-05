# Custodia en dos flujos (5-dic-2026, Redox)

Modelo definido por Redox (audio 5-dic): **la forma más fiable posible de custodiar las entradas de verdad mientras el anuncio está
activo, todo automático.** Dos caminos según cómo tenga el vendedor la entrada. Código: `api/_flows.js` (+ `api/_custody.js`,
`api/listings.js`, `api/orders.js`, `api/admin.js`), `web/flows.js`. Migración: `supabase/schema_v17_custody_flows.sql`.

| | **Flujo A · «In my account»** | **Flujo B · «As a file»** |
|---|---|---|
| Cuándo | La entrada vive en una cuenta ligada a un correo (Luma; la web del propio evento) | QR suelto, PDF o pase de Wallet |
| Al publicar | El vendedor elige la plataforma y da **su correo en ella** (para devolvérsela) | Sube el archivo (PNG/JPG con QR, PDF, .pkpass; máx. 1,5 MB) |
| Custodia | El vendedor la **transfiere dentro de la plataforma** a la dirección única del anuncio; Dentro la **acepta** y pasa a ser de Dentro | Dentro guarda el archivo privado (bucket `qr`, `custody/<anuncio>/upload-*`) |
| En venta | Cuando Dentro ya la posee (`custody=held`) | Al instante (`held`) |
| Venta | El comprador da **su correo** en el checkout; Dentro la **transfiere en la plataforma** a ese correo | My tickets: QR limpio regenerado (nunca la captura original) / PDF / pase |
| Cancelación | Dentro la **transfiere de vuelta** al correo del vendedor | Se **borra del servidor** (el vendedor ya tiene la suya) |
| Reembolso | Si aún no se transfirió al comprador: se cancela y vuelve al vendedor. Si ya se transfirió: **no se puede recuperar** → aviso al admin | Se borra; el comprador deja de poder abrirla |
| Lo que nunca pasa | Reenviar el correo original o su enlace a nadie | — |

## 1. Cómo funciona Luma de verdad (investigación 5-dic, fuentes primarias)

- **Transferir no es universal: lo activa el organizador y solo existe en Luma Enterprise.** help.luma.com/p/ticket-transfer:
  «Ticket transfer is currently only available on our Enterprise plans». Comprobado en vivo (5-dic, páginas públicas sin
  registrarse): el JSON de la página trae `ticket_transfer_enabled` → **true** en Solana Breakpoint 2027
  (`evt-7SkJQFspr9hB090`, de pago, «Tickets are nonrefundable but transferable») y **false** en 5 side events gratuitos
  (`evt-kvMGnAA26YLFZia`, `evt-SdWPSRfMW6umyEv`, `evt-bOoUtfUgBuowjo7`, `evt-ElwPjfMerO6dWGN`, `evt-3eITaoTdHlpbLoA`). También
  sale en `api.lu.ma/event/get?event_api_id=…`. ⇒ **El flujo A en Luma solo sirve para eventos con transfer activado**
  (típicamente conferencias de pago tipo Breakpoint). Los side events gratis de Luma **no se pueden transferir**: se quedan en la
  cesión de QR que ya existe (flujo B para side events).
- **Cómo lo hace el invitado**: página del evento → su entrada → **Transfer** → elegir entradas → correo del destinatario →
  **Complete Transfer**. El destinatario recibe un correo con **«Claim Your Tickets»**; inicia sesión en Luma **con cualquier
  cuenta** («You can use any account, not only the one the email was sent to»), responde las preguntas de registro y la entrada
  pasa a su cuenta.
- **El titular anterior conserva la entrada hasta que se reclama**: «The tickets stay yours until they're claimed… you can still
  use them in the meantime. If a ticket is checked in, refunded or canceled before it's claimed, the transfer ends.» Una entrada
  pendiente de reclamar no se puede enviar a otro. Al reclamarla, la anterior queda **invalidada** (help.luma.com/p/managing-your-guest-list:
  «Invalidated tickets… the guest transfers their ticket»; el escáner dice «no longer valid»; la API expone
  `is_ticket_key_invalidated`). ⇒ **Hasta que Dentro reclama, el vendedor puede seguir usándola**: por eso el anuncio no sale a la
  venta hasta que Dentro la acepta (estado `claim`), y por eso conviene reclamar en minutos (automatización).
- **Quien tenga el enlace puede reclamarla** («Anyone with the claim link can claim the tickets»): el enlace es un secreto. Dentro
  lo guarda en un fichero privado y **nunca** lo entrega (ni al comprador ni al vendedor).
- **Correos**: códigos de acceso y de cuenta desde **support@luma.com** (asunto «123456 is your Luma sign-in code»); notificaciones
  de eventos desde **noreply@luma-mail.com** (help.luma.com/p/not-receiving-emails). El remitente exacto y el asunto del correo de
  transferencia **no están verificados** con uno real. Hay recordatorios si no se reclama y confirmación al remitente cuando se
  reclama.
- **Login**: correo + código de 6 dígitos (o contraseña opcional, teléfono, Google/Apple, passkey). Con 2FA activado pide además
  TOTP. Algunas acciones «sensibles» piden **Confirm Access** con código (exportar datos, cambiar el acceso, cobros; no se menciona
  transferir). ⇒ El login de la cuenta de Dentro se puede automatizar leyendo el código del buzón de custodia.
- **API oficial**: `public-api.luma.com` (OpenAPI de 75 rutas, revisada 5-dic) es **solo para organizadores** (Luma Plus, clave por
  calendario): eventos, invitados, entradas, cupones… **No hay transferir ni reclamar como invitado.** Solo sirve si Dentro fuera
  coorganizador del evento.
- **Organizador**: no puede cambiar el correo de un invitado (va ligado a su cuenta); la vía es añadir el correo nuevo y quitar la
  entrada al antiguo (help.luma.com/p/updating-guest-information). Muchos eventos sin transfer piden escribir al organizador
  (Breakpoint: «email breakpoint@solana.org»).
- Términos de Luma (luma.com/terms, revisados por búsqueda de texto): sin cláusula explícita sobre reventa ni uso automatizado;
  sí pueden suspender cuentas. Riesgo de bloqueo de la cuenta de Dentro si automatizamos mucho: volumen bajo y humano en la cola.

### Otras plataformas comunes en eventos cripto (resumen)

| Plataforma | ¿Transferir a otro correo? | ¿El anterior pierde el acceso? | Encaje en Dentro |
|---|---|---|---|
| **pretix** (Devcon, muchas conferencias europeas) | El titular del pedido cambia nombre/correo del asistente con el enlace del pedido (si el organizador lo permite) | **No**: el comprador original conserva el enlace del pedido y puede volver a cambiarlo; cambiar el secreto no revoca el anterior (docs.pretix.eu, API orders) | A con riesgo de re-cambio; o B (PDF) |
| **Eventbrite** | No entre cuentas: se edita el pedido (nombre+correo) y el nuevo asistente recibe un correo para reclamar | **No**: «This does not remove the ticket from your Eventbrite account» (support.eventbrite.com, Transfer tickets…) | Custodia débil; B (PDF) + escrow |
| **DICE** | «Send ticket to a friend» solo en la app y solo a otra cuenta DICE identificada **por teléfono**; el organizador puede desactivarlo y hay hora límite | Sí (la entrada se mueve de cuenta) | A no encaja con correo: Dentro necesitaría una cuenta DICE con número propio |
| **TOKEN2049** (sistema propio) | e-ticket al correo nominado; cambios por portal/formulario | Sin verificar | A como «event» (tarea manual del admin) |
| **TicketSwap SecureSwap** (referencia) | Con el organizador integrado: **invalida el código original y emite uno nuevo** al comprador | Sí | Es lo ideal; exige acuerdo con cada organizador (fuera de alcance) |

Fuentes: help.luma.com/p/ticket-transfer, /p/managing-your-guest-list, /p/updating-guest-information, /p/external-check-in-integration,
/p/check-in, /p/signing-in, /p/not-receiving-emails, /p/confirming-sensitive-actions, /p/merging-luma-accounts, /p/mobile-wallet-passes,
docs.luma.com (getting started) + public-api.luma.com/openapi.json, luma.com/pricing, luma.com/solana-breakpoint-2027 (JSON público),
support.eventbrite.com «Transfer tickets to someone else», dicefm.zendesk.com «How to send tickets to a friend»,
help.ticketswap.com «What is SecureSwap», docs.pretix.eu (API orders), y las de docs/custodia-automatica.md §1.

## 2. Estados y piezas

`listings.custody`: `send` (esperando) → `claim` (A: llegó la transferencia verificada; Dentro la está aceptando; **no** está a la
venta) → `held` (Dentro la posee; a la venta) · `review` (algo no cuadra). Columnas nuevas: `custody_flow` (`platform`|`upload`;
NULL = anuncios anteriores, que siguen con la entrega de ficheros de §2c de custodia-automatica.md), `custody_platform`
(`luma`|`event`), `return_email` (privado). `orders.ticket_email` (privado: comprador y Dentro).

**Cola `custody_tasks`** (solo flujo A): `claim` (aceptar del vendedor) · `deliver` (enviar al comprador) · `return` (devolver al
vendedor); estados `pending → working → done | failed` (+ `cancelled`). Índice único: una tarea viva por (anuncio, acción, pedido),
así un reintento nunca transfiere dos veces. Quién las hace:
1. **Trabajador automático** `tools/custodio_luma.py` (copia en proyectos/sides/tools/), **apagado**: exige
   `SIDES_LUMA_AUTOMATION=1` en el proyecto de Vercel **y** `LUMA_WORKER_ENABLED=1` en `~/.config/chain-detective/sides/luma-worker.env`.
   Por defecto `--simular` (solo lista lo que haría). Endpoints: `GET /api/listings?custody_tasks=1`, `POST ?custody_task=working|done|fail`
   con el secreto del webhook; tras un claim informa `ref` (página del evento en la cuenta de Dentro) que luego usan deliver/return.
2. **Admin › Transfers** (pestaña nueva): cada tarea con el enlace de reclamación (claim) o el correo destino, y botones **Done**,
   **Couldn't** (motivo) y **Retry**.
3. **App de pruebas**: los tickets de ejemplo (correo simulado) los acepta/transfiere el «simulator» al momento, para poder probar todo
   sin tocar Luma.

**Avisos**: al comprador por el chat del pedido («Dentro is transferring your ticket on Luma to …» y «Done: … claim it»), en My tickets
(estado de la transferencia, cambiar correo mientras no se haya hecho) y al vendedor en su ficha (pasos, «Dentro is accepting it»,
«Dentro owns the ticket») y en «Returned to you» («Sent back to … on Luma» / «Still in your Luma account» / «File deleted from Dentro»).

**Casos límite cubiertos** (tests): cancelar mientras Dentro la acepta → se cancela el claim (sigue siendo del vendedor); si el claim
termina después de cancelar → se crea la devolución; reembolso antes de transferir → se cancela la entrega y se devuelve; reembolso
después → tarea `return` fallida «already_transferred_to_buyer» para el admin; correo del comprador cambiado → la tarea se reorienta;
una dirección de Dentro nunca vale como correo de vendedor/comprador; el mismo ticket no puede estar subido y enviado por correo a la vez
(misma huella).

**Flujo B también para side events**: al cancelar un anuncio de QR de side event (sin vender) se borran del bucket su QR limpio, el
recorte y la captura (antes se quedaban).

## 3. API

- `POST /api/listings` (Main ticket): `flow:"platform", platform:"luma"|"event", return_email` · `flow:"upload", ticket_file:<data URL>, ticket_name`.
  Errores: `bad_return_email`, `bad_platform`, `bad_flow`, `ticket_file_type`, `ticket_file_too_big` (413), `ticket_unreadable`/`qr_*` (422), `ticket_duplicate` (409).
- `POST /api/orders {listing_id, ticket_email}`: obligatorio en flujo A (`ticket_email_needed`). `POST /api/orders?action=ticket_email {id,email}`:
  cambiar destino hasta que se transfiera (`ticket_already_transferred`, `transfer_in_progress`).
- `GET /api/orders?id=` → `custody_ticket` con `flow:"platform"`, `transfer:{state: need_email|pending|working|failed|done, to, at, by}`, sin ficheros ni enlace.
- `GET /api/admin?view=transfers` · `POST /api/admin {action: transfer_done|transfer_failed|transfer_retry, task_id, reason?}`.

## 4. Pruebas
- `node tools/probar_flujos.js` — 24 casos offline (B: subir QR/PDF/pase, duplicados, ficheros malos, venta, cancelación y reembolso con
  borrado, side event; A: alta, simulador, claim real pendiente + admin, entrega sin ficheros, correo del comprador, cancelaciones,
  reembolsos antes/después, idempotencia, trabajador con y sin la variable; legado intacto).
- E2E Playwright (móvil 390 + escritorio 1280): `proyectos/sides/auditoria/capturas-dos-flujos/e2e_dos_flujos.py`.

## 5. Qué falta para que A sea automático de verdad (Luma)

**5-dic tarde (Redox, firme): NO se usa Gmail.** El buzón de custodia es Proton (`getdentro@proton.me` por hydroxide) y Dentro **solo
admite eventos de Luma** ([luma.md](luma.md)). La migración a Gmail queda retirada (el lector conserva el modo Gmail, sin usar). Con Proton
el DKIM del correo no se puede comprobar, así que el anuncio sale a la venta cuando la **aceptación en Luma está confirmada** (puerta
`SIDES_LUMA_CLAIM_GATE`, luma.md §3) y la señal de Proton/DKIM queda como secundaria. El flujo lo decide Luma, no el vendedor
(transferencia activada → A; desactivada → B con QR de Luma verificado).
1. **Cuenta Luma de Dentro** con `getdentro@proton.me` (crearla es una acción de Redox o con su permiso). El código de acceso lo lee
   `custodio_luma.py` del buzón Proton (`--comprobar-codigo` ya probado en solo lectura).
2. **Un ensayo real supervisado**: una entrada de un evento Luma con transfer activado (Breakpoint 2027, DAS NYC 2027) → transferir a la
   dirección del anuncio → ver el correo real (remitente, asunto) y fijar `SIDES_CUSTODY_RULES.luma` → ejecutar
   `custodio_luma.py --ejecutar --una <id>` mirando y ajustar los selectores marcados `VERIFY` y la comprobación «la veo en mi cuenta».
3. Encender `SIDES_LUMA_AUTOMATION=1` (Vercel) y `LUMA_WORKER_ENABLED=1` + cron `*/2`.
4. ~~Marcar en el catálogo qué eventos tienen `ticket_transfer_enabled`~~ HECHO: se lee de la página pública al publicar (luma.md).
Mientras tanto: el flujo A funciona **con la cola de Admin** (una persona hace la transferencia en Luma y pulsa Done) y el flujo B es
100 % automático.
