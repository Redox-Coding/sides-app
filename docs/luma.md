# Dentro y Luma (5-dic-2026, decisiones de Redox)

> **5-dic 16:37 · CORRECCIÓN de Redox:** ya NO es «solo Luma». Los eventos grandes que no venden por Luma **también entran**; la
> forma de recibir su entrada la decide su **perfil de entrada** ([perfiles-entrada.md](perfiles-entrada.md)). Lo de abajo sigue
> valiendo para los eventos y side events que SÍ están en Luma. La marca «Not on Luma» y el 409 de compra quedan solo para eventos
> sin perfil (hoy ninguno).

**Regla (Luma):** si la entrada está en Luma, manda la página pública de Luma (abajo). Side events: casi todos van por QR de Luma. Código: `api/_luma.js`, `api/listings.js` (lumaPlan), `api/_catalog.js` (LUMA_MAIN / LUMA), `api/_flows.js`,
`api/_custody.js` (puerta de aceptación), `web/luma.js`, `tools/custodio_luma.py`. Migración: `supabase/schema_v18_luma.sql` (aplicada SOLO
en la BD de pruebas «sides»). Catálogo de eventos: [eventos-luma.md](eventos-luma.md).

| Caso (lo decide la página pública de Luma, `ticket_transfer_enabled`) | Qué hace el vendedor | Qué hace Dentro |
|---|---|---|
| **Transferencia de Luma ACTIVADA** (Luma Enterprise; p. ej. Breakpoint 2027, DAS NYC 2027) | Publica con su correo de Luma y **transfiere** la entrada en Luma a la dirección Proton del anuncio (`getdentro+t-…@proton.me`) | La **acepta** en luma.com con la cuenta de Dentro y comprueba que **aparece en su cuenta**; solo entonces sale a la venta. Venta → la transfiere al correo del comprador; cancelación → se la devuelve al vendedor |
| **Transferencia DESACTIVADA** (la mayoría: side events, HK Web3 Festival, ETHConf…) | Sube su **QR de Luma** (captura) o su **pase de Wallet** | Lo **verifica** (check-in de Luma de ESE evento) y lo **reconstruye** (QR limpio con el mismo contenido) para el comprador; si cancela, se **borra** del servidor |

El vendedor ya no elige el flujo: la app lo fija según Luma (se relee en vivo al publicar, caché 1 h; si Luma no responde, vale el
valor del catálogo).

## 1. Qué contiene el QR de Luma (fuentes primarias)

- **Formato único**: `https://luma.com/check-in/<evt-id>?pk=<clave>` (antes lu.ma). help.luma.com/p/external-check-in-integration:
  «All Luma check-in QR codes follow this format».
  - `evt-…` = id público del evento (`evt-` + 15 caracteres; el mismo de su página pública).
  - `pk` = clave, de dos tipos: **clave de invitado** `g-…` (`g-` + 15 caracteres): la del correo de confirmación, la página del evento,
    la app y el pase de Wallet («They all contain the same code», help.luma.com/p/check-in); y **clave de entrada** (alfanumérica corta,
    sin prefijo): CSV del organizador y acreditaciones impresas, una por entrada.
- **No hay firma** ni nada criptográfico: el QR es solo esa URL. Una clave inventada con el `evt` correcto tiene el mismo aspecto. Solo
  Luma, con la clave del organizador (`public-api.luma.com/v1/events/guests/get?event_id=…&id=<pk>`, Luma Plus), sabe si es válida; responde
  `is_ticket_key_invalidated` si la entrada se transfirió, reembolsó o quitó.
- **La misma clave `g-` abre el registro del invitado en la web**: correos y .ics llevan `luma.com/<slug>?pk=g-…` y `lu.ma/join/g-…`
  (ejemplos públicos en agregadores). Consecuencia: **quien tiene el QR puede ver (y probablemente gestionar) el registro del vendedor**
  (nombre, correo, cancelar). Dentro nunca guarda el pk en tablas ni reenvía enlaces con pk; el riesgo de que el vendedor **cancele su
  registro después de vender** solo lo cubren el escrow y la disputa.
- **Pase de Wallet** (help.luma.com/p/mobile-wallet-passes): nombre del evento, fecha/hora, lugar, **nombre del titular**, tipo de entrada,
  anfitrión y el **mismo QR**; se actualiza solo y caduca si se cancela el registro. Un análisis de un .pkpass real de Luma (ironscales.com,
  «luma-event-platform-phishing-authenticated-relay») vio un `authenticationToken` ligado a `api.lu.ma` y enlaces `luma.com/<slug>?pk=g-…`.
  ⇒ **El pase nunca se entrega al comprador**: Dentro saca su QR y entrega un QR limpio.
