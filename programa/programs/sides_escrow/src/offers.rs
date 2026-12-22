//! 8 Dec 2026 (Redox, feedback 280de1d2): offers with the money locked, like OpenSea. 22 Dec 2026: also in the mainnet build;
//! the app decides whether to show them.
//!
//! create_offer: like create_order (the buyer pays price + buyer fee into the order's vault, the operator co-signs and pays the
//! rent), but the order then WAITS for the seller: refund_at holds MINUS the offer's expiry (< 0). While it is negative every
//! existing exit stays closed: open_dispute, auto_release and lock_bond need refund_at == 0; resolve_dispute and
//! refund_stale_dispute need refund_at > 0.
//! accept_offer (operator, for the seller, like it vouches for every order: the seller's answer is recorded by the app, not
//! signed on-chain; the buyer signed that seller, price and dates, so the operator can't change any of them): refund_at = 0 -> a normal paid order (same release
//! time computed at creation, complaints, collateral via lock_bond in the same transaction). 9-dic: it also moves the network
//! charge locked in the vault (anything above price + buyer fee, max 1 USDC) to the treasury: charged only when accepted.
//! cancel_offer: the buyer gets EVERYTHING back (price + buyer fee, no fees). The buyer, the operator or the arbiter before the
//! expiry; ANYONE after it (so an offer nobody answers always comes back, even if Dentro's server is down).
use super::*;

pub const OFFER_CANCELLED: u8 = 6; // Settled.reason
pub const OFFER_EXPIRED: u8 = 7; // Settled.reason
pub const MAX_OFFER_LIFE: i64 = 7 * 86_400; // an offer waits at most 7 days for the seller (the app uses 24 h)
pub const MAX_OFFER_NET_FEE: u64 = 1_000_000; // 9-dic: network charge taken on acceptance, at most 1 USDC (the app uses 0.05)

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
            && expires_at <= now + MAX_OFFER_LIFE
            && expires_at <= event_end, // never accepted once the event is over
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
/// 9 Dec 2026 (Redox): the $0.05 network charge of an offer is charged ONLY if it is accepted. The app locks it in the order's
/// vault next to price + buyer fee (a plain token transfer into the vault in the create_offer transaction). Here, on acceptance,
/// anything in the vault above price + buyer fee (at most MAX_OFFER_NET_FEE) goes to the treasury; the vault then holds
/// price + buyer fee, like a normal purchase (plus whatever somebody sent on top of that: settle() pays it out). Declined / withdrawn / expired: cancel_offer settles at 0 % and settle() gives the
/// buyer the WHOLE vault (charge included). Offers made before this change have nothing extra: nothing moves.
pub fn handle_accept_offer(ctx: Context<AcceptOffer>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &ctx.accounts;
    let o = &a.order;
    require!(!a.config.paused, SidesError::Paused);
    require!(o.refund_at < 0, SidesError::NotDisputed);
    require!(now < -o.refund_at && now < o.release_at, SidesError::TooLate);
    let extra = a.vault.amount.saturating_sub(o.price + o.buyer_fee).min(MAX_OFFER_NET_FEE);
    if extra > 0 && open_usdc(&a.treasury).is_some() {
        let id = o.order_id.to_le_bytes();
        let bump = [o.bump];
        let seeds: &[&[&[u8]]] = &[&[b"order", o.buyer.as_ref(), &id, &bump]];
        let accounts = Transfer { from: a.vault.to_account_info(), to: a.treasury.to_account_info(), authority: o.to_account_info() };
        token::transfer(CpiContext::new_with_signer(a.token_program.to_account_info(), accounts, seeds), extra)?;
    }
    ctx.accounts.order.refund_at = 0;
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
    #[account(mut, constraint = order.rent_payer == operator.key() @ SidesError::WrongAccount, has_one = treasury @ SidesError::WrongAccount)]
    pub order: Account<'info, Order>,
    /// 9-dic: the order's vault (the network charge of an accepted offer leaves it for the treasury)
    #[account(mut, seeds = [b"vault", order.key().as_ref()], bump = order.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    /// CHECK: must be the order's treasury (has_one). It may be closed or frozen: then the charge isn't taken.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}
