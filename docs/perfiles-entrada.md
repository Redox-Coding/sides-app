# Perfiles de entrada por evento (5-dic-2026, Redox)

**Decisión de Redox (5-dic 16:37, corrige «solo Luma»):** los eventos grandes que no venden por Luma **también entran**. Dentro adapta
la forma de recibir la entrada a cómo es la entrada de cada evento. Esa forma se guarda como **datos** en
[api/_ticket_profiles.json](../api/_ticket_profiles.json) (un «perfil de entrada» por evento) y la leen `api/_profiles.js` (servidor) y
`web/luma.js` (formulario de vender, checkout, Mis entradas, Admin). Investigación de fuentes primarias, sin comprar ni registrarse
(5-dic); datos brutos fuera del repo (proyectos/sides/investigacion/perfiles-entrada/).

## 1. Qué guarda cada perfil

| Campo | Qué es |
|---|---|
| `receive` | `luma` (la página pública de Luma decide: transferencia activada → se transfiere a Dentro; desactivada → QR/pase de Luma) · `upload` (el vendedor sube lo que diga `accept`) · `closed` (aún no hay nada que vender; `closed_reason`) |
| `verify` | `luma` (QR de check-in de ESE evento) · `pattern` (si el código cumple `code.regex` sale a la venta; si no, revisión) · `review` (formato aún desconocido: una persona revisa cada subida hasta ver una entrada real) |
| `platform`, `platform_name`, `issuer_hosts` | Quién emite la entrada y sus dominios (para reconocer QR de OTRA plataforma) |
| `delivery`, `accept` | Cómo llega la entrada (QR, PDF, pase Wallet, app, referencia por email, badge) y qué ficheros se aceptan (`image`, `pdf`, `pkpass`) |
| `code` | Qué contiene el QR (`kind`: luma / url / ref / opaque / unknown, descripción y regex si se conoce) |
| `transfer`, `id_check`, `resale`, `named` | Si se puede cambiar de titular y cómo; control de identidad; reventa en términos |
| `seller_hint`, `after_sale`, `buyer_note` | Textos (inglés, la app) para el vendedor al publicar, pasos tras la venta y nota para el comprador |
| `sources`, `unverified` | Fuentes y lo que NO está confirmado |

## 2. Eventos (comprobado 5-dic-2026)

| Evento | Fechas (fuente oficial) | Emite | Dentro recibe | Comprobación | Tras la venta |
|---|---|---|---|---|---|
| Consensus Hong Kong 2027 | 1–3 feb · HKCEC | CoinDesk (registro propio) | QR o PDF | revisión (formato no público) | El vendedor pide a registration@coindesk.com el cambio de nombre (ID con foto en la puerta; reventa prohibida en términos) |
| ETHDenver 2027 | 24–25 mar · Denver (ethdenver.com) | propio (registro sin abrir) | **cerrado** hasta que abra el registro; side events sí | — | Su soporte (2026) dice que no es transferible |
| DAS NYC 2027 | 30 mar–1 abr · Javits North | Luma (evt-6CeDyFqcz5G2g3z) | **transferencia Luma** (activada) | aceptación en la cuenta de Dentro | Dentro la transfiere al comprador |
| EthCC[10] | 12–15 abr · Palais des Festivals, Cannes | Billy (app) | captura del QR de Billy | revisión | El vendedor la transfiere en Billy al email del comprador; Billy regenera el QR y anula el viejo |
| HK Web3 Festival 2027 | 19–21 abr · HKCEC | Luma (evt-Nzz8w4yNDczQJtN) | QR/pase de Luma | evt del anuncio | — |
| TOKEN2049 Dubai 2027 | 21–22 abr · Madinat Jumeirah | propio (checkout.token2049.com) | QR o PDF del e-ticket con nº de referencia | revisión | Cambio de titular no regulado («licencia personal revocable») |
| Consensus Miami 2027 | 4–6 may · Miami Beach Convention Center | CoinDesk | QR o PDF | revisión | Cambio de nombre por email: gratis hasta 5-abr-2027, 150 USD después; ID con foto; reventa prohibida |
| BTC Prague 2027 | 6–8 may · PVA Expo Letňany | tienda propia | QR o PDF | revisión | Libre (FAQ): el QR es la entrada, gana el primer escaneo |
| ETHPrague 2027 | 28–30 may · Praga | Luma (evt-LGmKOaBYFAGc1Er, gratis) | QR/pase de Luma | evt del anuncio | — |
| ETHConf 2027 | 14–16 jun · Javits (su FAQ dice 14–15) | Luma + checkout.ethglobal.com | QR/pase de Luma (de momento solo comprada en Luma) | evt del anuncio | ETHGlobal tiene formulario de transferencia (no usado aún) |
| Bitcoin 2027 | 15–17 jul · Music City Center, Nashville | tickets.b.tc | QR o PDF | revisión | «Send Ticket(s)» en tickets.b.tc al comprador |
| Solana Breakpoint 2027 | 8–10 sep · Pier 48 | Luma (evt-7SkJQFspr9hB090) | **transferencia Luma** | aceptación | Dentro la transfiere |
| TOKEN2049 Singapore 2027 | 6–7 oct · Marina Bay Sands | propio | QR o PDF | revisión | igual que Dubai |
| Devcon IX | 12–14 oct · CCL Lisboa (lista de espera) | pretix (tickets.devcon.org, visto en Devcon 8) | QR, PDF o pase | **patrón pretix** (32 car. a-z0-9 sin o/1/i/l) → al instante; si no, revisión | Cambio de nombre con el enlace del pedido; el secreto NO cambia |

