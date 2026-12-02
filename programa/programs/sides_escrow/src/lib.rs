//! Sides escrow: USDC escrow for ticket / side-event QR sales.
//!
//! Flow: buyer deposits price + buyer fee into a vault PDA -> ticket is delivered
//! -> buyer confirms ("it worked") or, if nobody complains, anyone can release the
//! funds after event end + release delay. A dispute freezes the funds until the
//! Sides arbiter splits them. Undelivered orders can be refunded after the
//! delivery deadline. Every terminal instruction closes the vault and the order
//! and returns their rent to whoever paid it.
//!
//! Disputes never hang: opening one records an arbitration target (SLA, e.g.
//! 72 h) and a hard deadline (dispute_timeout_secs, default 30 days). If the
//! arbiter has not resolved the dispute by then, anyone can refund the buyer
//! in full (refund_stale_dispute) and the arbiter can no longer decide.
//!
//! NOT AUDITED. Do not use on mainnet before an external audit.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, TransferChecked};

use crate::program::SidesEscrow;

declare_id!("5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2");

pub const CONFIG_SEED: &[u8] = b"config";
pub const ORDER_SEED: &[u8] = b"order";
pub const VAULT_SEED: &[u8] = b"vault";

pub const BPS_DENOMINATOR: u64 = 10_000;
/// Hard cap per side (10 %), whatever the admin configures.
pub const MAX_FEE_BPS: u16 = 1_000;
/// Hard cap for the auto-release delay after the event ends (30 days).
pub const MAX_RELEASE_DELAY_SECS: i64 = 30 * 24 * 60 * 60;
/// Hard cap for the dispute safety net (90 days). Default in production: 30 days.
pub const MAX_DISPUTE_TIMEOUT_SECS: i64 = 90 * 24 * 60 * 60;
/// Orders cannot point to events more than ~400 days in the future.
pub const MAX_ORDER_HORIZON_SECS: i64 = 400 * 24 * 60 * 60;
/// Sanity cap on a single order, in base units (1,000,000 USDC with 6 decimals).
pub const MAX_PRICE: u64 = 1_000_000_000_000;

#[program]
pub mod sides_escrow {
    use super::*;

    /// One-time setup. Only the program upgrade authority can call it, so nobody
    /// can front-run the deployment and take the admin role.
    pub fn initialize_config(ctx: Context<InitializeConfig>, args: ConfigArgs) -> Result<()> {
        args.validate()?;
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.mint = ctx.accounts.mint.key();
        config.treasury = ctx.accounts.treasury.key();
        config.paused = false;
        config.bump = ctx.bumps.config;
        config.apply(&args);
        emit_config(config);
        Ok(())
    }

    /// Admin changes roles, fees, delay, mint/treasury or pauses new orders.
    /// Existing orders keep the fees, mint, treasury and deadlines they were created with.
    pub fn update_config(
        ctx: Context<UpdateConfig>,
        args: ConfigArgs,
        new_admin: Pubkey,
        paused: bool,
    ) -> Result<()> {
        args.validate()?;
        require!(new_admin != Pubkey::default(), SidesError::InvalidConfig);
        let config = &mut ctx.accounts.config;
        config.admin = new_admin;
        config.mint = ctx.accounts.mint.key();
        config.treasury = ctx.accounts.treasury.key();
        config.paused = paused;
        config.apply(&args);
        emit_config(config);
        Ok(())
    }

    /// Buyer pays price + buyer fee into the order vault. The Sides operator
    /// co-signs to attest that price, seller and deadlines match the listing.
    pub fn create_order(
        ctx: Context<CreateOrder>,
        order_id: u64,
        seller: Pubkey,
        price: u64,
        delivery_deadline: i64,
        event_end: i64,
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.paused, SidesError::Paused);
        require!(price > 0 && price <= MAX_PRICE, SidesError::InvalidPrice);
        let buyer = ctx.accounts.buyer.key();
        require!(
            seller != Pubkey::default() && seller != buyer,
            SidesError::InvalidSeller
        );

