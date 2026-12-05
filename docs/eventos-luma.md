# Catálogo de eventos y Luma (para Dentro)

> **5-dic 16:37 (Redox):** ya no es «solo Luma»: los eventos no-Luma de la tabla también están en el catálogo de pruebas, con su perfil de
> entrada ([perfiles-entrada.md](perfiles-entrada.md), fechas recomprobadas). La sección 3 «Quedan fuera» es histórica.

> Generado el 5-dic-2026 (investigación de solo lectura pública) y recomprobado en vivo con api/_luma.js: DAS NYC 2027 transfer ON; HK Web3 Festival, ETHConf y ETHPrague transfer off. Reglas y flujos: [luma.md](luma.md). En el catálogo de la app de pruebas hoy: Breakpoint 2027 (transferencia) y TOKEN2049/ETHDenver (entrada principal fuera). Añadir DAS NYC, HK Web3 Festival, ETHConf o ETHPrague = decisión de Redox.

Comprobado el **5 de diciembre de 2026** (UTC). Solo lectura pública: webs oficiales, API pública de Luma (`api.lu.ma/url` y `api.lu.ma/event/get`, ≤1 petición/s) y buscadores. No se ha registrado nada ni contactado a nadie.

**Cómo leer «transfer Luma»:** es el campo `ticket_transfer_enabled` del JSON público del evento. Según la ayuda oficial de Luma, la transferencia de entradas **solo existe en planes Enterprise**: el titular pulsa *Transfer*, mete el email del destinatario, y este reclama con un enlace; la entrada sigue siendo del vendedor hasta que se reclama (y se cancela la transferencia si se hace check-in antes) — https://help.luma.com/p/ticket-transfer. Toda entrada de Luma lleva un **QR** (el mismo en email, web, app y Apple/Google Wallet) — https://help.luma.com/p/check-in.

## 1) Eventos grandes

### Dentro de la ventana (dic-2026 → jun-2027)

