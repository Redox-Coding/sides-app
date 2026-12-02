import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import type { SidesEscrow } from "../target/types/sides_escrow";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAccount,
  createMint,
  getAccount,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  mintTo,
  transfer,
} from "@solana/spl-token";
import { assert } from "chai";

const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);
const program = anchor.workspace.SidesEscrow as Program<SidesEscrow>;
const conn = provider.connection;
const admin = (provider.wallet as any).payer as Keypair;

const USDC = (n: number) => new BN(Math.round(n * 1_000_000));
const BPF_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

const operator = Keypair.generate();
const arbiter = Keypair.generate();
const buyer = Keypair.generate();
const seller = Keypair.generate();
const stranger = Keypair.generate();
const treasuryOwner = Keypair.generate();

let usdc: PublicKey;
let fakeMint: PublicKey;
let treasury: PublicKey;
let buyerUsdc: PublicKey;
let sellerUsdc: PublicKey;
let strangerUsdc: PublicKey;
let buyerFake: PublicKey;
let sellerFake: PublicKey;

const [configPda] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
const [programData] = PublicKey.findProgramAddressSync([program.programId.toBuffer()], BPF_UPGRADEABLE);

const orderPda = (b: PublicKey, id: number) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("order"), b.toBuffer(), new BN(id).toArrayLike(Buffer, "le", 8)],
    program.programId
  )[0];
const vaultPda = (order: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("vault"), order.toBuffer()], program.programId)[0];

let nextId = 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function chainNow(): Promise<number> {
  const slot = await conn.getSlot("confirmed");
  const t = await conn.getBlockTime(slot).catch(() => null);
  return t ?? Math.floor(Date.now() / 1000);
}

async function waitChainPast(ts: number) {
  for (let i = 0; i < 120; i++) {
    if ((await chainNow()) > ts) return;
    await sleep(500);
  }
  throw new Error("chain clock did not advance");
}

async function bal(acc: PublicKey): Promise<number> {
  return Number((await getAccount(conn, acc)).amount);
}

async function expectErr(p: Promise<any>, code?: string) {
  let failed = false;
  try {
    await p;
  } catch (e: any) {
    failed = true;
    if (code) {
      const s = String(e) + " " + JSON.stringify(e?.logs ?? e?.transactionLogs ?? []);
      assert.include(s, code, s.slice(0, 1500));
    }
  }
  assert.isTrue(failed, "expected the transaction to fail" + (code ? " with " + code : ""));
}

