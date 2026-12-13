# Criterio vivo de Redox y Vacas para Dentro (C-n)

Lo que Redox, Vacas y su equipo de pruebas (Mano, Morlito…) han dicho que quieren, convertido en reglas que se pueden comprobar en la app. Cada criterio lleva su origen (feedback id, PR o decisión con fecha). Lo mantiene el 🎬 CEO: lo más reciente de Redox o Vacas manda; si un criterio nuevo contradice uno viejo, se corrige el viejo.
Sembrado el 9-dic-2026 con proyectos/sides/feedback/FEEDBACK.md (feedback 7-9 dic), HECHOS-APRENDIDOS.md, CEREBRO.md y las PR #265-#268.

## Contador por criterio
Cada C-n termina con {✅ a · 🔧 f} y, si los hay, los últimos ejemplos aceptados: {✅ a · 🔧 f · ej. #266, #267}.
- **✅ a** = veces que el CEO aprobó citando este C-n y en 72 h nadie lo corrigió (refuerzo).
- **🔧 f** = veces que el CEO lo citó al aprobar y aun así Redox, Vacas o su equipo corrigieron (no bastó).
- Lo actualiza revision_direccion.py --volcar-aprendizaje (CEO.md, «Cómo aprendes»). Expresión: \{✅ (\d+) · 🔧 (\d+)(?: · ej\. ([^}]*))?\}$
- Un C-n con 🔧 ≥ 3 se reescribe o se parte. Con 🔧 > ✅ tras 5 usos, «⚠️ en revisión» y solo como «Ojo».