| Evento | Fechas | Ciudad | Plataforma | ¿Luma? URL + evt | Transfer Luma | Tipo de entrada | Fuente |
|---|---|---|---|---|---|---|---|
| Consensus Hong Kong 2027 | 2027-02-01→2027-02-03 | Hong Kong (HKCEC) | web propia (CoinDesk) | no | — | Acreditación impresa recogida in situ (sin verificar para HK; en Miami se exige badge + ID). Cambio de titular solo vía registration@coindesk.com · de pago | https://consensus-hongkong.coindesk.com/register/ https://consensus-hongkong.coindesk.com/faq/ |
| ETHDenver 2027 (ETHDenver 10) | 2027-03-24→2027-03-25 | Denver | web propia (ethdenver.com / events.ethdenver.com) | no | — | Sin verificar (registro/badge propio). Según su soporte, la entrada no se puede transferir | https://ethdenver.com/ https://support.ethdenver.com/hc/en-us/articles/43913289256987-I-want-to-transfer-my-ticket-to-someone-else-what-do-I-do |
| Digital Asset Summit (DAS) NYC 2027 – Blockworks | 2027-03-30→2027-04-01 | New York (Javits North) | Luma | https://luma.com/dasnyc2027 · `evt-6CeDyFqcz5G2g3z` | ✅ sí | QR de Luma (email, web, app, Apple/Google Wallet); precio desde 978,79 USD; sin aprobación · de pago | https://blockworks.com/events https://api.lu.ma/event/get?event_api_id=evt-6CeDyFqcz5G2g3z |
| EthCC[10] | 2027-04-12→2027-04-15 | Cannes (Palais des Festivals) | Billy (events.billyapp.live), enlazado desde ethcc.io | no | — | Entrada nominativa en app Billy (QR; al transferir se regenera el QR). Transferencia solo por email a Ethereum France hasta el 10-abr-2027 · de pago | https://ethcc.io/tickets https://ethcc.io/faq |
| ETHGlobal Cannes (hackathon, semana EthCC) | 2027-04-14→2027-04-16 | Cannes | ETHGlobal (solicitud en ethglobal.com) | no | — | Admisión por solicitud; sin verificar | https://ethglobal.com/ |
| Hong Kong Web3 Festival 2027 | 2027-04-19→2027-04-21 | Hong Kong (HKCEC) | Luma | https://luma.com/hkweb3festival_2027 · `evt-Nzz8w4yNDczQJtN` | ❌ no | QR de Luma; precio actual 299 USD (early bird fue 169); sin aprobación; pago en USDT por email · de pago | https://www.web3festival.org/hongkong2027/ https://www.prnewswire.com/apac/news-releases/hong-kong-web3-festival-2027-set-for-april-19-21-at-hkcec-302860289.html |
| TOKEN2049 Dubai 2027 | 2027-04-21→2027-04-22 | Dubai (Madinat Jumeirah) | web propia (checkout.token2049.com; cripto vía MoonPay Commerce) | no | — | E-ticket por email con número de referencia (impreso o en móvil) para registrarse in situ · de pago | https://www.token2049.com/dubai/tickets https://www.token2049.com/terms-conditions |
| Consensus Miami 2027 | 2027-05-04→2027-05-06 | Miami Beach (Convention Center) | web propia (consensus.coindesk.com) | no | — | Badge impreso recogido in situ con documento de identidad; nominal; cambios solo por la Attendee Change Policy y antes de imprimir el badge · de pago | https://consensus.coindesk.com/faq/ https://consensus.coindesk.com/attendance-terms/ |
| BTC Prague 2027 | 2027-05-06→2027-05-08 | Praga | web propia (btcprague.com) | no | — | QR enviado por email, sin datos personales · de pago | https://btcprague.com/ https://btcprague.com/faq/ |
| ETHCluj 2027 | 2027-05-12→2027-05-14 | Cluj-Napoca | sin verificar (calendario luma.com/ethcluj existe) | no | — | sin verificar | https://ethereal.news/calendar/ https://paragraph.com/@ethbucharest/eth-bucharest-updates-08 |
| Digital Assets Week New York 2027 | 2027-05-11→2027-05-13 | New York | Universe | no | — | sin verificar · de pago | https://www.universe.com/events/digital-assets-week-new-york-2027-tickets-VLSFKW https://daweek.org/ |
| ETHPrague 2027 | 2027-05-28→2027-05-30 | Praga | Luma | https://luma.com/5buoxqr1 · `evt-LGmKOaBYFAGc1Er` | ❌ no | QR de Luma; gratis; sin aprobación · gratis | https://ethprague.com/ https://api.lu.ma/event/get?event_api_id=evt-LGmKOaBYFAGc1Er |
| Istanbul Blockchain Week 2027 | 2027-06-01→2027-06-02 | Estambul | sin verificar | no | — | sin verificar | https://trip1.com/events/turkey |
| Money20/20 Europe 2027 | 2027-06-08→2027-06-10 | Amsterdam (RAI) | web propia (Informa) | no | — | sin verificar · de pago | https://europe.money2020.com/ |
| ETHConf 2027 (ETHGlobal) + ETHGlobal New York | 2027-06-14→2027-06-16 | New York (Javits) | Luma + checkout.ethglobal.com | https://luma.com/ethconf2027 · `evt-r6tADv4L8KdncKD` | ❌ no | QR de Luma (General Pass 149 USD); sin aprobación · de pago | https://ethconf.com/tickets https://api.lu.ma/event/get?event_api_id=evt-r6tADv4L8KdncKD |
| TOKEN2049 New York 2027 | 2027-06-16→2027-06-17 | New York (Javits) | web propia (checkout.token2049.com) | no | — | E-ticket por email (mismas condiciones TOKEN2049) · de pago | https://www.token2049.com/new-york https://checkout.token2049.com/events/new-york |

### Fuera de la ventana pero útiles (ya anunciados)