        let now = Clock::get()?.unix_timestamp;
        let horizon = now
            .checked_add(MAX_ORDER_HORIZON_SECS)
            .ok_or(SidesError::MathOverflow)?;
        require!(delivery_deadline > now, SidesError::InvalidDeadline);
        require!(event_end >= delivery_deadline, SidesError::InvalidDeadline);
        require!(event_end <= horizon, SidesError::InvalidDeadline);
        let release_at = event_end
            .checked_add(config.release_delay_secs)
            .ok_or(SidesError::MathOverflow)?;

        let buyer_fee = mul_bps(price, config.buyer_fee_bps)?;
        let seller_fee = mul_bps(price, config.seller_fee_bps)?;
        let total = price
            .checked_add(buyer_fee)
            .ok_or(SidesError::MathOverflow)?;
        require!(
            ctx.accounts.buyer_token.amount >= total,
            SidesError::InsufficientFunds
        );

        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.buyer_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            total,
            ctx.accounts.mint.decimals,
        )?;

        let treasury = config.treasury;
        let order = &mut ctx.accounts.order;
        order.order_id = order_id;
        order.buyer = buyer;
        order.seller = seller;
        order.mint = ctx.accounts.mint.key();
        order.treasury = treasury;
        order.rent_payer = ctx.accounts.payer.key();
        order.price = price;
        order.buyer_fee = buyer_fee;
        order.seller_fee = seller_fee;
        order.created_at = now;
        order.delivery_deadline = delivery_deadline;
        order.event_end = event_end;
        order.release_at = release_at;
        order.delivered_at = 0;
        order.disputed_at = 0;
        order.dispute_sla_at = 0;
        order.dispute_refund_at = 0;
        order.status = OrderStatus::Funded;
        order.bump = ctx.bumps.order;
        order.vault_bump = ctx.bumps.vault;

        emit!(OrderCreated {
            order: order.key(),
            order_id,
            buyer,
            seller,
            price,
            buyer_fee,
            seller_fee,
            delivery_deadline,
            event_end,
            release_at,
        });
        Ok(())
    }

    /// Seller (or the Sides operator, for tickets held in custody) marks the
    /// ticket as delivered. Only possible before the delivery deadline.
    pub fn mark_delivered(ctx: Context<MarkDelivered>) -> Result<()> {
        let authority = ctx.accounts.authority.key();
        let operator = ctx.accounts.config.operator;
        let order = &mut ctx.accounts.order;
        require!(
            authority == order.seller || authority == operator,
            SidesError::Unauthorized
        );
        require!(
            order.status == OrderStatus::Funded,
            SidesError::InvalidStatus
        );
        let now = Clock::get()?.unix_timestamp;
        require!(
            now <= order.delivery_deadline,
            SidesError::DeliveryDeadlinePassed
        );
        order.status = OrderStatus::Delivered;
        order.delivered_at = now;
        emit!(OrderDelivered {
            order: order.key(),
            order_id: order.order_id,
            by: authority,
        });
        Ok(())
    }

    /// Buyer answers "it worked": seller gets price - seller fee, Sides gets both fees.
    /// Also valid from a dispute ("it works now").
    pub fn confirm_received(ctx: Context<Settle>) -> Result<()> {
        let a = &ctx.accounts;
        require_keys_eq!(a.caller.key(), a.order.buyer, SidesError::Unauthorized);
        let (to_seller, to_treasury) = full_payout(&a.order)?;
        settle(a, to_seller, to_treasury, SettleReason::BuyerConfirmed)
    }

    /// Buyer answers "it did not work": funds are frozen until the arbiter decides.
    /// Records the arbitration target (sla_at) and the safety-net deadline
    /// (refund_at) using the config in force when the dispute is opened.
    pub fn open_dispute(ctx: Context<OpenDispute>) -> Result<()> {
        let config = &ctx.accounts.config;
        let order = &mut ctx.accounts.order;
        require!(
            order.status == OrderStatus::Funded || order.status == OrderStatus::Delivered,
            SidesError::InvalidStatus
        );
        let now = Clock::get()?.unix_timestamp;
        require!(now < order.release_at, SidesError::DisputeWindowClosed);
        let sla_at = now
            .checked_add(config.dispute_sla_secs)
            .ok_or(SidesError::MathOverflow)?;
        let refund_at = now
            .checked_add(config.dispute_timeout_secs)
            .ok_or(SidesError::MathOverflow)?;
        order.status = OrderStatus::Disputed;
        order.disputed_at = now;
        order.dispute_sla_at = sla_at;
        order.dispute_refund_at = refund_at;
        msg!(
            "SIDES_DISPUTE_OPENED order={} id={} opened_at={} sla_at={} refund_at={}",
            order.key(),
            order.order_id,
            now,
            sla_at,
            refund_at
        );
        emit!(DisputeOpened {
            order: order.key(),
            order_id: order.order_id,
            buyer: order.buyer,
            seller: order.seller,
            opened_at: now,
            sla_at,
            refund_at,
        });
        Ok(())
    }

    /// Sides arbiter splits a disputed order. seller_share_bps = 0 refunds the
    /// buyer in full (no fees), 10_000 pays the seller exactly like a confirmation.
    /// Fees are charged pro rata to the share that goes to the seller.
    pub fn resolve_dispute(ctx: Context<Settle>, seller_share_bps: u16) -> Result<()> {
        let a = &ctx.accounts;
        require_keys_eq!(a.caller.key(), a.config.arbiter, SidesError::Unauthorized);
        require!(
            a.order.status == OrderStatus::Disputed,
            SidesError::NotDisputed
        );
        // Past the safety-net deadline only the full refund to the buyer is possible.
        let now = Clock::get()?.unix_timestamp;
        require!(now < a.order.dispute_refund_at, SidesError::DisputeTimedOut);
        require!(
            (seller_share_bps as u64) <= BPS_DENOMINATOR,
            SidesError::InvalidShare
        );
        let order = &a.order;
        let seller_gross = mul_bps(order.price, seller_share_bps)?;
        let seller_fee_part = mul_bps(order.seller_fee, seller_share_bps)?;
        let buyer_fee_part = mul_bps(order.buyer_fee, seller_share_bps)?;
        let to_seller = seller_gross
            .checked_sub(seller_fee_part)
            .ok_or(SidesError::MathOverflow)?;
        let to_treasury = seller_fee_part
            .checked_add(buyer_fee_part)
            .ok_or(SidesError::MathOverflow)?;
        settle(
            a,
            to_seller,
            to_treasury,
            SettleReason::ArbiterResolved { seller_share_bps },
        )
    }

    /// Permissionless: once release_at has passed and there is no dispute, a
    /// delivered order pays the seller.
    pub fn auto_release(ctx: Context<Settle>) -> Result<()> {
        let a = &ctx.accounts;
        match a.order.status {
            OrderStatus::Delivered => {}
            OrderStatus::Disputed => return err!(SidesError::OrderDisputed),
            OrderStatus::Funded => return err!(SidesError::NotDelivered),
        }
        let now = Clock::get()?.unix_timestamp;
        require!(now >= a.order.release_at, SidesError::ReleaseNotReached);
        let (to_seller, to_treasury) = full_payout(&a.order)?;
        settle(a, to_seller, to_treasury, SettleReason::AutoReleased)
    }

    /// Permissionless: if the seller never delivered before the deadline, the
    /// buyer gets everything back (no fees).
    pub fn refund_undelivered(ctx: Context<Settle>) -> Result<()> {
        let a = &ctx.accounts;
        require!(
            a.order.status == OrderStatus::Funded,
            SidesError::InvalidStatus
        );
        let now = Clock::get()?.unix_timestamp;
        require!(
            now > a.order.delivery_deadline,
            SidesError::DeliveryWindowOpen
        );
        settle(a, 0, 0, SettleReason::RefundedUndelivered)
    }

    /// Permissionless safety net: a dispute the arbiter did not resolve within
    /// dispute_timeout_secs (default 30 days) refunds the buyer in full (no fees).
    pub fn refund_stale_dispute(ctx: Context<Settle>) -> Result<()> {
        let a = &ctx.accounts;
        require!(
            a.order.status == OrderStatus::Disputed,
            SidesError::NotDisputed
        );
        let now = Clock::get()?.unix_timestamp;
        require!(
            now >= a.order.dispute_refund_at,
            SidesError::DisputeTimeoutNotReached
        );
        settle(a, 0, 0, SettleReason::DisputeTimedOut)
    }

    /// Seller gives up the sale at any time: full refund to the buyer (no fees).
    pub fn cancel_by_seller(ctx: Context<Settle>) -> Result<()> {
        let a = &ctx.accounts;
        require_keys_eq!(a.caller.key(), a.order.seller, SidesError::Unauthorized);
        settle(a, 0, 0, SettleReason::CancelledBySeller)
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn emit_config(config: &Config) {
    emit!(ConfigUpdated {
        admin: config.admin,
        mint: config.mint,
        treasury: config.treasury,
        operator: config.operator,
        arbiter: config.arbiter,
        buyer_fee_bps: config.buyer_fee_bps,
        seller_fee_bps: config.seller_fee_bps,
        release_delay_secs: config.release_delay_secs,
        dispute_sla_secs: config.dispute_sla_secs,
        dispute_timeout_secs: config.dispute_timeout_secs,
        paused: config.paused,
    });
}

fn mul_bps(amount: u64, bps: u16) -> Result<u64> {
    let v = (amount as u128)
        .checked_mul(bps as u128)
        .ok_or(SidesError::MathOverflow)?
        / (BPS_DENOMINATOR as u128);
    u64::try_from(v).map_err(|_| error!(SidesError::MathOverflow))
}

/// (to_seller, to_treasury) when the seller is paid in full.
fn full_payout(order: &Order) -> Result<(u64, u64)> {
    let to_seller = order
        .price
        .checked_sub(order.seller_fee)
        .ok_or(SidesError::MathOverflow)?;
    let to_treasury = order
        .buyer_fee
        .checked_add(order.seller_fee)
        .ok_or(SidesError::MathOverflow)?;
    Ok((to_seller, to_treasury))
}

/// Pays seller and treasury the given amounts, sends whatever remains in the
/// vault (including any dust donated by third parties) to the buyer, closes the
/// vault and lets Anchor close the order (rent back to the original payer).
fn settle(a: &Settle, to_seller: u64, to_treasury: u64, reason: SettleReason) -> Result<()> {
    let order = &a.order;
    let vault_amount = a.vault.amount;
    let paid = to_seller
        .checked_add(to_treasury)
        .ok_or(SidesError::MathOverflow)?;
    let escrowed = order
        .price
        .checked_add(order.buyer_fee)
        .ok_or(SidesError::MathOverflow)?;
    require!(paid <= escrowed, SidesError::MathOverflow);
    require!(vault_amount >= escrowed, SidesError::VaultUnderfunded);
    let to_buyer = vault_amount - paid;

    let order_id_bytes = order.order_id.to_le_bytes();
    let bump = [order.bump];
    let seeds: &[&[u8]] = &[ORDER_SEED, order.buyer.as_ref(), &order_id_bytes, &bump];
    let signer: &[&[&[u8]]] = &[seeds];

    pay(a, a.seller_token.to_account_info(), to_seller, signer)?;
    pay(a, a.treasury_token.to_account_info(), to_treasury, signer)?;
    pay(a, a.buyer_token.to_account_info(), to_buyer, signer)?;

    token::close_account(CpiContext::new_with_signer(
        a.token_program.to_account_info(),
        CloseAccount {
            account: a.vault.to_account_info(),
            destination: a.rent_payer.to_account_info(),
            authority: a.order.to_account_info(),
        },
        signer,
    ))?;

    if order.status == OrderStatus::Disputed {
        let now = Clock::get()?.unix_timestamp;
        msg!(
            "SIDES_DISPUTE_RESOLVED order={} id={} reason={:?} to_seller={} to_buyer={} to_treasury={}",
            order.key(),
            order.order_id,
            reason,
            to_seller,
            to_buyer,
            to_treasury
        );
        emit!(DisputeResolved {
            order: order.key(),
            order_id: order.order_id,
            reason,
            by: a.caller.key(),
            opened_at: order.disputed_at,
            resolved_at: now,
            to_seller,
            to_buyer,
            to_treasury,
        });
    }

    emit!(OrderSettled {
        order: order.key(),
        order_id: order.order_id,
        reason,
        to_seller,
        to_buyer,
        to_treasury,
    });
    Ok(())
}

fn pay<'info>(
    a: &Settle<'info>,
    to: AccountInfo<'info>,
    amount: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer_checked(
        CpiContext::new_with_signer(
            a.token_program.to_account_info(),
            TransferChecked {
                from: a.vault.to_account_info(),
                mint: a.mint.to_account_info(),
                to,
                authority: a.order.to_account_info(),
            },
            signer,
        ),
        amount,
        a.mint.decimals,
    )
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(constraint = treasury.mint == mint.key() @ SidesError::WrongMint)]
    pub treasury: Account<'info, TokenAccount>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ SidesError::Unauthorized)]
    pub program: Program<'info, SidesEscrow>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ SidesError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ SidesError::Unauthorized)]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(constraint = treasury.mint == mint.key() @ SidesError::WrongMint)]
    pub treasury: Account<'info, TokenAccount>,
}

