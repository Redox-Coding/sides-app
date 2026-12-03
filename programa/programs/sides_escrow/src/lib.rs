//! Sides escrow (minimal version, 3 Dec 2026). USDC escrow for ticket sales.
//!
//! 1. create_order: the buyer pays price + buyer fee into a vault owned by the order. The Sides operator co-signs
//!    (it vouches for seller, price and event end) and pays the rent, which it gets back when the order closes.
//! 2. Nobody complains -> after event end + release delay ANYONE can run auto_release: seller gets price - seller
//!    fee, the treasury gets both fees.
//! 3. The buyer complains (open_dispute, only before the release time) -> the money is frozen. The arbiter splits it
//!    (resolve_dispute), or the buyer withdraws the complaint (resolve_dispute at 100 % to the seller). If nobody
//!    decided within dispute_timeout, ANYONE can refund the buyer in full (refund_stale_dispute).
//!
//! Money only ever leaves a vault to the buyer, the seller or the treasury recorded in that order. The token is fixed
//! at compile time (USDC; the "mainnet" feature picks mainnet USDC and the mainnet program id). The admin is the
//! program upgrade authority: there is no separate admin key to lose or rotate.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

use crate::program::SidesEscrow;

#[cfg(not(feature = "mainnet"))]
declare_id!("3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
#[cfg(feature = "mainnet")]
declare_id!("D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5");

/// The only token this program accepts. Devnet: Sides test USDC (mint authority = the test app's faucet).
#[cfg(not(feature = "mainnet"))]
pub const USDC: Pubkey = anchor_lang::solana_program::pubkey!("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
#[cfg(feature = "mainnet")]
pub const USDC: Pubkey = anchor_lang::solana_program::pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

const ALL: u16 = 10_000; // basis points
const MAX_FEE_BPS: u16 = 1_000; // 10 % per side
const MAX_RELEASE_DELAY: i64 = 30 * 86_400;
const MAX_DISPUTE_TIMEOUT: i64 = 90 * 86_400;
const MAX_HORIZON: i64 = 400 * 86_400; // event end at most ~400 days ahead
const MAX_PRICE: u64 = 1_000_000_000_000; // 1,000,000 USDC

// Settled.reason (same numbers as the previous program, so the off-chain reader keeps their meaning).
const BY_BUYER: u8 = 0;
const BY_ARBITER: u8 = 1;
const AUTO_RELEASED: u8 = 2;
const DISPUTE_TIMED_OUT: u8 = 5;

#[program]
pub mod sides_escrow {
    use super::*;

    /// Creates or replaces the config. Only the program upgrade authority may call it.
    /// Open orders keep the price, fees, treasury, rent payer and release time they were created with.
    pub fn configure(ctx: Context<Configure>, args: Config) -> Result<()> {
        require!(
            args.operator != Pubkey::default()
                && args.arbiter != Pubkey::default()
                && args.buyer_fee_bps <= MAX_FEE_BPS
                && args.seller_fee_bps <= MAX_FEE_BPS
                && (0..=MAX_RELEASE_DELAY).contains(&args.release_delay)
                && (1..=MAX_DISPUTE_TIMEOUT).contains(&args.dispute_timeout),
            SidesError::InvalidArgs
        );
        ctx.accounts.config.set_inner(args);
        Ok(())
    }

    pub fn create_order(
        ctx: Context<CreateOrder>,
        order_id: u64,
        seller: Pubkey,
        price: u64,
        event_end: i64,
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
                && event_end <= now + MAX_HORIZON,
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
            refund_at: 0,
            bump: ctx.bumps.order,
            vault_bump: ctx.bumps.vault,
        });
        Ok(())
    }

    /// Buyer reports a problem before the release time: the money is frozen until the arbiter decides or,
    /// after dispute_timeout, anyone refunds the buyer.
    pub fn open_dispute(ctx: Context<OpenDispute>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let order = &mut ctx.accounts.order;
        require!(order.refund_at == 0, SidesError::Disputed);
        require!(now < order.release_at, SidesError::TooLate);
        order.refund_at = now + ctx.accounts.config.dispute_timeout;
        Ok(())
    }

    /// Arbiter splits a disputed order (0 = full refund, no fees; 10000 = seller paid like a release).
    /// The buyer may also sign it, only with 10000: withdrawing their own complaint ("it works now").
    pub fn resolve_dispute(ctx: Context<Settle>, seller_share_bps: u16) -> Result<()> {
        let a = &ctx.accounts;
        let caller = a.caller.key();
        require!(a.order.refund_at != 0, SidesError::NotDisputed);
        require!(Clock::get()?.unix_timestamp < a.order.refund_at, SidesError::TooLate);
        require!(seller_share_bps <= ALL, SidesError::InvalidArgs);
        let reason = if caller == a.config.arbiter {
            BY_ARBITER
        } else if caller == a.order.buyer && seller_share_bps == ALL {
            BY_BUYER
        } else {
            return err!(SidesError::Unauthorized);
        };
        settle(a, seller_share_bps, reason)
    }

    /// Anyone, once the release time has passed and there is no dispute: the seller is paid.
    pub fn auto_release(ctx: Context<Settle>) -> Result<()> {
        require!(ctx.accounts.order.refund_at == 0, SidesError::Disputed);
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.order.release_at, SidesError::TooEarly);
        settle(&ctx.accounts, ALL, AUTO_RELEASED)
    }

    /// Anyone, once a dispute is older than dispute_timeout: the buyer gets everything back (no fees).
    pub fn refund_stale_dispute(ctx: Context<Settle>) -> Result<()> {
        require!(ctx.accounts.order.refund_at != 0, SidesError::NotDisputed);
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.order.refund_at, SidesError::TooEarly);
        settle(&ctx.accounts, 0, DISPUTE_TIMED_OUT)
    }
}

