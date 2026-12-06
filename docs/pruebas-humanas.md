# Pruebas a mano para Redox (R) y Vacas (V)

Resumen: lo que tenéis que probar vosotros dos con el móvil antes de entregar, ordenado por importancia.

- **Dónde:** app de pruebas https://sides-preview.vercel.app (Solana devnet, USDC de prueba, **sin dinero real**).
- **Con qué:** cada uno en su móvil (uno iPhone y otro Android si se puede) y con su propia cuenta real («Sign in», correo distinto cada uno).
- **Reparto:** en las pruebas de compraventa **V vende y R compra**. Si da tiempo, repetid al revés.
- **Si algo falla:** captura + una frase de qué esperabas en el grupo. Escriba lo pasa a GitHub.
- Marcad cada prueba con ✅ / ❌.

## 🔴 Imprescindibles (el flujo que se juzga)

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 1 | R y V | La app en el navegador del móvil | Pulsar **Sign in**, entrar con el correo y el código | Entras sin recargar. Arriba se ve tu cuenta y la barra «Test app · Solana devnet · no real money». |
| 2 | R y V | Cuenta → saldo | Pulsar **Get 100 test USDC** | En unos segundos el saldo sube 100 USDC con la etiqueta TEST. |
| 3 | V | **Sell** | Elegir un side event, precio en **EUR** (p. ej. 20), **Use a sample QR (test app)** y publicar | Ves «20 € ≈ X USDC» con la cita a CoinGecko. El anuncio aparece en el Mercado en 1–2 s. |
| 4 | R | Mercado → el anuncio de V | Abrir la ficha y pulsar comprar | Precio en € y en USDC, comisión «Dentro fee (2.5%)» y quién paga qué. La wallet pide **una** firma. |
| 5 | R | La firma de la wallet | Aprobar | «Locking the test USDC in the escrow (Solana devnet)» y luego la entrada en **My tickets**. El saldo baja lo que dijo la ficha, ni un céntimo más. |
| 6 | R | My tickets → la entrada | Abrir la entrada y ver el QR a pantalla completa | QR grande y legible. Debajo, la línea de pasos del dinero («paso N de 4») en palabras sencillas. |
| 7 | R | My tickets, **en modo avión** | Cerrar la app, activar el modo avión y abrirla otra vez | La app abre, la entrada y su QR se ven, y sale el aviso «You're offline». |
| 8 | V | My tickets → pestaña de ventas | Mirar el pedido vendido | Ves que se vendió y cuándo cobras («24 h después del evento si nadie se queja»). |

## 🟠 Importantes (lo que da confianza)

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 9 | R | My tickets → la entrada comprada | **Ask Dentro to step in**, elegir un motivo y enviar | El pedido pasa a «en revisión» en rojo. V lo ve en su venta. El dinero no se libera. |
| 10 | V | **Sell** con **Add collateral (optional)** | Publicar otro anuncio con colateral del 25 % y aprobar la firma | La tarjeta del Mercado muestra «🛡️ Collateral X USDC». Funciona el filtro «With collateral». |
| 11 | V | El anuncio con colateral | **Remove listing** | El anuncio desaparece y el colateral vuelve a tu saldo. |
| 12 | R | Checkout de cualquier anuncio → **Pay with any token** | Mirar qué tokens de tu wallet pueden pagar | Lista en palabras sencillas («You can pay with…» / por qué otro no). En la app de pruebas solo cotiza: **no** hace swap. |
| 13 | V | Sell → QR que **no** es de Luma (cualquier captura con un QR) | Intentar publicarlo | Lo rechaza con un motivo claro y no sale a la venta. |
| 14 | R y V | Ficha de un anuncio → compartir | Compartir el enlace por Telegram y abrirlo desde el otro móvil | El enlace abre directamente ese anuncio, con vista previa en el chat. |

## 🟢 Si da tiempo

| # | Quién | Qué abrir | Qué hacer | Qué debería pasar |
|---|---|---|---|---|
| 15 | R y V | Cuenta | **Sign out** y volver a entrar sin recargar | Se abre otra vez la ventana de login. |
| 16 | R y V | Navegador → «Añadir a pantalla de inicio» | Abrir Dentro desde el icono | Se abre como app, a pantalla completa, sin la barra del navegador. |
| 17 | R y V | Mercado, Mapa, Sell, My tickets | Recorrerlo todo con la letra del móvil al máximo | Nada se corta ni se sale de la pantalla, y ningún campo hace zoom solo al tocarlo (iPhone). |
| 18 | Admin (R) | Admin | Revisar la cola de QR / Transfers y la disputa de la prueba 9 | Ves el caso con las aperturas del QR. Al decidir, el dinero va a quien toca. |
| 19 | R o V | https://sides-main.vercel.app | Intentar comprar | Dice «Coming soon»: la app principal todavía no cobra. |

**Cuándo está listo:** todas las 🔴 en ✅ en iPhone **y** en Android, y ninguna 🟠 con ❌ sin issue abierto.
