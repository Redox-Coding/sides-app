# Guía de pruebas dentro de la app (solo app de pruebas)

Pedido por Redox el 10-dic-2026: que probar Dentro sea fácil. En la app de pruebas (https://sides-preview.vercel.app) hay una
**🧪 Test guide** con TODAS las funciones a probar. Nada de esto existe en la app principal: `web/guide.js` no hace nada si
`/api/config` no dice `guide: true` (solo la app de pruebas; ver `api/_net.js`).

## Dónde está

- Pie de página «🧪 Test guide», hoja de cuenta y tu propio perfil → `#guide`.
- Cada punto tiene su enlace directo, que se puede mandar por Telegram: `https://sides-preview.vercel.app/?t=<punto>`
  (p. ej. `?t=offer-make` abre un anuncio con la hoja de oferta abierta). `#guide/<punto>` abre la guía en ese punto.
- Mientras pruebas un punto, una pastilla dorada abajo («🧪 Make an offer · Works? · ⚠️ · 📋 · ✕») deja marcarlo como que
  funciona o mandar feedback ligado a ese punto desde la pantalla real.

## Qué tiene cada punto

| Campo | Qué es |
|---|---|
| `id` | corto, en minúsculas con guiones (`price-change`). Es el enlace `?t=`: no cambiarlo una vez publicado. |
| `g` | grupo: start, buy, sell, price, offers, orders, chat, balance, map, market, profile, admin, feedback (o uno nuevo en `GROUPS`). |
| `t` | título corto (inglés, como toda la interfaz). |
| `what` | qué probar, en una frase. |
| `ok` | qué debería pasar (lo que el revisor compara). |
| `who` | con qué cuenta: `any`, `signed`, `visitor` (sin sesión), `admin` (la de Redox). |
| `need` | lo que hace falta antes; **Go** lo prepara o explica cómo: `signin`, `bal:10` (grifo si hay menos de 10 test USDC), `mylisting` (crea un anuncio de prueba de 5 $ a tu nombre), `order`, `dispute`, `myoffer`, `rated`, `admin`, `visitor`. |
| `go` | pasos: `{h:"#map"}` ir a una pantalla · `{open:"fixed"\|"cheap"\|"coll"\|"mine"\|"myoffer"}` abrir un anuncio · `{order:"report"\|"any"\|"dispute"\|"released"}` abrir un pedido · `{chat:"order"}` · `{click:"selector"}` (espera a que se vea; `soft:1` = opcional) · `{hl:"selector"}` resaltar · `{acct:1}` hoja de cuenta · `{fb:1}` feedback · `{login:1}`. |

Datos fijos que usa: `direccion/DATOS-DE-PRUEBA.md` (anuncio fijo de Morlito con la nota «fixed data for reviews», oferta de
Lucia QA, pedido para «Report a problem», disputa de Admin), regenerados por `tools/datos_prueba_direccion.py`.

## Cómo añadir un punto al publicar una función nueva (obligatorio, CRITERIO C-54)

1. Añade una línea al array `P` de `web/guide.js` en su grupo, con `id`, `t`, `what`, `ok`, `who`, `need` y `go`.
   Ejemplo:
   `{ id: "price-change", g: "price", t: "Change price", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing and taps Change price.", ok: "The new price shows at once.", go: [{ open: "mine" }, { click: "#mBody [data-lpopen]" }] },`
   Si la función vive en su propio fichero, también vale `window.SidesGuide && SidesGuide.add({...})` desde ese fichero.
2. El botón **Go** tiene que llevar EXACTAMENTE a la pantalla u hoja de la prueba. Si necesita un dato (un pedido, una
   oferta…), usa `need` y, si no existe un buscador, añádelo en `F` / `ORD` de `guide.js`.
3. Sube `?v=` de guide.js en `web/index.html` y la versión del service worker (`web/sw.js`, CRITERIO C-50).
4. Comprueba en sides-preview publicada que `https://sides-preview.vercel.app/?t=<id>` abre la pantalla correcta (390 táctil
   y 1280, con y sin sesión si aplica) y pon el enlace en la PR.
5. Si el punto depende de un dato fijo nuevo, añádelo a `tools/datos_prueba_direccion.py` y a `direccion/DATOS-DE-PRUEBA.md`.

## Estado del feedback desde el móvil

`https://sides-preview.vercel.app/#feedback-status` (solo la cuenta admin; también «📋 Feedback status» en la hoja de cuenta y en Admin › Feedback): cada feedback con su(s) captura(s), su estado (⏳ pendiente / ✅ aplicado (PR #…) / 🙋 duda / 🔁 rehaciendo; es la línea **Estado** de FEEDBACK.md que el cron copia a la BD de pruebas) y «Try it ▸» al punto de la guía o a la pantalla donde se envió. Cada persona ve lo suyo en el bocadillo › «My feedback and its status».

## Feedback ligado a un punto

«⚠️ Report a problem here» (en la guía o en la pastilla) abre el bocadillo de feedback con el punto ya puesto. El feedback
guarda `point` (columna de la tabla `feedback`, `supabase/schema_v23_feedback_v2.sql`) y el documento FEEDBACK.md lo
muestra como «Prueba de la guía».
