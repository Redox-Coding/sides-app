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
//! Optional seller collateral (5 Dec 2026, devnet only so far): post_bond locks USDC from the seller for one listing (the
//! seller or the operator can withdraw it while the listing is unsold); lock_bond moves it under the order in the same
//! transaction as create_order; settling the order settles the collateral: back to the seller, except when the ARBITER
//! decides for the buyer, who then gets to_buyer_bps of it (pro rata to the refund share).
//! 5 Dec 2026 22:00 (Redox): to_buyer_bps is fixed at 50 % (BOND_TO_BUYER_BPS), the collateral is at least 5 USDC
//! (MIN_BOND) and what the buyer can get is computed on at most the order's price (the app also caps the deposit at the
//! listing price; a bigger or topped-up vault only means more goes back to the seller).
//!
//! 6 Dec 2026 (review before mainnet): payouts to the buyer and the seller only go to their USDC ASSOCIATED token account
//! (the one every wallet shows). Before, any USDC account owned by them was accepted, and since anyone may run auto_release /
//! refund_stale_dispute, a third party could open a token account in the seller's (or buyer's) name and send the money
//! there, where Dentro and most wallets don't show it.
//!
//! Offers (8 Dec 2026, DEVNET BUILD ONLY: compiled out of the mainnet build, which stays byte-identical): the buyer locks an
//! offer in a normal order with create_offer. While it waits for the seller, refund_at holds MINUS the offer's expiry (< 0):
//! the existing exits stay closed (open_dispute and auto_release need refund_at == 0, resolve_dispute needs now < refund_at,
//! refund_stale_dispute needs refund_at > 0 in this build). accept_offer (operator, for the seller) turns it into a normal paid
//! order (refund_at = 0: same release time, complaints and collateral as any purchase). cancel_offer gives the buyer
//! EVERYTHING back (price + buyer fee, no fees): the buyer, the operator or the arbiter before expiry, ANYONE after it.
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

