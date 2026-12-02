// Offline test of the QR reviewer (no secrets, no network except an optional Luma name lookup).
// Usage: node tools/probar_revisor_qr.js   -> prints one line per case and exits 1 if any case fails.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test";
const A = require("../api/_auth");
let DUP = []; A.sb = async p => (p.startsWith("listings?qr_hash") ? DUP : []);
const Q = require("../api/_qr"), L = require("../api/listings");
const { PNG } = require("pngjs");
const du = (t, s) => "data:image/png;base64," + Q.regenPng(t, s || 6).toString("base64");
function phone(text, qrPx, f) { // 1170x2532 "screenshot" with the QR in the middle, optionally scaled by f
  const q = PNG.sync.read(Q.regenPng(text, 4)), W = Math.round(1170 * (f || 1)), H = Math.round(2532 * (f || 1)), o = new PNG({ width: W, height: H }), k = qrPx * (f || 1) / q.width;
  o.data.fill(240); const ox = Math.round((W - qrPx * (f || 1)) / 2), oy = Math.round(H * .35);
  for (let y = 0; y < Math.round(qrPx * (f || 1)); y++) for (let x = 0; x < Math.round(qrPx * (f || 1)); x++) { const s = (Math.floor(y / k) * q.width + Math.floor(x / k)) * 4, d = ((oy + y) * W + ox + x) * 4; o.data[d] = o.data[d + 1] = o.data[d + 2] = q.data[s]; }
  for (let i = 3; i < o.data.length; i += 4) o.data[i] = 255;
  return "data:image/png;base64," + PNG.sync.write(o).toString("base64");
}
const OK = "https://luma.com/check-in/evt-SidesSampleT3?pk=g-Ab12Cd34Ef";
const cases = [
  ["match", { qr: phone(OK, 330) }, "t3", [], r => r.ok && r.verdict === "match"],
  ["lu.ma normalised", { qr: du(OK.replace("luma.com", "lu.ma")) }, "t3", [], r => r.ok && r.verdict === "match"],
  ["side without Luma id -> review", { qr: du(OK) }, "t4", [], r => r.ok && r.verdict === "review" && r.reason === "side_without_luma_id"],
  ["odd link -> review", { qr: du(OK + "&utm=x") }, "t3", [], r => r.ok && r.verdict === "review" && r.reason === "extra_params"],
  ["wrong event", { qr: du("https://luma.com/check-in/evt-OtherEvent123?pk=g-1234") }, "t3", [], r => !r.ok && r.body.error === "qr_wrong_event"],
  ["other domain", { qr: du("https://example.com/check-in/evt-SidesSampleT3?pk=g-1") }, "t3", [], r => !r.ok && r.body.error === "qr_not_luma"],
  ["Luma page, not check-in", { qr: du("https://luma.com/agents-hack-night") }, "t3", [], r => !r.ok && r.body.error === "qr_not_checkin"],
  ["no QR", { qr: phone("x", 0) }, "t3", [], r => !r.ok && r.body.error === "qr_unreadable"],
  ["reduced screenshot", { qr: phone(OK, 330, .22) }, "t3", [], r => !r.ok && r.body.error === "qr_too_small"],
  ["client text mismatch", { qr: du(OK), qr_text: "https://luma.com/check-in/evt-SidesSampleT3?pk=g-other" }, "t3", [], r => !r.ok && r.body.error === "qr_mismatch"],
  ["duplicate (mine, live)", { qr: du(OK) }, "t3", [{ id: "a", seller_id: "me", status: "active" }], r => !r.ok && r.body.error === "qr_duplicate_mine"],
  ["duplicate (sold)", { qr: du(OK) }, "t3", [{ id: "a", seller_id: "me", status: "sold" }], r => !r.ok && r.body.error === "qr_duplicate"],
  ["duplicate (other seller)", { qr: du(OK) }, "t3", [{ id: "a", seller_id: "x", status: "review" }], r => !r.ok && r.body.error === "qr_duplicate"],
];
(async () => {
  let fail = 0;
  for (const [n, b, side, dup, ok] of cases) { DUP = dup; const r = await L.reviewQr(b, "token27", side, "me"); const good = ok(r); if (!good) fail++; console.log((good ? "ok   " : "FAIL ") + n + (good ? "" : " -> " + JSON.stringify(r.ok ? { verdict: r.verdict, reason: r.reason } : r.body))); }
  const clean = Q.decode({ mime: "image/png", buf: Q.regenPng(OK) }); const g = clean.text === OK; if (!g) fail++; console.log((g ? "ok   " : "FAIL ") + "regenerated QR decodes to the same content");
  console.log("TOTAL " + (cases.length + 1) + " FAILED " + fail); process.exit(fail ? 1 : 0);
})();
