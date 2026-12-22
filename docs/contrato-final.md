# Contrato definitivo (22-dic-2026) · fase 1 del plan de mainnet

Issues #119 y #351, dos revisiones propias independientes y una batería de ataques que corre en cada cambio. Nada desplegado en mainnet.

## Qué cambia

| Antes | Ahora |
|---|---|
| Para pagar a uno hacían falta las cuentas de USDC de los dos. Quien vendía podía regalar la suya y bloquear para siempre la devolución (probado contra el contrato que estaba en devnet) | Solo cuenta la cuenta de quien cobra |
| Cuenta de quien cobra congelada o regalada: el dinero no podía salir (tampoco el colateral de un anuncio sin vender) | Su parte va a la tesorería y queda registrado (HeldByTreasury); Dentro la devuelve a mano |
| Tesorería cerrada o congelada: nadie cobraba | Se cobra igual, sin comisión; cualquiera apunta el pedido a la tesorería actual (replace_treasury). Si la dañada es la actual, antes el dueño pone otra |
| Un problema con el colateral paraba el pedido entero | El pedido se cierra; el colateral se paga después (pay_bond, cualquiera) |
| El servidor podía bloquear el colateral de un vendedor bajo cualquier venta | El vendedor firma la venta mínima (el importe del colateral) y la fecha máxima |
| El vendedor podía cambiar el colateral por uno menor antes de que entrara la compra | El comprador firma el mínimo |
| El árbitro podía llevarse medio colateral al momento | A favor del comprador, solo 72 h después de la queja, aunque luego cambien los plazos (lo que la app ya promete al vendedor). Sin colateral, sin espera |
| Pausar exigía al dueño del contrato | operator o árbitro paran; solo el dueño reanuda, y configure ya no reanuda por accidente |
| Plazos sin mínimo | Mainnet: 24 h para quejarse, 7 días para decidir |
| Se podía aceptar una oferta en pausa, o hasta 24 h después del evento | Ni en pausa ni pasado el evento |
| Ofertas solo en devnet | En los dos binarios; en la app principal las enciende SIDES_OFFERS=1 |

Order no cambia de tamaño: los pedidos abiertos de devnet siguen valiendo. Bond crece de 116 a 172 bytes; los colaterales antiguos que ya
están en un pedido se liquidan igual; si uno no se pudiera pagar en ese momento, el pedido se cierra y ese colateral de prueba se queda
ahí. Los que están en un anuncio hay que devolverlos ANTES de actualizar. En mainnet no hay ninguno.

## Orden de despliegue

1. Primero la app: los datos nuevos van al final y el contrato anterior los ignora.
2. Devolver los colaterales antiguos que estén en anuncios.
3. Actualizar el contrato.

## Lo que queda fuera, a propósito

- **operator robada:** puede aceptar una oferta viva sin el vendedor. El comprador ya firmó vendedor, precio y fechas, y puede quejarse. La
  aceptación del vendedor queda en la base de datos (offers.decided_at), no firmada en cadena. No puede mandarse dinero a sí misma.
- **arbiter robada:** decide las quejas abiertas entre comprador y vendedor de ese pedido. Se corta cambiando el árbitro (dos firmas). Debe vivir
  en otra máquina que operator; el contrato exige que sean claves distintas.
- **Servidor tomado:** podría presentar a un comprador una compra con otro vendedor para que la firme. Le queda la queja.
- **Una oferta sobre un anuncio con colateral:** que no se acepte sin él lo comprueba la app, no el contrato.
- **Subir la comisión entre la firma y la ejecución:** solo el dueño, máximo 10 %, y la transacción caduca en un minuto o dos.
- **Rechazar una queja antes del evento paga al vendedor al momento.** Norma para el equipo: no rechazar quejas antes del evento.
- **Una queja que nadie decide** devuelve todo al comprador a los 30 días (el plazo configurado), aunque el evento no haya llegado.
- **Circle congela la bóveda del pedido:** no hay salida hasta que la descongele.
- **Registro de la transacción cortado adrede:** el dinero va bien; la app lee el resultado de la instrucción y de los saldos.
- **Perder una de las dos llaves del dueño:** no se puede actualizar, configurar ni reanudar. Los pedidos abiertos se cobran y devuelven solos,
  salvo que la tesorería esté dañada y además lo esté la cuenta de quien cobra.

## Pruebas

programa/bateria: node bateria.cjs --so <binario> --red mainnet|devnet --azar 300. Usa el binario real en una máquina local (LiteSVM). Ataques
dirigidos y secuencias al azar contra un modelo escrito aparte; al final de cada una, todo pedido y colateral se tiene que poder cerrar.

## Binario congelado

CI 51192132007, commit 74ee37cf. Coste medido en mainnet el 22-dic (getMinimumBalanceForRentExemption).

| | mainnet | devnet |
|---|---|---|
| bytes | 401.648 | 369.528 |
| sha256 | 8b2392e3f2512551029d22cc2ff2ef7d22f06837ad82569063733fdf9fa8b322 | bd7e5e76d895a1d9d2d1c753ad4f217ea5b923703bce494c3dcb9f2c3640b413 |

Depósitos en mainnet: ProgramData 1,034689 + programa 0,000422 + config 0,000651 + ATA de tesorería 0,000754 = **1,0365 SOL**, más las
comisiones de unas 450 escrituras. Cualquier cambio en programa/programs invalida esta tabla.