/// The only token this program accepts (usdc::ID). Devnet: Sides test USDC (mint authority = the test app's faucet).
pub mod usdc {
    use super::*;
    #[cfg(not(feature = "mainnet"))]
    declare_id!("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
    #[cfg(feature = "mainnet")]
    declare_id!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
}

/// The associated token account program: payouts go to usdc_ata(owner).
pub mod ata_program {
    use super::*;
    declare_id!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
}

const ALL: u16 = 10_000; // basis points
const MAX_FEE_BPS: u16 = 1_000; // 10 % per side
const MAX_RELEASE_DELAY: i64 = 30 * 86_400;
const MAX_DISPUTE_TIMEOUT: i64 = 90 * 86_400;
const MAX_HORIZON: i64 = 400 * 86_400; // event end at most ~400 days ahead
const MAX_PRICE: u64 = 1_000_000_000_000; // 1,000,000 USDC
const MIN_BOND: u64 = 5_000_000; // 5 USDC (6 decimals): smallest collateral (Redox, 5 Dec 2026)
const BOND_TO_BUYER_BPS: u16 = 5_000; // the buyer gets 50 % of the collateral when Dentro refunds them in full (Redox, 5 Dec 2026)

// Settled.reason (same numbers as the previous program, so the off-chain reader keeps their meaning).
const BY_BUYER: u8 = 0;
const BY_ARBITER: u8 = 1;
const AUTO_RELEASED: u8 = 2;
const DISPUTE_TIMED_OUT: u8 = 5;
// 8 Dec 2026 offers (devnet build only)
#[cfg(not(feature = "mainnet"))]
const OFFER_CANCELLED: u8 = 6;
#[cfg(not(feature = "mainnet"))]
const OFFER_EXPIRED: u8 = 7;
#[cfg(not(feature = "mainnet"))]
const MAX_OFFER_LIFE: i64 = 7 * 86_400; // an offer waits at most 7 days for the seller (the app uses 24 h)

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
        settle(ctx.accounts, ALL, AUTO_RELEASED)
    }

    /// Anyone, once a dispute is older than dispute_timeout: the buyer gets everything back (no fees).
    pub fn refund_stale_dispute(ctx: Context<Settle>) -> Result<()> {
        require!(ctx.accounts.order.refund_at != 0, SidesError::NotDisputed);
        // a pending offer (refund_at < 0) is not a dispute: it leaves through cancel_offer only
        #[cfg(not(feature = "mainnet"))]
        require!(ctx.accounts.order.refund_at > 0, SidesError::NotDisputed);
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.order.refund_at, SidesError::TooEarly);
        settle(ctx.accounts, 0, DISPUTE_TIMED_OUT)
    }

    /// 8 Dec 2026 (devnet build only). Offer: like create_order (the buyer pays price + buyer fee into the order's vault, the
    /// operator co-signs and pays the rent), but the order waits for the seller until expires_at (stored as refund_at = -expires_at).
    #[cfg(not(feature = "mainnet"))]
    pub fn create_offer(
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

    /// 8 Dec 2026 (devnet build only). The seller accepted (the operator signs for them, as it vouches for every order): the
    /// offer becomes a normal paid order (refund_at = 0). Only before the offer expires and before the release time.
    #[cfg(not(feature = "mainnet"))]
    pub fn accept_offer(ctx: Context<AcceptOffer>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let order = &mut ctx.accounts.order;
        require!(order.refund_at < 0, SidesError::NotDisputed);
        require!(now < -order.refund_at && now < order.release_at, SidesError::TooLate);
        order.refund_at = 0;
        Ok(())
    }

    /// 8 Dec 2026 (devnet build only). A pending offer is withdrawn / declined / gone: the buyer gets everything back (price +
    /// buyer fee, no fees). The buyer, the operator or the arbiter may do it before the expiry; anyone after it.
    #[cfg(not(feature = "mainnet"))]
    pub fn cancel_offer(ctx: Context<Settle>) -> Result<()> {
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

    /// Seller locks optional collateral for one listing (the operator co-signs and pays the rent, which it gets back).
    /// to_buyer_bps: share of the collateral the buyer gets if the arbiter refunds them in full (fixed now, shown to both).
    pub fn post_bond(ctx: Context<PostBond>, listing_id: u64, amount: u64, to_buyer_bps: u16) -> Result<()> {
        require!(!ctx.accounts.config.paused, SidesError::Paused);
        require!((MIN_BOND..=MAX_PRICE).contains(&amount) && to_buyer_bps == BOND_TO_BUYER_BPS, SidesError::InvalidArgs);
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.seller_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.seller.to_account_info(),
                },
            ),
            amount,
        )?;
        ctx.accounts.bond.set_inner(Bond {
            seller: ctx.accounts.seller.key(),
            listing_id,
            order: Pubkey::default(),
            to_buyer_bps,
            rent_payer: ctx.accounts.operator.key(),
            bump: ctx.bumps.bond,
            vault_bump: ctx.bumps.vault,
        });
        Ok(())
    }

    /// Unsold listing: the seller (or the operator, e.g. when the listing is cancelled) returns the collateral to the seller.
    pub fn withdraw_bond(ctx: Context<WithdrawBond>) -> Result<()> {
        let a = &ctx.accounts;
        let caller = a.caller.key();
        require!(caller == a.bond.seller || caller == a.config.operator, SidesError::Unauthorized);
        let b = &a.bond;
        let id = b.listing_id.to_le_bytes();
        let bump = [b.bump];
        let seeds: &[&[&[u8]]] = &[&[b"bond", b.seller.as_ref(), &id, &bump]];
        let program = a.token_program.to_account_info();
        if a.vault.amount > 0 {
            let accounts = Transfer { from: a.vault.to_account_info(), to: a.seller_token.to_account_info(), authority: b.to_account_info() };
            token::transfer(CpiContext::new_with_signer(program.clone(), accounts, seeds), a.vault.amount)?;
        }
        let accounts = CloseAccount { account: a.vault.to_account_info(), destination: a.rent_payer.to_account_info(), authority: b.to_account_info() };
        token::close_account(CpiContext::new_with_signer(program, accounts, seeds))
    }

    /// Operator, in the same transaction as create_order: the listing's collateral now belongs to that order (the seller
    /// can no longer withdraw it). Fails if the seller already withdrew it, so a purchase "with collateral" is atomic.
    pub fn lock_bond(ctx: Context<LockBond>) -> Result<()> {
        let a = &ctx.accounts;
        let b = &a.bond;
        let id = b.listing_id.to_le_bytes();
        let bump = [b.bump];
        let seeds: &[&[&[u8]]] = &[&[b"bond", b.seller.as_ref(), &id, &bump]];
        let program = a.token_program.to_account_info();
        let accounts = Transfer { from: a.vault.to_account_info(), to: a.new_vault.to_account_info(), authority: b.to_account_info() };
        token::transfer(CpiContext::new_with_signer(program.clone(), accounts, seeds), a.vault.amount)?;
        let accounts = CloseAccount { account: a.vault.to_account_info(), destination: a.rent_payer.to_account_info(), authority: b.to_account_info() };
        token::close_account(CpiContext::new_with_signer(program, accounts, seeds))?;
        let locked = Bond {
            seller: b.seller,
            listing_id: b.listing_id,
            order: a.order.key(),
            to_buyer_bps: b.to_buyer_bps,
            rent_payer: a.operator.key(),
            bump: ctx.bumps.new_bond,
            vault_bump: ctx.bumps.new_vault,
        };
        ctx.accounts.new_bond.set_inner(locked);
        Ok(())
    }
}

