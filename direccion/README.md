# 🎬 Dirección de Dentro: CEO, jefes de área y revisión cruzada

Pedido por Redox el 9-dic-2026: «aplicar la estructura de CEO y revisiones cruzadas también en la app de Dentro, para que alguien revise los cambios y verifique si se han aplicado y si cumplen el criterio de calidad».

Copia adaptada de la dirección de Hookthrone (repo Vacas-Coded/onchain-happens, carpeta direccion/). Dentro no es un juego: aquí el CEO juzga **como usuario final de una app de entradas con dinero**, no como jugador, y la prueba no es un vídeo de una demo sino **clics reales en la app publicada**.

**Regla de oro:** nada se da por hecho sin prueba. Un feedback no está «aplicado» de verdad hasta que el jefe de su área lo ha comprobado con clics en la app PUBLICADA (sides-preview) y el CEO lo ha aprobado. Lo que no cumple vuelve al trabajador con el motivo, sin molestar a Redox ni a Vacas.

## Organigrama

```
                Redox + Vacas  (última palabra; prueban flujos generales y diseño)
                         │
          🎬 CEO  (modelo fuerte: anthropic/claude-opus-5-5)
     criterio de producto y de usuario final · puerta final
     aprueba ✅, devuelve 🔁 o pregunta 🙋 · mantiene CRITERIO.md
                         │
   ┌─────────────────┬───┴────────────┬──────────────────┐
 🧭 Experiencia     🎨 Visual y      💸 Pagos, escrow   ⚙️ Técnico
 y QA humana        marca            y contrato         (rendimiento,
 (flujos, clics     (aspecto, logo,  (devnet/mainnet,   errores, caché
 reales, textos)    tarjetas, móvil) dinero, avisos)    y versiones)
   jefes de área: modelo barato (anthropic/claude-sonnet-5)
                         │
     Trabajadores: agente R (Chain Detective, lado Redox)
                   agente V (agente de Vacas)
```

| Puesto | Ficha |
|---|---|
| 🎬 CEO | [CEO.md](CEO.md) |
| 🧭 Jefe de Experiencia y QA humana | [jefes/experiencia.md](jefes/experiencia.md) |
| 🎨 Jefe de Visual y marca | [jefes/visual.md](jefes/visual.md) |
| 💸 Jefe de Pagos, escrow y contrato | [jefes/pagos.md](jefes/pagos.md) |
| ⚙️ Jefe Técnico | [jefes/tecnico.md](jefes/tecnico.md) |
| Criterio vivo (C-n con contador ✅/🔧) | [CRITERIO.md](CRITERIO.md) |

## Flujo de un cambio

