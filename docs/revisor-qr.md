# Revisor de QR (capa 1) · 2-dic-2026

Qué hace al subir un QR de side event (`api/_qr.js`, `api/listings.js`):

1. **Lee el QR** de la imagen en el navegador al momento (BarcodeDetector o `web/vendor/jsQR.js`, carga diferida solo en Sell) y **siempre otra vez en el servidor**, que es la verdad (jsQR 1.4.0 Apache-2.0 + pngjs 7 MIT + jpeg-js 0.4.4 BSD-3; JS puro, sin binarios). El navegador manda la captura (lado largo ≤ 2000 px; antes 1100 px perdía QR pequeños) y, si lo localizó, un recorte del QR a resolución original como ayuda.
2. **Exige check-in de Luma**: `https://luma.com/check-in/evt-…?pk=…` (también `lu.ma` y `www.`). Otro dominio → `qr_not_luma`; enlace de Luma que no es check-in → `qr_not_checkin`.
3. **Evento**: el `evt-…` debe coincidir con el id de Luma del side event elegido (`LUMA` en `api/_catalog.js`). Si no coincide → `qr_wrong_event` (con el nombre real del evento si la API pública de Luma responde). Si el side event no tiene id de Luma, o el enlace tiene forma rara (pk raro, http, parámetros extra) → el anuncio queda en `status = review`, invisible para los compradores, en la cola **Admin → QR review** (Approve / Reject).
4. **Duplicados**: `qr_hash = sha256("sides-qr-v1|evt|pk")` del contenido decodificado (no del fichero). Bloquea si ya está activo, reservado, en revisión, vendido o retirado por moderación (`qr_duplicate` / `qr_duplicate_mine`). Índice único parcial en Supabase contra carreras.
5. **Ilegible o pequeño**: sin QR → `qr_unreadable`; QR de menos de 90 px en la imagen, o imagen < 400 px sin QR legible → `qr_too_small`.
6. **Entrega**: el comprador recibe un **QR regenerado nítido** (`qrcode-generator` MIT, PNG) a partir del contenido; la captura original solo la ven los admins.

Prueba sin red ni secretos: `node tools/probar_revisor_qr.js` (14 casos). E2E en producción: scripts `probar_revisor_qr*.py` en el servidor (fuera del repo).

Comprobación previa sin guardar nada: `POST /api/listings?check=1` (la usa el formulario para avisar al momento).

## Qué se guarda (minimización)
- Tabla `listings`: `qr_hash` (no reversible), `qr_luma_evt` (id público del evento), `qr_verdict` (match / review / approved), `qr_check` (motivo de revisión, tamaño del QR en px, nombre/fechas/ciudad del evento según Luma, decisión del admin), `qr_orig_path`, `reviewed_at/by`. **El pk (la clave de entrada) no se guarda en ninguna tabla.**
- Bucket privado `qr`: `<id>.png` = QR limpio (contiene el pk, es lo que se vende) y `<id>-orig.<ext>` = captura del vendedor (puede llevar su nombre; prueba para Admin, nunca llega al comprador).
- Migración: `supabase/schema_v13_qr.sql` (aditiva, aplicada por Management API el 2-dic).

## Formato Luma (5-dic, Redox: solo Luma) · ver [luma.md](luma.md)
- QR = `https://luma.com/check-in/evt-…?pk=…`; `pk` = clave de invitado `g-…` (correo, web, app y Wallet: el mismo) o clave de entrada corta (CSV /
  acreditaciones). Sin firma. Se guarda el tipo de clave en `qr_check.key_type`.
- Con `SIDES_LUMA_ONLY=1` el evt esperado sale del catálogo **o del enlace de Luma que pega el vendedor** (misma ciudad y semana): los side
  events sin id ya no van a revisión, se pide el enlace. Las entradas principales de eventos sin transferencia de Luma también pasan por
  este revisor (captura o **pase de Wallet**, del que se saca el QR de `pass.json`; el comprador nunca recibe el pase).
- Capa 1b preparada y APAGADA (`SIDES_LUMA_PK_CHECK=1`): `qr_not_valid_on_luma` / revisión `luma_transfer_pending`.

## Límites
- No sabe si el pk sigue válido en la puerta (eso solo lo sabe Luma con la clave del organizador). Un pk inventado con un evt correcto pasa la capa 1: la defensa es el escrow y la disputa.
- Los side events del catálogo son de ejemplo y sus ids de Luma (`evt-SidesSample…`) también: hay que sustituirlos por los reales cuando salgan las listas oficiales. Solo s1, s2, t1 y t3 tienen id; el resto va a revisión.
- La API pública de Luma (api.lu.ma) limita peticiones; si no responde, el mensaje dice «a different Luma event» sin nombre.
- La captura original se conserva mientras exista el anuncio (pendiente: borrarla al cerrar el pedido + plazo de disputa).

## «Show original QR» (3-dic, Redox)
- My tickets sigue mostrando por defecto el QR regenerado nítido; ahora se genera con los **bytes exactos** decodificados del original (antes se normalizaba lu.ma→luma.com).
- Debajo, el botón **Show original QR** enseña el **recorte** del QR original (solo el área del QR + 1 módulo y margen blanco; nunca la captura entera, para no exponer nombre/email del vendedor). Se recorta en el servidor al publicar (`api/_qr.js cropPng`), se comprueba que decodifica a los mismos bytes y se guarda en el bucket privado `qr/<id>-crop.png`. Anuncios anteriores: se recorta la primera vez que se pide (`cropFor`).
- Acceso: solo el comprador del pedido (`GET /api/orders?id=…&qr=1&orig=1`, estados pagado/disputa/liberado) y Admin (caso en /api/admin). Se guarda en el móvil (IndexedDB) junto al QR limpio, así que funciona sin conexión.
- Prueba: `node tools/probar_revisor_qr.js` decodifica el regenerado y el recorte y compara los bytes uno a uno (también lu.ma, QR pequeño y captura 2x) y que el recorte no incluye el resto de la captura.
