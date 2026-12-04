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
| Tope por pedido (`SIDES_MAX_ORDER_USDC`) | 10 000 (por defecto) | **50** (configurado en Vercel) · también limita el precio al publicar (`over_order_limit`) |
| Tope de escrows abiertos (`SIDES_MAX_OPEN_USDC`) | sin tope | **500** (configurado en Vercel) |
| Tope de vendedores nuevos | **ninguno** (retirado el 4-dic, «mercado libre») | **ninguno** |
| Cargo de red (`SIDES_NETWORK_FEE_USDC`) | 0,05 a la tesorería de devnet `BzuJ…` | 0,05 a `SIDES_TREASURY` (USDC real) |
| «Pay with any token» (swap) | **solo vista previa**: lee la wallet y cotiza; nunca construye ni envía un swap | swap real a USDC con Jupiter en mainnet (máx. 50 $, `SIDES_MAINNET_SWAP`) |
| Textos y avisos | barra «Test app · Solana devnet · no real money», etiqueta TEST en el saldo, «test USDC», explorador con `?cluster=devnet` | «Beta · real money · USDC on Solana» (o «payments coming soon»), sin textos de prueba |
| Guarda de la wallet (`privy-login/src/txguard.js`) | solo firma en `solana:devnet` y con el programa de devnet | solo firma en `solana:mainnet` y con el programa de `/api/config` |
| **Custodia de entradas** (General Admission, p. ej. TOKEN2049) | email único por anuncio `t-<código>@custody.dentro.test` (dominio de **ejemplo**, no recibe nada) con botón Copiar y 3 pasos. «I've sent it» → «Dentro checks it's real» unos segundos → **«Listed · held by Dentro» (simulado)** y el anuncio queda a la venta | si existe `SIDES_CUSTODY_DOMAIN` muestra `t-<código>@<dominio>`; si no (hoy), el texto honesto «Dentro will contact you with the custody address». «I've sent it» deja el anuncio en revisión y un admin pulsa **«Ticket received»** a mano. El servidor rechaza el paso simulado (`bad_update`) |
| **QR de side event** | botón **«Use a sample QR (test app)»**: el servidor genera un QR de check-in de Luma de ejemplo con clave `dentro-sample-…` nueva cada vez, que pasa el revisor normal (publicar, comprar, My tickets, Show original QR) | no hay botón; `POST /api/listings?sample_qr=1` responde 404 y el revisor rechaza cualquier QR con clave `dentro-sample-` (`qr_sample_not_allowed`) |
| Side events y sus ids de Luma | de ejemplo (`evt-SidesSample…`, solo s1, s2, t1, t3) | los mismos de ejemplo hasta que salgan las listas oficiales |
| Ejecutor del escrow (sweep) | Vercel Cron diario + cron del servidor | Vercel Cron diario; no hace nada mientras no haya programa |

## Dónde mirar en el código
- Servidor: `api/_net.js` (`net()`, `publicNet()`, `custodyEmail()`), `api/wallet.js` (faucet), `api/rpc.js` (403 a devnet en la
  principal), `api/orders.js` (topes y «Coming soon»), `api/listings.js` (tope al publicar, custodia simulada, QR de ejemplo),
  `api/_chain.js` (claves de devnet prohibidas en la principal).
- Navegador: `web/app.js` (objeto `NET`), `web/real.js` (textos, faucet, custodia, QR de ejemplo), `web/pay.js` (swap: vista previa
  en pruebas, real en la principal), `web/tickets.js` (red mostrada en el ticket).

## Variables que solo existen o cambian en una de las dos
- `SIDES_CUSTODY_DOMAIN`: en pruebas no hace falta (por defecto `custody.dentro.test`). En la principal **no está definida**:
  cuando Dentro compre dominio y monte la recepción de correo (catch-all o alias `t-*`), se define allí y aparecen las direcciones.
- `SIDES_FAUCET_KEY`: solo pruebas. `SIDES_PROGRAM_ID`, `SIDES_TREASURY`, `SIDES_OPERATOR_KEY`, `SIDES_ARBITER_KEY`: la principal
  los tendrá tras desplegar el programa en mainnet (hoy sin ellos → «Coming soon»).