| Evento | Fechas | Ciudad | Plataforma | ¿Luma? URL + evt | Transfer Luma | Tipo de entrada | Fuente |
|---|---|---|---|---|---|---|---|
| Signal Week 2027 (antes Paris Blockchain Week) | 2027-07-06→2027-07-07 | París | web propia (tickets.signalweek.com); Luma solo registro con aprobación | https://luma.com/hb9gsas5 · `evt-msBrABU5CNEIeKz` | ❌ no | Luma: registro gratis con aprobación (no es la entrada de pago) · gratis | https://www.signalweek.com/tickets https://api.lu.ma/event/get?event_api_id=evt-msBrABU5CNEIeKz |
| Bitcoin 2027 | 2027-07-15→2027-07-17 | Nashville (NO Las Vegas) | web propia (tickets.b.tc) | no | — | sin verificar · de pago | https://www.b.tc/conference https://2027.b.tc/ |
| Solana Breakpoint 2027 | 2027-09-08→2027-09-10 | San Francisco (Pier 48) | Luma | https://luma.com/solana-breakpoint-2027 · `evt-7SkJQFspr9hB090` | ✅ sí | QR de Luma; GA flash sale 75 USD; sin aprobación · de pago | https://api.lu.ma/event/get?event_api_id=evt-7SkJQFspr9hB090 |
| Devcon IX | 2027-10-12→2027-10-14 | Lisboa (CCL) | web propia (lista de espera en devcon.org) | no | — | sin verificar | https://devcon.org/lisbon/ |

Notas por evento (las importantes):
- **Consensus Hong Kong 2027:** Calendario luma.com/consensushk existe (cal-bF1ejkmQA1ApGd4) pero sin eventos futuros a 5-dic.
- **ETHDenver 2027 (ETHDenver 10):** Ojo: ethereumdenvertickets.com anuncia 18–21 feb y parece web falsa; la oficial dice que su ÚNICA web es ethdenver.com. Calendario oficial de side events 2026 en luma.com/ethdenver (cal-VFzfuxD01QUFkSs), aún sin eventos 2027.
- **EthCC[10]:** Full Pass 590 € hasta 31-ene; side events también en https://ethcc.io/week/events. La API de Luma devuelve 403 al listar luma.com/ethcc.
- **ETHGlobal Cannes (hackathon, semana EthCC):** Fechas sin verificar en fuente primaria legible (página renderizada en cliente; dato de snippet de ethglobal.com).
- **Hong Kong Web3 Festival 2027:** Side events: luma.com/hkweb3festival (cal-OByAZ0ipL7zxStv, aún vacío) y luma.com/hkweb3 (cal-5ui6MCnj5wN7WVI, 14 eventos futuros).
- **TOKEN2049 Dubai 2027:** Pospuesto desde abril 2026. Calendarios Luma: token2049-dubai (destacado por Luma), Token2049Calendar, token2049_Dubai, nownodes.
- **Consensus Miami 2027:** luma.com/consensus (cal-1ITYL9GOOYZ5csL) aún sin eventos 2027 listados por API.
- **ETHCluj 2027:** Fechas sin verificar en fuente primaria. Lo organiza el equipo de ETH Bucharest (que no hizo edición 2026).
- **Digital Assets Week New York 2027:** Evento institucional menor. DAW Dubai 4-feb y DAW Asia 3-mar también, plataforma sin verificar.
- **Istanbul Blockchain Week 2027:** Fechas sin verificar (solo agregador); calendario Luma existe sin eventos futuros.
- **Money20/20 Europe 2027:** Fintech, no cripto puro.
- **ETHConf 2027 (ETHGlobal) + ETHGlobal New York:** ethconf.com/tickets enlaza también a checkout.ethglobal.com: comprobar cuál es el canal principal de venta.
- **TOKEN2049 New York 2027:** Primera edición en EE. UU.
- **Solana Breakpoint 2027:** Fuera de la ventana pero ya a la venta en Luma con transferencia: candidato a preventa en Dentro.

**Candidatos revisados sin fecha 2027 en la ventana (no entran):** Permissionless (Blockworks no ha anunciado 2027), Solana Accelerate (sin edición 2027 anunciada), NFT NYC (2027 sin fecha, normalmente septiembre), Avalanche Summit (septiembre), Sui Basecamp / Aptos / Mantle / Base (sin evento grande anunciado encontrado), ETH Bucharest (pausa en 2026; el equipo organiza ETHCluj), Devconnect (sin fecha 2027 encontrada; Devcon IX es en octubre), Korea Blockchain Week (septiembre). Bitcoin 2027 **no es en Las Vegas**: vuelve a Nashville en julio.

## 2) Calendarios de side events en Luma

