# Sides escrow — detalle técnico (versión mínima, 3-dic-2026)

Programa Anchor 0.32.3 en `programs/sides_escrow` (329 líneas). Qué se quitó y por qué, tamaños, renta y pruebas:
[docs/escrow-minimo.md](../docs/escrow-minimo.md). Resumen para personas: [README.md](README.md).

## Versiones y build

| Pieza | Versión |
|---|---|
| anchor-lang / anchor-spl | =0.32.3 (`init-if-needed`; anchor-spl solo `token` + `token_2022`, que piden las macros de cuentas token) |
| Agave / cargo-build-sbf | 4.1.2 |
| Perfil release | opt-level "z", lto "fat", codegen-units 1, overflow-checks, strip, panic abort |
| Features por defecto | `no-idl` (sin instrucciones IDL on-chain), `no-log-ix-name` |

Compila solo el CI (`.github/workflows/programa.yml`): `cargo build-sbf --arch v3` (devnet: SBPF v3, feature
B8JJXCy5… activa en devnet desde el slot 528.768.000; devnet ya no acepta desplegar v0) y `cargo build-sbf --features mainnet`
(mainnet: formato por defecto, porque SBPF v3 aún NO está activo en mainnet). El artefacto `sides-escrow-build` trae los
dos `.so`, sus sha256, `sizes.txt` y el `Cargo.lock` resuelto.

## Cuentas

| Cuenta | Semillas | Tamaño | Campos |
|---|---|---|---|
| Config | `["config"]` | 8 + 117 | operator, arbiter, treasury, buyer_fee_bps u16, seller_fee_bps u16, release_delay i64, dispute_timeout i64, paused bool |
| Order | `["order", buyer, order_id u64 LE]` | 8 + 178 | order_id, buyer, seller, treasury, rent_payer, price, buyer_fee, seller_fee, release_at, refund_at (0 = sin disputa), bump, vault_bump |
| Vault | `["vault", order]` | 165 (token) | cuenta SPL de USDC con autoridad = Order |

## Instrucciones (datos tras el discriminador Anchor `sha256("global:<nombre>")[..8]`)

| Instrucción | Datos | Cuentas |
|---|---|---|
| configure | Config (117 B) | authority (s, w), config (w), treasury, program, program_data, system_program |
| create_order | order_id u64, seller, price u64, event_end i64 | buyer (s), operator (s, w), config, mint, buyer_token (w), order (w), vault (w), token_program, system_program |
| open_dispute | — | buyer (s), config, order (w) |
| resolve_dispute | seller_share_bps u16 | caller (s), config, order (w), vault (w), buyer_token (w), seller_token (w), treasury (w), rent_payer (w), token_program |
| auto_release | — | igual que resolve_dispute |
| refund_stale_dispute | — | igual que resolve_dispute |

Evento `Settled` (`sha256("event:Settled")[..8]`): order, reason u8 (0 comprador retira, 1 árbitro, 2 liberación automática,
5 red de seguridad), share_bps u16, to_seller, to_buyer, to_treasury (u64). Lo lee `api/_escrow_sweep.js`.

Errores (6000+): Unauthorized, Paused, InvalidArgs, WrongMint, WrongOwner, WrongAccount, NotDisputed, Disputed, TooEarly, TooLate.
