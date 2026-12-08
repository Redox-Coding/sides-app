//! 8 Dec 2026 (Redox, feedback 280de1d2): offers with the money locked, like OpenSea. DEVNET BUILD ONLY: this module and the three
//! instructions that call it are compiled out of the mainnet build (cfg not(feature = "mainnet")), and lib.rs only gained text at
//! the END of existing lines, so the mainnet binary stays byte-identical (Anchor errors record file + line).
//!
//! create_offer: like create_order (the buyer pays price + buyer fee into the order's vault, the operator co-signs and pays the
//! rent), but the order then WAITS for the seller: refund_at holds MINUS the offer's expiry (< 0). While it is negative every
//! existing exit stays closed: open_dispute and auto_release need refund_at == 0, resolve_dispute needs now < refund_at (always
//! false), refund_stale_dispute needs refund_at > 0 in this build, lock_bond needs refund_at == 0.
//! accept_offer (operator, for the seller, like it vouches for every order): refund_at = 0 -> a normal paid order (same release
//! time computed at creation, complaints, collateral via lock_bond in the same transaction).
//! cancel_offer: the buyer gets EVERYTHING back (price + buyer fee, no fees). The buyer, the operator or the arbiter before the
//! expiry; ANYONE after it (so an offer nobody answers always comes back, even if Dentro's server is down).
use super::*;

pub const OFFER_CANCELLED: u8 = 6; // Settled.reason
pub const OFFER_EXPIRED: u8 = 7; // Settled.reason
pub const MAX_OFFER_LIFE: i64 = 7 * 86_400; // an offer waits at most 7 days for the seller (the app uses 24 h)

pub fn handle_create_offer(
    ctx: Context<CreateOrder>,
    order_id: u64,
    seller: Pubkey,
    price: u64,
    event_end: i64,
    expires_at: i64,
) -> Result<()> {
    let cfg = &ctx.accounts.config;
    let buyer = ctx.accounts.buyer.key();
    let now = Clock::get()?.unix_timestamp;
    require!(!cfg.paused, SidesError::Paused);
    require!(
        price > 0
            && price <= MAX_PRICE
            && seller != buyer
            && seller != Pubkey::default()
            && event_end > now
            && event_end <= now + MAX_HORIZON
            && expires_at > now
            && expires_at <= now + MAX_OFFER_LIFE,
        SidesError::InvalidArgs
    );
    let buyer_fee = bps(price, cfg.buyer_fee_bps);
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.buyer_token.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.buyer.to_account_info(),
            },
        ),
        price + buyer_fee,
    )?;
    ctx.accounts.order.set_inner(Order {
        order_id,
        buyer,
        seller,
        treasury: cfg.treasury,
        rent_payer: ctx.accounts.operator.key(),
        price,
        buyer_fee,
        seller_fee: bps(price, cfg.seller_fee_bps),
        release_at: event_end + cfg.release_delay,
        refund_at: -expires_at,
        bump: ctx.bumps.order,
        vault_bump: ctx.bumps.vault,
    });
    Ok(())
}

/// The seller accepted: only before the offer expires and before the release time.
pub fn handle_accept_offer(ctx: Context<AcceptOffer>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let order = &mut ctx.accounts.order;
    require!(order.refund_at < 0, SidesError::NotDisputed);
    require!(now < -order.refund_at && now < order.release_at, SidesError::TooLate);
    order.refund_at = 0;
    Ok(())
}

/// Declined / withdrawn / expired / listing gone: everything back to the buyer (settle at 0 %: no fees, vault closed, rent back).
pub fn handle_cancel_offer(ctx: Context<Settle>) -> Result<()> {
    let a = &ctx.accounts;
    let caller = a.caller.key();
    require!(a.order.refund_at < 0, SidesError::NotDisputed);
    let reason = if Clock::get()?.unix_timestamp >= -a.order.refund_at {
        OFFER_EXPIRED
    } else if caller == a.order.buyer || caller == a.config.operator || caller == a.config.arbiter {
        OFFER_CANCELLED
    } else {
        return err!(SidesError::Unauthorized);
    };
    settle(a, 0, reason)
}

#[derive(Accounts)]
pub struct AcceptOffer<'info> {
    #[account(address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, constraint = order.rent_payer == operator.key() @ SidesError::WrongAccount)]
    pub order: Account<'info, Order>,
}