/// amount * bps / 10000, rounded down. bps <= 10000, so the result never exceeds amount.
fn bps(amount: u64, bps: u16) -> u64 {
    (amount as u128 * bps as u128 / ALL as u128) as u64
}

/// Pays share of the price to the seller (fees pro rata to that share) and everything else in the vault, including
/// any dust donated by third parties, to the buyer. Then closes the vault and the order (rent back to the rent payer).
fn settle(a: &Settle, share: u16, reason: u8) -> Result<()> {
    let o = &a.order;
    let seller_fee = bps(o.seller_fee, share);
    let to_seller = bps(o.price, share) - seller_fee;
    let to_treasury = seller_fee + bps(o.buyer_fee, share);
    let to_buyer = a.vault.amount - to_seller - to_treasury; // overflow-checks: the vault never holds less than escrowed

    let id = o.order_id.to_le_bytes();
    let bump = [o.bump];
    let seeds: &[&[&[u8]]] = &[&[b"order", o.buyer.as_ref(), &id, &bump]];
    let program = a.token_program.to_account_info();
    for (to, amount) in [
        (a.seller_token.to_account_info(), to_seller),
        (a.treasury.to_account_info(), to_treasury),
        (a.buyer_token.to_account_info(), to_buyer),
    ] {
        if amount > 0 {
            let accounts = Transfer { from: a.vault.to_account_info(), to, authority: o.to_account_info() };
            token::transfer(CpiContext::new_with_signer(program.clone(), accounts, seeds), amount)?;
        }
    }
    let accounts = CloseAccount {
        account: a.vault.to_account_info(),
        destination: a.rent_payer.to_account_info(),
        authority: o.to_account_info(),
    };
    token::close_account(CpiContext::new_with_signer(program, accounts, seeds))?;
    emit!(Settled { order: o.key(), reason, share_bps: share, to_seller, to_buyer, to_treasury });
    Ok(())
}

// --------------------------------------------------------------------------------------------------------- accounts

