# Custodia automática de entradas (General Admission)

> **5-dic-2026 · modelo en dos flujos (Redox):** A «In my account» (Luma / web del evento: el vendedor transfiere la entrada
> dentro de la plataforma a la dirección del anuncio; Dentro la acepta, la transfiere al correo del comprador o la devuelve; nunca se
> reenvía el correo ni su enlace) y B «As a file» (QR/PDF/pase subido; se borra al cancelar). El pipeline de correo de este documento
> sigue siendo la detección de la transferencia del flujo A. Detalle, investigación de Luma y estados: [custodia-dos-flujos.md](custodia-dos-flujos.md).

Decisión de Redox (4-dic-2026): **una dirección de custodia por anuncio** (`t-<12 hex del id>@SIDES_CUSTODY_DOMAIN`) y
**verificación automática, nunca manual**: cuando el vendedor transfiere la entrada desde la web del evento a esa dirección, el
servidor detecta el correo, comprueba que es auténtico y pone el anuncio a la venta solo. Si algo no cuadra, el anuncio queda en
**«needs review»** con el motivo y **no se publica**.

## 1. Cómo se transfieren las entradas en los grandes eventos (investigación 4-dic, fuentes públicas)

| Evento (catálogo) | Plataforma / vía | ¿Transferencia «a un email»? | Qué recibe el destinatario | ¿Exige cuenta? | Automatizable |
|---|---|---|---|---|---|
| **TOKEN2049** (`token27`, Dubái 21–22 abr 2027; Singapur) | Sistema propio de BOB Group (portal «Manage your tickets» en partner.token2049.com) | Sí: las entradas son e-tickets enviados «al email nominado» (T&C §3.1). Cambios de titular/traslados vía portal o formulario con email + nº de entrada (p. ej. t2049.co/transfer tras el aplazamiento de Dubái 2026) | Un e-ticket por email (QR/PDF) desde el dominio de TOKEN2049. **Remitente exacto, asunto y si el QR va adjunto: sin verificar** (no hay correo real de muestra) | No para recibir el e-ticket (a confirmar) | **Detección 100 %** si el e-ticket llega firmado DKIM por token2049.com. El paso del organizador (formulario) puede tardar: no es inmediato |
| **ETHDenver** (`ethdenver27`) | Cuenta ETHDenver / wallet | **No**: «It is not possible to transfer your ticket to another person or out of the wallet where it was originally…» (support.ethdenver.com) | — | — | **No** (por eso en el catálogo ETHDenver es solo side events) |
| **Devcon** (Devcon 8 India) | Tienda pretix (devcon.org/tickets) | Sí para General Admission: «anonymous and transferable. Name/email can be changed using the link in your original Order Confirmation email». Descuentos y Daily India Pass no transferibles | Email de pretix al nuevo titular con la entrada (pretix adjunta normalmente el PDF/QR) | No | **Detección 100 %** (PDF/QR adjunto). Ojo: el comprador original conserva el enlace del pedido y **puede volver a cambiar el email** |
| **Devconnect** | App propia con wallet Para | No documentado | — | — | Sin datos suficientes |
| **Consensus** (CoinDesk, Miami 2027) | Registro CoinDesk (tipo Cvent) | Solo **pidiéndolo a registration@coindesk.com** antes del 5-abr-2027; badge personal con ID | Confirmación de registro al nuevo asistente | — | **No**: T&C §8.6 «no puedes revender en mercado secundario; lo adquirido ahí es nulo». Legalmente inviable para Dentro |
| **Permissionless** (Blockworks) | Registro Blockworks | Varios tipos «Non-transferable»; históricamente cambio de nombre pidiéndolo al organizador | — | — | **No** (manual vía organizador) |
| **Breakpoint** (Solana Foundation) | **Luma** (luma.com/solana-breakpoint-2027) | «Non-refundable but transferable · email breakpoint@solana.org» (manual por el organizador) | Si el organizador mueve la entrada en Luma: email de Luma con enlace para reclamarla | Sí (Luma, cualquier cuenta) | Detección sí; la entrada es un **enlace de reclamación** |

Plataformas genéricas (por si un evento las usa):

