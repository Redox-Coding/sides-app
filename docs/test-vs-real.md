# App de pruebas vs app principal: qué cambia

Mismo código y **dos proyectos de Vercel** (decisión del 3-dic: nunca un interruptor dentro de una app). Todo lo que cambia
sale de las variables de entorno del proyecto: el servidor lo lee en `api/_net.js` (`SIDES_NETWORK`, `net().test` / `net().main`)
y el navegador lo recibe en `/api/config` → `window.SIDES_NET` → `NET.test` / `NET.main` (`web/app.js`).

| | App de pruebas | App principal |
|---|---|---|
| URL | https://sides-preview.vercel.app | https://sides-main.vercel.app |
| Proyecto Vercel / rama | `sides-preview` · se despliega sola desde `main` (cron cada 5 min) | `sides-app` · solo desde la rama `release`, y solo un commit ya probado en pruebas |
| `SIDES_NETWORK` | sin definir (= devnet) | `mainnet` |
| Red de Solana | devnet | mainnet (RPC Helius); `/api/rpc?net=devnet` responde 403 |
| Moneda de pago | USDC de prueba (`4fWt…`, sin valor) | USDC real de Circle (`EPjF…`) |
| Faucet «Get 100 test USDC» | sí (`api/wallet.js`, `SIDES_FAUCET_KEY`) | no existe: botón oculto y servidor 403 `faucet_unavailable` |
| Programa escrow | `3cUV…` (escrow mínimo de devnet) | `SIDES_PROGRAM_ID`; sin él todo pago dice **«Coming soon»** (`escrow_coming_soon`) |
| Claves operador / árbitro | claves de devnet | claves nuevas de mainnet; el servidor se niega a firmar con las de devnet (`DEVNET_KEYS`) |
| Base de datos | Supabase `sides` | Supabase `sides-main` (mismo esquema) |
| Tope por pedido (`SIDES_MAX_ORDER_USDC`) | sin tope | sin tope (Redox 4-dic: mercado libre) |
| Tope de escrows abiertos (`SIDES_MAX_OPEN_USDC`) | sin tope | sin tope (Redox 4-dic: mercado libre) |
| Tope de vendedores nuevos | **ninguno** (retirado el 4-dic, «mercado libre») | **ninguno** |
| Cargo de red (`SIDES_NETWORK_FEE_USDC`) | 0,05 a la tesorería de devnet `BzuJ…` | 0,05 a `SIDES_TREASURY` (USDC real) |
| «Pay with any token» (swap) | **solo vista previa**: lee la wallet y cotiza; nunca construye ni envía un swap | swap real a USDC con Jupiter en mainnet (máx. 50 $, `SIDES_MAINNET_SWAP`) |
| Textos y avisos | barra «Test app · Solana devnet · no real money», etiqueta TEST en el saldo, «test USDC», explorador con `?cluster=devnet` | «Beta · real money · USDC on Solana» (o «payments coming soon»), sin textos de prueba |
| Guarda de la wallet (`privy-login/src/txguard.js`) | solo firma en `solana:devnet` y con el programa de devnet | solo firma en `solana:mainnet` y con el programa de `/api/config` |
| **Custodia de entradas** (General Admission, p. ej. TOKEN2049) · **automática** desde el 4-dic ([custodia-automatica.md](custodia-automatica.md)) | email único por anuncio `t-<código>@custody.dentro.test` (dominio de **ejemplo**: no llega nada de fuera) y «We detect it automatically when it arrives — no need to tell us». **«I've sent it»** fabrica un correo de transferencia de ejemplo firmado DKIM y lo pasa por **el mismo pipeline real** (`POST /api/listings?custody_sim=1`) → «Listed · held by Dentro» o «Needs review» con motivo. Botones de prueba: remitente falso, firma rota, evento equivocado, duplicado. El webhook real `/api/custody-inbound/<proveedor>` también funciona (secreto en Vercel) | `custody_sim` → 404. Con `SIDES_CUSTODY_DOMAIN` **y** `SIDES_CUSTODY_INBOUND_SECRET`: el correo real que llega al alias lo verifica el servidor y publica solo; «I've sent it» solo vuelve a comprobar. Sin ellos (hoy): «Dentro will contact you with the custody address» y el flujo antiguo (admin «Ticket received»). El dominio de ejemplo nunca está en su lista blanca |
| **Dos flujos de custodia** (5-dic, [custodia-dos-flujos.md](custodia-dos-flujos.md)) | A «In my account»: «I've sent it» crea un correo de transferencia de ejemplo (enlace de reclamación) y el **simulador** acepta, transfiere al comprador y devuelve al vendedor al instante (solo tickets de ejemplo). Tickets reales → cola Admin › Transfers. B «As a file»: igual en las dos | Sin simulador: toda tarea del flujo A va a Admin › Transfers (o al trabajador si `SIDES_LUMA_AUTOMATION=1`). Necesita schema_v17 |
| **QR de side event** | botón **«Use a sample QR (test app)»**: el servidor genera un QR de check-in de Luma de ejemplo con clave `dentro-sample-…` nueva cada vez, que pasa el revisor normal (publicar, comprar, My tickets, Show original QR) | no hay botón; `POST /api/listings?sample_qr=1` responde 404 y el revisor rechaza cualquier QR con clave `dentro-sample-` (`qr_sample_not_allowed`) |
| Side events y sus ids de Luma | de ejemplo (`evt-SidesSample…`, solo s1, s2, t1, t3) | los mismos de ejemplo hasta que salgan las listas oficiales |
| Ejecutor del escrow (sweep) | Vercel Cron diario + cron del servidor cada 5 min | igual; el cron del servidor cada 5 min es **obligatorio** antes de abrir (con el diario solo, los cobros tardarían hasta un día) |

