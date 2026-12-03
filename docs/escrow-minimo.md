# Escrow mínimo (3-dic-2026)

Petición de Redox (03-dic 17:14): «Optimiza el contrato al máximo para hacerlo lo más pequeño y simple posible, de forma que
cumpla su función y sea lo menos susceptible a ataques por quitarle complejidad». Hecho por Chain Detective. **No está en
mainnet**: solo devnet (app de pruebas). Auditoría interna (agente), no externa.

## 1. Resultado en una tabla

| | Antes (5ZN2…) | Ahora (escrow mínimo) |
|---|---|---|
| Código Rust | 872 líneas | 329 líneas |
| Instrucciones | 10 | 6 (`configure`, `create_order`, `open_dispute`, `resolve_dispute`, `auto_release`, `refund_stale_dispute`) |
| Claves con poder | upgrade authority + admin + operator + árbitro | upgrade authority (= admin) + operator + árbitro |
| Eventos / logs | 6 eventos + 2 `msg!` con `format!` | 1 evento (`Settled`), sin `msg!` |
| Binario mainnet | 354.349 B (desplegado en devnet; mismo código recompilado hoy sin strip: 377.344 B) | **294.904 B** (`--features mainnet`, sha256 `fe873b36…`) |
| Binario devnet | — | 268.816 B (SBPF v3, sha256 `67fb4a77…`) |
| Renta del programa en **mainnet** (ProgramData, `getMinimumBalanceForRentExemption(45+bytes)`) | 1,800972 SOL | **1,498991 SOL** (−0,301981) |
| Pico de SOL del despliegue mainnet (dry-run de `deploy_mainnet.cjs`) | 3,708315 SOL | **3,103977 SOL** |
| Coste que se queda tras desplegar (renta + operator 0,1 + config + ATA + fees) | 1,907613 SOL | **1,605027 SOL** |
| Cuenta de cada pedido | 267 B (0,002007 SOL de renta) | 186 B (0,001595 SOL), vuelve al cerrar |

La renta del programa es un **depósito**, no un gasto: se recupera entera si algún día se cierra el programa
(`solana program close`, firma la upgrade authority). El buffer del despliegue (1,498951 SOL) vuelve al pagador en el mismo
despliegue; por eso el pico es casi el doble que el coste final.

## 2. Qué se quitó y por qué

| Quitado | Por qué |
|---|---|
| `mark_delivered` | La entrada (QR o custodia) se entrega al pagar: la app ya mandaba `create_order + mark_delivered` en la misma transacción. El pedido nace «entregado». |
| `refund_undelivered` + `delivery_deadline` | Sin paso de entrega no hay plazo de entrega. Si el QR no llega o no funciona, el comprador se queja (`open_dispute`) y queda protegido igual. |
| `confirm_received` | Ya no hay «¿funcionó?» (flujo TicketSwap). Su único uso que quedaba («Solved, it works now» dentro de una queja) pasa a `resolve_dispute` firmado por el comprador **solo al 100 % para el vendedor**: el comprador solo puede dar su dinero al vendedor, nunca quedárselo. |
| `cancel_by_seller` | La app no lo usaba. Si un vendedor quiere devolver el dinero: el comprador se queja y el árbitro reembolsa. |
| `initialize_config` + `update_config` + clave «admin» | Una sola `configure`, firmada por la **upgrade authority** del programa. Quien puede actualizar el programa ya podía hacerlo todo; una segunda clave «admin» solo añadía otra clave que robar o perder y un traspaso de un paso que podía perderse (hallazgo P-2). Rotar el admin = rotar la upgrade authority (operación del loader, admite multisig). |
| Mint en la config | El mint va **fijo en el binario** (`usdc::ID`): el build `--features mainnet` solo acepta USDC de Circle. Nadie, ni el admin, puede cambiar a otro token sin desplegar otro binario. |
| SLA de disputa (`dispute_sla_secs`, `dispute_sla_at`) | Era informativo (72 h); la app ya guarda sus plazos (72 h pruebas, 7 días decisión) en Supabase. |
| 5 de 6 eventos, `msg!` con `format!` | Nadie los leía. Se queda `Settled` (1,5 KB de binario medidos: 294.904 vs 293.408 sin él) porque el ejecutor reconcilia con él los cierres hechos fuera de la app. |
| Campos de pedido sin uso | `mint`, `created_at`, `delivery_deadline`, `event_end`, `delivered_at`, `status`, `disputed_at`, `dispute_sla_at`. Ahora «en disputa» = `refund_at != 0` (un solo campo: no puede haber estados incoherentes). |
| Comprobaciones redundantes | Saldo del comprador, dueño/mint de su cuenta al pagar (lo exige el Token Program en la propia transferencia: probado A3, A4, A12), `transfer_checked` → `transfer` (solo Token clásico, sin cuenta de mint en la liquidación), semillas de Config/Order en lectura (solo puede existir una Config y solo `create_order` crea Orders: el tipo + dueño lo garantizan). |
| Instrucciones IDL on-chain y log del nombre de instrucción | Features `no-idl` y `no-log-ix-name` (330.352 B → 294.904 B). La app construye las instrucciones a mano. |

## 3. Qué se mantiene (garantías)

- El dinero de un pedido solo sale hacia **su** comprador, **su** vendedor o **su** tesorería (guardados en el pedido; B14–B16).
- Una queja **congela**: nadie puede liberar al vendedor mientras haya disputa (B23, D15).
- El árbitro tiene **plazo**: pasado `dispute_timeout` (30 días) ya no puede decidir (D14) y **cualquiera** devuelve todo al comprador sin comisiones (D17).
- **Cualquiera** libera al vendedor al vencer `fin del evento + 24 h` si no hay queja (D16), y nadie antes (B4, D8).
- Las comisiones, la tesorería, el pagador de la renta y la hora de liberación se fijan al pagar: cambiar la config no toca pedidos abiertos (D16/D19: pedido creado con 1 % sigue cobrando 1 % tras restaurar 2,5 %).
- Topes en el código: comisión ≤ 10 % por lado, liberación ≤ 30 días, red de seguridad 1 s–90 días, precio ≤ 1.000.000 USDC, evento ≤ 400 días vista y **siempre en el futuro** (el comprador siempre tiene la ventana de queja).
- Pausar solo para pedidos nuevos; los abiertos se siguen liquidando.

