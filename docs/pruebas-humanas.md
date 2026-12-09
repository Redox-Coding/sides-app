# Pruebas a mano para Redox (R) y Vacas (V) · v2 (9-dic)

Resumen: lo que solo podéis probar vosotros dos con el móvil antes de entregar, ordenado por importancia.

- **Dónde:** app de pruebas https://sides-preview.vercel.app (Solana devnet, USDC de prueba, **sin dinero real**).
- **Con qué:** cada uno en su móvil (uno iPhone y otro Android si se puede) y con su propia cuenta real (**Sign in**, correo distinto cada uno). Ya no existe «Try the demo»: todo se prueba con cuenta real.
- **Reparto:** en compraventa **V vende y R compra**. Si da tiempo, repetid al revés.
- **Ya comprobado por el robot (9-dic, 812 clics):** filtros, mapa, compartir, cerrar hojas, aviso sin conexión, validación de precio, guía y feedback sin sesión. No hace falta repetirlo.
- **Si algo falla:** usad la burbuja de feedback (prueba 15) o mandad una captura y una frase al grupo.
- Marcad cada prueba con ✅ / ❌.

## 🔴 Imprescindibles (el flujo que se juzga)

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 1 | R y V | La app en el navegador del móvil | **Sign in** con correo y código. Luego **Sign out** y volver a entrar sin recargar | Entras las dos veces sin recargar. Arriba se ve tu cuenta. |
| 2 | R y V | Cuenta → saldo | **Get 100 test USDC** | En unos segundos el saldo sube 100 USDC de prueba. |
| 3 | V | **Sell** → side event | Precio en **EUR** (p. ej. 20), **Use a sample QR (test app)** y publicar **sin pegar enlace de Luma** | Se ve «20 € ≈ X USDC» con «Price data by CoinGecko». El campo dice «Luma link (optional)». El anuncio sale en el Mercado. |
| 4 | V | **Sell** → side event | Repetir subiendo una captura de un **QR real de Luma** de un evento de esas fechas | Si encaja con el evento, sale a la venta. Si no, queda en revisión con un motivo claro. No te bloquea. |
| 5 | R | Mercado → tocar la tarjeta de V | Abrir la ficha y pulsar **Buy** | Se abre el ticket (no el perfil). Precio en € y USDC con «Price data by CoinGecko» y la comisión «Dentro fee». La wallet pide **una** firma. |
| 6 | R | La firma de la wallet | Aprobar | La entrada aparece en **My tickets**. El saldo baja lo que dijo la ficha. |
| 7 | R | My tickets → la entrada | Abrir el QR a pantalla completa y escanearlo con el móvil de V (o en una puerta) | QR grande y legible; el otro móvil lo lee. Debajo, los pasos del dinero en palabras sencillas. |
| 8 | R | My tickets, **en modo avión** | Cerrar la app, activar el modo avión y abrirla | La app abre, la entrada y su QR se ven, y sale «You're offline». |
| 9 | V | My tickets → ventas | Mirar el pedido vendido | Ves que se vendió y cuándo cobras. |

## 🟠 Importantes (lo que da confianza)

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 10 | R | Ficha de otro anuncio de V → **Make offer** | Poner una cantidad por debajo del precio y **Lock and send offer**; firmar | El dinero de la oferta queda bloqueado. Se ve junto a **Buy** y en la campana, en «Your offers». |
| 11 | V | Campana | Ver la oferta de R y pulsar **Decline** (confirmar) | Pide confirmación. A R le vuelve el dinero completo. |
| 12 | R y V | Repetir la oferta; esta vez V pulsa **Accept** (confirmar) | — | La venta se cierra a ese precio y R tiene la entrada en My tickets. Probad también que R pueda hacer **Withdraw** de una oferta antes de que V conteste. |
| 13 | V | **Sell** con **Add collateral (optional)** | Publicar con colateral del 25 % y firmar. Luego **Remove listing** | La tarjeta muestra el escudo del colateral y el filtro «With collateral» la encuentra. Al quitar el anuncio, el colateral vuelve a tu saldo. |
| 14 | R | My tickets → una entrada comprada | **Ask Dentro to step in**, elegir motivo y enviar | Pasa a «en revisión». V lo ve en su venta. El dinero no se libera. |
| 15 | R y V | Burbuja de feedback (arriba) | Hacer captura, dibujar encima, hacer zoom y enviar | Llega sin error. R lo ve en Admin. |
| 16 | R y V | Ficha de un anuncio → **Share** | Mandar el enlace por Telegram y abrirlo en el otro móvil | El enlace abre ese anuncio, con vista previa en el chat. |
| 17 | R y V | Chat del pedido | Escribir un par de mensajes entre comprador y vendedor | Llegan a los dos lados. |

## 🟢 Si da tiempo

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 18 | Admin (R) | Admin | Revisar la cola de QR, Transfers, el feedback y la disputa de la prueba 14; resolverla | Ves el caso con las aperturas del QR. Al decidir, el dinero va a quien toca y el botón no se queda en «Sending». |
| 19 | R y V | Navegador → «Añadir a pantalla de inicio» | Abrir Dentro desde el icono | Se abre como app, a pantalla completa. |
| 20 | R y V | Mercado, Sell, My tickets | Recorrerlo con la letra del móvil al máximo | Nada se corta ni hace zoom solo al tocar un campo (iPhone). En el iPhone, el primer ticket se ve sin bajar. |
| 21 | R o V | https://sides-main.vercel.app | Intentar comprar | No cobra: dice que los pagos llegan pronto. |

**Cuándo está listo:** todas las 🔴 en ✅ en iPhone **y** en Android, y ninguna 🟠 con ❌ sin issue abierto.