#[derive(Accounts)]
#[instruction(args: Config)]
pub struct Configure<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    // A single config can exist (PDA "config"); the other instructions read it by type (owner + discriminator).
    #[account(init_if_needed, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(address = args.treasury @ SidesError::InvalidArgs, constraint = treasury.mint == USDC @ SidesError::WrongMint)]
    pub treasury: Account<'info, TokenAccount>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ SidesError::Unauthorized)]
    pub program: Program<'info, SidesEscrow>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()) @ SidesError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_id: u64)]
pub struct CreateOrder<'info> {
    pub buyer: Signer<'info>,
    #[account(mut, address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(address = USDC @ SidesError::WrongMint)]
    pub mint: Account<'info, Mint>,
    /// CHECK: the buyer's USDC account. The token program debits it only with the buyer's signature and only into a
    /// vault of the same mint (USDC), so nothing else needs checking here.
    #[account(mut)]
    pub buyer_token: UncheckedAccount<'info>,
    #[account(init, payer = operator, space = 8 + Order::INIT_SPACE,
        seeds = [b"order", buyer.key().as_ref(), &order_id.to_le_bytes()], bump)]
    pub order: Account<'info, Order>,
    #[account(init, payer = operator, seeds = [b"vault", order.key().as_ref()], bump,
        token::mint = mint, token::authority = order)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OpenDispute<'info> {
    pub buyer: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, has_one = buyer @ SidesError::Unauthorized)]
    pub order: Account<'info, Order>,
}

/// Shared by the three instructions that pay out and close an order. Who may sign is checked in each handler.
#[derive(Accounts)]
pub struct Settle<'info> {
    pub caller: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, close = rent_payer,
        has_one = treasury @ SidesError::WrongAccount, has_one = rent_payer @ SidesError::WrongAccount)]
    pub order: Account<'info, Order>,
    #[account(mut, seeds = [b"vault", order.key().as_ref()], bump = order.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, constraint = buyer_token.owner == order.buyer @ SidesError::WrongOwner)]
    pub buyer_token: Account<'info, TokenAccount>,
    #[account(mut, constraint = seller_token.owner == order.seller @ SidesError::WrongOwner)]
    pub seller_token: Account<'info, TokenAccount>,
    /// CHECK: must be the order's treasury (has_one); the token program checks it holds the vault's mint.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    /// CHECK: only receives the rent back; must be the order's rent payer (has_one).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

// ------------------------------------------------------------------------------------------------------------ state

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// Backend key: co-signs new orders and pays their rent.
    pub operator: Pubkey,
    /// Decides disputes.
    pub arbiter: Pubkey,
    /// USDC token account that receives the fees of new orders.
    pub treasury: Pubkey,
    pub buyer_fee_bps: u16,
    pub seller_fee_bps: u16,
    /// Seconds after the event end before anyone can release the money to the seller.
    pub release_delay: i64,
    /// Seconds a dispute can stay open before anyone can refund the buyer.
    pub dispute_timeout: i64,
    /// Stops new orders only; open orders keep working.
    pub paused: bool,
}

#[account]
#[derive(InitSpace)]
pub struct Order {
    pub order_id: u64,
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub treasury: Pubkey,
    pub rent_payer: Pubkey,
    pub price: u64,
    pub buyer_fee: u64,
    pub seller_fee: u64,
    pub release_at: i64,
    /// 0 = no dispute. Otherwise the time from which anyone can refund the buyer.
    pub refund_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[event]
pub struct Settled {
    pub order: Pubkey,
    pub reason: u8,
    pub share_bps: u16,
    pub to_seller: u64,
    pub to_buyer: u64,
    pub to_treasury: u64,
}

#[error_code]
pub enum SidesError {
    Unauthorized,
    Paused,
    InvalidArgs,
    WrongMint,
    WrongOwner,
    WrongAccount,
    NotDisputed,
    Disputed,
    TooEarly,
    TooLate,
}
