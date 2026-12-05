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
const OK = "https://luma.com/check-in/evt-SidesSampleT3?pk=g-Ab12Cd34Ef56Gh7";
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
  // 3-dic · "Show original QR": the crop of the original and the clean regenerated QR must carry the same bytes, byte for byte,
  // and the crop must not include the rest of the screenshot (seller's name / email). Screenshot with a dark "name" block.
  let extra = 0; const chk = (c, m) => { extra++; if (!c) fail++; console.log((c ? "ok   " : "FAIL ") + m); };
  const shot = (text, qrPx, f) => { const s = PNG.sync.read(Buffer.from(phone(text, qrPx, f).split(",")[1], "base64")); for (let y = 200; y < 260; y++) for (let x = 100; x < 900; x++) { const i = (y * s.width + x) * 4; s.data[i] = s.data[i + 1] = s.data[i + 2] = 20; } return { mime: "image/png", buf: PNG.sync.write(s) }; };
  for (const [name, text, px, f] of [["luma.com", OK, 330, 1], ["lu.ma kept as is (no normalisation)", OK.replace("luma.com", "lu.ma"), 330, 1], ["small QR in a big screenshot", OK, 200, 1], ["2x screenshot", OK, 330, 2]]) {
    const img = shot(text, px, f), d = Q.decode(img);
    const crop = Q.cropPng(d), regen = Q.regenPng(d.bytes);
    const dc = crop && Q.decode({ mime: "image/png", buf: crop }), dr = Q.decode({ mime: "image/png", buf: regen });
    chk(!!d.bytes && d.bytes.toString("latin1") === text, name + ": original screenshot decodes to the exact text");
    chk(!!crop && dc.bytes.equals(d.bytes) && dr.bytes.equals(d.bytes) && dc.bytes.equals(dr.bytes), name + ": crop and clean QR decode to identical bytes (" + (dr.bytes ? dr.bytes.length : 0) + " B)");
    const c = crop && PNG.sync.read(crop), W = PNG.sync.read(img.buf);
    chk(!!c && c.width < W.width * 0.6 && c.height < W.height * 0.3 && c.width <= 1100, name + ": crop is only the QR area (" + (c ? c.width + "x" + c.height : "-") + " of " + W.width + "x" + W.height + ")");
  }
  const old = Q.regenPng(Buffer.from(OK.replace("luma.com", "lu.ma"))); chk(Q.decode({ mime: "image/png", buf: old }).text === OK.replace("luma.com", "lu.ma"), "regenPng(bytes) keeps lu.ma (exact content)");
  console.log("TOTAL " + (cases.length + 1 + extra) + " FAILED " + fail); process.exit(fail ? 1 : 0);
})();
