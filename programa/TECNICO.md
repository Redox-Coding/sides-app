# Dentro escrow — detalle técnico (versión final, 22-dic-2026)

Programa Anchor 0.32.3 en `programs/sides_escrow` (lib.rs y offers.rs). Qué se quitó y por qué, tamaños, renta y pruebas:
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
| Order | `["order", buyer, order_id u64 LE]` | 8 + 178 | order_id, buyer, seller, treasury, rent_payer, price, buyer_fee, seller_fee, release_at (en disputa: cuándo se abrió), refund_at (0 = sin disputa, > 0 = en disputa, < 0 = oferta: −caducidad), bump, vault_bump |
| Bond | anuncio: `["bond", seller, listing_id u64 LE]` · pedido: `["bond", order]` | 8 + 164 | seller, listing_id, order, to_buyer_bps u16, rent_payer, bump, vault_bump, amount u64, max_release_at i64, buyer (solo si falta por pagar), to_buyer u64 |
| Bond vault | `["bond_vault", bond]` | 165 (token) | cuenta SPL de USDC con autoridad = Bond |
| Vault | `["vault", order]` | 165 (token) | cuenta SPL de USDC con autoridad = Order |

## Instrucciones (datos tras el discriminador Anchor `sha256("global:<nombre>")[..8]`)

| Instrucción | Datos | Cuentas |
|---|---|---|
| configure | Config (117 B) | authority (s, w), config (w), treasury, program, program_data, system_program |
| create_order | order_id u64, seller, price u64, event_end i64 | buyer (s), operator (s, w), config, mint, buyer_token (w), order (w), vault (w), token_program, system_program |
| open_dispute | — | buyer (s), config, order (w) |
| resolve_dispute | seller_share_bps u16 | caller (s), config, order (w), vault (w), buyer_token (w), seller_token (w), treasury (w), rent_payer (w), token_program, bond (w), bond_vault (w) |
| auto_release | — | igual que resolve_dispute |
| refund_stale_dispute | — | igual que resolve_dispute |
| create_offer | igual que create_order + expires_at i64 | igual que create_order |
| accept_offer | — | operator (s), config, order (w), vault (w), treasury (w), token_program |
| cancel_offer | — | igual que resolve_dispute |
| post_bond | listing_id u64, amount u64, to_buyer_bps u16, max_release_at i64 | seller (s), operator (s, w), config, mint, seller_token (w), bond (w), vault (w), token_program, system_program |
| withdraw_bond | — | caller (s), config, bond (w), vault (w), seller_token (w), rent_payer (w), token_program, treasury (w) |
| lock_bond | min_amount u64 | operator (s, w), config, order, bond (w), vault (w), new_bond (w), new_vault (w), rent_payer (w), mint, token_program, system_program |
| pay_bond | — | config, bond (w), vault (w), buyer_token (w), seller_token (w), treasury (w), rent_payer (w), token_program |
| replace_treasury | — | config, order (w), old_treasury, new_treasury |
| pause | — | caller (s), config (w) |
| unpause | — | authority (s), config (w), program, program_data |

Evento `Settled` (`sha256("event:Settled")[..8]`): order, reason u8 (0 comprador retira, 1 árbitro, 2 liberación automática,
5 red de seguridad, 6 oferta cancelada, 7 oferta caducada), share_bps u16, to_seller, to_buyer, to_treasury (u64). Lo lee `api/_escrow_sweep.js`.
Otros eventos: HeldByTreasury (order, owner, amount), BondSettled y BondPending (order, to_seller, to_buyer).

Errores (6000+): Unauthorized, Paused, InvalidArgs, WrongMint, WrongOwner, WrongAccount, NotDisputed, Disputed, TooEarly, TooLate, Locked, MissingTokenAccount.