- **Correo/página de la entrada**: confirmación de `noreply@luma-mail.com` con enlace a la entrada y «Add to Wallet»; la entrada se ve en
  la página del evento con sesión iniciada y en la app. Luma no emite PDF.
- **Transferencia** (solo Enterprise, help.luma.com/p/ticket-transfer): correo «Claim Your Tickets»; se reclama con cualquier cuenta; el
  anterior la conserva hasta que se reclama; al reclamarla, su clave queda invalidada.

## 2. Qué puede comprobar Dentro de un QR subido SIN cuenta de organizador

| Se comprueba (automático) | No se puede saber |
|---|---|
| QR legible y no una captura reducida (≥ 90 px) | Si la clave existe de verdad y está aprobada |
| Es un **check-in de Luma** (`luma.com/lu.ma/check-in/evt-…?pk=…`), https y sin parámetros raros (si no, revisión) | Si ya se usó en la puerta |
| El **`evt` coincide con el evento del anuncio** (catálogo o enlace pegado) → si no, `qr_wrong_event` con el nombre real | Si el vendedor la cancelará o transferirá después |
| Tipo de clave (`guest` / `ticket` / rara → revisión) | A nombre de quién está |
| No está ya a la venta / vendida en Dentro (huella del contenido, también entre captura y pase) | |
| Pase de Wallet: el manifest lista `pass.json` con su SHA-1 y trae fichero de firma (la firma de Apple no se valida) | |
| Datos públicos del evento (nombre, ciudad, fechas, transferencia) | |

**Capa 1b (APAGADA, `SIDES_LUMA_PK_CHECK=1`)**: el JSON público `api.lu.ma/event/get?event_api_id=…` trae un bloque `guest_data`
(`approval_status`, `event_tickets`, `outgoing_transfers`, `email`, `name`) que sale vacío con una clave inventada (medido 5-dic). Si la web lo
rellena al pasar `&pk=`, Dentro sabría sin cuenta de organizador si la clave está aprobada y si tiene una transferencia pendiente. **Sin
verificar** (haría falta una inscripción propia; no se han usado claves de terceros). Código listo y apagado (`api/_luma.js pkStatus`):
rechaza `qr_not_valid_on_luma` si no está aprobada y manda a revisión si hay transferencia pendiente; nunca guarda nombre ni correo.

**Reconstrucción:** el comprador recibe un QR nuevo, negro sobre blanco, con **exactamente los mismos bytes** que el original
(`api/_qr.js regenPng`); en side events, además «Show original QR» (recorte solo del QR). Del pase de Wallet se reconstruye el QR igual; el
pase original queda privado como prueba y se borra al cancelar.

## 3. Puerta de aceptación en Luma (flujo con transferencia, buzón Proton)

Con Proton + hydroxide el correo llega **reconstruido** y su DKIM no se puede verificar (custodia/proton-buzon.md). La prueba fuerte es
**aceptar la entrada en luma.com con la cuenta de Dentro y verla en su cuenta**:

1. Llega el correo de Luma a `getdentro+t-…@proton.me` → lector cada 2 min → webhook.
2. Con `SIDES_LUMA_CLAIM_GATE=1` (en pruebas), si el único fallo es de firma (`dkim_missing|dkim_failed|dkim_not_aligned`), el anuncio pasa a
   `custody = claim` (**no está a la venta**) con `custody_check.auth_secondary` = ese motivo y una tarea `claim`. Siguen bloqueando: remitente
   que no es de Luma, DMARC fail según Proton, palabras del evento, enlace que no es de luma.com, duplicados y **ficheros** adjuntos con
   correo sin verificar.
3. `tools/custodio_luma.py` entra en luma.com con la cuenta `getdentro@proton.me` (código de 6 dígitos de `support@luma.com`, remitente exacto,
   leído del buzón **Proton** por hydroxide; usado una vez, nunca impreso ni guardado), abre el enlace, pulsa Claim y **lee el JSON del evento
   con la sesión de Dentro**: `guest_data.approval_status = approved` y ≥ 1 entrada. Solo entonces informa `done {verified:true, evt}`.
4. El servidor **rechaza** un `done` de claim sin `verified` (`claim_not_verified`) o de otro evento (`claim_wrong_event`): la tarea queda
   fallida en Admin › Transfers. Con todo OK → `held` → a la venta.
5. El veredicto de Proton (`custody_check.mailbox_auth`, `SIDES_CUSTODY_TRUST_MAILBOX`) queda como señal secundaria.