#[derive(Accounts)]
#[instruction(order_id: u64)]
pub struct CreateOrder<'info> {
    pub buyer: Signer<'info>,
    #[account(address = config.operator @ SidesError::Unauthorized)]
    pub operator: Signer<'info>,
    /// Pays the rent of order + vault; gets it back when the order closes.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(address = config.mint @ SidesError::WrongMint)]
    pub mint: Account<'info, Mint>,
    #[account(
        mut,
        constraint = buyer_token.mint == mint.key() @ SidesError::WrongMint,
        constraint = buyer_token.owner == buyer.key() @ SidesError::WrongOwner
    )]
    pub buyer_token: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = payer,
        space = 8 + Order::INIT_SPACE,
        seeds = [ORDER_SEED, buyer.key().as_ref(), order_id.to_le_bytes().as_ref()],
        bump
    )]
    pub order: Account<'info, Order>,
    #[account(
        init,
        payer = payer,
        seeds = [VAULT_SEED, order.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = order
    )]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MarkDelivered<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        seeds = [ORDER_SEED, order.buyer.as_ref(), order.order_id.to_le_bytes().as_ref()],
        bump = order.bump
    )]
    pub order: Account<'info, Order>,
}

#[derive(Accounts)]
pub struct OpenDispute<'info> {
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        seeds = [ORDER_SEED, order.buyer.as_ref(), order.order_id.to_le_bytes().as_ref()],
        bump = order.bump,
        has_one = buyer @ SidesError::Unauthorized
    )]
    pub order: Account<'info, Order>,
}

