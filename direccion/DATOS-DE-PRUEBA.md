# Datos fijos de prueba para la Dirección (app de pruebas)

Pedido por Redox el 9-dic-2026 tras los veredictos 🔁 de la PR #265 y 🙋 de la #268: los revisores no podían ver con clics reales lo que necesita un dato vivo (una oferta bloqueada, un pedido con «Report a problem», una disputa para Admin). Aquí está qué hay, con qué cuenta se ve y cómo se regenera.

**Solo app de pruebas:** https://sides-preview.vercel.app (Solana devnet, dinero de prueba, BD de pruebas «sides»). El script se niega a correr si la BD es la principal o la red no es devnet. Nunca en la app principal.

## Cuentas

| Papel | Nombre en la app | Sesión guardada (servidor de R) |
|---|---|---|
| Vendedor de prueba | Morlito | ~/.local/share/sides-privado/flujo/estado.json |
| Comprador de prueba | Lucia QA | ~/.local/share/sides-privado/flujo/estado_comprador.json |
| Admin | la cuenta de Redox (la de prueba no es admin) | — |

## Qué hay y dónde se ve

| Dato | Qué es | Dónde se ve con clics | Sirve para |
|---|---|---|---|
| **(a) Oferta abierta** | Lucia QA tiene una oferta bloqueada (≈ 55 % del precio, ahora $22 sobre $40) en el anuncio fijo de Morlito «Solana Builders Breakfast · QR» (ETHDenver, nota «Dentro test listing · fixed data for reviews»). | Comprador: abrir ese anuncio → «Offer $22 · Withdraw» junto a Buy, y la caja «Your offer … locked»; campana → «Your offers». Vendedor: campana → la oferta con Accept/Decline y su paso de confirmación. Barra de arriba del comprador: saldo + 🔒 lo bloqueado. | PR #268 (oferta visible + confirmación al retirar), C-30, C-34; ofertas en vivo (#294). |
| **(b) Pedido para «Report a problem»** | El pedido pagado más reciente de Lucia QA con el plazo de queja abierto (release en 2027). | Comprador: My tickets → ese pedido → «⚠️ Report a problem»: razones (botones) y casilla de texto. Se puede abrir y cerrar sin enviar. | Feedback 3a2efd85 (razones), C-10. |
| **(c) Saldo** | Lucia QA con al menos 60 test USDC. | Comprador: cualquier anuncio → Buy → Continue: «Pay with another token · preview» y el botón de pagar. | Feedback f6095d09, C-10. |
| **(d) Disputa para Admin** | Un pedido entre dos personas simuladas en «dispute», con el detalle «[fixture Dirección] …». | Cuenta admin (Redox): Admin › Disputes → el caso → botón de resolver. | Feedback 3e87aef0 («Sending…» del admin), C-12. |

«Report this user» (feedback 6045088e) no necesita dato fijo: cualquier perfil de vendedor simulado tiene «Report».

## Reglas para quien prueba

- Mirar y tocar todo vale; **enviar** consume el dato: aceptar/rechazar/retirar la oferta, enviar una queja o resolver la disputa. No pasa nada (es dinero de prueba): el script lo vuelve a crear en la siguiente ejecución.
- La oferta caduca a las **24 h** (regla del contrato y de la API): para que siempre haya una, el script se tiene que relanzar (ver abajo).
- No usar estas cuentas para comprar entradas de otros agentes ni para dejar anuncios a medias.

## Cómo se regenera (idempotente)

Desde un clon de sides-app con node_modules instalados (npm install) y las claves de pruebas en ~/.config/chain-detective/sides/ (servidor de R):

    python3 tools/datos_prueba_direccion.py           # crea lo que falte y enseña el estado (JSON)
    python3 tools/datos_prueba_direccion.py --estado  # solo mira, no cambia nada
    node tools/datos_prueba_direccion.js estado       # lo mismo sin navegador

Qué hace, por orden:
1. **Anuncio fijo de Morlito** (si no hay uno activo con la nota de arriba): lo publica por el handler real de la API con el QR de muestra del side event (como «Use a sample QR»), $40.
2. **Saldo de Lucia QA**: si baja de 60, +100 test USDC del grifo de devnet.
3. **Disputa de Admin** (si no hay ninguna abierta con «[fixture Dirección]»): una persona simulada compra un QR barato de otra (escrow devnet real) y lo reporta con foto → estado «dispute».
4. **Pedido para reportar**: elige el pedido pagado más reciente de Lucia con el plazo abierto (hay muchos); si no hubiera, sale en «missing».
5. **Oferta de Lucia** (si no tiene una abierta en el anuncio fijo): abre la app publicada con la sesión guardada de Lucia, toca «Make offer», escribe el 55 % del precio y «Lock and send offer». La firma la hace su wallet de Privy en el navegador (el servidor no tiene su clave).