No verificado (campo `unverified` de cada perfil): formato real del QR de TOKEN2049, Consensus, Bitcoin 2027, BTC Prague, Billy y ETHDenver
(haría falta una entrada real); si Devcon IX vuelve a pretix y con secretos aleatorios o firmados; plazos de Consensus HK; precios.

## 3. Anti-falsos al subir (servidor: `api/_profiles.js checkCode`, `api/_flows.js proofOfProfile`)

1. **Tipo de fichero** según el perfil (`ticket_file_type_event`). PDF: Dentro no lee su QR → siempre **revisión** (`pdf_unchecked`).
2. **Otra plataforma** = rechazo: un QR de check-in de Luma en un evento no-Luma, o un enlace a una plataforma conocida (Eventbrite,
   Tito, pretix, DICE, Billy, Universe, Tixr…) que no es la emisora de ESE evento (`qr_other_platform`, dice cuál).
3. **Manipulado/raro**: caracteres de control, espacios al principio/fin, URL rota o http → revisión (`odd_content`, `not_https`).
4. **Formato**: con regex del perfil → coincide = a la venta (si `verify: pattern`), no coincide = revisión (`format_unexpected`). Sin
   regex → revisión (`format_unverified`) hasta que una entrada real permita fijarla.
5. **Duplicado**: misma huella (contenido del QR o del fichero) ya a la venta, en revisión o vendida → `ticket_duplicate`.
6. **Reconstrucción limpia**: el comprador recibe un QR nuevo con exactamente el mismo contenido; la captura y el pase quedan privados
   y se borran al cancelar.

Side events (Luma, `api/listings.js reviewQr`): evt del QR = evt del anuncio (si no, rechazo **antes** que nada), formato de check-in, sin
parámetros raros, **clave sospechosa a revisión** (tipo raro `odd_key_type` o longitud inusual: invitado ≠ g-+15, entrada fuera de 6–16 →
`unusual_key_length`), duplicados y QR regenerado.

Revisión = el anuncio no se ve ni se puede comprar; Admin › Custody muestra el motivo, botón **File** (ve el fichero) y **Looks right · list
it** (pasa a la venta).

## 4. Dinero retenido (Redox, punto 5)

Checkout: «Dentro holds your money, not the seller: if the ticket doesn't work, you get it back». Mis entradas y «Report a problem»:
«If the ticket doesn't work, your money comes back to you» (la queja congela el escrow; Dentro decide; red de seguridad 30 días).

## 5. Pruebas

`node tools/probar_luma.js` (26, incluye 8 de perfiles: TOKEN2049 en revisión, Luma/Eventbrite rechazados, pase no aceptado, PDF a
revisión, duplicado, Devcon por patrón, ETHDenver cerrado, DAS/HK desde catálogo, coherencia de datos, checkCode, clave sospechosa de side
event). E2E móvil 390 + escritorio 1280: proyectos/sides/auditoria/capturas-perfiles/ (fuera del repo).
