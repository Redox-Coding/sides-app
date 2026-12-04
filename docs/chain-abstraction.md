# Chain abstraction del pago · 2-dic-2026

Pedido de Redox: que pagar (y aprobar una disputa) se sienta como un solo toque, sin la hoja de Privy
"Approve / Transaction signed" de por medio, y que pagar con cualquier token no mencione "swap", "Jupiter"
ni "mainnet" en la pantalla principal.

## Qué queda oculto de verdad

- **La hoja de Privy (`#privy-dialog`, "Approve" → "Transaction signed! · Close") ya no aparece** en la firma
  de la tx de escrow/disputa ni en la del swap. La versión instalada de `@privy-io/react-auth` es **3.52.0**,
  y esa versión SÍ trae la opción que haría falta: `options.uiOptions.showWalletUIs: false` en
  `useSignTransaction` (confirmado leyendo `privy-login/node_modules/@privy-io/react-auth/dist/dts/solana.d.ts`,
  tipo `SendTransactionModalUIOptions`). `privy-login/src/main.jsx` la usa en cada llamada a `signTx`
  (#34). No hubo que inventar nada ni esperar a una versión futura.
- Como red de seguridad se mantiene el auto-cierre de la hoja "Transaction signed!" (#33, de antes), por si
  una versión futura de Privy, una conexión lenta o un caso raro la vuelve a mostrar.
- El botón de pago es uno solo, con copy sin jerga: **"Pay $X · you'll get the ticket instantly"** (#35).
  La pantalla de "pagar con cualquier token" tampoco dice "swap"/"Jupiter"/"mainnet" en el texto visible;
  esas palabras solo aparecen si el usuario abre el enlace plegado "Details" (#36).
- "Freeze payment and report" (reportar un problema / abrir disputa) ya era de un solo toque en el código;
  con el mismo `signTx` silencioso de #34, tampoco muestra la hoja de Privy.

## Qué NO se puede ocultar (honesto)

- **No existe ningún modo "sin Privy".** La wallet sigue siendo embedded de Privy; lo que cambia es que su UI
  de aprobación no se pinta. Si el usuario tiene una wallet EXTERNA conectada (Phantom, etc., no embedded),
  esa wallet sigue mostrando su propia ventana de aprobación — `showWalletUIs` solo aplica a la wallet
  embebida de Privy, que es la que usa Dentro por defecto.
- Si Privy tarda en cargar la wallet (primeras veces, red lenta), sigue habiendo una espera visible con un
  spinner ("Getting ready…"); no es instantáneo en el primer pago de la sesión.
- **"Pagar con cualquier token" sigue siendo, por debajo, DOS acciones onchain separadas**, no una sola:
  1. Un swap REAL en Solana mainnet (Jupiter) del token elegido a USDC, con la wallet del comprador, hasta
     $50 mientras dure el beta. El USDC resultante se queda en la wallet del comprador.
  2. El pago del ticket en sí, que sigue siendo en el escrow de **Solana devnet** con USDC de prueba (gratis),
     porque el escrow real en mainnet está pendiente de auditoría (regla ya existente: "Escrow SOLO devnet").
  El swap (1) **no financia** el pago del escrow (2): son dos rieles distintos a propósito. Lo que hace #36 es
  que el usuario ya no vea las palabras técnicas en pantalla, no que ambos pasos se hayan fusionado en una sola
  aprobación onchain. Si en algún momento Redox valida el escrow en mainnet con USDC real, ahí sí se podría
  encadenar swap→pago-real en una sola pantalla con un botón que dispare las dos firmas (ambas ya silenciosas
  gracias a #34); hoy encadenarlas sería fingir que el dinero real paga un ticket de prueba, y no se ha hecho.
- Nadie ha probado este cambio todavía con el escaneo visual de dos cuentas reales en producción pulsando de
  verdad el botón (ver "Pendiente" más abajo); las comprobaciones hechas son: lectura del código fuente de
  Privy instalado, `node --check`, `escanear_secretos.js` y `probar_modo_v13.py` contra producción (no toca
  este flujo de firma). Falta la prueba end-to-end con Playwright que SÍ firma de verdad.

## Pendiente (próximo paso, no simulado aquí)

1. Repetir `~/.local/share/sides-privado/pago_escrow_devnet.py` contra el despliegue con #34/#35/#36 ya en
   producción, con las cuentas Test (vendedor) y comprador, capturando pantalla antes/durante/después del tap
   de pago, y confirmar por el log que `privy_click` (el que buscaba el botón "Approve") nunca encuentra nada
   que pulsar.
2. Repetir lo mismo para "Report a problem" / abrir disputa con la cuenta compradora.
3. Si Redox decide auditar el escrow en mainnet, valorar entonces fusionar swap + pago en una sola aprobación
   real (hoy son dos rieles separados por diseño, ver arriba).