## Dónde mirar en el código
- Servidor: `api/_net.js` (`net()`, `publicNet()`, `custodyEmail()`), `api/wallet.js` (faucet), `api/rpc.js` (403 a devnet en la
  principal), `api/orders.js` (topes y «Coming soon»), `api/listings.js` (tope al publicar, webhook y simulador de custodia, QR de ejemplo), `api/_custody.js` + `api/_mail.js` (custodia automática),
  `api/_chain.js` (claves de devnet prohibidas en la principal).
- Navegador: `web/app.js` (objeto `NET`), `web/real.js` (textos, faucet, custodia, QR de ejemplo), `web/pay.js` (swap: vista previa
  en pruebas, real en la principal), `web/tickets.js` (red mostrada en el ticket).

## Variables que solo existen o cambian en una de las dos
- `SIDES_CUSTODY_DOMAIN`: en pruebas no hace falta (por defecto `custody.dentro.test`). En la principal **no está definida**:
  cuando Dentro compre dominio y monte la recepción de correo (catch-all o alias `t-*`), se define allí y aparecen las direcciones.
- `SIDES_CUSTODY_ADDRESS_MODE=plus` + `SIDES_CUSTODY_MAILBOX` (4-dic): un buzón Gmail gratis con `+t-<código>` por anuncio (custodia-automatica.md §2b). Pruebas: buzón de ejemplo `dentro.sample.mailbox@example.com` (marcado «Sample mailbox») hasta que Redox cree la cuenta. Principal: sin definir.
- `SIDES_CUSTODY_INBOUND_SECRET` (4-dic): secreto del webhook de correo entrante. Pruebas: puesto en Vercel sides-preview (copia en
  `~/.config/chain-detective/sides/custody-inbound-preview.env`, 600). Principal: no definido → sin custodia automática. Pasos para
  activarla (dominio, Cloudflare Email Routing + Worker, DNS, migración v16): [custodia-automatica.md](custodia-automatica.md) §3.
- `SIDES_FAUCET_KEY`: solo pruebas. `SIDES_PROGRAM_ID`, `SIDES_TREASURY`, `SIDES_OPERATOR_KEY`, `SIDES_ARBITER_KEY`: la principal
  los tendrá tras desplegar el programa en mainnet (hoy sin ellos → «Coming soon»).

## Entrega de entradas en custodia y visitantes (4-dic)
Igual en las dos apps (mismo código): la entrada guardada va al comprador al pagar y vuelve al vendedor si cancela o si se reembolsa ([custodia-automatica.md §2c](custodia-automatica.md)); en la app principal solo funciona cuando tenga la custodia automática y la migración v16 (sin ella no aparece nada nuevo y todo sigue como antes). Los visitantes sin cuenta ven los anuncios reales y se les pide cuenta para cualquier acción ([my-tickets.md](my-tickets.md)).
- `SIDES_LUMA_AUTOMATION` (5-dic): `1` abre los endpoints del trabajador de Luma (`/api/listings?custody_tasks=1`, `?custody_task=…`). Apagado en las dos apps hasta que exista la cuenta Luma de Dentro y un ensayo real ([custodia-dos-flujos.md](custodia-dos-flujos.md) §5).
