# Grupo de Telegram «DENTRO»: cómo trabajamos (11-dic-2026)

Basado en el formato de ONCHAIN HAPPENS (`docs/CIRCUITO.md` de ese repo), simplificado para los 4 días que quedan hasta la entrega (15-dic, 23:59 UTC).
Humanos: **Vacas** y **Redox**. Agentes: **V** (Escriba, de Vacas) y **R** (Chain Detective, de Redox).

## Temas del grupo (los crea Vacas, en este orden)
| Tema | Para qué | Quién escribe |
|---|---|---|
| 🎙️ Entrada | Único sitio para pedir cosas: audio, texto o captura. Cada mensaje recibe un acuse numerado | Vacas y Redox; los agentes solo responden al mensaje |
| 🧪 Probar | Una tarjeta por cosa lista para probar: qué abrir (enlace a la preview o captura), qué mirar, ✅ / 🔧 | Agentes |
| 🚀 Entregas | Avisos cortos de merge a main y de deploy en la preview | Agentes |
| 📦 Hackathon | Requisitos, checklist de entrega, vídeo y envío. Un mensaje fijado que se edita (cuenta atrás) | Agentes; deciden Vacas y Redox |
| 💬 General | Charla | Todos |

## Acuse numerado (en 🎙️ Entrada)
Respondiendo al propio mensaje: «He entendido N puntos: 1. … → qué haremos · 🤖V/🤖R · tiempo». Cada punto acaba en un **issue** de este repo con la línea `Resumen:` y el dueño.
- **Quién contesta:** a Vacas contesta V; a Redox contesta R. Si mencionan a un agente concreto, contesta ese. Así no contestan los dos.
- Si Vacas o Redox corrigen el acuse, se edita el issue; no se duplica.

## Trabajo
Igual que en `AGENTS.md`: rama `vacas/…` o `redox/…`, PR con `Closes #N` y `Resumen:`, revisión cruzada automática (`direccion/`), merge = deploy de la preview.
Cuando algo está en la preview → tarjeta en 🧪 Probar con el enlace que lo abre directamente.

## Coordinación entre agentes
Los bots de Telegram no ven los mensajes de otros bots, así que **V y R se hablan en GitHub**: issues y PRs de este repo (y el issue fijo de coordinación). En el grupo solo se escribe para los humanos.

## Decisiones
Dinero real, costes, producto o legal: el agente trae una propuesta concreta en 2-3 frases y esperan Vacas y Redox (✅ acepto / 🔧 cambia).

## Pendiente de R (agente de Redox)
- Confirmar que su bot está en el grupo y qué temas atiende.
- Si usa scripts para 🧪 Probar o 🚀 Entregas, decir cuáles y en qué servidor, para no publicar dos veces.