async function airdrop(pk: PublicKey, sol = 5) {
  const sig = await conn.requestAirdrop(pk, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
}

function configArgs(over: Partial<any> = {}) {
  return {
    operator: operator.publicKey,
    arbiter: arbiter.publicKey,
    buyerFeeBps: 250,
    sellerFeeBps: 250,
    releaseDelaySecs: new BN(2),
    disputeSlaSecs: new BN(72 * 3600),
    disputeTimeoutSecs: new BN(30 * 24 * 3600),
    ...over,
  };
}

type CreateOpts = {
  id?: number;
  price?: BN;
  deliveryIn?: number;
  eventEndIn?: number;
  buyerKp?: Keypair;
  operatorKp?: Keypair;
  signers?: Keypair[];
  sellerPk?: PublicKey;
  buyerToken?: PublicKey;
  mint?: PublicKey;
};

async function createOrder(o: CreateOpts = {}) {
  const id = o.id ?? nextId++;
  const b = o.buyerKp ?? buyer;
  const op = o.operatorKp ?? operator;
  const now = await chainNow();
  const order = orderPda(b.publicKey, id);
  await program.methods
    .createOrder(
      new BN(id),
      o.sellerPk ?? seller.publicKey,
      o.price ?? USDC(100),
      new BN(now + (o.deliveryIn ?? 3600)),
      new BN(now + (o.eventEndIn ?? 7200))
    )
    .accountsStrict({
      buyer: b.publicKey,
      operator: op.publicKey,
      payer: admin.publicKey,
      config: configPda,
      mint: o.mint ?? usdc,
      buyerToken: o.buyerToken ?? buyerUsdc,
      order,
      vault: vaultPda(order),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers(o.signers ?? [b, op])
    .rpc();
  return { id, order, vault: vaultPda(order) };
}

async function settleAccounts(order: PublicKey, caller: Keypair, over: Partial<any> = {}) {
  const o = await program.account.order.fetch(order);
  return {
    caller: caller.publicKey,
    config: configPda,
    order,
    vault: vaultPda(order),
    mint: o.mint,
    buyerToken: o.buyer.equals(buyer.publicKey) ? buyerUsdc : strangerUsdc,
    sellerToken: sellerUsdc,
    treasuryToken: o.treasury,
    rentPayer: o.rentPayer,
    tokenProgram: TOKEN_PROGRAM_ID,
    ...over,
  };
}

async function markDelivered(order: PublicKey, who: Keypair = seller) {
  await program.methods
    .markDelivered()
    .accountsStrict({ authority: who.publicKey, config: configPda, order })
    .signers([who])
    .rpc();
}

async function openDispute(order: PublicKey, who: Keypair = buyer) {
  await program.methods
    .openDispute()
    .accountsStrict({ buyer: who.publicKey, config: configPda, order })
    .signers([who])
    .rpc();
}

const updateConfig = (over: Partial<any> = {}) =>
  program.methods
    .updateConfig(configArgs(over), admin.publicKey, false)
    .accountsStrict({ admin: admin.publicKey, config: configPda, mint: usdc, treasury })
    .rpc();

const fieldOf = (d: any, camel: string) => d?.[camel] ?? d?.[camel.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())];

async function eventsOf(sig: string): Promise<{ name: string; data: any; logs: string[] }[]> {
  let tx: any = null;
  for (let i = 0; i < 40 && !tx; i++) {
    tx = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (!tx) await sleep(250);
  }
  assert.ok(tx, "transaction not found: " + sig);
  const logs: string[] = tx.meta?.logMessages ?? [];
  const parser = new anchor.EventParser(program.programId, new anchor.BorshCoder(program.idl as any));
  return [...parser.parseLogs(logs)].map((e: any) => ({ name: String(e.name).toLowerCase(), data: e.data, logs }));
}

type Snap = { buyer: number; seller: number; treasury: number };
async function snap(): Promise<Snap> {
  return { buyer: await bal(buyerUsdc), seller: await bal(sellerUsdc), treasury: await bal(treasury) };
}
function delta(a: Snap, b: Snap) {
  return { buyer: b.buyer - a.buyer, seller: b.seller - a.seller, treasury: b.treasury - a.treasury };
}

async function assertClosed(order: PublicKey) {
  assert.isNull(await conn.getAccountInfo(order), "order should be closed");
  assert.isNull(await conn.getAccountInfo(vaultPda(order)), "vault should be closed");
}

describe("sides_escrow", () => {
  before(async () => {
    for (const k of [operator, arbiter, buyer, seller, stranger, treasuryOwner]) await airdrop(k.publicKey);
    usdc = await createMint(conn, admin, admin.publicKey, null, 6);
    fakeMint = await createMint(conn, admin, admin.publicKey, null, 6);
    treasury = await createAccount(conn, admin, usdc, treasuryOwner.publicKey);
    buyerUsdc = await createAccount(conn, admin, usdc, buyer.publicKey);
    sellerUsdc = await createAccount(conn, admin, usdc, seller.publicKey);
    strangerUsdc = await createAccount(conn, admin, usdc, stranger.publicKey);
    buyerFake = await createAccount(conn, admin, fakeMint, buyer.publicKey);
    sellerFake = await createAccount(conn, admin, fakeMint, seller.publicKey);
    await mintTo(conn, admin, usdc, buyerUsdc, admin, 100_000 * 1_000_000);
    await mintTo(conn, admin, usdc, strangerUsdc, admin, 10 * 1_000_000);
    await mintTo(conn, admin, fakeMint, buyerFake, admin, 100_000 * 1_000_000);
  });

  describe("config", () => {
    const initAccounts = (who: PublicKey) => ({
      admin: who,
      config: configPda,
      mint: usdc,
      treasury,
      program: program.programId,
      programData,
      systemProgram: SystemProgram.programId,
    });

    it("rejects initialization by someone who is not the upgrade authority", async () => {
      await expectErr(
        program.methods.initializeConfig(configArgs()).accountsStrict(initAccounts(stranger.publicKey)).signers([stranger]).rpc(),
        "Unauthorized"
      );
    });

    it("rejects a treasury of another mint", async () => {
      await expectErr(
        program.methods
          .initializeConfig(configArgs())
          .accountsStrict({ ...initAccounts(admin.publicKey), treasury: buyerFake })
          .rpc(),
        "WrongMint"
      );
    });

    it("rejects fees above the hard cap", async () => {
      await expectErr(
        program.methods.initializeConfig(configArgs({ buyerFeeBps: 1001 })).accountsStrict(initAccounts(admin.publicKey)).rpc(),
        "InvalidFee"
      );
    });

    it("initializes with the upgrade authority", async () => {
      await program.methods.initializeConfig(configArgs()).accountsStrict(initAccounts(admin.publicKey)).rpc();
      const c = await program.account.config.fetch(configPda);
      assert.ok(c.admin.equals(admin.publicKey));
      assert.ok(c.mint.equals(usdc));
      assert.ok(c.treasury.equals(treasury));
      assert.equal(c.buyerFeeBps, 250);
      assert.equal(c.sellerFeeBps, 250);
      assert.equal(c.disputeSlaSecs.toNumber(), 72 * 3600);
      assert.equal(c.disputeTimeoutSecs.toNumber(), 30 * 24 * 3600);
    });

    it("validates the dispute timeout and SLA", async () => {
      for (const over of [
        { disputeTimeoutSecs: new BN(0) },
        { disputeTimeoutSecs: new BN(91 * 24 * 3600) },
        { disputeSlaSecs: new BN(0) },
        { disputeSlaSecs: new BN(31 * 24 * 3600) },
      ]) {
        await expectErr(updateConfig(over), "InvalidDisputeTimeout");
      }
    });

    it("cannot be initialized twice", async () => {
      await expectErr(program.methods.initializeConfig(configArgs()).accountsStrict(initAccounts(admin.publicKey)).rpc());
    });

    it("only admin can update", async () => {
      await expectErr(
        program.methods
          .updateConfig(configArgs(), stranger.publicKey, false)
          .accountsStrict({ admin: stranger.publicKey, config: configPda, mint: usdc, treasury })
          .signers([stranger])
          .rpc(),
        "Unauthorized"
      );
    });
  });

  describe("happy path", () => {
    it("create -> delivered -> confirm pays seller 97.5 and Sides 5", async () => {
      const before = await snap();
      const { order, vault } = await createOrder({ price: USDC(100) });
      assert.equal(await bal(vault), 102_500_000);
      const o = await program.account.order.fetch(order);
      assert.equal(o.buyerFee.toNumber(), 2_500_000);
      assert.equal(o.sellerFee.toNumber(), 2_500_000);
      assert.deepEqual(o.status, { funded: {} });

      await markDelivered(order);
      assert.deepEqual((await program.account.order.fetch(order)).status, { delivered: {} });

      const lamportsBefore = await conn.getBalance(admin.publicKey);
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      const d = delta(before, await snap());
      assert.deepEqual(d, { buyer: -102_500_000, seller: 97_500_000, treasury: 5_000_000 });
      await assertClosed(order);
      // rent of order + vault returned to the payer (minus this tx fee)
      assert.isAbove(await conn.getBalance(admin.publicKey), lamportsBefore);
    });

    it("operator can mark custody tickets as delivered", async () => {
      const { order } = await createOrder();
      await markDelivered(order, operator);
      assert.deepEqual((await program.account.order.fetch(order)).status, { delivered: {} });
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
    });

    it("dust sent to the vault by a third party does not block settlement (goes to buyer)", async () => {
      const before = await snap();
      const { order, vault } = await createOrder({ price: USDC(10) });
      await transfer(conn, stranger, strangerUsdc, vault, stranger, 7);
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      const d = delta(before, await snap());
      assert.deepEqual(d, { buyer: -10_250_000 + 7, seller: 9_750_000, treasury: 500_000 });
      await assertClosed(order);
    });
  });

  describe("disputes", () => {
    it("dispute resolved for the buyer: full refund, no fees", async () => {
      const before = await snap();
      const { order } = await createOrder();
      await markDelivered(order);
      await openDispute(order);
      await program.methods.resolveDispute(0).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: 0, seller: 0, treasury: 0 });
      await assertClosed(order);
    });

    it("dispute resolved for the seller: same as a confirmation", async () => {
      const before = await snap();
      const { order } = await createOrder();
      await markDelivered(order);
      await openDispute(order);
      await program.methods.resolveDispute(10_000).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: -102_500_000, seller: 97_500_000, treasury: 5_000_000 });
      await assertClosed(order);
    });

    it("dispute split 50/50 charges fees pro rata", async () => {
      const before = await snap();
      const { order } = await createOrder();
      await markDelivered(order);
      await openDispute(order);
      await program.methods.resolveDispute(5_000).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
      // seller 50 - 1.25 ; treasury 1.25 + 1.25 ; buyer gets back 102.5 - 48.75 - 2.5 = 51.25
      assert.deepEqual(delta(before, await snap()), { buyer: -51_250_000, seller: 48_750_000, treasury: 2_500_000 });
    });

    it("buyer can end its own dispute by confirming ('it works now')", async () => {
      const { order } = await createOrder();
      await markDelivered(order);
      await openDispute(order);
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      await assertClosed(order);
    });

    it("rejects: seller opening a dispute, non-arbiter resolving, share > 100 %, resolving a non-disputed order", async () => {
      const { order } = await createOrder();
      await markDelivered(order);
      await expectErr(openDispute(order, seller), "Unauthorized");
      await expectErr(
        program.methods.resolveDispute(0).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc(),
        "NotDisputed"
      );
      await openDispute(order);
      await expectErr(openDispute(order), "InvalidStatus");
      for (const kp of [operator, seller, buyer, stranger]) {
        await expectErr(
          program.methods.resolveDispute(10_000).accountsStrict(await settleAccounts(order, kp)).signers([kp]).rpc(),
          "Unauthorized"
        );
      }
      await expectErr(
        program.methods.resolveDispute(10_001).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc(),
        "InvalidShare"
      );
      await program.methods.resolveDispute(0).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
    });

    it("a disputed order is frozen: no auto-release even after the deadline", async () => {
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 3 });
      await markDelivered(order);
      await openDispute(order);
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.releaseAt.toNumber());
      await expectErr(
        program.methods.autoRelease().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "OrderDisputed"
      );
      await expectErr(
        program.methods.refundUndelivered().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "InvalidStatus"
      );
      await program.methods.resolveDispute(0).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
      await assertClosed(order);
    });
  });

  describe("dispute safety net", () => {
    it("records SLA and deadline and emits DisputeOpened / DisputeResolved", async () => {
      const { order } = await createOrder();
      await markDelivered(order);
      const sigOpen = await program.methods
        .openDispute()
        .accountsStrict({ buyer: buyer.publicKey, config: configPda, order })
        .signers([buyer])
        .rpc();
      const o = await program.account.order.fetch(order);
      const openedAt = o.disputedAt.toNumber();
      assert.isAbove(openedAt, 0);
      assert.equal(o.disputeSlaAt.toNumber(), openedAt + 72 * 3600);
      assert.equal(o.disputeRefundAt.toNumber(), openedAt + 30 * 24 * 3600);
      const evOpen = await eventsOf(sigOpen);
      const opened = evOpen.find((e) => e.name === "disputeopened");
      assert.ok(opened, "DisputeOpened event missing: " + JSON.stringify(evOpen.map((e) => e.name)));
      assert.equal(Number(fieldOf(opened!.data, "refundAt")), openedAt + 30 * 24 * 3600);
      assert.equal(Number(fieldOf(opened!.data, "slaAt")), openedAt + 72 * 3600);
      assert.ok(evOpen[0].logs.some((l: string) => l.includes("SIDES_DISPUTE_OPENED")));

      const sigRes = await program.methods
        .resolveDispute(0)
        .accountsStrict(await settleAccounts(order, arbiter))
        .signers([arbiter])
        .rpc();
      const evRes = await eventsOf(sigRes);
      const resolved = evRes.find((e) => e.name === "disputeresolved");
      assert.ok(resolved, "DisputeResolved event missing: " + JSON.stringify(evRes.map((e) => e.name)));
      assert.equal(Number(fieldOf(resolved!.data, "toBuyer")), 102_500_000);
      assert.equal(Number(fieldOf(resolved!.data, "openedAt")), openedAt);
      assert.ok(fieldOf(resolved!.data, "by").equals(arbiter.publicKey));
      assert.ok(evRes.some((e) => e.name === "ordersettled"));
      assert.ok(evRes[0].logs.some((l: string) => l.includes("SIDES_DISPUTE_RESOLVED")));
    });

    it("unresolved dispute: refund fails before the deadline, then anyone refunds the buyer in full", async () => {
      await updateConfig({ disputeSlaSecs: new BN(1), disputeTimeoutSecs: new BN(3) });
      try {
        const before = await snap();
        const { order } = await createOrder();
        await markDelivered(order);
        await openDispute(order);
        const o = await program.account.order.fetch(order);
        assert.equal(o.disputeRefundAt.toNumber(), o.disputedAt.toNumber() + 3);
        // before the deadline: nobody can trigger the safety net
        for (const kp of [stranger, buyer]) {
          await expectErr(
            program.methods.refundStaleDispute().accountsStrict(await settleAccounts(order, kp)).signers([kp]).rpc(),
            "DisputeTimeoutNotReached"
          );
        }
        await waitChainPast(o.disputeRefundAt.toNumber());
        // after the deadline the arbiter can no longer move money to the seller
        await expectErr(
          program.methods.resolveDispute(10_000).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc(),
          "DisputeTimedOut"
        );
        // and the payout cannot be redirected
        await expectErr(
          program.methods
            .refundStaleDispute()
            .accountsStrict(await settleAccounts(order, stranger, { buyerToken: strangerUsdc }))
            .signers([stranger])
            .rpc(),
          "WrongOwner"
        );
        const sig = await program.methods
          .refundStaleDispute()
          .accountsStrict(await settleAccounts(order, stranger))
          .signers([stranger])
          .rpc();
        assert.deepEqual(delta(before, await snap()), { buyer: 0, seller: 0, treasury: 0 });
        await assertClosed(order);
        const ev = await eventsOf(sig);
        const resolved = ev.find((e) => e.name === "disputeresolved");
        assert.ok(resolved, "DisputeResolved event missing");
        assert.ok(fieldOf(resolved!.data, "by").equals(stranger.publicKey));
        assert.equal(Number(fieldOf(resolved!.data, "toBuyer")), 102_500_000);
      } finally {
        await updateConfig();
      }
    });

    it("safety net only applies to disputed orders", async () => {
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 3 });
      await markDelivered(order);
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.releaseAt.toNumber());
      await expectErr(
        program.methods.refundStaleDispute().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "NotDisputed"
      );
      await program.methods.autoRelease().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc();
    });

    it("dispute deadline is fixed when opened: later config changes do not move it", async () => {
      const { order } = await createOrder();
      await openDispute(order);
      const o1 = await program.account.order.fetch(order);
      await updateConfig({ disputeSlaSecs: new BN(1), disputeTimeoutSecs: new BN(2) });
      try {
        await sleep(3000);
        await expectErr(
          program.methods.refundStaleDispute().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
          "DisputeTimeoutNotReached"
        );
        const o2 = await program.account.order.fetch(order);
        assert.equal(o2.disputeRefundAt.toNumber(), o1.disputeRefundAt.toNumber());
      } finally {
        await updateConfig();
      }
      await program.methods.resolveDispute(0).accountsStrict(await settleAccounts(order, arbiter)).signers([arbiter]).rpc();
    });
  });

  describe("auto-release", () => {
    it("pays the seller after event end + delay, triggered by anyone", async () => {
      const before = await snap();
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 3 });
      await markDelivered(order);
      await expectErr(
        program.methods.autoRelease().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "ReleaseNotReached"
      );
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.releaseAt.toNumber());
      // too late to complain
      await expectErr(openDispute(order), "DisputeWindowClosed");
      await program.methods.autoRelease().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: -102_500_000, seller: 97_500_000, treasury: 5_000_000 });
      await assertClosed(order);
    });

    it("never auto-releases an order that was not delivered", async () => {
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 3 });
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.releaseAt.toNumber());
      await expectErr(
        program.methods.autoRelease().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "NotDelivered"
      );
      await program.methods.refundUndelivered().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc();
    });
  });

  describe("refunds", () => {
    it("refunds the buyer in full if the seller does not deliver in time", async () => {
      const before = await snap();
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 60 });
      await expectErr(
        program.methods.refundUndelivered().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "DeliveryWindowOpen"
      );
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.deliveryDeadline.toNumber());
      await expectErr(markDelivered(order), "DeliveryDeadlinePassed");
      await program.methods.refundUndelivered().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: 0, seller: 0, treasury: 0 });
      await assertClosed(order);
    });

    it("cannot refund a delivered order", async () => {
      const { order } = await createOrder({ deliveryIn: 2, eventEndIn: 60 });
      await markDelivered(order);
      const o = await program.account.order.fetch(order);
      await waitChainPast(o.deliveryDeadline.toNumber());
      await expectErr(
        program.methods.refundUndelivered().accountsStrict(await settleAccounts(order, stranger)).signers([stranger]).rpc(),
        "InvalidStatus"
      );
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
    });

    it("seller can cancel and refund the buyer in full; nobody else can", async () => {
      const before = await snap();
      const { order } = await createOrder();
      await expectErr(
        program.methods.cancelBySeller().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc(),
        "Unauthorized"
      );
      await program.methods.cancelBySeller().accountsStrict(await settleAccounts(order, seller)).signers([seller]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: 0, seller: 0, treasury: 0 });
      await assertClosed(order);
    });
  });

  describe("Sides pays network fees and rent (Redox 2026-11-21)", () => {
    // Buyer and seller wallets with 0 SOL: every transaction is paid by the Sides
    // wallet (transaction fee payer) and Sides is also the `payer` of the order +
    // vault rent, which it gets back when the order closes.
    const sides = Keypair.generate();
    const buyer0 = Keypair.generate();
    const seller0 = Keypair.generate();
    let buyer0Usdc: PublicKey;
    let seller0Ata: PublicKey;
    let feesPaid = 0;
    let sidesStart = 0;

    async function sendAsSides(builder: any, signers: Keypair[], pre: any[] = []) {
      const tx = await builder.transaction();
      if (pre.length) tx.instructions.unshift(...pre);
      tx.feePayer = sides.publicKey;
      const bh = await conn.getLatestBlockhash();
      tx.recentBlockhash = bh.blockhash;
      const uniq = [sides, ...signers.filter((k) => !k.publicKey.equals(sides.publicKey))];
      tx.sign(...uniq);
      const sig = await conn.sendRawTransaction(tx.serialize());
      await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
      let t: any = null;
      for (let i = 0; i < 40 && !t; i++) {
        t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
        if (!t) await sleep(250);
      }
      assert.ok(t && !t.meta.err, "tx failed: " + sig);
      feesPaid += t.meta.fee;
      return sig;
    }

    async function create0(id: number, deliveryIn = 3600, eventEndIn = 7200) {
      const now = await chainNow();
      const order = orderPda(buyer0.publicKey, id);
      const b = program.methods
        .createOrder(new BN(id), seller0.publicKey, USDC(10), new BN(now + deliveryIn), new BN(now + eventEndIn))
        .accountsStrict({
          buyer: buyer0.publicKey,
          operator: operator.publicKey,
          payer: sides.publicKey,
          config: configPda,
          mint: usdc,
          buyerToken: buyer0Usdc,
          order,
          vault: vaultPda(order),
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        });
      await sendAsSides(b, [buyer0, operator]);
      const o = await program.account.order.fetch(order);
      assert.ok(o.rentPayer.equals(sides.publicKey), "rent payer must be Sides");
      return order;
    }
    const acc0 = (order: PublicKey, caller: PublicKey) => ({
      caller,
      config: configPda,
      order,
      vault: vaultPda(order),
      mint: usdc,
      buyerToken: buyer0Usdc,
      sellerToken: seller0Ata,
      treasuryToken: treasury,
      rentPayer: sides.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
    });
    const deliver0 = (order: PublicKey) =>
      sendAsSides(program.methods.markDelivered().accountsStrict({ authority: seller0.publicKey, config: configPda, order }), [seller0]);
    async function settledTreasury(sig: string) {
      const ev = await eventsOf(sig);
      const s = ev.find((e) => e.name === "ordersettled");
      assert.ok(s, "OrderSettled missing");
      return Number(fieldOf(s!.data, "toTreasury"));
    }
    const solOf = (pk: PublicKey) => conn.getBalance(pk, "confirmed");

    before(async () => {
      await airdrop(sides.publicKey, 2);
      buyer0Usdc = await createAccount(conn, admin, usdc, buyer0.publicKey);
      await mintTo(conn, admin, usdc, buyer0Usdc, admin, 1_000 * 1_000_000);
      // the seller has no USDC account yet: Sides creates it in the first payout
      seller0Ata = getAssociatedTokenAddressSync(usdc, seller0.publicKey);
      sidesStart = await solOf(sides.publicKey);
      assert.equal(await solOf(buyer0.publicKey), 0);
      assert.equal(await solOf(seller0.publicKey), 0);
    });

    it("purchase -> delivered -> confirmed with 0-SOL buyer and seller (Sides also creates the seller USDC account)", async () => {
      const order = await create0(1);
      await deliver0(order);
      const t0 = await bal(treasury);
      const sig = await sendAsSides(program.methods.confirmReceived().accountsStrict(acc0(order, buyer0.publicKey)), [buyer0], [
        createAssociatedTokenAccountIdempotentInstruction(sides.publicKey, seller0Ata, seller0.publicKey, usdc),
      ]);
      assert.equal(await bal(seller0Ata), 9_750_000);
      assert.equal((await bal(treasury)) - t0, 500_000);
      assert.equal(await settledTreasury(sig), 500_000);
      await assertClosed(order);
    });

    it("every full refund to the buyer charges no fee: cancellation, non-delivery, dispute 100 % buyer", async () => {
      const t0 = await bal(treasury);
      const b0 = await bal(buyer0Usdc);
      // seller cancels
      const a = await create0(2);
      const sa = await sendAsSides(program.methods.cancelBySeller().accountsStrict(acc0(a, seller0.publicKey)), [seller0]);
      // seller never delivers: the Sides cron refunds
      const b = await create0(3, 2, 60);
      await waitChainPast((await program.account.order.fetch(b)).deliveryDeadline.toNumber());
      const sb = await sendAsSides(program.methods.refundUndelivered().accountsStrict(acc0(b, sides.publicKey)), []);
      // dispute resolved 100 % for the buyer
      const c = await create0(4);
      await deliver0(c);
      await sendAsSides(program.methods.openDispute().accountsStrict({ buyer: buyer0.publicKey, config: configPda, order: c }), [buyer0]);
      const sc = await sendAsSides(program.methods.resolveDispute(0).accountsStrict(acc0(c, arbiter.publicKey)), [arbiter]);
      for (const sig of [sa, sb, sc]) assert.equal(await settledTreasury(sig), 0);
      assert.equal((await bal(treasury)) - t0, 0, "Sides must not charge on refunds");
      assert.equal((await bal(buyer0Usdc)) - b0, 0, "buyer gets back price + buyer fee");
      for (const o of [a, b, c]) await assertClosed(o);
    });

    it("auto-release triggered by the Sides cron", async () => {
      const order = await create0(5, 5, 5);
      await deliver0(order);
      await waitChainPast((await program.account.order.fetch(order)).releaseAt.toNumber());
      const before = await bal(seller0Ata);
      await sendAsSides(program.methods.autoRelease().accountsStrict(acc0(order, sides.publicKey)), []);
      assert.equal((await bal(seller0Ata)) - before, 9_750_000);
      await assertClosed(order);
    });

    it("buyer and seller never spent SOL; Sides only spent tx fees + the seller USDC account rent", async () => {
      assert.equal(await solOf(buyer0.publicKey), 0, "buyer paid SOL");
      assert.equal(await solOf(seller0.publicKey), 0, "seller paid SOL");
      const ataRent = await conn.getMinimumBalanceForRentExemption(165);
      const spent = sidesStart - (await solOf(sides.publicKey));
      // order + vault rent of the 5 orders came back to Sides on close
      assert.equal(spent, feesPaid + ataRent);
    });
  });

  describe("attacks and validation", () => {
    it("double settlement is impossible", async () => {
      const { order } = await createOrder();
      await markDelivered(order);
      const accs = await settleAccounts(order, buyer);
      await program.methods.confirmReceived().accountsStrict(accs).signers([buyer]).rpc();
      await expectErr(program.methods.confirmReceived().accountsStrict(accs).signers([buyer]).rpc());
      const accsS = { ...accs, caller: stranger.publicKey };
      await expectErr(program.methods.autoRelease().accountsStrict(accsS).signers([stranger]).rpc());
      await expectErr(program.methods.refundUndelivered().accountsStrict(accsS).signers([stranger]).rpc());
      const accsA = { ...accs, caller: arbiter.publicKey };
      await expectErr(program.methods.resolveDispute(0).accountsStrict(accsA).signers([arbiter]).rpc());
    });

    it("order id cannot be reused while the order is open", async () => {
      const { id } = await createOrder();
      await expectErr(createOrder({ id }));
    });

    it("wrong signers are rejected", async () => {
      const { order } = await createOrder();
      // stranger / seller cannot confirm on behalf of the buyer
      for (const kp of [stranger, seller, operator]) {
        await expectErr(
          program.methods.confirmReceived().accountsStrict(await settleAccounts(order, kp)).signers([kp]).rpc(),
          "Unauthorized"
        );
      }
      // stranger cannot mark delivered
      await expectErr(markDelivered(order, stranger), "Unauthorized");
      // stranger cannot open a dispute on someone else's order
      await expectErr(openDispute(order, stranger), "Unauthorized");
    });

    it("order creation needs the real operator signature", async () => {
      const fakeOp = Keypair.generate();
      await expectErr(createOrder({ operatorKp: fakeOp }), "Unauthorized");
      // operator listed but not signing -> rejected before reaching the chain
      await expectErr(createOrder({ signers: [buyer] }));
    });

    it("fake mint is rejected everywhere", async () => {
      await expectErr(createOrder({ mint: fakeMint, buyerToken: buyerFake }), "WrongMint");
      await expectErr(createOrder({ buyerToken: buyerFake }), "WrongMint");
      const { order } = await createOrder();
      await markDelivered(order);
      await expectErr(
        program.methods
          .confirmReceived()
          .accountsStrict(await settleAccounts(order, buyer, { sellerToken: sellerFake }))
          .signers([buyer])
          .rpc(),
        "WrongMint"
      );
      await expectErr(
        program.methods
          .confirmReceived()
          .accountsStrict(await settleAccounts(order, buyer, { mint: fakeMint }))
          .signers([buyer])
          .rpc(),
        "WrongMint"
      );
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
    });

    it("payouts cannot be redirected", async () => {
      const { order } = await createOrder();
      await markDelivered(order);
      // seller payout into an account owned by someone else
      await expectErr(
        program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer, { sellerToken: strangerUsdc })).signers([buyer]).rpc(),
        "WrongOwner"
      );
      // fees to a different treasury
      await expectErr(
        program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer, { treasuryToken: strangerUsdc })).signers([buyer]).rpc(),
        "WrongTreasury"
      );
      // rent to someone else
      await expectErr(
        program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer, { rentPayer: stranger.publicKey })).signers([buyer]).rpc(),
        "WrongRentPayer"
      );
      // buyer remainder to someone else
      await expectErr(
        program.methods.cancelBySeller().accountsStrict(await settleAccounts(order, seller, { buyerToken: strangerUsdc })).signers([seller]).rpc(),
        "WrongOwner"
      );
      // a vault that is not this order's vault
      const other = await createOrder();
      await expectErr(
        program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer, { vault: other.vault })).signers([buyer]).rpc(),
        "ConstraintSeeds"
      );
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      await program.methods.cancelBySeller().accountsStrict(await settleAccounts(other.order, seller)).signers([seller]).rpc();
    });

    it("validates order parameters", async () => {
      await expectErr(createOrder({ price: new BN(0) }), "InvalidPrice");
      await expectErr(createOrder({ price: new BN("1000000000001") }), "InvalidPrice");
      await expectErr(createOrder({ sellerPk: buyer.publicKey }), "InvalidSeller");
      await expectErr(createOrder({ deliveryIn: -10, eventEndIn: 100 }), "InvalidDeadline");
      await expectErr(createOrder({ deliveryIn: 100, eventEndIn: 50 }), "InvalidDeadline");
      await expectErr(createOrder({ deliveryIn: 100, eventEndIn: 500 * 24 * 3600 }), "InvalidDeadline");
      // stranger only has 10 USDC
      await expectErr(
        createOrder({ buyerKp: stranger, buyerToken: strangerUsdc, price: USDC(50) }),
        "InsufficientFunds"
      );
    });

    it("pause blocks new orders but not settlements", async () => {
      const { order } = await createOrder();
      const upd = (paused: boolean) =>
        program.methods
          .updateConfig(configArgs(), admin.publicKey, paused)
          .accountsStrict({ admin: admin.publicKey, config: configPda, mint: usdc, treasury })
          .rpc();
      await upd(true);
      await expectErr(createOrder(), "Paused");
      await markDelivered(order);
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      await upd(false);
      const again = await createOrder();
      await program.methods.cancelBySeller().accountsStrict(await settleAccounts(again.order, seller)).signers([seller]).rpc();
    });

    it("config change does not affect existing orders", async () => {
      const { order } = await createOrder();
      await program.methods
        .updateConfig(configArgs({ buyerFeeBps: 500, sellerFeeBps: 500, releaseDelaySecs: new BN(86400) }), admin.publicKey, false)
        .accountsStrict({ admin: admin.publicKey, config: configPda, mint: usdc, treasury })
        .rpc();
      const before = await snap();
      await markDelivered(order);
      await program.methods.confirmReceived().accountsStrict(await settleAccounts(order, buyer)).signers([buyer]).rpc();
      assert.deepEqual(delta(before, await snap()), { buyer: 0, seller: 97_500_000, treasury: 5_000_000 });
      const c = await program.account.config.fetch(configPda);
      assert.equal(c.releaseDelaySecs.toNumber(), 86400);
    });
  });
});
