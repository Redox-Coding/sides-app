# Buzón de custodia GRATIS con Gmail (modo «plus») — guía para Redox

> **5-dic-2026 (tarde), decisión firme de Redox: NO se usa Gmail.** El buzón es Proton ([proton-buzon.md](proton-buzon.md)) y la
> migración a Gmail queda retirada. Esta guía se conserva solo como referencia técnica: el lector sigue soportando Gmail (basta con
> crear `custody-gmail.env` y no tener `custody-proton.env`).

Para qué: que las entradas que los vendedores transfieren a Dentro lleguen a un correo real **sin comprar dominio** (0 €).
Cada anuncio tiene su dirección: `dentro.tickets.custody+t-<código>@gmail.com`. Todas caen en el mismo Gmail; el servidor
lo lee cada 2 minutos y pone el anuncio a la venta solo (o en «needs review» si algo no cuadra).

## Lo que tienes que hacer tú (10 minutos, desde el móvil o el ordenador)

1. **Crea un Gmail nuevo, solo para esto** (no uses el tuyo): nombre propuesto **`dentro.tickets.custody@gmail.com`**
   (si está cogido: `dentro.custody.tickets` o `dentrotickets.custody`). Nombre visible: «Dentro Custody».
2. **Activa la verificación en 2 pasos** en esa cuenta: myaccount.google.com → Seguridad → Verificación en dos pasos.
   (Sin esto Google no deja crear la contraseña de aplicación.)
3. **Crea una contraseña de aplicación**: myaccount.google.com/apppasswords → nombre «Dentro servidor» → Crear.
   Google te enseña **16 letras**. Sirve solo para leer el correo por IMAP; no permite cambiar la cuenta ni su contraseña.
4. **Pégala en el servidor, NUNCA por chat**. En una terminal del servidor:

   ```
   nano ~/.config/chain-detective/sides/custody-gmail.env
   ```
   con este contenido (cambia la dirección si usaste otra):
   ```
   GMAIL_ADDRESS=dentro.tickets.custody@gmail.com
   GMAIL_APP_PASSWORD=las 16 letras
   ```
   guarda (Ctrl+O, Enter, Ctrl+X) y ejecuta `chmod 600 ~/.config/chain-detective/sides/custody-gmail.env`.
5. Dime solo **«buzón creado: <dirección>»** (sin la contraseña). Yo hago el resto: `python3 tools/leer_buzon_custodia.py --comprobar`
   (prueba el login sin procesar nada) y cambio en la app de pruebas `SIDES_CUSTODY_MAILBOX` del buzón de ejemplo al real.

IMAP: en cuentas nuevas está siempre activado (Gmail → Configuración → Reenvío y correo POP/IMAP).

## Qué hace el servidor (sin IA, sin coste)
- Cron cada 2 min (`tools/leer_buzon_custodia.py`, con flock; no corre de 04:30 a 04:55 UTC): entra por IMAP, coge los correos
  nuevos de «Todos» y «Spam» y solo los que van a `…+t-<código>@` los manda **en crudo** al webhook de la app
  (`/api/custody-inbound/raw` con el secreto). Los demás (avisos de Google, etc.) se etiquetan `dentro-ignorado` y no salen.
- Etiquetas en Gmail: `dentro-procesado`, `dentro-ignorado`, `dentro-error`. Puedes mirarlas desde el móvil.
- Seguridad: el servidor verifica la firma DKIM del remitente por su cuenta; la verificación de Gmail («Authentication-Results:
  mx.google.com») es una señal extra (si Gmail dice DMARC fail, el anuncio va a revisión). Un correo falso no pone nada a la venta.

## Límites honestos
- Gmail gratis: 15 GB y límites de IMAP holgados para este uso (unos pocos correos por anuncio).
- Alguna plataforma podría no aceptar direcciones con «+» (raro). Si pasa con un evento, se anota en docs/custodia-automatica.md.
- Si Google detecta un acceso «raro» puede pedir revisar la cuenta: el log (`logs/custodia_gmail.log`) dirá «login IMAP rechazado».
- Cuando haya ingresos y dominio propio se vuelve al modo dominio (`SIDES_CUSTODY_ADDRESS_MODE=domain`) sin tocar código.