| Plataforma | Cómo transfiere | Email al destinatario | Cuenta | Qué se automatiza / qué no |
|---|---|---|---|---|
| **Tixr** | «Transfer» → email del destinatario | Asunto **«Ticket Transfer: [Event Name]»** con botón **Accept** (enlace) | **Sí, y con el MISMO email** al que se envió | Detección 100 %. **Aceptar** exige iniciar sesión en Tixr con ese email → con una dirección por anuncio haría falta una cuenta Tixr por alias. El vendedor **puede cancelar la oferta** hasta que se acepta |
| **Eventbrite** | No hay transferencia entre cuentas: se edita el pedido (nombre + email) | «Email prompting them to claim the ticket» | Para reclamar | Detección 100 %. La entrada **sigue en la cuenta del comprador original** (custodia débil) |
| **Luma** | «Transfer» (solo planes Enterprise) | Email con enlace para reclamar | Sí, **cualquier** cuenta Luma | Detección 100 %; reclamar con UNA cuenta de Dentro sería automatizable. La entrada sigue válida para el vendedor hasta que se reclama |
| **Tito** | «Re-assign» desde el email del pedido | Email «ticket gifted»: pide completar la entrada (enlace) | No | Detección 100 %; el titular del pedido podría reasignar otra vez |
| **pretix** | Cambio de datos del asistente con el enlace del pedido | Email con la entrada (PDF adjunto si el organizador lo activa) | No | Detección 100 %; mismo riesgo de re-cambio |
| **Cvent** | Sustitución por el organizador | Confirmación al sustituto | — | Solo el aviso; la sustitución es manual del organizador |

### Conclusión

- **Lo que se automatiza al 100 %**: detectar que la entrada ha llegado a la dirección del anuncio, comprobar que viene del
  sistema oficial del evento (dominio + firma DKIM) y del evento correcto, guardar la prueba en privado, evitar duplicados y
  publicar el anuncio. Vale para cualquier plataforma que avise por email (TOKEN2049, pretix/Devcon, Tito, Tixr, Eventbrite, Luma).
- **Lo que NO se automatiza (y por qué)**:
  1. **Aceptar/reclamar** cuando el correo es un enlace (Tixr, Eventbrite, Luma, Tito): exige iniciar sesión en la plataforma;
     Tixr además con el mismo email del alias. Hoy el pipeline guarda el enlace (privado) y publica; reclamarlo quedaría para un
     robot por plataforma (fuera de este alcance: no se crean cuentas en servicios externos).
  2. **Exclusividad**: en casi todas las plataformas el comprador original conserva el control del pedido (puede re-asignar,
     cancelar la oferta o seguir usando la entrada hasta que se reclama). Lo cubre el escrow: el dinero no llega al vendedor hasta
     24 h después del evento y el comprador puede abrir «QR didn't work».
  3. **Transferencias que hace el organizador a mano** (Consensus, Breakpoint por email, formulario de TOKEN2049): el correo
     final se detecta solo, pero el tiempo depende de una persona.
  4. **Entradas ligadas a wallet / no transferibles** (ETHDenver, Permissionless, descuentos de Devcon): imposible.
  5. **Consensus prohíbe la reventa** en sus términos: no debería venderse en Dentro.
- **Pendiente de verificar con un correo real** antes de abrir la custodia de cada evento: remitente exacto (dominio que firma
  DKIM), asunto y si trae QR/PDF o enlace. La lista blanca por evento es configurable sin tocar código (`SIDES_CUSTODY_RULES`).

Fuentes: token2049.com/terms-conditions (§3), token2049.com/dubai/announcement, x.com/token2049 (formulario de traslado),
support.ethdenver.com (artículo 43913289256987), devcon.org/en/tickets y /faq, consensus.coindesk.com/faq y /attendance-terms
(§1.4, §6, §8.6), blockworks.com/event/permissionless/faqs, solana.com/breakpoint/faq, luma.com/solana-breakpoint-2027,
fansupport.tixr.com (11083639, 11395549), Eventbrite Help 431834, help.luma.com/p/ticket-transfer, help.tito.io (3586025,
3673367), docs.pretix.eu/guides/email.

## 2. El pipeline (código)