/// Shared by every instruction that pays out and closes an order.
/// Who may sign (the caller) is checked in each handler.
#[derive(Accounts)]
pub struct Settle<'info> {
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        seeds = [ORDER_SEED, order.buyer.as_ref(), order.order_id.to_le_bytes().as_ref()],
        bump = order.bump,
        close = rent_payer
    )]
    pub order: Account<'info, Order>,
    #[account(mut, seeds = [VAULT_SEED, order.key().as_ref()], bump = order.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = order.mint @ SidesError::WrongMint)]
    pub mint: Account<'info, Mint>,
    #[account(
        mut,
        constraint = buyer_token.mint == order.mint @ SidesError::WrongMint,
        constraint = buyer_token.owner == order.buyer @ SidesError::WrongOwner
    )]
    pub buyer_token: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = seller_token.mint == order.mint @ SidesError::WrongMint,
        constraint = seller_token.owner == order.seller @ SidesError::WrongOwner
    )]
    pub seller_token: Account<'info, TokenAccount>,
    #[account(mut, address = order.treasury @ SidesError::WrongTreasury)]
    pub treasury_token: Account<'info, TokenAccount>,
    /// CHECK: only receives lamports; must be the account that paid the rent.
    #[account(mut, address = order.rent_payer @ SidesError::WrongRentPayer)]
    pub rent_payer: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// Backend key that co-signs new orders and can mark custody tickets delivered.
    pub operator: Pubkey,
    /// Key that resolves disputes (ideally a multisig).
    pub arbiter: Pubkey,
    pub mint: Pubkey,
    /// Token account (of the configured mint) that receives the fees.
    pub treasury: Pubkey,
    pub buyer_fee_bps: u16,
    pub seller_fee_bps: u16,
    pub release_delay_secs: i64,
    pub paused: bool,
    pub bump: u8,
    /// Arbitration target after a dispute opens (Sides promises 72 h). Informative.
    pub dispute_sla_secs: i64,
    /// Safety net: after this, anyone can refund the buyer (default 30 days).
    pub dispute_timeout_secs: i64,
}