| Evento | Calendario(s) Luma | id calendario | Estado a 5-dic | Ejemplos 2027 (evt · transfer · pago · aprobación) |
|---|---|---|---|---|
| ETHDenver 2027 | https://luma.com/ethdenver (oficial, aún titulado «2026») · https://luma.com/ethdenver-side-events | cal-VFzfuxD01QUFkSs · cal-5NZLGarQe6lPxCj | 0 eventos futuros | — (aún no publicados) |
| DAS NYC 2027 | https://luma.com/digitalassetsummit26 | cal-28Yn525W1KU7NHJ | solo el evento principal | evento principal `evt-6CeDyFqcz5G2g3z` · ✅ transfer |
| EthCC[10] | https://luma.com/ethcc (+ https://ethcc.io/week/events) | cal-8bduHTaJ4tgVP7T | la API devuelve 403 al listar | — (no listable) |
| Hong Kong Web3 Festival / Consensus HK | https://luma.com/hkweb3 (#HKWeb3, destacado por Luma) · https://luma.com/hkweb3festival · https://luma.com/consensushk | cal-5ui6MCnj5wN7WVI · cal-OByAZ0ipL7zxStv · cal-bF1ejkmQA1ApGd4 | hkweb3: 14 futuros; los otros vacíos | `evt-FbtdDQDk14ZKRIl` Agentic Economy Forum (1-feb) · ❌ · pago (500 HKD) · aprobación sí; `evt-92zce2n5xNNO0nA` Dealflow HK Investor Brunch (1-feb) · ❌ · pago · aprobación sí; `evt-8r1XuPjp1xyA9EO` HKGHH Networking Night (8-dic-2026) · ❌ · gratis · sin aprobación |
| TOKEN2049 Dubai | https://luma.com/token2049-dubai (destacado por Luma) · https://luma.com/Token2049Calendar · https://luma.com/token2049_Dubai · https://luma.com/nownodes | cal-tD7xStCZyWimvu0 · cal-DM2vAND83OrREuM · cal-UsjvinugSYEdTiX · cal-Z9pnHDukDBdC4JM | 1–3 eventos ya | `evt-N7aIok5arp1ECB9` Tacnode APEX (20-abr) · ❌ · gratis · aprobación sí; `evt-p4r2UtofHo4xexS` RWA Leaders Summit (19-abr) · ❌ · gratis · aprobación sí; `evt-zSWOAaRDASgH1FD` Wealth Tech Executive Forum (19-abr) · ❌ · pago (2.750 AED) · aprobación sí |
| Consensus Miami 2027 | https://luma.com/consensus | cal-1ITYL9GOOYZ5csL | 0 eventos futuros listados | — |
| ETHPrague 2027 | https://luma.com/ethprague | cal-TFEvZMCsCgD1sIb | 2 | `evt-XOCqSWLeOXlQAzH` Road to ETHPrague Christmas party (16-dic) · ❌ · gratis · sin aprobación |
| ETHConf / ETHGlobal | https://luma.com/ethconf · https://luma.com/ethglobal | cal-MFb7Et9scfZZNoK · cal-4BIGfE8WhTFQj9H | solo ETHConf | principal `evt-r6tADv4L8KdncKD` · ❌ |
| Istanbul Blockchain Week | https://luma.com/istanbulblockchainweek | cal-XnHBPSJGy5u5IHb | 0 | — |
| ETHCluj | https://luma.com/ethcluj | cal-t3VVZHOgrPOYFdQ | no listado | — |
| Signal Week (fuera de ventana) | https://luma.com/signalweek · https://luma.com/parisblockchainweek | cal-qa6Y6Yw2zOujPwF · cal-U9Yd9ozMidPBkdG | 1 | `evt-msBrABU5CNEIeKz` · ❌ |
| Breakpoint (fuera de ventana) | https://luma.com/breakpoint (grupo de eventos) | evgrp-f8F1bDAHhBNDM1f | — | principal `evt-7SkJQFspr9hB090` · ✅ |
| Devcon IX (fuera de ventana) | https://luma.com/devcon (gestionado por la comunidad) | cal-QnumN4QvSaZLwmP | la API devuelve 403 al listar | — |

Nota: la lista de eventos de un calendario se sacó con `api.lu.ma/calendar/get-items?period=future`; algunos calendarios agregadores no devuelven los eventos «enviados» por terceros, así que «0» quiere decir «nada visible por API hoy», no que no haya side events en la web.

