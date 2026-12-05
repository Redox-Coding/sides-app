# Buzón de custodia GRATIS con Proton (modo «plus») — activo en la app de pruebas desde el 5-dic-2026

Elegido por Redox (4-dic noche): **Proton gratis** + **hydroxide**, un bridge IMAP/SMTP **no oficial** (el Bridge oficial de
Proton es solo de pago). Cuenta: `getdentro@proton.me`. Cada anuncio tiene su dirección `getdentro+t-<12 hex>@proton.me`
(Proton admite «+» en cuentas gratis: probado, llega a la bandeja de entrada con `X-Original-To` = la dirección con «+»).
`@protonmail.com`, `@protonmail.ch` y `@pm.me` llegan al mismo buzón y el servidor los trata como el mismo.

```
vendedor ─transfiere─▶ getdentro+t-<código>@proton.me ─▶ MX de Proton (añade Received «by mailinNNN.protonmail.ch» y
                                                          un Authentication-Results por comprobación: dmarc, spf, arc, dkim)
servidor: hydroxide serve (127.0.0.1:1143 IMAP, :1025 SMTP; vigilante cron */5 + @reboot)
          cron */2 ─▶ tools/leer_buzon_custodia.py (modo Proton: INBOX + Archive + Spam, solo +t-, estado local)
          ─POST crudo + x-dentro-secret + x-dentro-rcpt─▶ /api/custody-inbound/raw ─▶ el MISMO processInbound()
```

## Piezas en el servidor (fuera del repo)

| Pieza | Dónde |
|---|---|
| hydroxide (Go, `emersion/hydroxide` commit 02b3b6c + parche local, ver abajo) | `~/.local/bin/hydroxide` (original: `hydroxide.upstream-02b3b6c`) |
| Sesión de Proton (cifrada con la contraseña del bridge) | `~/.config/hydroxide/auth.json` (600) |
| Credenciales del bridge para el lector | `~/.config/chain-detective/sides/custody-proton.env` (600): `PROTON_ADDRESS`, `IMAP_HOST=127.0.0.1`, `IMAP_PORT=1143`, `IMAP_USER`, `IMAP_PASSWORD` |
| Servicio | `trackers/vigilar_hydroxide.sh` (workspace): cron `@reboot` + `*/5` con flock «# sides hydroxide»; si nadie responde `* OK` en 127.0.0.1:1143 lo arranca desacoplado (nueva sesión, sin heredar el fd del flock); si está colgado lo mata y relanza; no actúa de 04:30 a 04:55 UTC. Log `logs/hydroxide.log` |
| Lector | cron `*/2` «# sides custodia gmail» (mismo cron de antes: el modo lo decide el fichero), log `logs/custodia_gmail.log`, estado `~/.local/share/sides-privado/custodia-proton-estado.json` |

**El modo lo decide el fichero de credenciales**: si existe `custody-proton.env` (con `PROTON_ADDRESS`) el lector va por
hydroxide; si no, usa `custody-gmail.env` (Gmail, [gmail-buzon.md](gmail-buzon.md)); sin ninguno, sale en silencio.
`python3 tools/leer_buzon_custodia.py --comprobar --forzar` prueba el login y lista las carpetas sin procesar nada.

## Lo que hydroxide hace distinto (medido el 5-dic)

- **Carpetas reales** (LIST): `INBOX`, `All Mail`, `Archive`, `Drafts`, `Sent`, `Spam`, `Starred`, `Trash`. El lector lee
  `INBOX` + `Archive` + `Spam`. **Nunca `All Mail`**: en Proton incluye Enviados y Borradores, y la copia enviada de un correo lleva el
  mismo Message-ID y el mismo `To: …+t-…`; si llegara antes al webhook, el correo real quedaría como «repetido» (pasó en la primera
  prueba: hydroxide guardó un borrador de un envío fallido y el lector lo cogió). Mismo correo en dos carpetas = una sola entrega.
- **Sin etiquetas**: hydroxide no guarda keywords propias, así que lo procesado va al estado local por
  `<carpeta>:<UIDVALIDITY>:<UID>` y por `mid:<Message-ID>` (poda a los 40 días). El servidor también es idempotente por Message-ID.
- **IMAP sin TLS, solo local**: el lector se niega a hablar IMAP plano con algo que no sea 127.0.0.1.
- **El correo que entrega hydroxide NO es el original**: Proton guarda el cuerpo cifrado y hydroxide **reconstruye** el MIME
  (cabecera nueva, cuerpo re-codificado). Consecuencia: **nuestra verificación DKIM propia no puede pasar nunca**
  (medido con un correo real de x.com: `fail (body_hash_mismatch)`).
- **Parche local** (`hydroxide-cabeceras-originales.patch` en esta carpeta, 39 líneas, solo `imap/message.go`): hydroxide sin
  parchear entregaba solo 7 cabeceras reconstruidas (From, To, Subject, Date, Message-Id, MIME, Content-Type), sin
  `Received` ni `Authentication-Results`. El parche añade arriba las cabeceras ORIGINALES que Proton guarda (`msg.Header` de su
  API): Received, Authentication-Results de su MX, DKIM-Signature, X-Original-To, X-Pm-Origin… No toca la red ni las claves.
  Recompilar: `cd /tmp/hydroxide && git apply …patch && go build -o ~/.local/bin/hydroxide ./cmd/hydroxide`.

## Autenticidad: el veredicto de Proton

Proton escribe, justo debajo de su `Received … by mailinNNN.protonmail.ch`, **una** cabecera por comprobación:

```
Authentication-Results: mail.protonmail.ch; dmarc=pass (p=reject dis=none) header.from=x.com
Authentication-Results: mail.protonmail.ch; spf=pass smtp.mailfrom=bounce.x.com
Authentication-Results: mail.protonmail.ch; arc=none smtp.remote-ip=199.16.156.165
Authentication-Results: mail.protonmail.ch; dkim=pass (2048-bit key) header.d=x.com header.i=@x.com header.b="WL02kCyF"
```

`api/_mail.js protonAuth()` lee solo ese bloque contiguo. Para que un remitente no cuele líneas parecidas al principio de sus
propias cabeceras (quedarían pegadas debajo del bloque): manda la **primera** línea dmarc/spf (las de Proton van primero), y un
`dkim=pass` solo cuenta como **confirmado** si en el correo hay una `DKIM-Signature` con ese `d=` y ese prefijo `b=` y ninguna
otra línea da otro resultado para la misma firma. `X-Pm-Origin: external` obligatorio (Proton→Proton es `internal` y no lleva
DKIM ni Authentication-Results).

- Siempre: se guarda en `custody_check.mailbox_auth` (`by: mail.protonmail.ch`, origin, dkim, spf, dmarc). DMARC fail ⇒ review.
- **`SIDES_CUSTODY_TRUST_MAILBOX=1`** (opt-in por app): si nuestro DKIM no pasa (siempre con hydroxide), el veredicto de Proton lo
  sustituye cuando hay **DMARC pass del dominio del From + DKIM pass confirmado, alineado y del remitente permitido del evento +
  origen externo** ⇒ `held` con `custody_check.auth_via = "mailbox"`. Sin la variable ⇒ review `dkim_failed` (revisión manual).
  **App de pruebas: puesta a 1. App principal: SIN poner, decisión de Redox** (ver riesgos).

## Prueba real (5-dic, 00:04 UTC)

Anuncio GA de TOKEN2049 de la cuenta **Test** (BD de pruebas, devnet) → correo **real** enviado por el SMTP de hydroxide desde
`getdentro@proton.me` a `getdentro+t-<código>@proton.me` → Proton lo entrega en INBOX en segundos (con `X-Original-To` = la dirección
«+») → lector (modo Proton) → webhook con el código de main (servidor local `tools/dev_server.js` contra la BD de pruebas, porque
el cupo diario de despliegues de Vercel estaba agotado) → **casa el anuncio**:

| Envío | Resultado | Por qué |
|---|---|---|
| A · reglas normales del evento | `review sender_not_allowed` | el remitente es proton.me, no token2049.com (correcto) |
| B · regla de pruebas (`SIDES_CUSTODY_RULES` con proton.me permitido, solo ese servidor local) | `review dkim_missing` | Proton→Proton es correo **interno**: no lleva DKIM ni el bloque Authentication-Results del MX (`X-Pm-Origin: internal`) |

Así que con un envío desde el propio Proton **no se puede** llegar a `held`: hace falta un remitente externo con DKIM. Comprobado
aparte con un correo real externo que ya estaba en el buzón (bienvenida de x.com): Proton escribió `dmarc=pass`, `spf=pass` y
`dkim=pass header.d=x.com header.b="WL02kCyF"`; `protonAuth()` lo da por **confirmado**, y nuestro DKIM propio da
`fail (body_hash_mismatch)` por la reconstrucción de hydroxide. El primer correo real de una plataforma de entradas cerrará la prueba.
Más: el SMTP de hydroxide **no puede adjuntar ficheros** a destinatarios de Proton (`[2011] One or more attachments are missing a
signature`): las pruebas de envío van sin adjunto.

## Login de Luma con este buzón (5-dic, Redox: NO Gmail)
La cuenta de Luma de Dentro será `getdentro@proton.me`. El código de 6 dígitos («123456 is your Luma sign-in code», de `support@luma.com`) lo
lee `tools/custodio_luma.py` por hydroxide (mismo `custody-proton.env`; remitente exacto, solo correos posteriores a la petición; nunca se
imprime ni se guarda). Esos correos no llevan `+t-`, así que el lector de custodia los ignora. Prueba de solo lectura:
`python3 tools/custodio_luma.py --comprobar-codigo`. Ver [../luma.md](../luma.md) §3 (puerta de aceptación).

## Riesgos honestos

- **hydroxide es no oficial** (un desarrollador, emersion). Si Proton cambia su API, deja de funcionar hasta que se actualice;
  el lector entonces registra «ERROR conexión IMAP» y no se pierde nada (los correos esperan en Proton, ventana de 30 días).
- **Antiabuso de Proton**: Proton suspende cuentas que ve como automatizadas (nos pasó en oct. con altas desde el servidor).
  hydroxide hace login desde la IP del servidor; si suspenden `getdentro`, la custodia se para. Mitigación: lectura cada 2 min
  (no en bucle), una sola sesión; si pasa, Redox reactiva desde el móvil y `hydroxide auth getdentro` de nuevo.
- **Confianza en Proton**: con `SIDES_CUSTODY_TRUST_MAILBOX=1` la autenticidad depende de la verificación de Proton y de que
  nadie pueda inyectar el bloque de cabeceras (mitigado: posición + firma presente + sin contradicciones). No es tan fuerte
  como nuestro DKIM propio (Gmail o dominio propio con Cloudflare). Para la app principal: usar Proton+trust, o Gmail (DKIM
  propio sí funciona porque IMAP de Gmail entrega el original) o el modo dominio.
- **El parche** hay que re-aplicarlo si se actualiza hydroxide.