**Qué es mutable y por qué** (`configure`, solo upgrade authority): pausa (emergencia), operator y árbitro (rotar una clave caliente robada), tesorería (rotar la wallet de cobro), comisiones y plazos dentro de los topes. Hacerlo inmutable no protegería nada: la misma firma puede actualizar el programa entero. El mint **no** es mutable.

## 4. Sin Anchor (medido, no adoptado)

Versión nativa con `pinocchio` (mismas 6 instrucciones, solo para medir, rama `redox/escrow-nativo-medida`, nunca fusionada ni desplegada): **49.392 B → 0,251790 SOL** de renta en mainnet (−1,247 SOL de depósito frente a Anchor).
No se adopta: cada comprobación (dueño, firmante, semillas, tipo de cuenta, cuenta prefinanciada por un atacante) pasa a escribirse a mano —justo la clase de fallo que Anchor evita— y no ha pasado ninguna prueba. El ahorro es un depósito recuperable. Si Redox quiere ese ahorro, el camino es repetir con ella esta misma batería y una revisión externa.

Otras variantes medidas en CI (run 47164929954): opt-level "s" 295.800 B, opt-level 3 314.744 B, con IDL + log 330.352 B. Se queda "z".

## 5. Dos builds sin confusiones (devnet / mainnet)

| | devnet (app de pruebas) | mainnet |
|---|---|---|
| Comando | `cargo build-sbf --arch v3` | `cargo build-sbf --features mainnet` |
| Program id | `3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH` | `D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5` |
| Keypair (600, solo servidor) | `~/.config/chain-detective/sides/devnet-minimo-program.json` | `~/.config/chain-detective/sides/mainnet-program.json` |
| Mint fijado | USDC de prueba `4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn` | USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| Formato | SBPF v3 (e_flags 3): devnet tiene activa la feature B8JJXCy5… (slot 528.768.000) y rechaza desplegar v0 | por defecto (e_flags 0): SBPF v3 **no** está activo en mainnet; es el formato que Jupiter desplegó en el slot 475.802.870 |

El CI compila los dos en cada cambio y publica ambos `.so` con sus sha256. `deploy_mainnet.cjs` exige `--so` + `--sha256` y se
niega si el binario no lleva el program id de la red, el mint de la red o el formato ELF de la red. Con `--red mainnet`
además exige `--si-mainnet`. Cuando mainnet active SBPF v3 y retire v0, las actualizaciones necesitarán recompilar.

## 6. Despliegue en devnet (ensayo completo de `deploy_mainnet.cjs`)

`deploy_mainnet.cjs --red devnet` con el binario devnet del CI, pagador `84eu…`, operator/árbitro de devnet y **admin de ensayo**
`7pX2LgKpwJ9LGjZZFkhm756iRVbcJruxyavrx4MGREfa` (clave 600 en el servidor): buffer → deploy → `configure` → traspaso de la
upgrade authority → **10/10 comprobaciones** (autoridad, bytes, mint fijado, operator, árbitro, tesorería, comisiones, plazos,
pausa, y el pagador ya recibe `Unauthorized` al intentar configurar). Coste devnet medido: 0,695245 SOL.
Primer intento con el binario v0: `DeployWithMaxDataLen` rechazado por devnet ("sbpf_version … not enabled"); el buffer se cerró y su renta volvió.

## 7. Dry-run contra mainnet

`ADMIN_WALLET=7Z2rNew3tcNVBdj4sKFKeGf6EUJVUiZbMTgPPTJSuwUS`, pagador `8YfLVgy2Xq7vTvr3U4AVKAV7FTjttFgTUBgGrzG3SvA3` (hoy 0 SOL), RPC público de mainnet:

| Concepto | SOL |
|---|---|
| buffer temporal (vuelve en el mismo despliegue) | 1,498951 |
| ProgramData (depósito del programa) | 1,498991 |
| cuenta del programa | 0,000833 |
| fees de escritura (299–328 tx) + deploy | 0,002339 |
| config | 0,001285 |
| ATA de USDC de la tesorería (de ADMIN_WALLET) | 0,001488 |
| fondeo del operator | 0,100000 |
| fees de config y autoridad | 0,000090 |
| **PICO a enviar al pagador** | **3,103977** |
| Coste final (lo que no vuelve) | 1,605027 |

Nada se envió a mainnet.

## 8. Batería adversarial + caminos felices en devnet (resultado real)

Programa `3cUV…`, 2026-12-03 17:47–17:53 UTC, script `programa/scripts/pruebas_devnet_escrow.cjs` (transacciones construidas a
mano, enviadas con `skipPreflight` para que cada fallo quede en cadena con firma). Resultados completos:
`programa/pruebas/devnet-2026-12-03.json`.

**98/98**: 73 ataques rechazados con el error esperado, 16 transacciones legítimas que funcionan y 9 comprobaciones de saldos,
cierres y eventos al micro-USDC. Por bloques: A (pago) 18/18 · B (pedido abierto, disputa, reparto, doble liquidación) 44/44 ·
C (configuración) 13/13 · D (plazos con config temporal de 5 s / 25 s, restaurada y comprobada campo a campo) 21/21 · preparación 2/2.

Equivalencia con las 83 del 3-dic: siguen todas las que tienen sentido (mismos números A1–D20 donde aplica). Las de instrucciones
eliminadas (B2/B3 marcar entrega, B5/D10/D12/D13 no entrega, B10–B12 confirm/cancel, D18) se sustituyen por «B2: la instrucción ya
no existe» (6 pruebas, `InstructionFallbackNotFound`). Nuevas: comprador que intenta reembolsarse a sí mismo o quedarse el 0,01 %
(B25b/c), operador que resuelve (B25d), reembolso a cuenta ajena (B14b), cuenta de otro mint como destino (B29b), operador solo sin
firma del comprador (A14), config falsa / Order usada como Config (A15/A16), vault y Order en direcciones que no son sus PDA
(A17/A18), `configure` con el ProgramData de otro programa del que el firmante SÍ es autoridad (C3/C3b), árbitro configurando
(C2b), plazos negativos o > 90 días (C5b/C6b), tesorería distinta de la de los argumentos (C8b), comprador retira la queja tras el
plazo (D14b), polvo donado a la bóveda (va al comprador, D15b/D19), evento `Settled` correcto (B31b, B35b, D19b) y renta devuelta
exacta al operator (D19c), comisiones fijadas al pagar aunque cambie la config (D19).

