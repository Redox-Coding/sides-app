//! MEASUREMENT ONLY (3 Dec 2026): the minimal Sides escrow written without Anchor (pinocchio), to compare binary
//! size. Same 6 instructions and checks as programs/sides_escrow. NOT deployed, NOT tested, NOT audited.
#![no_std]
use pinocchio::{
    account_info::AccountInfo, entrypoint, instruction::{Seed, Signer}, program_error::ProgramError,
    pubkey::{create_program_address, find_program_address, Pubkey}, sysvars::{clock::Clock, rent::Rent, Sysvar},
    ProgramResult,
};
use pinocchio_system::instructions::CreateAccount;
use pinocchio_token::{instructions::{CloseAccount, InitializeAccount3, Transfer}, state::TokenAccount};

pinocchio_pubkey::declare_id!("3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
const USDC: Pubkey = pinocchio_pubkey::pubkey!("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
const LOADER: Pubkey = pinocchio_pubkey::pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");
const TOKEN: Pubkey = pinocchio_token::ID;
const SYSTEM: Pubkey = pinocchio_system::ID;

entrypoint!(process);
pinocchio::nostd_panic_handler!();

const ALL: u64 = 10_000;
const CFG_LEN: usize = 1 + 117;
const ORD_LEN: usize = 1 + 178;
const E_UNAUTH: u32 = 0; const E_PAUSED: u32 = 1; const E_ARGS: u32 = 2; const E_MINT: u32 = 3; const E_OWNER: u32 = 4;
const E_ACC: u32 = 5; const E_NOTDISP: u32 = 6; const E_DISP: u32 = 7; const E_EARLY: u32 = 8; const E_LATE: u32 = 9;
fn e(c: u32) -> ProgramError { ProgramError::Custom(c) }
fn req(c: bool, code: u32) -> ProgramResult { if c { Ok(()) } else { Err(e(code)) } }
fn u64at(d: &[u8], o: usize) -> u64 { u64::from_le_bytes(d[o..o + 8].try_into().unwrap()) }
fn i64at(d: &[u8], o: usize) -> i64 { i64::from_le_bytes(d[o..o + 8].try_into().unwrap()) }
fn u16at(d: &[u8], o: usize) -> u16 { u16::from_le_bytes(d[o..o + 2].try_into().unwrap()) }
fn key32(d: &[u8], o: usize) -> Pubkey { d[o..o + 32].try_into().unwrap() }
fn bps(a: u64, b: u64) -> u64 { (a as u128 * b as u128 / ALL as u128) as u64 }
fn now() -> Result<i64, ProgramError> { Ok(Clock::get()?.unix_timestamp) }

fn process(_pid: &Pubkey, acc: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (tag, args) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    match tag {
        0 => configure(acc, args),
        1 => create_order(acc, args),
        2 => open_dispute(acc),
        3 => { req(args.len() == 2, E_ARGS)?; resolve(acc, u16at(args, 0) as u64) }
        4 => auto_release(acc),
        5 => refund_stale(acc),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

/// config account: tag 1 + operator, arbiter, treasury, bfee u16, sfee u16, delay i64, timeout i64, paused u8
fn read_cfg(a: &AccountInfo) -> Result<[u8; CFG_LEN], ProgramError> {
    req(a.is_owned_by(&ID) && a.data_len() == CFG_LEN, E_ACC)?;
    let d = a.try_borrow_data()?; req(d[0] == 1, E_ACC)?;
    Ok(d[..CFG_LEN].try_into().unwrap())
}
fn configure(acc: &[AccountInfo], args: &[u8]) -> ProgramResult {
    let [auth, cfg, treasury, program_data, _system] = acc else { return Err(ProgramError::NotEnoughAccountKeys) };
    req(auth.is_signer(), E_UNAUTH)?;
    req(args.len() == 117, E_ARGS)?;
    // upgrade authority: ProgramData PDA of this program, state 3, Some(authority) == signer
    let (pd, _) = find_program_address(&[ID.as_ref()], &LOADER);
    req(program_data.key() == &pd && program_data.is_owned_by(&LOADER), E_UNAUTH)?;
    { let d = program_data.try_borrow_data()?; req(d.len() >= 45 && d[0] == 3 && d[12] == 1 && &d[13..45] == auth.key().as_ref(), E_UNAUTH)?; }
    let (op, arb, tre) = (key32(args, 0), key32(args, 32), key32(args, 64));
    let (bf, sf, delay, timeout) = (u16at(args, 96), u16at(args, 98), i64at(args, 100), i64at(args, 108));
    req(op != [0; 32] && arb != [0; 32] && bf <= 1000 && sf <= 1000 && (0..=30 * 86_400).contains(&delay)
        && (1..=90 * 86_400).contains(&timeout) && args[116] <= 1, E_ARGS)?;
    req(treasury.key() == &tre, E_ARGS)?;
    { let t = TokenAccount::from_account_info(treasury)?; req(t.mint() == &USDC, E_MINT)?; }
    let (cfg_key, bump) = find_program_address(&[b"config"], &ID);
    req(cfg.key() == &cfg_key, E_ACC)?;
    if cfg.data_len() == 0 {
        create_pda(auth, cfg, CFG_LEN, &ID, &[Seed::from(b"config"), Seed::from(&[bump])])?;
    } else { read_cfg(cfg)?; }
    let mut d = cfg.try_borrow_mut_data()?; d[0] = 1; d[1..CFG_LEN].copy_from_slice(args);
    Ok(())
}
/// Creates a PDA even if someone pre-funded its address (transfer the rest + allocate + assign would be needed then;
/// here: refuse pre-funded addresses only if CreateAccount fails, as Anchor init would not).
fn create_pda(payer: &AccountInfo, to: &AccountInfo, space: usize, owner: &Pubkey, seeds: &[Seed]) -> ProgramResult {
    let lamports = Rent::get()?.minimum_balance(space);
    CreateAccount { from: payer, to, lamports, space: space as u64, owner }.invoke_signed(&[Signer::from(seeds)])
}
fn create_order(acc: &[AccountInfo], args: &[u8]) -> ProgramResult {
    let [buyer, operator, cfg, mint, buyer_token, order, vault, token_prog, _system] = acc else { return Err(ProgramError::NotEnoughAccountKeys) };
    req(args.len() == 56, E_ARGS)?;
    let c = read_cfg(cfg)?;
    req(buyer.is_signer() && operator.is_signer() && operator.key() == &key32(&c, 1), E_UNAUTH)?;
    req(mint.key() == &USDC, E_MINT)?;
    req(token_prog.key() == &TOKEN, ProgramError::IncorrectProgramId as u32)?;
    req(c[117] == 0, E_PAUSED)?;
    let (id, seller, price, end) = (u64at(args, 0), key32(args, 8), u64at(args, 40), i64at(args, 48));
    let t = now()?;
    req(price > 0 && price <= 1_000_000_000_000 && &seller != buyer.key() && seller != [0; 32] && end > t && end <= t + 400 * 86_400, E_ARGS)?;
    let idb = id.to_le_bytes();
    let (ok, ob) = find_program_address(&[b"order", buyer.key().as_ref(), &idb], &ID);
    req(order.key() == &ok, E_ACC)?;
    let (vk, vb) = find_program_address(&[b"vault", ok.as_ref()], &ID);
    req(vault.key() == &vk, E_ACC)?;
    create_pda(operator, order, ORD_LEN, &ID, &[Seed::from(b"order"), Seed::from(buyer.key().as_ref()), Seed::from(&idb), Seed::from(&[ob])])?;
    create_pda(operator, vault, 165, &TOKEN, &[Seed::from(b"vault"), Seed::from(ok.as_ref()), Seed::from(&[vb])])?;
    InitializeAccount3 { account: vault, mint, owner: &ok }.invoke()?;
    let bf = bps(price, u16at(&c, 97) as u64);
    Transfer { from: buyer_token, to: vault, authority: buyer, amount: price + bf }.invoke()?;
    let mut d = order.try_borrow_mut_data()?;
    d[0] = 2; d[1..9].copy_from_slice(&idb); d[9..41].copy_from_slice(buyer.key()); d[41..73].copy_from_slice(&seller);
    d[73..105].copy_from_slice(&c[65..97]); d[105..137].copy_from_slice(operator.key());
    d[137..145].copy_from_slice(&price.to_le_bytes()); d[145..153].copy_from_slice(&bf.to_le_bytes());
    d[153..161].copy_from_slice(&bps(price, u16at(&c, 99) as u64).to_le_bytes());
    d[161..169].copy_from_slice(&(end + i64at(&c, 101)).to_le_bytes()); d[169..177].copy_from_slice(&0i64.to_le_bytes());
    d[177] = ob; d[178] = vb;
    Ok(())
}
fn read_order(a: &AccountInfo) -> Result<[u8; ORD_LEN], ProgramError> {
    req(a.is_owned_by(&ID) && a.data_len() == ORD_LEN && a.is_writable(), E_ACC)?;
    let d = a.try_borrow_data()?; req(d[0] == 2, E_ACC)?;
    Ok(d[..ORD_LEN].try_into().unwrap())
}
fn open_dispute(acc: &[AccountInfo]) -> ProgramResult {
    let [buyer, cfg, order] = acc else { return Err(ProgramError::NotEnoughAccountKeys) };
    let c = read_cfg(cfg)?; let o = read_order(order)?;
    req(buyer.is_signer() && buyer.key() == &key32(&o, 9), E_UNAUTH)?;
    req(i64at(&o, 169) == 0, E_DISP)?;
    let t = now()?; req(t < i64at(&o, 161), E_LATE)?;
    order.try_borrow_mut_data()?[169..177].copy_from_slice(&(t + i64at(&c, 109)).to_le_bytes());
    Ok(())
}
fn resolve(acc: &[AccountInfo], share: u64) -> ProgramResult {
    let o = read_order(&acc[2])?; let c = read_cfg(&acc[1])?;
    req(i64at(&o, 169) != 0, E_NOTDISP)?; req(now()? < i64at(&o, 169), E_LATE)?; req(share <= ALL, E_ARGS)?;
    let caller = acc[0].key();
    let reason = if acc[0].is_signer() && caller == &key32(&c, 33) { 1 } else if acc[0].is_signer() && caller == &key32(&o, 9) && share == ALL { 0 } else { return Err(e(E_UNAUTH)) };
    settle(acc, &o, share, reason)
}
fn auto_release(acc: &[AccountInfo]) -> ProgramResult {
    let o = read_order(&acc[2])?;
    req(i64at(&o, 169) == 0, E_DISP)?; req(now()? >= i64at(&o, 161), E_EARLY)?;
    settle(acc, &o, ALL, 2)
}
fn refund_stale(acc: &[AccountInfo]) -> ProgramResult {
    let o = read_order(&acc[2])?;
    req(i64at(&o, 169) != 0, E_NOTDISP)?; req(now()? >= i64at(&o, 169), E_EARLY)?;
    settle(acc, &o, 0, 5)
}
fn settle(acc: &[AccountInfo], o: &[u8; ORD_LEN], share: u64, reason: u8) -> ProgramResult {
    let [_caller, _cfg, order, vault, buyer_token, seller_token, treasury, rent_payer, token_prog] = acc else { return Err(ProgramError::NotEnoughAccountKeys) };
    req(token_prog.key() == &TOKEN, ProgramError::IncorrectProgramId as u32)?;
    let (ob, vb) = (o[177], o[178]);
    let vk = create_program_address(&[b"vault", order.key().as_ref(), &[vb]], &ID)?;
    req(vault.key() == &vk, E_ACC)?;
    req(treasury.key() == &key32(o, 73) && rent_payer.key() == &key32(o, 105), E_ACC)?;
    let amount = {
        let v = TokenAccount::from_account_info(vault)?;
        let b = TokenAccount::from_account_info(buyer_token)?; let s = TokenAccount::from_account_info(seller_token)?;
        req(b.owner() == &key32(o, 9) && s.owner() == &key32(o, 41), E_OWNER)?;
        v.amount()
    };
    let (price, bf, sf) = (u64at(o, 137), u64at(o, 145), u64at(o, 153));
    let sfee = bps(sf, share);
    let to_seller = bps(price, share).checked_sub(sfee).ok_or(ProgramError::ArithmeticOverflow)?;
    let to_tre = sfee + bps(bf, share);
    let to_buyer = amount.checked_sub(to_seller + to_tre).ok_or(ProgramError::ArithmeticOverflow)?;
    let idb: [u8; 8] = o[1..9].try_into().unwrap();
    let bump = [ob];
    let seeds = [Seed::from(b"order"), Seed::from(&o[9..41]), Seed::from(&idb), Seed::from(&bump)];
    for (to, amt) in [(seller_token, to_seller), (treasury, to_tre), (buyer_token, to_buyer)] {
        if amt > 0 { Transfer { from: vault, to, authority: order, amount: amt }.invoke_signed(&[Signer::from(&seeds)])?; }
    }
    CloseAccount { account: vault, destination: rent_payer, authority: order }.invoke_signed(&[Signer::from(&seeds)])?;
    // close the order: lamports to the rent payer, data zeroed
    let l = order.lamports();
    *rent_payer.try_borrow_mut_lamports()? += l; *order.try_borrow_mut_lamports()? = 0;
    order.try_borrow_mut_data()?.fill(0);
    let mut ev = [0u8; 59]; ev[..32].copy_from_slice(order.key()); ev[32] = reason; ev[33..35].copy_from_slice(&(share as u16).to_le_bytes());
    ev[35..43].copy_from_slice(&to_seller.to_le_bytes()); ev[43..51].copy_from_slice(&to_buyer.to_le_bytes()); ev[51..59].copy_from_slice(&to_tre.to_le_bytes());
    pinocchio::log::sol_log_data(&[&ev]);
    let _ = SYSTEM;
    Ok(())
}