## Prueba y alcance (C-01…C-05)
- **C-01 Nada se da por hecho sin prueba.** Un cambio está hecho cuando se ha visto funcionar en la app PUBLICADA (sides-preview) con clics reales: móvil 390 táctil y escritorio 1280, sin sesión y con sesión. Sin esa prueba no hay ✅ («sin revisar» no es «aprobado»). (Redox 9-dic «QA humana es nuestra»; Hookthrone CIRCUITO §6d) {✅ 13 · 🔧 0 · ej. #300, #298, #295}
- **C-02 Responder a lo que se dijo.** Se compara con la frase literal del feedback, no con lo que entendió el agente. Si la frase pide quitar o cambiar algo, explicarlo o rodearlo no cuenta. (circuito Hookthrone; feedback 239e1520 → 232b9268) {✅ 1 · 🔧 1 · ej. #279}
- **C-03 Todos los tipos y todos los sitios.** Un cambio sobre «los anuncios» o «las tarjetas» se comprueba en CADA tipo publicado (entrada y QR de side event, con y sin colateral, propia y de otro, vendida, con oferta) y en tarjeta Y hoja. Lección: PR #266 dijo «quitado You pay» y seguía en la hoja de los QR (feedback 232b9268, Morlito 9-dic). (Redox 9-dic) {✅ 5 · 🔧 0 · ej. #298, #295, #288}
- **C-04 Lo declarado parcial se dice.** Si la PR aplica solo una parte de un feedback (p. ej. «solo la barra», 18e18e11), el resto queda «pendiente» con su motivo; no se marca entero como aplicado. (FEEDBACK.md 18e18e11) {✅ 2 · 🔧 0 · ej. #300, #266}
- **C-05 Probad clicando.** Los bugs se buscan como un humano: tocar cada botón, casilla y opción; no basta con que el código parezca bien. (feedback 98ba65a6, Redox 8-dic: «necesitamos que probéis los bugs clicando en las cosas, probad todo haciendo clicks») {✅ 7 · 🔧 1 · ej. #289, #287, #283}

## Clics y flujos (C-10…C-14)
- **C-10 Un clic hace lo que promete y nada más.** Pulsar o escribir dentro de una hoja (nombre, moneda, «pay with another token», razones de reporte, precio de oferta, casilla de texto) nunca abre otro anuncio ni cierra la hoja. (PR #265; feedback 8f983282, f6095d09, 3a2efd85, 6045088e, c88c9f42, c50ae7ff) {✅ 4 · 🔧 0 · ej. #290, #271, #269}
- **C-11 Cada enlace lleva a su sitio.** El pulgar de valoraciones, una notificación o un mensaje abren lo suyo (tu perfil, ese chat), no el anuncio de otra persona. (feedback ce2d40bd, 2ecb6587) {✅ 3 · 🔧 0 · ej. #290, #269, #265}
- **C-12 Nada se queda colgado.** Tras pulsar, el botón confirma o vuelve; nunca «Sending…» para siempre sin respuesta. (feedback 3e87aef0, PR #265) {✅ 2 · 🔧 0 · ej. #288, #265}
- **C-13 Lo que no hace falta, no se pide.** Si al vender ya eliges el evento, no se pide el enlace de Luma; se valida el QR. (feedback VAKtest 8-dic, PR #257) {✅ 0 · 🔧 0}
- **C-14 Las acciones principales juntas.** «Make offer» al lado de «Buy», del mismo tamaño, visible y pulsable sin bajar. (feedback c50ae7ff, PR #266) {✅ 3 · 🔧 0 · ej. #273, #266, #265}

## Textos (C-20…C-23)
- **C-20 Texto mínimo indispensable.** Notificaciones, avisos y hojas: directos, la mínima información para decidir. Si se puede decir en 5 palabras, no se usan 20. (feedback 03ff076d, Morlito 9-dic) {✅ 5 · 🔧 1 · ej. #295, #288, #287}
- **C-21 Una cosa = una línea en las tarjetas.** Colateral y «Verified» en líneas distintas; nada se monta ni se corta; lo secundario (Held by Dentro) en tooltip; fuera líneas que no aportan («Tickets by…»). (feedback 8de88364, PR #266) {✅ 1 · 🔧 0 · ej. #266}
- **C-22 El precio total, solo al pagar.** En tarjetas y hojas del anuncio se muestra el precio; el desglose («You pay … in total», comisión, cargo de red) se ve en el paso de pagar. (feedback 239e1520 y 232b9268) {✅ 1 · 🔧 0 · ej. #298}
- **C-23 Inglés en la interfaz y nombre «Dentro».** Nada visible dice «Sides», «Real mode», «Test/Real», «undefined» o «NaN». (AGENTS.md; PR #139, #127) {✅ 1 · 🔧 0 · ej. #298}

## Dinero (C-30…C-35)
- **C-30 Doble confirmación en lo irreversible con dinero.** Aceptar o rechazar una oferta, pagar, retirar: un segundo paso claro antes de ejecutar. (feedback 03ff076d: «he podido aceptar la oferta y se ha completado sin confirmación») {✅ 1 · 🔧 0 · ej. #269}
- **C-31 Nada de mainnet ni dinero real sin OK de Redox.** Lo de dinero se prueba en sides-preview (devnet, dinero de prueba); la app principal y mainnet solo con autorización expresa de Redox. Cualquier PR que lo toque sin OK es 🙋. (CEREBRO §4 «Autonomía») {✅ 1 · 🔧 0 · ej. #295}
- **C-32 Ofertas como OpenSea.** Ofertar bloquea oferta + 2,5 % en el escrow; aceptar = venta a ese precio; rechazar, retirar, 24 h o anuncio vendido/retirado = devolución completa. No se baja el precio del anuncio para todos. (Redox 8-dic, feedback 280de1d2, PR #267) {✅ 0 · 🔧 0}
- **C-33 El cargo de red de 0,05 $ en ofertas solo si se acepta.** Ofertar no cobra cargo de red; se cobra al aceptar. En compras no se devuelve nunca. (Redox 9-dic; CEREBRO §2 4-dic) {✅ 0 · 🔧 0}
- **C-34 El usuario sabe siempre dónde está su dinero.** Oferta bloqueada visible junto a Buy y en la campana, con cómo retirarla; «test USDC» en la app de pruebas. (PR #268, #269) {✅ 2 · 🔧 0 · ej. #298, #269}
- **C-35 La wallet va unida al perfil.** Es una wallet embebida del perfil: no se ofrece cambiarla. (feedback ce2d40bd) {✅ 1 · 🔧 0 · ej. #265}

## Móvil y aspecto (C-40…C-43)
- **C-40 Móvil primero.** Se revisa antes en 390 táctil: nada cortado por la derecha, tapado por la barra superior ni fuera de pantalla; botones de al menos 44 px. (HECHOS 4-dic «hojas cortadas»; CEREBRO F4 hojas altas) {✅ 10 · 🔧 0 · ej. #300, #295, #293}
- **C-41 La web no es plana.** Fondo y elementos con recursos visuales; los eventos con fondo propio cuidado (como ETHDenver), no fondos «pochos». (feedback 4-dic Mano «super plana»; 18e18e11) {✅ 1 · 🔧 0 · ej. #293}
- **C-42 El logo es el original.** Logo = proyectos/sides/marca/logo-original-redox-2026-12-09.jpg (ticket negro inclinado sobre degradado azul-violeta), no una versión básica. (feedback Morlito 9-dic, CEREBRO 9-dic) {✅ 0 · 🔧 0}
- **C-43 Movimiento con respeto.** Las barras se mueven (arrastre, inercia, pista de que hay más) y respetan «reducir movimiento». (feedback 18e18e11, PR #266) {✅ 1 · 🔧 0 · ej. #266}

## Técnico visible (C-50…C-54)
- **C-50 Versiones de caché subidas.** Si cambia un fichero de web/, sube su ?v= y la versión del service worker (sides-shell-vX); si no, el usuario con la app instalada no ve el cambio. (HECHOS 4-dic; PR #270) {✅ 14 · 🔧 0 · ej. #300, #298, #295}
- **C-51 Sin errores en la consola** al abrir mercado, hojas, mapa, vender, entradas y campana, con y sin sesión. (pasada base) {✅ 4 · 🔧 0 · ej. #288, #287, #283}
- **C-52 Publicado de verdad.** El revisor comprueba que lo que sirve sides-preview es el commit con la PR (index.html y sw.js); si el despliegue falló, no se revisa ni se da por hecho. (desplegador 4-dic) {✅ 10 · 🔧 0 · ej. #300, #295, #293}
- **C-53 Una PR, un propósito.** Cambios pequeños y que se puedan probar; lo que otro agente fusiona en paralelo no se pisa (rebase y volver a subir versiones). (AGENTS.md; HECHOS 5-dic) {✅ 1 · 🔧 0 · ej. #270}
- **C-54 Toda función nueva entra en la guía de pruebas.** Cada PR que añade o cambia algo que se puede probar en la app añade o actualiza su punto en la 🧪 Test guide (web/guide.js: qué probar, qué debe pasar, con qué cuenta y un botón Go que lleva EXACTAMENTE a esa pantalla u hoja) y pone en la PR su enlace https://sides-preview.vercel.app/?t=<punto>. Cómo: direccion/GUIA-DE-PRUEBAS.md. Sin punto en la guía no hay ✅. (Redox 10-dic) {✅ 0 · 🔧 0}

## Mapa y descubrimiento (C-60…C-61)
- **C-60 El mapa enseña todo por defecto.** Todos los side events del evento principal; después se filtra por día o «Show all» / el mes. (feedback 95b2a6f5 Morlito 9-dic, VAKtest 8-dic) {✅ 0 · 🔧 1}
- **C-61 Filtros a la altura de un marketplace.** Filtros completos y pestaña de actividad (ventas recientes, como «Activity» de OpenSea). (feedback 7c814ae0, Mano 7-dic) {✅ 0 · 🔧 0}

## Feedback (C-70)
- **C-70 Ningún feedback sin estado ni responsable, y la Dirección mira la sección Feedback.** Todo lo que llega por el bocadillo dorado sale en la sección Feedback (https://sides-preview.vercel.app/#feedback) con uno de los 8 estados (📥 recibido · ⏳ en cola · 🔧 en proceso · 🧪 aplicado sin revisar · ✅ revisado por el CEO · 🔁 devuelto · ❓ espera a Redox · 🚫 descartado) y un responsable. Los calcula solo, sin IA, tools/estado_feedback.py (servidor de R, cada 5 min) con la línea Estado de FEEDBACK.md, las PR y los veredictos; nadie los pone a mano. Para que cuadre: la PR que aplica un feedback cita su id (8 caracteres) en el título o el cuerpo, la que arregla un 🔁 dice «🔁 on #n», una pregunta va como «duda: …» y un descarte como «descartado: motivo». La Dirección revisa también la sección: al revisar una PR, el jefe abre #feedback y comprueba que los feedback de esa PR están ahí con su captura y su estado, y el CEO lee las alertas de arriba (⚠️ sin recoger > 2 h, parado > 24 h, aplicado sin PR, PR fuera de su cola; también en proyectos/sides/feedback/ALERTAS.md) y las nombra en «ojo» si siguen abiertas. (Redox 10-dic 22:13: «que no se pierda información por el camino») {✅ 0 · 🔧 0}