```
proveedor de correo entrante ──POST──▶ /api/custody-inbound/<proveedor>   (rewrite → /api/listings?custody_inbound=…;
                                                                           el plan Hobby solo admite 12 funciones)
   api/_mail.js   adaptadores → un solo formato  (raw/cloudflare · postmark · sendgrid · mailgun · normalized)
                  + verificación DKIM PROPIA (RFC 6376, rsa/ed25519, DNS) cuando hay mensaje crudo
   api/_custody.js processInbound():
     1. alias t-<12 hex>@dominio → anuncio (rango de uuid; sin columna nueva)
     2. remitente en la lista blanca del evento + DKIM «pass» alineado (d= dominio del From o su padre)
     3. el correo nombra el evento del anuncio
     4. prueba: QR (decodificado de la imagen) · PDF · pase Wallet · enlace de reclamación del dominio del evento
        → bucket privado «qr» en custody/<anuncio>/ (+ .eml crudo); el enlace solo en un fichero privado, nunca en la BD
     5. huella sha256 de la entrada: una sola entrada en un anuncio vivo (también índice único en BD)
     6. ok → custody «held» (a la venta; el vendedor lo ve y recibe aviso en la app) · si no → custody «review» + motivo
   Idempotente por Message-ID; cada entrega queda en la tabla custody_inbound (veredicto, motivo, dkim, spf, huella).
```

Motivos de «review»: `sender_not_allowed`, `dkim_failed`, `dkim_missing`, `dkim_not_aligned`, `wrong_event`,
`no_ticket_found`, `duplicate_ticket`. Veredictos sin cambio en el anuncio: `unmatched` (alias inexistente / otro dominio),
`ignored` (anuncio cerrado, ya en custodia). La respuesta es siempre 200 salvo secreto incorrecto (401), cuerpo inválido (400)
o función apagada (404), para que el proveedor no reintente.