impl Config {
    fn apply(&mut self, args: &ConfigArgs) {
        self.operator = args.operator;
        self.arbiter = args.arbiter;
        self.buyer_fee_bps = args.buyer_fee_bps;
        self.seller_fee_bps = args.seller_fee_bps;
        self.release_delay_secs = args.release_delay_secs;
        self.dispute_sla_secs = args.dispute_sla_secs;
        self.dispute_timeout_secs = args.dispute_timeout_secs;
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfigArgs {
    pub operator: Pubkey,
    pub arbiter: Pubkey,
    pub buyer_fee_bps: u16,
    pub seller_fee_bps: u16,
    pub release_delay_secs: i64,
    pub dispute_sla_secs: i64,
    pub dispute_timeout_secs: i64,
}

impl ConfigArgs {
    fn validate(&self) -> Result<()> {
        require!(
            self.operator != Pubkey::default() && self.arbiter != Pubkey::default(),
            SidesError::InvalidConfig
        );
        require!(
            self.buyer_fee_bps <= MAX_FEE_BPS && self.seller_fee_bps <= MAX_FEE_BPS,
            SidesError::InvalidFee
        );
        require!(
            self.release_delay_secs >= 0 && self.release_delay_secs <= MAX_RELEASE_DELAY_SECS,
            SidesError::InvalidConfig
        );
        require!(
            self.dispute_timeout_secs >= 1
                && self.dispute_timeout_secs <= MAX_DISPUTE_TIMEOUT_SECS
                && self.dispute_sla_secs >= 1
                && self.dispute_sla_secs <= self.dispute_timeout_secs,
            SidesError::InvalidDisputeTimeout
        );
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Order {
    pub order_id: u64,
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub mint: Pubkey,
    pub treasury: Pubkey,
    pub rent_payer: Pubkey,
    pub price: u64,
    pub buyer_fee: u64,
    pub seller_fee: u64,
    pub created_at: i64,
    pub delivery_deadline: i64,
    pub event_end: i64,
    pub release_at: i64,
    pub delivered_at: i64,
    pub status: OrderStatus,
    pub bump: u8,
    pub vault_bump: u8,
    /// 0 until a dispute is opened.
    pub disputed_at: i64,
    /// Arbitration target (disputed_at + dispute_sla_secs).
    pub dispute_sla_at: i64,
    /// Safety net: from here anyone can refund the buyer; the arbiter can no longer decide.
    pub dispute_refund_at: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum OrderStatus {
    Funded,
    Delivered,
    Disputed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum SettleReason {
    BuyerConfirmed,
    ArbiterResolved { seller_share_bps: u16 },
    AutoReleased,
    RefundedUndelivered,
    CancelledBySeller,
    DisputeTimedOut,
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

#[event]
pub struct ConfigUpdated {
    pub admin: Pubkey,
    pub mint: Pubkey,
    pub treasury: Pubkey,
    pub operator: Pubkey,
    pub arbiter: Pubkey,
    pub buyer_fee_bps: u16,
    pub seller_fee_bps: u16,
    pub release_delay_secs: i64,
    pub dispute_sla_secs: i64,
    pub dispute_timeout_secs: i64,
    pub paused: bool,
}

#[event]
pub struct OrderCreated {
    pub order: Pubkey,
    pub order_id: u64,
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub price: u64,
    pub buyer_fee: u64,
    pub seller_fee: u64,
    pub delivery_deadline: i64,
    pub event_end: i64,
    pub release_at: i64,
}

#[event]
pub struct OrderDelivered {
    pub order: Pubkey,
    pub order_id: u64,
    pub by: Pubkey,
}

#[event]
pub struct DisputeOpened {
    pub order: Pubkey,
    pub order_id: u64,
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub opened_at: i64,
    /// Arbitration target (72 h by default).
    pub sla_at: i64,
    /// From here anyone can refund the buyer in full.
    pub refund_at: i64,
}

#[event]
pub struct DisputeResolved {
    pub order: Pubkey,
    pub order_id: u64,
    pub reason: SettleReason,
    pub by: Pubkey,
    pub opened_at: i64,
    pub resolved_at: i64,
    pub to_seller: u64,
    pub to_buyer: u64,
    pub to_treasury: u64,
}

#[event]
pub struct OrderSettled {
    pub order: Pubkey,
    pub order_id: u64,
    pub reason: SettleReason,
    pub to_seller: u64,
    pub to_buyer: u64,
    pub to_treasury: u64,
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

#[error_code]
pub enum SidesError {
    #[msg("Signer is not allowed to do this")]
    Unauthorized,
    #[msg("New orders are paused")]
    Paused,
    #[msg("Invalid price")]
    InvalidPrice,
    #[msg("Invalid seller")]
    InvalidSeller,
    #[msg("Invalid deadline")]
    InvalidDeadline,
    #[msg("Invalid fee")]
    InvalidFee,
    #[msg("Invalid config")]
    InvalidConfig,
    #[msg("Not enough USDC")]
    InsufficientFunds,
    #[msg("Wrong token mint")]
    WrongMint,
    #[msg("Wrong token account owner")]
    WrongOwner,
    #[msg("Wrong treasury account")]
    WrongTreasury,
    #[msg("Wrong rent payer")]
    WrongRentPayer,
    #[msg("Order is not in the right status")]
    InvalidStatus,
    #[msg("Order is not disputed")]
    NotDisputed,
    #[msg("Order is disputed: funds are frozen until the arbiter decides")]
    OrderDisputed,
    #[msg("Order was never delivered")]
    NotDelivered,
    #[msg("Release time not reached yet")]
    ReleaseNotReached,
    #[msg("Delivery deadline has passed")]
    DeliveryDeadlinePassed,
    #[msg("Delivery window is still open")]
    DeliveryWindowOpen,
    #[msg("Dispute window is closed")]
    DisputeWindowClosed,
    #[msg("Seller share must be between 0 and 10000 bps")]
    InvalidShare,
    #[msg("Vault holds less than the escrowed amount")]
    VaultUnderfunded,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Dispute timeout must be 1 s..90 days and the SLA between 1 s and the timeout")]
    InvalidDisputeTimeout,
    #[msg("Dispute safety-net deadline not reached yet")]
    DisputeTimeoutNotReached,
    #[msg("Dispute passed its deadline: only the full refund to the buyer is possible")]
    DisputeTimedOut,
}