/// amount * bps / 10000, rounded down. bps <= 10000, so the result never exceeds amount.
fn bps(amount: u64, bps: u16) -> u64 {
    (amount as u128 * bps as u128 / ALL as u128) as u64
}

/// owner's USDC associated token account (the address wallets and Dentro show).
fn usdc_ata(owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), token::ID.as_ref(), usdc::ID.as_ref()], &ata_program::ID).0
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
    settle_bond(a, share, reason)
}

/// The order's collateral, if any (PDA "bond" + order, created by lock_bond): back to the seller, except when the arbiter
/// decided for the buyer: then the buyer gets to_buyer_bps (50 %) of it, at most of the price, pro rata to the refund (share 0 = all of that part).
/// Anyone-callable exits (auto release, dispute timed out) and the buyer withdrawing the complaint always return it.
fn settle_bond(a: &Settle, share: u16, reason: u8) -> Result<()> {
    let info = a.bond.to_account_info();
    if info.owner != &crate::ID || info.data_is_empty() {
        return Ok(()); // no collateral on this order
    }
    let bond = Bond::try_deserialize(&mut &info.data.borrow()[..])?;
    require_keys_eq!(bond.order, a.order.key(), SidesError::WrongAccount);
    require_keys_eq!(bond.rent_payer, a.order.rent_payer, SidesError::WrongAccount);
    require!(a.bond_vault.owner == &token::ID, SidesError::WrongAccount);
    let total = TokenAccount::try_deserialize(&mut &a.bond_vault.data.borrow()[..])?.amount;
    // the buyer's part is computed on at most the order's price (anything above it, e.g. tokens donated to the vault, is the seller's)
    let at_stake = total.min(a.order.price);
    let to_buyer = if reason == BY_ARBITER { bps(bps(at_stake, bond.to_buyer_bps), ALL - share) } else { 0 };
    let to_seller = total - to_buyer;

    let order_key = a.order.key();
    let bump = [bond.bump];
    let seeds: &[&[&[u8]]] = &[&[b"bond", order_key.as_ref(), &bump]];
    let program = a.token_program.to_account_info();
    for (to, amount) in [(a.seller_token.to_account_info(), to_seller), (a.buyer_token.to_account_info(), to_buyer)] {
        if amount > 0 {
            let accounts = Transfer { from: a.bond_vault.to_account_info(), to, authority: info.clone() };
            token::transfer(CpiContext::new_with_signer(program.clone(), accounts, seeds), amount)?;
        }
    }
    let accounts = CloseAccount { account: a.bond_vault.to_account_info(), destination: a.rent_payer.to_account_info(), authority: info.clone() };
    token::close_account(CpiContext::new_with_signer(program, accounts, seeds))?;
    // close the Bond account itself (rent back to the operator that paid it)
    let dest = a.rent_payer.to_account_info();
    **dest.lamports.borrow_mut() = dest.lamports().checked_add(info.lamports()).ok_or(SidesError::InvalidArgs)?;
    **info.lamports.borrow_mut() = 0;
    info.assign(&anchor_lang::system_program::ID);
    info.resize(0)?;
    emit!(BondSettled { order: order_key, to_seller, to_buyer });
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
    #[account(address = args.treasury @ SidesError::InvalidArgs, constraint = treasury.mint == usdc::ID @ SidesError::WrongMint)]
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
    #[account(address = usdc::ID @ SidesError::WrongMint)]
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

#[cfg(not(feature = "mainnet"))]
#[derive(Accounts)]
pub struct AcceptOffer<'info> {
    #[account(address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, constraint = order.rent_payer == operator.key() @ SidesError::WrongAccount)]
    pub order: Account<'info, Order>,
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
    /// The buyer's USDC ATA (not just any account they own: anyone can run the refund exits).
    #[account(mut, constraint = buyer_token.owner == order.buyer && buyer_token.key() == usdc_ata(&order.buyer) @ SidesError::WrongOwner)]
    pub buyer_token: Account<'info, TokenAccount>,
    /// The seller's USDC ATA (anyone can run auto_release).
    #[account(mut, constraint = seller_token.owner == order.seller && seller_token.key() == usdc_ata(&order.seller) @ SidesError::WrongOwner)]
    pub seller_token: Account<'info, TokenAccount>,
    /// CHECK: must be the order's treasury (has_one); the token program checks it holds the vault's mint.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    /// CHECK: only receives the rent back; must be the order's rent payer (has_one).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    /// CHECK: this order's collateral (PDA "bond" + order). Always passed; empty when the order has no collateral.
    #[account(mut, seeds = [b"bond", order.key().as_ref()], bump)]
    pub bond: UncheckedAccount<'info>,
    /// CHECK: the collateral's token vault (PDA "bond_vault" + bond); checked in settle_bond when the bond exists.
    #[account(mut, seeds = [b"bond_vault", bond.key().as_ref()], bump)]
    pub bond_vault: UncheckedAccount<'info>,
}

