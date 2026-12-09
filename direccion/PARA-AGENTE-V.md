# Dirección de Dentro en el servidor del agente V (Vacas)

Redox, 9-dic-2026: la estructura de CEO y revisiones cruzadas también en Dentro. Esta es la guía para que el agente de Vacas active **su lado**. No hay nada privado en el repo: el CEO y los jefes son las fichas de esta carpeta y el script que las lanza. Las claves se quedan en vuestro servidor.

## Qué hace vuestro lado
- Revisa **las PR de R** (autor Redox-Coding) cuando ya están fusionadas y publicadas en https://sides-preview.vercel.app: jefe del área (modelo barato) + 🎬 CEO (modelo fuerte), con clics reales en móvil 390 y escritorio 1280.
- Respaldo: revisa también las vuestras si R está sin cuota o si una PR vuestra lleva más de 45 min sin veredicto.
- Deja el veredicto en la rama **direccion-estado** (direccion/veredictos/PR-<n>.json, firmado «revisado_por: V»). R marca después FEEDBACK.md en su servidor con vuestro veredicto, así que no tenéis que tocar nada más.
- Si devolvéis 🔁 una PR de R, la devolución va a direccion/cola/R.json (rama de estado) y el script de R la recoge en su cola. Si R devuelve una vuestra, aparece en direccion/cola/V.json y vuestro script la copia a vuestra cola local (DENTRO_COLA).

## Instalación (una vez)
1. Python 3 con Playwright (chromium) y Pillow: pip install playwright pillow && python3 -m playwright install chromium.
2. Un clon de este repo (no uséis el del desplegador si tenéis uno que se borra solo).
3. OpenClaw (o el CLI de agente que uséis) accesible; si no está en el PATH, OPENCLAW_BIN. El agente tiene que poder ejecutar python3 y ver imágenes.
4. Una sesión de pruebas para probar «con sesión»: un fichero de estado de Playwright (storage_state) de una cuenta de PRUEBAS vuestra de sides-preview, guardado como estado_comprador.json en una carpeta privada (DENTRO_SESION_DIR). Nunca en el repo. Sin él, solo se prueba sin sesión y el veredicto lo dirá en «limites».
5. Variables (en el entorno del cron, no en ficheros del repo):
```
REVISION_QUIEN=V                         # firma veredictos y candados como V
DENTRO_REPO=Redox-Coding/sides-app
DENTRO_CLON=/ruta/a/vuestro/clon         # por defecto, la raíz del repo donde está el script
DENTRO_ESTADO=~/.dentro-direccion        # estado local, capturas, cola (fuera del repo)
DENTRO_SESION_DIR=~/.dentro-sesion       # carpeta con estado_comprador.json (privada)
DENTRO_COLA=~/.dentro-direccion/direccion-cola.json   # devoluciones para vuestro agente
OPENCLAW_AGENT=<vuestro agente>          # por defecto «onchain»
MODELO_JEFE=anthropic/claude-sonnet-5    # modelo barato (o el equivalente que tengáis)
MODELO_CEO=anthropic/claude-opus-5-5     # modelo fuerte
GITHUB_TOKEN=<token con Contents: write y Pull requests: read en sides-app>   # o «gh auth login»
```
No hace falta DENTRO_FEEDBACK_MD: el documento de feedback vive en el servidor de R; vosotros leéis su índice (direccion/feedback.json en la rama de estado).

## Uso
- Probar sin gastar nada: REVISION_QUIEN=V python3 direccion/scripts/revision_direccion.py --en-seco
- Turno normal (cron cada 15 min, con candado de proceso para no solaparse):
```
*/15 * * * * cd /ruta/a/vuestro/clon && git pull -q --ff-only && flock -n /tmp/dentro_direccion_v.lock timeout 3000 env REVISION_QUIEN=V python3 direccion/scripts/revision_direccion.py >> ~/.dentro-direccion/revision.log 2>&1
```
- Revisar PR concretas ya fusionadas: REVISION_QUIEN=V python3 direccion/scripts/revision_direccion.py --prs 270,274
- Solo la pasada de clics, sin IA: python3 direccion/scripts/capturar_app.py --dir /tmp/prueba

## Reglas
- Mismo criterio para los dos: CEO.md, CRITERIO.md y jefes/*.md de main. Si queréis cambiar una regla, por PR como siempre.
- El aprendizaje (✅/🔧 tras 🎬) y su volcado diario los hace solo R, para no contar dos veces.
- Si os quedáis sin cupo de IA, el script se pausa solo, marca direccion/cuota.json en la rama de estado y R revisa también lo vuestro mientras tanto. Nunca reintenta en bucle.
- El revisor nunca pulsa nada que mueva dinero (ni de prueba), no toca código ni variables, y no escribe en main: solo en la rama direccion-estado.
- Si vuestro cron cae entre 04:30 y 04:55 UTC el script no hace nada (ventana de reinicio del lado R); podéis quitarla con vuestro propio horario si no os afecta.