Estado (6-dic): **cuenta de Luma de Dentro (getdentro@proton.me) creada, nombre «Dentro», con sesión guardada** en
`~/.config/chain-detective/sides/luma-session.json` (600, formato storage_state: cookie `luma.auth-session-key` para `.luma.com` y `.lu.ma`).
`SIDES_LUMA_AUTOMATION` y `LUMA_WORKER_ENABLED` siguen APAGADAS; los pasos del navegador siguen marcados `VERIFY`.

**Iniciar sesión (método probado 6-dic, sin token de captcha ni userscript):**
1. Redox abre https://luma.com/signin en su móvil, escribe getdentro@proton.me y pide el código (el Turnstile lo pasa su navegador
   sin más). Se para en la pantalla del código: **no lo escribe**.
2. En el servidor: `python3 proyectos/sides/tools/luma_entrar_con_codigo.py [horas=3]` (workspace, fuera del repo) espera el correo de
   support@luma.com en el buzón Proton, hace `POST api.lu.ma/auth/email/sign-in-with-code {email, code}` y guarda la cookie de sesión.
   Nunca imprime código ni cookie.
3. Comprobar: `python3 tools/custodio_luma.py --comprobar-sesion` → `OK · sesión válida · cuenta de Dentro · nombre 'Dentro'`.
   Usa `GET api.lu.ma/user` (lo que llama luma.com; `/user/profile` no existe → 400) con la cookie una sola vez y un user-agent de
   navegador. El 403 anterior venía de mandar la cookie duplicada + un `__cf_bm` caducado y el user-agent de Python (Cloudflare).
4. Acciones web: `cargar_sesion` inyecta la cookie en `.luma.com` y `.lu.ma` del contexto de Playwright (sin `__cf_bm`).

La vía antigua (token Turnstile desde el móvil por el buzón de secretos, `luma_entrar_con_token.py`) queda de respaldo; no hace falta.
`python3 tools/custodio_luma.py --comprobar-codigo` (solo lectura) comprueba el buzón sin mostrar códigos.

## 4. App de pruebas

- `SIDES_LUMA_ONLY=1` (pruebas; la principal sin ella = comportamiento anterior). `/api/config` expone `luma_only`.
- Sell: caja «On Luma · <nombre> · open on Luma» + qué flujo toca (ya no se elige); eventos no-Luma: caja «Tickets by <plataforma>» de su
  perfil (qué subir, qué se comprueba, qué hacer tras la venta); ETHDenver (registro sin abrir): «Not open yet»; side event sin id → «Which Luma event is it?» + enlace (exige **misma ciudad y la semana del evento**: de 14 días antes
  del inicio a 2 días después del fin).
- Catálogo (5-dic 17h, 14 eventos): Luma → Breakpoint y DAS NYC (transferencia), HK Web3 Festival, ETHConf, ETHPrague (QR); no-Luma con
  perfil → TOKEN2049 Dubai y Singapur, EthCC, Consensus HK y Miami, BTC Prague, Bitcoin 2027, Devcon IX; ETHDenver solo side events hasta que
  abra su registro. Los GA antiguos de TOKEN2049 vuelven a poder comprarse («Tickets by TOKEN2049»). Side events de ejemplo con ids
  `evt-SidesSample…` (marcados sample).
- API: `GET /api/listings?luma_info=1&event=&kind=&side=` · `POST /api/listings?luma_link=1 {event_id,kind,side_id,url}` · `luma_url` al publicar.
  Errores: `event_not_on_luma`, `luma_link_needed|bad|not_luma|is_ticket|calendar|unknown|other_event`, `luma_unreachable`, `luma_needs_qr`,
  `ticket_not_luma_qr`, `qr_wrong_event`, `pass_without_qr`, `pass_unreadable`. Comprar un anuncio no-Luma: `409 event_not_on_luma`.
- Tests: `node tools/probar_luma.js` (20), `python3 tools/probar_custodio_luma.py` (6), `node tools/comprobar_luma_catalogo.js` (relee el catálogo
  en vivo). E2E móvil 390 + escritorio 1280: proyectos/sides/auditoria/capturas-luma/ (fuera del repo).

## 5. Límites y pendientes

- Side events con transferencia activada siguen como QR (raro; decisión pendiente).
- Páginas de Luma sin ciudad pública (p. ej. HK Web3 Festival 2027) no pasan «misma ciudad» si se pegan a mano; los grandes van al catálogo.
- Antes de abrir cada evento grande: mirar sus tipos de entrada, si exige aprobación y qué preguntas de registro tendría que responder el
  trabajador al reclamar.