Termina con código 0 si no falta nada y 1 si algo quedó en «missing» (sale en el JSON).

**Pendiente de decisión (Redox):** engancharlo a la pasada de la Dirección (una línea en trackers/dentro_direccion.sh antes de revisar, o un cron diario) para que la oferta no caduque nunca. Hoy se lanza a mano; el primer lote se creó el 9-dic-2026 a las 16:16 UTC.

## Notas técnicas

- Solo actúa como las dos cuentas de QA (por su Privy DID, variables DIR_SELLER_DID / DIR_BUYER_DID) y como personas simuladas (sim:dentro:*); cualquier otra cuenta → se niega.
- El simulador del mercado (tools/simular_mercado.js) decide solo ofertas sobre anuncios de personas simuladas, así que no toca la oferta de Lucia sobre el anuncio de Morlito; sí puede hacerle ofertas a Morlito (más datos para la campana del vendedor).
- Lo creado queda en la BD de pruebas y en devnet; la limpieza es la normal (retirar la oferta, quitar el anuncio desde la app).

## Pruebas repetibles para las devoluciones 🔁 (10-dic-2026)

Pedido por el CEO en las devoluciones de #280, #299, #309 y #311: una prueba visible que cualquiera de la Dirección pueda repetir con clics en https://sides-preview.vercel.app. Ninguna gasta dinero ni deja nada a medias si se sigue tal cual. Capturas de referencia (390 táctil y 1280): rama direccion-estado, carpeta direccion/pruebas/R-encargoA-1210/.

| Qué | Cuenta | Pasos con clics | Qué se tiene que ver | Al terminar |
|---|---|---|---|---|
| **(e) Cambiar precio** (#309, #310, #317) | Morlito | Market › ETHDenver › tarjeta «Solana Builders Breakfast» con «Your listing» (el anuncio fijo, $40) → **Change price** → escribir 0.5 → Save price → escribir 41 → Save price → cerrar la hoja → esperar 10 s | Botón encima de «Remove my listing»; campo con el precio actual; con 0.5 el aviso «Enter a price between 1 and 10,000» en su sitio; con 41 la hoja y la tarjeta dicen $41 y **no** vuelven a $40 tras la sincronización | Volver a abrirlo y dejarlo en **40** (la oferta fija de Lucia, $22, tiene que seguir por debajo) |
| (e') Sin botón en lo ajeno | Lucia QA y sin sesión | Abrir ese mismo anuncio | No hay «Change price» | — |
| **(f) Borrador de Vender con sesión** (#311, #392) | Morlito | Sell → evento HK Web3 Festival → precio 47 + nota + «Add collateral» → **recargar** la página | Vuelve todo sin salir de Sell (evento, precio, nota y la casilla de colateral marcada) con «Draft restored from your last visit · Clear»; Clear mide 44 px | Pulsar **Clear**. Nunca Publish |
| **(g) Report this user** (#299, #391) | Lucia QA (con sesión) | Market → tocar una tarjeta de otra persona → en la hoja, la fila del vendedor con **«Profile ›»** → en el perfil, **Report** → escribir en la casilla | Se abre «Report this user» con la casilla; escribir no cierra la hoja | Cerrar con ✕, **sin** Send report. Sin sesión el perfil no ofrece Report (hay que entrar) |
| **(h) Confirmación de Accept / Decline** (#280) | Morlito | Campana 🔔 → una oferta pendiente (la fija de Lucia, $22, o una de una persona simulada) → **Accept** → Back → **Decline** → Back | Accept: «Sell for $X? … This can't be undone.» con «Yes, sell for $X» y Back. Decline: «Decline $X? The buyer gets their money back…» con «Yes, decline» y Back | No pulsar nunca «Yes» |
| **(i) Hoja solo con el precio** (#280, #387) | Cualquiera | Abrir cualquier anuncio (entrada o QR) → Buy | La hoja solo enseña el precio; la comisión del 2,5 % y el cargo de red salen en el paso de pagar | Cerrar sin pagar |

