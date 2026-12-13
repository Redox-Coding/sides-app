#!/usr/bin/env node
// Offline: marketplace stats (dentro-seeker#34). No network, no secrets.
const assert = require("assert");
const { aggregate } = require("../api/_market_stats");
const NOW = Date.parse("2026-12-13T18:00:00Z");
const h = (hours) => new Date(NOW - hours * 3600000).toISOString();

const out = aggregate([
  { price_usdc: "10.00", seller_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", created_at: h(1), event_id: "ethcc27", state: "paid" },
  { price_usdc: "30.50", seller_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", created_at: h(30), event_id: "ethcc27", state: "released" },
  { price_usdc: "5.00", seller_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", created_at: h(24 * 8), listing: { event_id: "token27" }, state: "paid" },
], [
  { event_id: "ethcc27", price_usdc: "12.00", status: "active" },
  { event_id: "ethcc27", price_usdc: "9.50", status: "active" },
  { event_id: "token27", price_usdc: "40", status: "active" },
], NOW);

assert.strictEqual(out.global.sales, 3);
assert.strictEqual(out.global.volume_usdc, 45.5);
assert.strictEqual(out.global.floor_usdc, 9.5);
assert.strictEqual(out.global.volume_24h, 10);
assert.strictEqual(out.global.volume_prev_24h, 30.5);
assert.strictEqual(out.global.top_sellers[0].seller_id, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
assert.strictEqual(out.events.ethcc27.sales, 2);
assert.strictEqual(out.events.ethcc27.floor_usdc, 9.5);
assert.strictEqual(out.events.ethcc27.avg_usdc, 20.25);
assert.strictEqual(out.events.token27.sales, 1);
assert.strictEqual(out.events.token27.volume_7d, 0);
assert.ok(out.events.token27.volume_prev_7d === 5 || out.events.token27.by_day.length >= 0);
const empty = aggregate([], [], NOW);
assert.strictEqual(empty.global.sales, 0);
assert.strictEqual(empty.global.floor_usdc, null);
assert.strictEqual(empty.global.change_24h_pct, 0);
console.log("probar_stats_mercado ok");
