#!/usr/bin/env node
// Offline: points ledger rules (dentro-seeker#32). No network, no secrets.
const assert = require("assert");
const P = require("../api/_points");
const BUY = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SEL = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const base = {
  id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  state: "released", price_usdc: "25.90",
  buyer_id: BUY, seller_id: SEL,
  buyer_wallet: "BuyerWallet111", seller_wallet: "SellerWallet222",
  resolution: null,
};

const both = P.awardsFor(base, new Set(), 0);
assert.strictEqual(both.length, 2);
assert.strictEqual(both[0].points, 25);
assert.strictEqual(both[0].reason, "purchase");
assert.strictEqual(both[1].reason, "sale");
assert.strictEqual(both[1].points, 25);

assert.strictEqual(P.awardsFor(Object.assign({}, base, { state: "refunded" }), new Set(), 0).length, 0);
assert.strictEqual(P.awardsFor(Object.assign({}, base, { state: "paid" }), new Set(), 0).length, 0);
assert.strictEqual(P.awardsFor(Object.assign({}, base, { buyer_wallet: "Same", seller_wallet: "same" }), new Set(), 0).length, 0);
assert.strictEqual(P.awardsFor(Object.assign({}, base, { buyer_id: SEL, seller_id: SEL }), new Set(), 0).length, 0);
assert.strictEqual(P.awardsFor(base, new Set(), 0, { profiles: [{ id: BUY, email: "a@x" }, { id: SEL, email: "A@x" }] }).length, 0);

const lost = P.awardsFor(Object.assign({}, base, { resolution: { to: "seller", complaint: "lost" } }), new Set(), 0);
assert.strictEqual(lost.length, 1);
assert.strictEqual(lost[0].reason, "sale");
assert.strictEqual(P.awardsFor(Object.assign({}, base, { resolution: { to: "split" } }), new Set(), 0).length, 0);
assert.strictEqual(P.awardsFor(Object.assign({}, base, { resolution: { to: "buyer" } }), new Set(), 0).length, 0);

const capped = P.awardsFor(base, new Set(), 190);
assert.strictEqual(capped.reduce((s, r) => s + r.points, 0), 10);
const again = P.awardsFor(base, new Set([base.id + "|" + BUY + "|purchase", base.id + "|" + SEL + "|sale"]), 0);
assert.strictEqual(again.length, 0);
assert.strictEqual(P.floorPoints("0.40"), 0);
assert.strictEqual(P.WEEK_CAP, 200);
assert.strictEqual(P.DAILY, 5);
// Attending (dentro-seeker#33)
const ev = Object.assign({}, base, { event_id: "breakpoint27" });
const att = P.attendFor(ev, false);
assert.strictEqual(att.reason, "attend");
assert.strictEqual(att.points, P.ATTEND);
assert.strictEqual(att.profile_id, BUY);
assert.strictEqual(att.pair_key, "ev:breakpoint27");
assert.strictEqual(P.attendFor(ev, true), null);
assert.strictEqual(P.attendFor(base, false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { event_id: "bad id;" }), false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { state: "paid" }), false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { resolution: { to: "seller", complaint: "lost" } }), false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { resolution: { to: "buyer" } }), false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { buyer_wallet: "Same", seller_wallet: "same" }), false), null);
assert.strictEqual(P.attendFor(Object.assign({}, ev, { resolution: { to: "seller", why: "auto_released" } }), false).points, 10);
assert.strictEqual(P.ATTEND, 10);
console.log("probar_puntos ok");