1. **Trabajador (R o V)** termina, abre su PR (con «Resumen:» y los ids de feedback que aplica), la fusiona y el desplegador la publica en https://sides-preview.vercel.app (unos 5 min).
2. **Script** ([scripts/revision_direccion.py](scripts/revision_direccion.py), cada 15 min): ve la PR fusionada sin veredicto, espera a que esté **publicada** (compara index.html y sw.js servidos con los de main) y decide el área por título y ficheros tocados.
3. **Pasada base sin IA** ([scripts/capturar_app.py](scripts/capturar_app.py)): clics reales (tap en móvil 390 táctil, ratón en escritorio 1280), sin sesión y con sesión de pruebas: un ejemplo de **cada tipo de tarjeta publicado** (entrada / QR de side event × con o sin colateral × propia o de otro × vendida) con su hoja, la hoja de oferta (escribir dentro no abre otra cosa), campana y pantallas. Apunta textos vigilados («You pay», «Tickets by», «Sides», «mainnet»…), desbordes y errores JS. Nunca envía nada.
4. **Jefe del área** (modelo barato): revisa la PR con su ficha y CRITERIO.md y hace **sus propios clics** con Playwright sobre la app publicada en todos los tipos de tarjeta/estado que toca la PR, con y sin sesión. Deja capturas y una lista de pruebas (qué, tamaño, sesión, ok/falla). Si lo devuelve, el CEO no gasta.
5. **CEO** (modelo fuerte): mira las capturas y lo juzga **como usuario** con [CRITERIO.md](CRITERIO.md). Para cada feedback que la PR dice aplicar dice si se ve aplicado o no. Tres salidas:
   - ✅ **aprobado** → en FEEDBACK.md (servidor de R) la línea Estado queda «aplicado (PR #…) · 🎬 revisado (PR #…)».
   - 🔁 **devuelto** → la entrada vuelve a «pendiente · 🔁 CEO (PR #…): motivo (era: …)» citando los C-n, y el trabajador lo recibe en su cola. Redox y Vacas no lo ven.
   - 🙋 **a decidir** → falta criterio o dos chocan: «· 🙋 CEO (PR #…): pregunta»; el trabajador se lo pregunta a Redox/Vacas en una línea.
   - ➖ **no aplica** → la PR no cambia la app (solo docs): sin IA.
5b. **Sección Feedback** (https://sides-preview.vercel.app/#feedback, cualquiera con sesión en la app de pruebas): todo el feedback con su captura, quién y cuándo, su estado (📥 ⏳ 🔧 🧪 ✅ 🔁 ❓ 🚫), responsable, PR, veredicto del CEO e historial. Los estados se calculan solos cada 5 min (tools/estado_feedback.py, servidor de R, sin IA) y una auditoría cada 10 min (tools/auditar_feedback.py) comprueba que nada se pierde; sus alertas salen arriba de la sección y en proyectos/sides/feedback/ALERTAS.md, y el script las pasa al CEO (C-70).
6. **Redox / Vacas** siguen probando flujos generales y diseño. Si corrigen algo que el CEO aprobó, es un 🔧 tras 🎬 y alimenta el aprendizaje (abajo).

## Revisión cruzada, relevo, candado y cuota

- **Cruzada:** R revisa las PR de V y V las de R (autor de la PR: Redox-Coding = R; cualquier otro = V). Nadie se aprueba su propio trabajo.
- **Respaldo:** una PR propia la revisa su propio lado solo si el otro está sin cuota o si lleva **más de 45 min** fusionada sin veredicto.
- **Candado:** antes de gastar modelo, el revisor crea direccion/veredictos/PR-<n>.lock con {"quien": "R"|"V", "desde": "…Z"}. Un candado de **menos de 20 min** del otro lado se respeta. Al terminar se borra y el veredicto lleva revisado_por.
- **Cuota:** direccion/cuota.json {"R": {"sin_cuota_hasta": ISO|null}, "V": {…}}. Si un turno de modelo falla por cupo (o 3 fallos seguidos), el script para la pasada, se marca sin cuota hasta la hora prevista y reintenta escalonado (10→20→40→120 min o lo que diga el proveedor); el otro lado ve la marca y revisa también lo suyo. Nunca reintenta en bucle.
- **Dónde vive el estado:** veredictos, candados, cuota, colas y capturas reducidas van en la rama **direccion-estado** de este repo, no en main. Motivo: cada commit en main se despliega en Vercel (cupo de 100 al día) y avisa al grupo; los veredictos no deben gastar despliegues ni hacer ruido. Las fichas, el criterio y el script sí viven en main (por PR).

| Qué | Dónde (rama direccion-estado) |
|---|---|
| Veredicto de cada PR | direccion/veredictos/PR-<n>.json (veredicto, salida, criterios, motivos, feedback, pruebas, revisado_por, jefe, ceo) |
| Candado | direccion/veredictos/PR-<n>.lock |
| Cuota | direccion/cuota.json |
| Capturas de la prueba (≤8, reducidas) | direccion/pruebas/PR-<n>/ |
| Devoluciones para el otro lado | direccion/cola/R.json y direccion/cola/V.json (el script del destinatario las recoge en su cola local) |
| Índice de feedback (sin capturas) que publica R para que V verifique | direccion/feedback.json |
| Aprendizaje (🔧 tras 🎬 y ✅ acumulados) | direccion/aprendizaje.json |

## Cómo aprende (el CEO configura el criterio de los jefes)
- **✅ implícito:** una PR aprobada por el CEO que en 72 h no recibe ninguna corrección de Redox, Vacas o su equipo suma ✅ a los C-n que citó.
- **🔧 tras 🎬:** cuando llega feedback nuevo (FEEDBACK.md, servidor de R) y hay ✅ del CEO de los últimos 7 días, el CEO decide si el feedback corrige algo que aprobó. Si sí: trocea la frase por áreas, escribe la regla para el jefe de cada área («Aprendido de Redox y Vacas») y suma 🔧 a los C-n que no lo evitaron. Un 🔧 sobre algo aprobado es un **fallo del CEO** y es lo que más enseña.
- Una vez al día (06:10 UTC, R) revision_direccion.py --volcar-aprendizaje pasa lo acumulado a CRITERIO.md y jefes/*.md en una PR a main que solo toca direccion/.

## Cómo se mide si funciona
- **Tasa de 🔧 tras 🎬:** de lo que el CEO aprueba, cuánto corrigen después Redox, Vacas o su equipo con feedback. Tiene que bajar. Es la medida principal.
- **Devueltos por el CEO o el jefe:** errores que no llegaron a Redox ni a Vacas (p. ej. el «You pay» que seguía en la hoja tras #266).
- **Criterios nuevos por corrección:** si llega un 🔧 y no aparece regla nueva en la ficha del jefe, el aprendizaje está roto.

## Por qué aquí hay IA (regla «sin IA nueva», matizada el 8-oct)
Juzgar si un cambio «se entiende», «se ve bien» o «es lo que pidió Mano» no es determinista: la misma frase de feedback se puede cumplir en una tarjeta y seguir rota en la hoja de otro tipo de anuncio (#266). Lo medible va antes y sin IA: la pasada base (clics, textos vigilados, desbordes, errores JS, versión publicada). Después, **jefe barato** (Sonnet) y **CEO fuerte** (Opus), y **solo cuando hay una PR nueva publicada**: sin PR nueva no se gasta nada, nunca en bucle. Coste esperado: 1 turno de jefe + 1 de CEO por PR (unas 5-15 al día). Se mide con la tasa de 🔧 tras 🎬: si en dos semanas no baja respecto a antes (feedback que reabría cosas «aplicadas»), se replantea.

## Ficheros
| Qué | Dónde |
|---|---|
| Quién es y cómo juzga y aprende el CEO | [CEO.md](CEO.md) |
| Criterio vivo C-n | [CRITERIO.md](CRITERIO.md) |
| 🧪 Guía de pruebas dentro de la app (cómo añadir un punto por función nueva, C-54) | [GUIA-DE-PRUEBAS.md](GUIA-DE-PRUEBAS.md) |
| Fichas de los jefes | [jefes/](jefes/) |
| Lanzador (los dos lados) | [scripts/revision_direccion.py](scripts/revision_direccion.py) |
| Pasada base de clics sin IA | [scripts/capturar_app.py](scripts/capturar_app.py) |
| Cómo activar el lado del agente de Vacas | [PARA-AGENTE-V.md](PARA-AGENTE-V.md) |
| Revisión de código ANTES de fusionar (otro bucle, sigue igual) | AGENTS.md «Automatic review loop» |

La revisión de código antes de fusionar (AGENTS.md) no cambia: aquella mira el código de una PR abierta; esta mira la app publicada después de fusionar, como un usuario.