## 3) Conclusiones para Dentro (solo Luma)

**Entran (la entrada principal se vende en Luma):**
- **DAS NYC 2027** (30-mar→1-abr) — ✅ transferencia activa → **flujo transferencia**. Entradas caras (≈979 USD+), buen ticket medio.
- **Hong Kong Web3 Festival 2027** (19→21-abr) — de pago (299 USD), ❌ sin transferencia → **flujo QR**.
- **ETHConf 2027** (14→16-jun) — de pago (149 USD), ❌ sin transferencia → **flujo QR** (ojo: también se vende por checkout.ethglobal.com).
- **ETHPrague 2027** (28→30-may) — gratis, ❌ sin transferencia → flujo QR, pero sin valor de reventa salvo que se agote el aforo.
- Fuera de la ventana pero ya a la venta: **Solana Breakpoint 2027** (✅ transferencia, 75 USD flash sale) — el mejor candidato de preventa para el flujo de transferencia.

**Side events:** casi todos están en Luma, pero en todos los comprobados la transferencia está **desactivada** (es una función Enterprise) y la mayoría son **gratis con aprobación** del anfitrión. Para Dentro esto significa **flujo QR** y riesgo de que el QR vaya ligado a un invitado aprobado concreto. Los de pago (Wealth Tech Forum, Agentic Economy Forum, Dealflow HK) son los únicos con valor de reventa claro.

**Quedan fuera (no venden en Luma):** ETHDenver (web propia; además no permite transferir), EthCC (Billy; transferencia solo por email al organizador), TOKEN2049 Dubai y New York (checkout propio, e-ticket por email), Consensus HK y Miami (badge impreso con ID, nominal), BTC Prague (QR por email desde web propia), Money20/20, Digital Assets Week, Bitcoin 2027, Devcon, Signal Week (su Luma es solo un registro con aprobación; la entrada de pago va por tickets.signalweek.com). De estos, sus **side events en Luma sí entran**.

**Avisos:** (1) ethereumdenvertickets.com publica fechas falsas (18–21 feb) y ETHDenver advierte de webs falsas: no usar como fuente. (2) `transfer_enabled` puede cambiar: conviene releerlo justo antes de listar cada entrada. (3) Fechas marcadas «sin verificar»: ETHGlobal Cannes, ETHCluj, Istanbul Blockchain Week.

## 4) Fecha de comprobación y fuentes principales

Comprobado el 5-dic-2026, ~15:40–15:50 UTC.
- API de Luma: https://api.lu.ma/event/get?event_api_id=<evt> y https://api.lu.ma/url?url=<slug>
- Ayuda de Luma: https://help.luma.com/p/ticket-transfer · https://help.luma.com/p/check-in · https://help.luma.com/p/mobile-wallet-passes
- ETHDenver: https://ethdenver.com/ · soporte: https://support.ethdenver.com/hc/en-us/articles/43913289256987
- DAS: https://blockworks.com/events
- EthCC: https://ethcc.io/tickets · https://ethcc.io/faq
- HK Web3 Festival: https://www.web3festival.org/hongkong2027/ · https://luma.com/hkweb3festival_2027
- TOKEN2049: https://www.token2049.com/dubai/tickets · https://www.token2049.com/new-york · https://www.token2049.com/terms-conditions
- Consensus: https://consensus.coindesk.com/faq/ · https://consensus.coindesk.com/attendance-terms/ · https://consensus-hongkong.coindesk.com/register/
- BTC Prague: https://btcprague.com/ · https://btcprague.com/faq/
- ETHPrague: https://ethprague.com/
- ETHConf: https://ethconf.com/tickets
- Money20/20 Europe: https://europe.money2020.com/
- Signal Week: https://www.signalweek.com/tickets
- Bitcoin 2027: https://www.b.tc/conference
- Devcon IX: https://devcon.org/lisbon/
- Resumen de fechas cruzado (no primario): https://lowob.com/research/the-10-crypto-events-worth-the-trip-nov-2026-jul-2027/

Datos brutos y script de consulta: fuera del repo (proyectos/sides/investigacion/eventos-luma/).