Autenticación del webhook: `SIDES_CUSTODY_INBOUND_SECRET` (≥ 24 caracteres) por cabecera `x-dentro-secret`, `Authorization:
Bearer` o Basic (contraseña; Postmark). Nunca en la URL: `?key=` ya no se acepta (#353), porque las URL quedan en los registros
de Vercel y del proveedor. Comparación en tiempo constante. Sin secreto, el endpoint no existe (404).

Seguridad del DKIM: con el mensaje crudo (Cloudflare, Postmark con RawEmail, SendGrid «raw», Mailgun body-mime) **ignoramos lo
que diga el proveedor** y verificamos nosotros; una cabecera Authentication-Results falsa dentro del correo no sirve (probado).
Sin crudo se usa el veredicto del proveedor (Authentication-Results superior, campo `dkim` de SendGrid, `X-Mailgun-*`, Postmark
`X-Spam-Tests: DKIM_VALID_AU`). Firmas con `l=` se rechazan (permiten añadir contenido). SPF solo cuenta si
`SIDES_CUSTODY_SPF_ONLY=1` y el correo no trae ninguna firma (desactivado por defecto: el reenvío rompe SPF).

Variables: `SIDES_CUSTODY_DOMAIN`, `SIDES_CUSTODY_INBOUND_SECRET`, `SIDES_CUSTODY_RULES` (JSON opcional
`{"token27":{"senders":["token2049.com"],"words":["token2049"],"links":["token2049.com"]}}`), `SIDES_CUSTODY_SPF_ONLY`.
Migración: `supabase/schema_v16_custody_inbound.sql` (aplicada en la BD de pruebas «sides» el 4-dic; **no** en sides-main).

### App de pruebas
- Dominio de ejemplo `custody.dentro.test` (no recibe nada de fuera). **«I've sent it»** llama a `POST /api/listings?custody_sim=1`,
  que fabrica un correo de transferencia de ejemplo (MIME real, QR adjunto, **firmado DKIM** con una clave en memoria publicada
  solo para `tickets.dentro.test`) y lo pasa por **el mismo `processInbound()`**. Botones de prueba: remitente falso, firma rota,
  evento equivocado, duplicado.
- El webhook real también está activo (secreto en el proyecto Vercel sides-preview).
### App principal
- `custody_sim` no existe (404) y el dominio de ejemplo nunca está en la lista blanca.
- Sin `SIDES_CUSTODY_DOMAIN` + secreto (hoy) sigue el texto «Dentro will contact you» y el flujo antiguo.
- Texto al vendedor con custodia automática: «We detect it automatically when it arrives — no need to tell us»; el botón
  secundario «I've sent it» solo vuelve a comprobar.

## 2b. Buzón gratis: modo «plus» con un Gmail dedicado (4-dic, Redox: 0 € hasta que haya ingresos)

Sin dominio propio, la custodia usa **un solo buzón gratis con plus-addressing**: `<cuenta>+t-<12 hex del anuncio>@gmail.com`
(una dirección por anuncio, igual de fluida que el modo dominio).

```
vendedor ─transfiere─▶ dentro.tickets.custody+t-<código>@gmail.com ─▶ Gmail (añade Authentication-Results: mx.google.com)
servidor: cron */2 ─▶ tools/leer_buzon_custodia.py (IMAP + contraseña de aplicación; «Todos» + «Spam»; solo +t-)
          ─POST crudo + x-dentro-secret + x-dentro-rcpt─▶ /api/custody-inbound/raw ─▶ el MISMO processInbound()
          ─▶ etiqueta Gmail dentro-procesado | dentro-ignorado | dentro-error
```

- Variables (Vercel): `SIDES_CUSTODY_ADDRESS_MODE=plus` + `SIDES_CUSTODY_MAILBOX=<cuenta>@gmail.com` (sin «+»). Con `domain`
  (por defecto) todo sigue como antes (`t-<código>@SIDES_CUSTODY_DOMAIN`). La web recibe `custody_mode`, `custody_mailbox` y
  `custody_sample` en /api/config.
- Alias → anuncio (api/_custody.js): en Gmail los puntos de la cuenta y `googlemail.com` dan igual (como entrega Gmail); la parte
  `+t-<código>` decide el anuncio; un `+t-` de otra cuenta es `unmatched`.
- Señal extra de Gmail: solo se lee el **primer** `Authentication-Results` y solo si es de `mx.google.com` (Gmail lo pone encima
  al entregar). Se guarda en `custody_check.mailbox_auth`; **DMARC fail ⇒ review `mailbox_auth_failed`**. Nuestra verificación DKIM
  sigue mandando (un Authentication-Results falso escrito por el remitente queda debajo y no cuenta: probado).
- **Buzón de ejemplo**: un dominio reservado (`example.com`, `.test`, `.example`, `.invalid`) marca `custody_sample` y la app dice
  «Sample mailbox (test app) · nothing sent to it arrives». La app de pruebas usa `dentro.sample.mailbox@example.com` hasta que
  exista la cuenta real.
- Lector: `tools/leer_buzon_custodia.py` (Python estándar, zero-AI). Credenciales en `~/.config/chain-detective/sides/custody-gmail.env`
  (exige permisos 600). Sin ese fichero sale en silencio (el cron puede estar puesto antes de crear la cuenta). `--comprobar` prueba
  el login; `--eml-dir` simula el buzón con ficheros .eml. 400/413 ⇒ `dentro-error`; 401/403/404 ⇒ para sin etiquetar;
  5xx/red ⇒ reintenta hasta 20 veces; correos > 4,4 MB ⇒ `dentro-error`.
- Guía para crear la cuenta: [custodia/gmail-buzon.md](custodia/gmail-buzon.md). Para la app principal: otra cuenta Gmail con su
  propio secreto/URL (`DENTRO_INBOUND_URL`, `DENTRO_INBOUND_SECRET_FILE`), sus variables y la migración v16 en sides-main.
- Alternativa descartada por ahora: Gmail API con OAuth (proyecto Google Cloud gratis, pero en modo «testing» el token de refresco
  caduca a los 7 días). IMAP + contraseña de aplicación no caduca.

### 2b-bis. Proton gratis + hydroxide (5-dic, elegido por Redox; ACTIVO en la app de pruebas)

- Buzón `getdentro@proton.me` → direcciones `getdentro+t-<código>@proton.me` (`SIDES_CUSTODY_MAILBOX=getdentro@proton.me`, modo plus).
  `proton.me`/`protonmail.com`/`protonmail.ch`/`pm.me` = mismo buzón también para el servidor.
- Lectura por **hydroxide** (bridge IMAP no oficial, 127.0.0.1:1143) con el MISMO lector: el modo lo decide el fichero de
  credenciales (`custody-proton.env` antes que `custody-gmail.env`). Carpetas INBOX + Archive + Spam (nunca «All Mail»: lleva Enviados con el mismo Message-ID); sin etiquetas ⇒ estado local.
- hydroxide **reconstruye** el correo ⇒ nuestro DKIM propio da `body_hash_mismatch` siempre. Con el parche local, el correo trae el
  bloque `Authentication-Results: mail.protonmail.ch` de Proton; `SIDES_CUSTODY_TRUST_MAILBOX=1` (puesto SOLO en pruebas) acepta ese
  veredicto (DMARC pass + DKIM pass confirmado/alineado/permitido + origen externo) en lugar del nuestro. Sin la variable ⇒ review.
- Guía, parche, defensas y riesgos: [custodia/proton-buzon.md](custodia/proton-buzon.md).

## 2c. Entrega de la entrada guardada (4-dic, Redox): al comprador o de vuelta al vendedor

Dentro guarda la entrada del vendedor (lo que guardó el pipeline: QR, PDF, pase Wallet o enlace de reclamación) hasta que pase
**una** de dos cosas, y lo hace solo:

| Qué pasa | Dónde va la entrada | Qué ve cada uno |
|---|---|---|
| Alguien la compra (pago confirmado en el escrow) | **al comprador** | My tickets › la entrada: QR (como cualquier QR: guardado en el móvil, pantalla completa, registro de aperturas) o «Your ticket is here» con *Open ticket (PDF)* / *Add to Apple Wallet*, o «Your ticket is ready to claim» con 3 pasos y el botón *Claim your ticket*. Etiqueta «Delivered to you · fecha». El vendedor ve «Ticket delivered to the buyer» en el pedido. |
| El vendedor cancela el anuncio sin vender | **al vendedor** | Sales › **Returned to you** («Listing cancelled · ticket returned to you») con *Download the ticket* y el enlace del evento si lo hubo. Aviso «Your ticket is back». |
| El pedido se reembolsa (decisión de Dentro, reembolso del vendedor o plazo de 30 días del contrato) | **de vuelta al vendedor** | Comprador: «Ticket returned to the seller», la copia del móvil se borra y el servidor deja de servirle el fichero (404). Vendedor: Returned to you («Order refunded · ticket returned to you»). |
| Reparto (split) o pago al vendedor | se queda con el comprador | — |

- **Una sola entrega**: el destino vive en `listings.custody_check.out = {to: buyer|seller, order?, why: sold|cancelled|refunded, at}`
  (+ historial `outs`). Cada paso es un PATCH condicional de PostgREST (`custody_check->out=is.null` o
  `custody_check->out->>to=eq.buyer&custody_check->out->>order=eq.<pedido>`): dos peticiones a la vez no la entregan dos veces, una
  entrada devuelta al vendedor nunca se entrega después y el reembolso de **otro** pedido no puede quitársela a su comprador.
  Sin migración nueva (`custody_check` viene con schema_v16).
- **Quién lo dispara** (todo idempotente, api/_custody.js `deliverToBuyer` / `returnToSeller`): `finalize(create)` de api/orders.js al
  confirmarse el pago; `DELETE /api/listings` al cancelar; el reembolso de Admin (`resolve` con 0 %) y del sweep (`syncRow` → refunded);
  y como red de seguridad al leer el pedido (`GET /api/orders?id=`) o la lista del vendedor (`GET /api/listings?mine=1`).
- **Qué se entrega**: solo los ficheros de prueba de `custody/<anuncio>/` (png/jpg/pdf/pkpass) y el enlace (leído del fichero privado).
  El .eml crudo nunca (es prueba para Dentro y puede llevar direcciones de terceros). Anuncios marcados «held» a mano antes de la
  custodia automática (sin ficheros): siguen con «Dentro sends you the ticket before the event».
- **Endpoints** (sin funciones nuevas): `GET /api/orders?id=<pedido>` → `custody_ticket {status, kind, files[{i,name,mime}], link, link_host, at}`
  (con `&qr=1` el QR llega como `qr`) · `GET /api/orders?id=<pedido>&ticket_file=<i>` → el fichero (solo su comprador y solo mientras la
  tiene) · `GET /api/listings?mine=1` → `custody_out` y, si volvió, `ticket`; `&ticket=<anuncio>&file=<i>` → descarga del vendedor ·
  `DELETE /api/listings?id=` → `returned: true`.
- **Sin conexión**: el QR va por tickets.js (IndexedDB `sides-tickets`, clave perfil:pedido); PDF/pase/enlace los guarda web/custody.js en
  la misma base (clave perfil:pedido:c, como Blob). Cerrar sesión lo borra todo (mismo almacén).
- **Volver a vender**: tras «cancelled» el vendedor puede anunciarla otra vez (el anuncio retirado ya no bloquea la huella). Tras un
  **reembolso** la huella sigue bloqueada (el anuncio queda «sold»): esa entrada no se puede volver a vender en Dentro porque el
  comprador pudo verla o descargarla. Decisión conservadora, revisable.
- **Email al destinatario**: preparado y **apagado** (`emailChannel()`; con `SIDES_TICKET_EMAIL=1` y sin proveedor responde `no_provider`).
  La entrega principal es en la app. Activarlo = un adaptador de envío y la variable.
- Pruebas: `node tools/probar_entrega_custodia.js` (14 casos offline) · E2E Playwright
  `proyectos/sides/auditoria/capturas-entrega-custodia/e2e_entrega.py` (visitante, comprada→entregada, cancelada→devuelta, reembolso→devuelta).

## 3. Qué falta para activarlo en la app principal

1. **Dominio** (sin comprar): p. ej. `dentro.events` (~25–40 $/año; `.tickets` es mucho más caro). Usar un subdominio solo para
   custodia: `custody.dentro.events`.
2. **Proveedor de correo entrante recomendado: Cloudflare Email Routing + Email Worker** — 0 €: Email Routing es gratis y el
   Worker cabe en el plan Free (100 000 peticiones/día). Entrega el **mensaje crudo** (verificamos DKIM nosotros) y no depende de
   terceros de pago. Requiere que el DNS del dominio esté en Cloudflare. Worker de ejemplo: `docs/custodia/cloudflare-email-worker.js`.
   - Alternativas con adaptador ya hecho: Postmark Inbound (de pago, ~15–17 $/mes; activar «include raw email content»),
     SendGrid Inbound Parse (requiere cuenta SendGrid de pago; activar «POST the raw, full MIME message»), Mailgun Routes
     (plan de pago; usar `forward()` a la URL con body-mime). Precios orientativos: verificar antes de contratar.
3. **DNS** (Cloudflare los crea al activar Email Routing en el subdominio):
   - `custody.dentro.events MX route1.mx.cloudflare.net` (y route2/route3, prioridades que indique Cloudflare)
   - `custody.dentro.events TXT "v=spf1 include:_spf.mx.cloudflare.net ~all"`
   - Regla **catch-all** del subdominio → Send to Worker (`dentro-custody`).
4. **Variables en Vercel sides-app** (lo hace Redox o con su permiso): `SIDES_CUSTODY_DOMAIN=custody.dentro.events`,
   `SIDES_CUSTODY_INBOUND_SECRET` (nuevo, distinto del de pruebas); en el Worker: `DENTRO_INBOUND_URL=https://<app>/api/custody-inbound/cloudflare`
   y el mismo secreto (secret del Worker).
5. **Aplicar `schema_v16_custody_inbound.sql` a sides-main** (junto a v14/v15 pendientes) antes de mover `release`.
6. **Un correo real por evento** antes de abrir la custodia: confirmar remitente/DKIM y ajustar `SIDES_CUSTODY_RULES`.
7. Límite: Vercel acepta cuerpos de hasta 4,5 MB; un correo mayor (PDF enorme) fallaría → el Worker responde error y el
   remitente reintenta/rebota. Si pasa, guardar el adjunto aparte.

## 4. Pruebas
- `python3 tools/probar_lector_buzon.py` — 19 casos del lector del buzón (buzón .eml simulado, webhook falso, IMAP falso estilo Gmail).
- `node tools/probar_custodia.js` — 44 casos offline (9 del modo plus/Gmail) (válido, remitente falso, DKIM fallido, sin firma, From suplantado con firma
  ajena, Authentication-Results falsa, alias inexistente, otro dominio, duplicado, evento equivocado, sin entrada, PDF, enlace,
  idempotencia, adaptadores Postmark/SendGrid/Mailgun/normalized/raw, secreto, simulador y app principal).
- La verificación DKIM se contrastó con el firmador independiente de nodemailer (relaxed/relaxed, simple/simple, relaxed/simple).
- E2E con Playwright: `proyectos/sides/auditoria/capturas-custodia-automatica/e2e_custodia.py` (local bajo el origen de
  sides-preview o `SIDES_LOCAL_OFF=1` contra la app desplegada).

## 2d. Dos flujos (5-dic)
Los anuncios nuevos llevan `custody_flow`: con `platform` (flujo A) el correo verificado con enlace de reclamación deja el anuncio en
`claim` (no en venta) y crea una tarea de aceptar; la entrega/devolución es una **transferencia en la plataforma** (tareas `deliver`/`return`),
nunca los ficheros/enlace de §2c. Con `upload` (flujo B) no hay correo: el archivo se sube al publicar y se borra al cancelar o reembolsar.
Los anuncios anteriores (`custody_flow` NULL) siguen exactamente con la sección 2c. Ver [custodia-dos-flujos.md](custodia-dos-flujos.md).