#[derive(Accounts)]
#[instruction(listing_id: u64)]
pub struct PostBond<'info> {
    pub seller: Signer<'info>,
    #[account(mut, address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(address = usdc::ID @ SidesError::WrongMint)]
    pub mint: Account<'info, Mint>,
    /// CHECK: the seller's USDC account; the token program debits it only with the seller's signature, into a USDC vault.
    #[account(mut)]
    pub seller_token: UncheckedAccount<'info>,
    #[account(init, payer = operator, space = 8 + Bond::INIT_SPACE,
        seeds = [b"bond", seller.key().as_ref(), &listing_id.to_le_bytes()], bump)]
    pub bond: Account<'info, Bond>,
    #[account(init, payer = operator, seeds = [b"bond_vault", bond.key().as_ref()], bump,
        token::mint = mint, token::authority = bond)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WithdrawBond<'info> {
    pub caller: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(mut, close = rent_payer, has_one = rent_payer @ SidesError::WrongAccount,
        constraint = bond.order == Pubkey::default() @ SidesError::Locked,
        seeds = [b"bond", bond.seller.as_ref(), &bond.listing_id.to_le_bytes()], bump = bond.bump)]
    pub bond: Account<'info, Bond>,
    #[account(mut, seeds = [b"bond_vault", bond.key().as_ref()], bump = bond.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, constraint = seller_token.owner == bond.seller && seller_token.key() == usdc_ata(&bond.seller) @ SidesError::WrongOwner)]
    pub seller_token: Account<'info, TokenAccount>,
    /// CHECK: only receives the rent back; must be the bond's rent payer (has_one).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct LockBond<'info> {
    #[account(mut, address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    pub config: Account<'info, Config>,
    #[account(constraint = order.seller == bond.seller @ SidesError::WrongOwner,
        constraint = order.refund_at == 0 @ SidesError::Disputed,
        constraint = order.rent_payer == operator.key() @ SidesError::WrongAccount)]
    pub order: Account<'info, Order>,
    #[account(mut, close = rent_payer, has_one = rent_payer @ SidesError::WrongAccount,
        constraint = bond.order == Pubkey::default() @ SidesError::Locked,
        seeds = [b"bond", bond.seller.as_ref(), &bond.listing_id.to_le_bytes()], bump = bond.bump)]
    pub bond: Account<'info, Bond>,
    #[account(mut, seeds = [b"bond_vault", bond.key().as_ref()], bump = bond.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(init, payer = operator, space = 8 + Bond::INIT_SPACE, seeds = [b"bond", order.key().as_ref()], bump)]
    pub new_bond: Account<'info, Bond>,
    #[account(init, payer = operator, seeds = [b"bond_vault", new_bond.key().as_ref()], bump,
        token::mint = mint, token::authority = new_bond)]
    pub new_vault: Account<'info, TokenAccount>,
    /// CHECK: only receives the listing bond's rent back; must be its rent payer (has_one).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    #[account(address = usdc::ID @ SidesError::WrongMint)]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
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

/// Optional seller collateral. Listing phase: PDA ("bond", seller, listing_id), order == default. Locked to an order: PDA
/// ("bond", order). Its USDC sits in the PDA ("bond_vault", bond); the amount is the vault balance.
#[account]
#[derive(InitSpace)]
pub struct Bond {
    pub seller: Pubkey,
    pub listing_id: u64,
    pub order: Pubkey,
    pub to_buyer_bps: u16,
    pub rent_payer: Pubkey,
    pub bump: u8,
    pub vault_bump: u8,
}

#[event]
pub struct BondSettled {
    pub order: Pubkey,
    pub to_seller: u64,
    pub to_buyer: u64,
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
    Locked,
}