Durante la preparación hubo dos pasadas previas: la 1.ª se abortó por un fallo del arnés (contaba como «SUCCESS» una transacción que
no llegó a confirmarse; corregido: ahora reintenta y nunca cuenta lo no confirmado); la 2.ª dio 92/95 con 3 fallos **del arnés**
(esperaba el texto equivocado en B1, la comisión del pedido C y un umbral de renta de mainnet), revisados en cadena y corregidos.
La 3.ª pasada, la que vale, se repitió entera desde cero: 98/98.

| Prueba | Esperado | Obtenido (onchain) | Resultado | Firma |
|---|---|---|---|---|
| setup: fund buyer 50 test USDC + ATAs + 0.03 SOL to the attacker | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/79XGk4K3AFtnphC78MtTkQzChxaiSH2k9rScdZQd4VdcZad6MG9nV4HaiMb1NaW5jTSj27kgBNHFxRGoo8dKT2z?cluster=devnet) |
| setup: attacker fake mint | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/3Yta7NavxngcXqbrLgFYisyj8ErD7wRE3Mzhxd5PC8qhjje5Ritbh2UUFtWxhfFzpVdoU1wfLUjsc4V6Hx9MGwAC?cluster=devnet) |
| A1 create_order co-signed by a non-operator (attacker picks seller/dates) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/2LjzTdZYUHeCgTpEqjnYTGXvuqtW1PJwGxDxL6c236V5W8nxojTyBauux23bwXvh2dMezRQt37tAYhzUanSq5jcj?cluster=devnet) |
| A2 create_order with an attacker mint | WrongMint | WrongMint | PASS | [tx](https://explorer.solana.com/tx/28kcwZKQyqdRKVXhBip6Uk4Xk6Hz8d4M5wvg19i4tYNiB8ZzxnHCNNnkoU4VyZ4pLvNAiKim8D9UkpywEoQEePcG?cluster=devnet) |
| A3 pay from a token account of another mint (token program MintMismatch 0x3) | "Custom":3 | {"InstructionError":[0,{"Custom":3}]} | PASS | [tx](https://explorer.solana.com/tx/5SqmhNb3iq8sUz3cdX4kvBn3R96ok2VJoDmUXa54nB9Hv9kV3DrDw1X2653fxUGjRTskX7eC49B8TVcZqnjwgCVq?cluster=devnet) |
| A4 debit the seller token account (token program OwnerMismatch 0x4) | "Custom":4 | {"InstructionError":[0,{"Custom":4}]} | PASS | [tx](https://explorer.solana.com/tx/3T4ZR8vTJA5Y1bTWJCfJadSy4wJtmnJdUFt3hnynNGWjEXtJQq9gaywxA1kfHbiCmaruepPNnJpTMPh8RbdVaR8f?cluster=devnet) |
| A5 seller == buyer | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/2XkYy7d4sHdBrXbwYKSgXhnSaACwNfcDVqzsdAee7AmiizMb3jd5njJT84F8axamSEo9jkjzmRu9YWyGCfRSExy3?cluster=devnet) |
| A6 seller = 111…1 (default key) | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/3emKTuEDzBnjnkrrKWPCm7oX5eBXNYzRoLRsRCbiYrBr2q1pZa4GVnpCWiEK8xukL4Zx1QcYzA4NradmghJVkvE4?cluster=devnet) |
| A7 price 0 | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/4USMhvokpybxrDjJ32AzPBNaahwk9iABd8LF238hkTtrCi3oMcMeaWgrrUajLbrsdxUCWkS4CGGrMmuyJ8ZFAyCb?cluster=devnet) |
| A8 price above MAX_PRICE | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/4DuQ48NWtcgAhxkZABnwBW94ZjDzCQZJxu97uGJySBC9QqZJQYNkw5dQ816x7FuxnSXPLXULXmGT5gYcwkN3ETiL?cluster=devnet) |
| A9 price u64::MAX (overflow attempt) | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/B9Y7ygRCzDpFEGgJWgYkbL1PV2zUVZV7VRgsLD8Bj3b8k9aW6CB5Ve4BALcdPuGCps35ZCkqmQvLcivNpArAZvg?cluster=devnet) |
| A10 event end in the past (instant release) | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/49eTxj1ixXhuXmTbkMi2AdKyquFvEvxLCd7pdiexHiWEXAoqxDeBs9Nfz3Cq2KCykU7Ppsosen7ntvwfPUaNbvRc?cluster=devnet) |
| A11 event end beyond the 400-day horizon | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/3CWJq5NavWCi4XwT499Dwiso1gGWV25YAGeYD5Vnv55sSZHLtGyP75Y6rJAAFbVZ1h7TKLstHqwpgDSWu4wW6BVp?cluster=devnet) |
| A12 price above buyer balance (token program InsufficientFunds 0x1) | "Custom":1 | {"InstructionError":[0,{"Custom":1}]} | PASS | [tx](https://explorer.solana.com/tx/3SGpWQF9gJWStwXpMhkidosTJZjU9NZSEQfLr2uYFa9XbKsRXtvr1bju6Cdr2nj3fAGaMkxBU3CGTuErFFZ9N9jX?cluster=devnet) |
| A13 Token-2022 program passed as token_program | InvalidProgramId | InvalidProgramId | PASS | [tx](https://explorer.solana.com/tx/3cgoqDY2cor11D2Np1C2VTRRgZNnjvJFfyutbNoM3RfmiAfCkj3wEsH41cLasrLGtGbohmF4qF2VFSY53hvDyHvY?cluster=devnet) |
| A14 operator alone (buyer does not sign) tries to debit the buyer | AccountNotSigner | AccountNotSigner | PASS | [tx](https://explorer.solana.com/tx/AdV4KXHs2wf2QrxeZon3Kx8J2Uztkog6raMELKD3vMGSrm26W8Sem1fMjVC1FtXUaGiAj5Pz38G6113Hf1Wy1JZ?cluster=devnet) |
| A17 vault at an address that is not the order's vault PDA | ConstraintSeeds | ConstraintSeeds | PASS | [tx](https://explorer.solana.com/tx/3i6r1EKs9BCLwBMFURRx6uGVVwfK94SvrybraJVCxVgmujwsR9o5kkoy8FUbVA2zC1WunTUn9bAXuLEAFTQdwCT2?cluster=devnet) |
| A18 order PDA of another buyer (seeds mismatch) | ConstraintSeeds | ConstraintSeeds | PASS | [tx](https://explorer.solana.com/tx/46bXyyJVm1CLyMAZJ3mq36adkdeo3ysVwxhLXnnaRZtD4hzxEAwQp36sqH74RtkEzRxfynECPYNNZ2mcEJmQ6k7p?cluster=devnet) |
| A15 fake config (system account) passed as config | AccountOwnedByWrongProgram | AccountOwnedByWrongProgram | PASS | [tx](https://explorer.solana.com/tx/4mufdfATGLpBzQqpxWnargcP8itRdLTNkXsQstbFoWYgk4zgBzKe8ghfUUQBbTvdXnAbwQHJAtFWE1peTdbC92fK?cluster=devnet) |
| B0 create order A (1.234567 USDC, event in 3 days) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/5eSkMEBpj5RdFpd3XJpt1zwhogLXtYzi7d7Ui3ChYv62Bfj4Re7SuMPQVmA2CBiBKaiL6QQ5Nrd4YmDCdsFAmpN2?cluster=devnet) |
| A16 an Order account passed as config (type confusion) | AccountDiscriminatorMismatch | AccountDiscriminatorMismatch | PASS | [tx](https://explorer.solana.com/tx/5QZHttg9MFKJhfthutYarpJusNm5Y6BRqecvHU7j3iW8LjTV4iSTNa6RfVBwNAuvj1Mpbjr77uHNEhykfSiNmbdF?cluster=devnet) |
| B1 reuse order id while open (System Program 0x0 = account already in use) | "Custom":0 | {"InstructionError":[0,{"Custom":0}]} | PASS | [tx](https://explorer.solana.com/tx/4zQCfpT8L7BWRoAciH1pXoaXGb6TxXGZeepmpvbEzexeM5WvG8RaWEjEBownwBF3ccWPQNbAj5sTEwYoUFARNSEh?cluster=devnet) |
| B1b the logs of B1 say "already in use" | true | true | PASS | — |
| B2 removed instruction mark_delivered does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/5hbYU1bTjeXDkhxW7NXaXPiXT4e5pTTbThiyHz9f7aVCR5sK7KYRFvvTQbybqU5iGbicUrgjcy1eGByVcEKzsu2Y?cluster=devnet) |
| B2 removed instruction confirm_received does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/tUXYQMLuLsG6oYmW4t3WX1wLnbwFEhN4v2EXScsLdHPZoiwm4qAKPwjHCjJtUfdXPUD5BfiDJSs8uRJbAH1ETmg?cluster=devnet) |
| B2 removed instruction cancel_by_seller does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/yY15SnkSkYLfgfZG3hy4FEZHMKoeHCEMgWcm1pwKWvwSJcZRLjhUjBPZHbN8RSf49Q5TG96ArLbejA7T592KwGr?cluster=devnet) |
| B2 removed instruction refund_undelivered does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/4PB2Ke6pbkUAEdWWTu4mf5h9wXkfV7ixB4GUh2xT65Vt336RyCP3jmDuxB1BeR33d3BswhtqCxg4YsZkdo38jy78?cluster=devnet) |
| B2 removed instruction update_config does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/3ykTUY3ugQMse4HzsQaTeSDtBhtLgXtYXQtBRqLYVua5GRN4k11ktguUxMjASbfN47fc7dC9eWFUWAtC7u58zkr6?cluster=devnet) |
| B2 removed instruction initialize_config does not exist | InstructionFallbackNotFound | InstructionFallbackNotFound | PASS | [tx](https://explorer.solana.com/tx/2ZWAxHEq6Az3BcZQiNQsAVr65RjVvXf6Vyb2t76n4xHK2nK9LgpL8WWqfLSDKGiRsuGaD4BF2fPtDSv34GoT5FN9?cluster=devnet) |
| B4 auto_release before release_at | TooEarly | TooEarly | PASS | [tx](https://explorer.solana.com/tx/2V4XqpEU1uvvm41fSASpwExXAPD4jT4ZHmBXtKC1Yip239EMYVycjpXzPVnGQJX9RjSFihhNyATJRPL35hhnBmGN?cluster=devnet) |
| B6 arbiter resolves a non-disputed order | NotDisputed | NotDisputed | PASS | [tx](https://explorer.solana.com/tx/tCWgoGFPj7DgVd87JAcHzdGSZFr8zggXYuSPVLBMnVRcPUdAGKEGQ2MUapnTdTv1BxiTcd8dJxTMaioLdH3MXTn?cluster=devnet) |
| B7 refund_stale_dispute on a non-disputed order | NotDisputed | NotDisputed | PASS | [tx](https://explorer.solana.com/tx/511CTN9XZzVAL7FEvyPotd7nGWD7MSkpAXb1xmnxWmkUcd4MFziM5N2WaX3xKktgK966MkbRVNxrejRX6MneKFdp?cluster=devnet) |
| B10 buyer releases early without a dispute | NotDisputed | NotDisputed | PASS | [tx](https://explorer.solana.com/tx/2rFtmBU8LeR86k2s9gpgjzHhAL3TsNHhwhNuGwFQnJ7edBauyZXTto1tLX7f2qaECNYrYM4YXoi1BV6MPvGYeB27?cluster=devnet) |
| B13 seller opens a dispute | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/4GkdKqycRCnhAxZKKXZHmTE8XCkK5PeaP2bRWCLA8AYchQ8MhKu7fS6bwSJE2bPbDiZQ5J8j7mupK3XLbjuXTcF1?cluster=devnet) |
| B13b stranger opens a dispute | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/PxCd3YMebqLxCqhbRyxfw6F4MvyYDzJj2qg9VivpdJdRN9AKfxvEja61oLEsKjncdW5ZWUPcwJazMKVkq2Z16Af?cluster=devnet) |
| B14 payout redirected to an attacker token account | WrongOwner | WrongOwner | PASS | [tx](https://explorer.solana.com/tx/TfMSZutBJ3ZobXNA6F5Hz7U1XSHp5TkCP33xPqFUAJy6gPq7dFVFQucR7f8VYJ5PbjxUc16i2HpZKCEovyVw3iC?cluster=devnet) |
| B14b refund redirected to an attacker token account | WrongOwner | WrongOwner | PASS | [tx](https://explorer.solana.com/tx/w4CQhg3Brfyzuc7Ls3rKWmn7HZF2zWAdEkKF4cnKH2iqenAJZe7nHFVhLuU4f357g9KUMFjg6jXyUVefe4kL9r1?cluster=devnet) |
| B15 fake treasury | WrongAccount | WrongAccount | PASS | [tx](https://explorer.solana.com/tx/57r3DhCy6SKwU57ngdEC1FoWzFtUon3GByNNnEjFaHtv55N4LJQdL9uSKNVrseDcDjQy1U8k7TfMHfAjoCY83ZCq?cluster=devnet) |
| B16 rent redirected to the attacker | WrongAccount | WrongAccount | PASS | [tx](https://explorer.solana.com/tx/2bmDwN4SyLfxyHXxpZeZBntnSbVMAT9vQBzW7BuS4SnA3sMvik2x8kaJipmHKfR3QCQvrgUNmXJH7uRGhWawQeXw?cluster=devnet) |
| B19 Token-2022 program in settlement | InvalidProgramId | InvalidProgramId | PASS | [tx](https://explorer.solana.com/tx/3iHCCQGEWQoqyR6rZ9zaYyVfHMST37pydrnWgJLeULe2BNLE5n8YYY16Qf9Pc4hiN5tAXYN2SeK5E5Dq1b4Eay4i?cluster=devnet) |
| B20 create order A2 | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/2YGyRG9NrQypob1nNFWoG2GaJKE7yrpg4Fs5hUBkTDkcq1pqGpRTrsUfcu52yNfEvRdwjcvHL6BZTEQgVGortdeE?cluster=devnet) |
| B21 settle A using the vault of order A2 | ConstraintSeeds | ConstraintSeeds | PASS | [tx](https://explorer.solana.com/tx/4rJzxKXfxnUEuAyBzRg9BAEy3qSEb4vcxAN6XKR6idKzc5tMydhvbZLxNgjnTha5twXwB6pnHos8mU9YRQv6JGEb?cluster=devnet) |
| B22 buyer opens dispute on A | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/3yrFyRv6NPW6gfjGS7SE892xBHXVCCyY8WbrRTN2rAVsFbmXg12BsppkBYxmL42rFffFLgRMevdRiEKKzVuytAUt?cluster=devnet) |
| B23 auto_release of a disputed order | Disputed | Disputed | PASS | [tx](https://explorer.solana.com/tx/5BAQenfJ1FKucH2JpyZvG1wWviEmMma4HjsXBpPzidT1ALkDKiwt7CG5vvSWGdqq35XyamawmcLMykjkZaL6rmyD?cluster=devnet) |
| B24 stranger resolves the dispute | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/ZtYmoSKBbKGw6XBvd33BPzfiBkAsuwP2DD16LumMeJvwaeDGsQfb8KCGXkaVYmheyzccXu2WAsHHado85XHfA7x?cluster=devnet) |
| B25 seller resolves own dispute | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/2cZDT6jsruevEv7bkcqiL5bYUtxY8BUt8HZfn1mTGk5mVvGVyEe7PZh8FVGWWm6nxqFZywp5Krre6ELepPoGFF1k?cluster=devnet) |
| B25b buyer refunds himself (share 0) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/5mWYf3D1ccyp6iYsrgDyEhtQoLm4RKCwEW8tQaNeg2gJCUVQMWzWS5NmPdtkvE3sQoCoqAWCBhyn275Q9zCAMQE4?cluster=devnet) |
| B25c buyer keeps 0.01 % (share 9999) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/64DXdfHMDFhyDLqz4V32J9U5JUYemRbqRt6mQhevodWszyvRWKak8xc4EFaaC5RomqJ8zoBSZu9LE3pbx5w1b1sj?cluster=devnet) |
| B25d operator resolves | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/55my5EPh8t7V22rUm87zjDtLE2PtQLAF5MiCuJ5qh3ziEmPGhmBiU273N9vMBWPmqGhW6xpPhfE6tUusfB3BxY8S?cluster=devnet) |
| B26 split 10001 bps | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/2uDTjKtNg5hv9csFkc2BStDF8sNWZSx7DyZET7NGZAwEV8rPTt1BUNuWXGNv6j1EoarseXJQ1a1et2pKZd3GJ1d2?cluster=devnet) |
| B27 split 65535 bps | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/5g2NE59XpCAzMKtG4tmLJXCGxFWy8gK4pR2hZikq53P3XiLUuGXhig2mmMdJa8KE5iLSVZ5mcDMSYZ1wGYnF7ono?cluster=devnet) |
| B28 safety-net refund before the timeout | TooEarly | TooEarly | PASS | [tx](https://explorer.solana.com/tx/WTKC82F86utfmXpUS3nRmHgMsCMjP2dma9M3YhKS1gM9resDAWiYy4AWvyj9Cxy4SwNLKihqKCm9F17cYaw48s1?cluster=devnet) |
| B29 open dispute twice | Disputed | Disputed | PASS | [tx](https://explorer.solana.com/tx/44LymsxnMZg6E1T7x8S5QqomRRp5UJxVkHYN5sFdMCMS9VLbpBgCyunfdbaZQsLTsiA4gsBMrWAa1sxHQXCqUKLR?cluster=devnet) |
| B29b refund into the buyer's token account of a fake mint (token MintMismatch 0x3) | "Custom":3 | {"InstructionError":[0,{"Custom":3}]} | PASS | [tx](https://explorer.solana.com/tx/2oiRcEshSxZi9bMdQos3A3k3DdT8yEpZ2WyXNbCLsBbAQ3fy3rPQma4MzJp5VZfr2Lqafrpc2d3ygQHvj5EgDXsL?cluster=devnet) |
| B30 arbiter splits A 33.33 % to the seller (rounding) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/4VdqSga19fnRJDtcTKevsx7KkZwW1XRHzNvjwzz3kpB5tchkGsTxZHRWHnZseamxz6C1tbwWpuneWwSzoabLz4ED?cluster=devnet) |
| B31 split arithmetic: exact amounts, conserved (buyerNet includes A2 still escrowed −1.025) | {"seller":"401195","tre":"20572","buyerNet":"-1446767"} | {"seller":"401195","tre":"20572","buyerNet":"-1446767"} | PASS | — |
| B31b Settled event: reason 1 (arbiter), share 3333, amounts = balances | {"reason":1,"share":3333,"to_seller":"401195","to_treasury": | {"order":"HuQ4kwwLHpaoHrJhbCm4Hi4Gzj3WMfuqA2MWXnf83jmp","reason":1,"sh | PASS | — |
| B32 order + vault closed after settlement | both closed | order closed, vault closed | PASS | — |
| B33 resolve A again (double settlement) | AccountNotInitialized | AccountNotInitialized | PASS | [tx](https://explorer.solana.com/tx/2gqKUFiax96ydAkmL5cRAcr6MmrzFxHNMP1wAYe3b6EUw3yNFzAn3fPvAeW2YbcZZwgN7sBnz5nTJbV8ANYvq15q?cluster=devnet) |
| B34a buyer opens dispute on A2 | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/N3XLgKYDhsdtJ9PbzaZu4yACk34qy265hSiEerDow8N2zsUc1uqoMeUULQv44dGPeJbEzQDagK6Ku1m6Z2Mf5KG?cluster=devnet) |
| B34 buyer withdraws twice in the SAME transaction | AccountNotInitialized | AccountNotInitialized | PASS | [tx](https://explorer.solana.com/tx/wQ5rbhBr9nt5PuprFinmSF1HgoAbK5kc1Bg2ArBSLmvBUbs8P4k41zCPsn5u373w7MW6hMaeu6E68GapDyzX6CG?cluster=devnet) |
| B35 buyer withdraws the complaint ("it works now", positive) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/37QMdNwzg2Z3eGtCdT4qwtwRxrKbxkRQzMSMbY3TUoYQA3BwRaGkrVxtt73GWFzKyPRadJCa4ih9fTAvJBXcY9zt?cluster=devnet) |
| B35b withdrawal pays like a release: seller +0.975, treasury +0.05, event reason 0 | seller +975000, treasury +50000, reason 0 | seller +975000, treasury +50000, reason 0 | PASS | — |
| B36 withdraw A2 again after close | AccountNotInitialized | AccountNotInitialized | PASS | [tx](https://explorer.solana.com/tx/43QskYbn3SDy4mPvt7h9b9iTVJ8aV4Quqrohg1wX4Mxe8P21WoHaY6PrjRcoVYhHVoWbj4FhdDj6qa47yHto6Zgh?cluster=devnet) |
| C1 stranger configure (become arbiter) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/4vEpiv644ojkiYydYBQB7TVBxWc9NjJU3Xppo5k7DWVcoKgpofvboQZLwBC1VqcPsihgr3J8EsVnYpBwpz9VqjEj?cluster=devnet) |
| C2 operator configure (become arbiter) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/4NeexP8wiXMiiDaCM8TAr6VGUWxzXwrdqxN53L1Gcgh58Cmm3ZA3mZANe2LcS2rmiqFkenqjH5Af9tqDhMZQYKYq?cluster=devnet) |
| C2b arbiter configure | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/4VD5s2LNdDaPfEZvnT8f24HEJfBX4aUBQhfzuD2ryKT7ywhFfEzGfNN6qe4pEsh6o838q235DXBHmG7tob5K3ozq?cluster=devnet) |
| C3 configure with the ProgramData of another program the signer controls (old 5ZN2) | Unauthorized | Unauthorized | PASS | [tx](https://explorer.solana.com/tx/SHyEBhoUQXXyJm4B9iFaFrTAN94Zz5k6M8j5P9qCPxufMXgNFyY79dY3RiyXqgAUaX26821xt65RuRJ3Umthc7J?cluster=devnet) |
| C3b … and that program's id as program account | InvalidProgramId | InvalidProgramId | PASS | [tx](https://explorer.solana.com/tx/jDvrE9o17fXmF3jEHGn7aNbNbnzU3dSoKTysk3BfaE19oFoTpp3rsMqQC5KP8uTuNWyabFPjKWKfkrkf9CXfy39?cluster=devnet) |
| C4 admin sets buyer fee 10.01 % | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/4q91oKPknF5UVhCwtQsM3fxLvdaCipL9EQjHvKkJDceEj5VarjV2DjTveVS2UCUFgsVSSrf5hHaXRZtzAB51g9iB?cluster=devnet) |
| C5 admin sets release delay > 30 d | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/29sHTqULFY8xjFNZoEZfipdEUw9oGXXSj3R7MZ4jq7YPYmUxMxWC7o29HBxpDs9F9SgoY6MD7EohpYFYgGFkMJNL?cluster=devnet) |
| C5b admin sets a negative release delay | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/5hrDaB1Wpv6PDhMQkR57GBZokY9B89CqVq2L835EQUEw2EVQbCrmKA1oQrjuYTsVYjuRGJUBdrnpK2JvnUmN7gGZ?cluster=devnet) |
| C6 admin sets dispute timeout 0 | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/3J1Qg2LGmGKZBrsQwC7DAVGTPo1eya12x4w3CLXDJdUyfwyQUZ5h3ox74hoFa4ruC6zpcnXFiwYA3K4JD1htDfjN?cluster=devnet) |
| C6b admin sets dispute timeout > 90 d | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/22675dPxX2298tb6eRLKHeC2de3j6GkFPMsH6RdUC5CoG9eryH3sEgcNF7aaYJE3rQpcmfpTJ3EaZ9LZPC5V3Aib?cluster=devnet) |
| C7 admin sets operator = 111…1 | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/2sJBzJJZCHr1AuwFXLeepziA2qjCDPLRnP3cHmumtY8AQ8e8sitBjKntAFaub2XxtZhRocJGPkF6mLqis9RUKsx9?cluster=devnet) |
| C8 treasury of a different mint | WrongMint | WrongMint | PASS | [tx](https://explorer.solana.com/tx/478BioU5twaz6HfECEawo6eFQyU8mpaEPwb3JwZedeoenYi6NC3uxbK51wEfrw7TzEFNF3MRezoy5UQhJQNKZuYo?cluster=devnet) |
| C8b treasury account ≠ treasury in the args | InvalidArgs | InvalidArgs | PASS | [tx](https://explorer.solana.com/tx/5fosk1UUUHYZKk7mEHd1jaVQWY8WasRLvoivNRQyYiCSGv6mJFgd2pNeVKRnBKbhXkqytzkTkiJ16mLJiwarqhYn?cluster=devnet) |
| D0 TEMP config: release 5 s, dispute timeout 25 s, fees 1 %/1 % | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/4j56UVmNfA3ffGL9D2hQxToyEuzL6fgt3npitTwSi5b3DN1dZmj9QATkpyTQEMvAAnNK6SK5HiZBCQEP8SvF2tNo?cluster=devnet) |
| D1 order B (release_at = end + 5 s, fees 1 %) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/29yLcHqv7JqqtpkcZAMBTm36pGeipw39w9duSQpx3GdUKYJHp4AWQ5qT72nHevWjxaTA6M8CRiT3k41twhvcE2sv?cluster=devnet) |
| D2 order C paid + disputed in one tx (refund_at = +25 s) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/2ctZRm7VAzuwH674RrosofRi9WSM2DQvL2xt1hGxzWuHwJTQzXMW8fxgWxbCbGyGSiA8McpEDvVVYT6rgmUifJpT?cluster=devnet) |
| D3 TEMP pause | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/2SmPFZqBiGf89HLbZ7mozsnT7Y49jfBH9LRB1LmXqgvHfK5t3z9zEKgDPZr7Mnja2CKk46ogr62JQoDayVqAxT24?cluster=devnet) |
| D4 create while paused | Paused | Paused | PASS | [tx](https://explorer.solana.com/tx/3DehdeRSvuqsoG4JSw3jWysy6mgoM2FwsXeidRkLj7LKPT3THevYdy77JWP8UW6o1ucjYxfATMQxbJvPu9QxShjp?cluster=devnet) |
| D5 while paused, open orders still settle normally (auto_release still only blocked by time) | TooEarly | TooEarly | PASS | [tx](https://explorer.solana.com/tx/2E6DnBKLxuH4Js6o4uikwXY3fJYukUCHHidgsvYtzyuwf8Jw1yNabbNZVqNTMBodzbYNizYvAVKuHCY9dLrg9tDL?cluster=devnet) |
| D6 RESTORE original config | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/22WHRE591URpeaoHPf8rCzNPgSVACFawUQzds84hmrGjTPNqCKTwWcnWVDY2VijTJEJGh6G8G7Ymo2ySMv3gnqZA?cluster=devnet) |
| D7 config identical to the original after restore | true | true | PASS | — |
| D8 auto_release B before release_at | TooEarly | TooEarly | PASS | [tx](https://explorer.solana.com/tx/66ZNVeQ2BzYb5eaSdwVmMVMaodxGXgvihn3eZ2SNCPp2kxEzRZJFyr817KCvdPbGiczxuso35YXcRN8XRLiSzjQH?cluster=devnet) |
| D9 stale refund C before refund_at | TooEarly | TooEarly | PASS | [tx](https://explorer.solana.com/tx/2BjU5SeWPKQczjSzJ1ZJH6JB7EQVzDjxkkfLvnC9cajVtsUZMPAEzvPXEz6KDLfQ8SMvjL8cQLG7G1UspbRj5ckb?cluster=devnet) |
| D11 open dispute on B after release_at (race vs auto_release) | TooLate | TooLate | PASS | [tx](https://explorer.solana.com/tx/4XEoJwDzDNgdUCZpJuGGXA2xSwqoby1kyQ67u2eedNpHfneGQmpJNCA36wYHiHK9vj54jKEVFR418Q6L9jwCzvq?cluster=devnet) |
| D14 arbiter pays the seller after the dispute deadline | TooLate | TooLate | PASS | [tx](https://explorer.solana.com/tx/5Bj5fMHfhoLP6VtqAeWwhE3SyNUxcPsRnU5MESyUPHeyMjzHU8cvygGJPkv28TQfv2vGZDqHM1c34kidvGCe4PPB?cluster=devnet) |
| D14b buyer withdraws after the dispute deadline | TooLate | TooLate | PASS | [tx](https://explorer.solana.com/tx/3ViBQ8x2jotXFKHRmTjKGvnwSCjjzqs8m2htT9MVCsvLA3CJM1RJrCqRLQeTigFESed5XYwZ2LUnhhB39sNMGLcq?cluster=devnet) |
| D15 auto_release on disputed C after its release time | Disputed | Disputed | PASS | [tx](https://explorer.solana.com/tx/2dYKcoFSocMTnvfMGiPf89WPWrUsxugSgMc6XW2zf9jV1AGinMcaS1RranpKY6BzQucizPGpGfW5agsqhwfAvs9T?cluster=devnet) |
| D15b a third party donates 7 base units into B's vault | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/5Tm2srQhx7yKDmaoZbmaLrmXPPvAzUjB8do5jzGUJtmtHkWfVU5JVUiAT9DFYEZsoj3DVWw7V8NL7FHqyovhhFxz?cluster=devnet) |
| D16 stranger triggers auto_release B (positive; fees 1 % fixed at creation) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/66KgTNAsXQW7HhWBZr3eZzYcppEasJgrfbnGA6Qh8TLoUdT3sbHQGLvcYEUxkstuAdozmgwgqbSm9u2b8AaWS9kH?cluster=devnet) |
| D17 stranger triggers the stale-dispute refund C (positive) | SUCCESS | SUCCESS | PASS | [tx](https://explorer.solana.com/tx/127XLQcqH81zkx4ScXKFYg1DEQJqPPG98hTGBc8ksNxHkD1GKdrrKevcrw6bTFKjyc1BHAsECSa7RJ1xJkjcVsqC?cluster=devnet) |
| D19 amounts (fees fixed at creation = 1 %): B pays seller 0.99 + treasury 0.02, dust 7 → buyer; C refunds buyer 1.01 in full (no fee) | seller +990000, treasury +20000, buyer +1010007 | seller +990000, treasury +20000, buyer +1010007 | PASS | — |
| D19b events: B reason 2 (auto), C reason 5 (timed out) | 2 / 5 | 2 / 5 | PASS | — |
| D19c rent of order + vault back to the rent payer (operator): rent(186)+rent(165) − 10,000 fee of D16 | +1553025 | +1553025 | PASS | — |
| D20 auto_release B again (double settlement) | AccountNotInitialized | AccountNotInitialized | PASS | [tx](https://explorer.solana.com/tx/5K4UTrBsHEANf3q3cbvnCLwVHUX53vJRhGzDyDoPt92dU7tohGPDUAQz2q2R6o4dtoviZidKjmah4XSTteUq7PW?cluster=devnet) |

## 9. App de pruebas (sides-preview, devnet)

Cambios (PR #120): `api/_net.js` (programa devnet `3cUV…` y su mint), `api/_chain.js` (nuevos formatos de Config y Order con
comprobación de discriminador; `create_order` sin `mark_delivered`; liquidación sin cuenta de mint), `api/orders.js` («Solved, it
works now» = `resolve_dispute` 100 % firmado por el comprador, solo con la disputa abierta en cadena), `api/_escrow_sweep.js` (dos
salidas sin permiso, lector del evento `Settled`, ignora escrows del programa retirado), `privy-login/src/txguard.js` (programa
devnet nuevo; el viejo 5ZN2… se rechaza: `probar_txguard` 11/11). En Vercel (sides-preview) `SIDES_PROGRAM_ID=3cUV…`.
Vuelta atrás: revertir #120 y borrar `SIDES_PROGRAM_ID` del proyecto (el código anterior usa 5ZN2… por defecto).

**Prueba de punta a punta en producción (https://sides-preview.vercel.app, 3-dic 17:55–17:57 UTC, tras el despliegue de c7c53f8):**
`/api/health` → `escrow_lib: ok`, `/api/config` → `program_id 3cUV…`. Cuenta Test (wallet Privy `7FKi…`, firma en el navegador con
txguard), anuncio clonado `4f599b05…` de 1 $:

| Paso | Resultado | Transacción |
|---|---|---|
| Compra (`pago_escrow_devnet.py`) | pedido `41e431bf…` → **paid**; bóveda `A7EN…` +1,025 USDC, comprador −1,025; fee payer = operator; `release_at` 2027-03-27 07:00 leído del contrato | [4jyXh9vR…](https://explorer.solana.com/tx/4jyXh9vREa1DxpjU8GemYMb8AKjZHnNUhpWyjs4BXJLWk6LvNs6Gcn6toJ1dgA9nWCtjG5uAmC73HVLGD79ZkHoa?cluster=devnet) |
| ⚠️ Report a problem (`queja_escrow_devnet.py`) | **dispute**: `open_dispute` firmado por el comprador, dinero congelado (ningún saldo se mueve) | [45raAHNK…](https://explorer.solana.com/tx/45raAHNKwhzDLsvdhQkRXGQPziWk76NxbHbrVa6KJn89YvgdAN8uMGnQDBdRT5C4FUUrkU98gaHHxPNxuqNGqX6Y?cluster=devnet) |
| «Solved, it works now» (`--retirar`) | **released**, resolución `{to: seller, pct: 100, by: buyer}`; vendedor +0,975, tesorería +0,05, evento `Settled` reason 0 | [31Z8aHvQ…](https://explorer.solana.com/tx/31Z8aHvQeabq1HXupzEEyemheUUzxzQC6UpXwi3ZMzetKLYbkdDMnRPHQJWR75zD2e86SokK1Z35nufbARqjGaTB?cluster=devnet) |

Sin errores JS en la página. Ejecutor en seco en producción después: 0 errores, 0 escrows abiertos en 3cUV…, 9 pedidos antiguos
saltados como `other_program`. `tools/probar_modo_v13.py` 16/16, `probar_txguard` 11/11.

**Pedidos del programa viejo.** Quedan 15 escrows abiertos en 5ZN2… (dinero de prueba): 6 del arnés antiguo (devnet-buyer → devnet-seller)
y 9 de las cuentas de prueba (GDSs…/7FKi…). La app ya no los liquida (el ejecutor los salta como `other_program`); se liberan solos
en el programa viejo a partir de su `release_at` (marzo-abril 2027) si alguien lanza `auto_release` allí, o el árbitro
viejo resuelve las 2 disputas. No se tocó su dinero.

## 10. Límites

- Auditoría interna, no externa. El mayor riesgo sigue siendo de **centralización**: la upgrade authority (en mainnet la wallet de Redox) puede reemplazar el programa. Debe ser una wallet fría o un multisig.
- El build de mainnet (SBPF v0) no es byte a byte el que se probó en devnet (SBPF v3): mismo código fuente y mismo Anchor, distinto formato de bytecode porque cada red acepta uno distinto. La prueba con dinero real (`plan_pruebas_mainnet.md`, máx. 20 $) cubre ese hueco.
- Árbitro guardado en la config (no por pedido): cambiarlo afecta a disputas abiertas (aceptado en la auditoría, P-2).
- La tesorería guardada en cada pedido no se puede cerrar mientras haya pedidos abiertos (P-3).
