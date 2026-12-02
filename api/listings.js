// /api/listings
// GET                    -> active listings, public fields + seller {id,name,since,u,d,sales}  [?event=<id>]
// GET ?mine=1            -> your listings (auth)
// POST {client_id,event_id,kind,side_id|tier,price,currency?,note?,qr?}  -> create (auth); idempotent per client_id.
//      v12: currency = USD|EUR|AED|GBP -> price is in that currency (stored as price_fiat); price_usdc is the CoinGecko
//      equivalent at publish time and is recomputed live when someone buys.
//      qr = data URL (png/jpeg/webp, <= 1.2 MB) for side-event QRs: stored in a PRIVATE bucket, only the buyer gets it.
// PATCH ?id= {custody:"check"} -> seller says the ticket was sent to Sides custody
// DELETE ?id=<uuid>      -> remove your listing (only if not sold)
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const COLS = "id,client_id,event_id,kind,side_id,tier,price_usdc,currency,price_fiat,custody,status,note,created_at,reserved_until";
const G = require("./_coingecko");
const CURS = ["USD", "EUR", "AED", "GBP"];
// v13 new-seller limits (exploration values, Redox reviews numbers later): until 3 completed sales, max 150 USDC per listing and 3 live listings.
const NEW_SELLER = { sales: 3, maxPrice: 150, maxLive: 3 };
const nowIso = () => new Date().toISOString();
const IMG = { "image/png": [0x89, 0x50, 0x4e, 0x47], "image/jpeg": [0xff, 0xd8, 0xff], "image/webp": [0x52, 0x49, 0x46, 0x46] };
function parseImage(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100 || buf.length > 1.2e6) return null;
  const sig = IMG[m[1]]; if (!sig.every((b, i) => buf[i] === b)) return null;
  if (m[1] === "image/webp" && buf.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  return { mime: m[1], buf };
}
async function storagePut(path, img) {
  const url = process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + path, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(url, { method: "POST", headers: { apikey: k, authorization: "Bearer " + k, "content-type": img.mime, "x-upsert": "true" }, body: img.buf });
  if (!r.ok) throw A.err("upload_failed", 502);
}
async function publicList(evq) {
  const live = "or=(status.eq.active,and(status.eq.reserved,reserved_until.lt." + nowIso() + "))";
  const rows = await A.sb("listings?" + live + (evq ? "&event_id=eq." + evq : "") + "&select=" + COLS + ",seller_id,seller:profiles(id,display_name,created_at,blocked_at)&order=created_at.desc&limit=300");
  const ok = (rows || []).filter(r => r.seller && !r.seller.blocked_at);
  const st = await A.statsFor(ok.map(r => r.seller_id));
  return ok.map(r => { const s = r.seller; delete r.seller_id; delete r.reserved_until; r.status = "active";
    r.seller = Object.assign(A.pubUser(s), st[s.id] || { u: 0, d: 0, sales: 0 }); return r; });
}
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      if (A.q(req, "mine")) {
        await A.guard(req);
        const { profile } = await A.requireUser(req, { allowBlocked: true });
        const rows = await A.sb("listings?seller_id=eq." + profile.id + "&status=neq.removed&select=" + COLS + ",payout_wallet,qr_path&order=created_at.desc&limit=200");
        for (const r of rows || []) { r.has_qr = !!r.qr_path; delete r.qr_path; }
        return send(res, 200, { ok: true, listings: rows || [] });
      }
      await A.guard(req, "listings_get", 300, 60);
      const evq = A.q(req, "event");
      if (evq && !C.ev(evq)) return send(res, 400, { ok: false, error: "bad_event" });
      return send(res, 200, { ok: true, listings: await publicList(evq) }, "public, s-maxage=5, stale-while-revalidate=20");
    }
    if (req.method === "POST") {
      await A.guard(req, "listings_post", 200, 3600);
      const { profile } = await A.requireUser(req);
      const b = A.body(req);
      const kind = b.kind === "transfer" ? "transfer" : b.kind === "qr" ? "qr" : null;
      const pr = Number(b.price), cur = b.currency === undefined || b.currency === null || b.currency === "" ? null : String(b.currency).toUpperCase();
      if (cur !== null && !CURS.includes(cur)) return send(res, 400, { ok: false, error: "bad_currency" });
      const fiat = Math.round(pr * 100) / 100;
      let price = fiat;
      if (cur && Number.isFinite(pr) && fiat >= 1 && fiat <= 40000) price = Math.round(fiat / (await G.usdcRates())[cur.toLowerCase()] * 100) / 100;
      const e = C.ev(String(b.event_id || ""));
      if (!kind || !e || !Number.isFinite(pr) || !(fiat >= 1) || !(price >= 1 && price <= 10000) || (b.client_id !== undefined && b.client_id !== null && !A.ID.test(String(b.client_id))))
        return send(res, 400, { ok: false, error: "bad_listing" });
      const note = A.text(b.note, 0, 280); if (note === null) return send(res, 400, { ok: false, error: "bad_note" });
      if (!profile.solana_address) return send(res, 409, { ok: false, error: "no_wallet" });
      const row = { seller_id: profile.id, client_id: b.client_id ? String(b.client_id) : null, event_id: String(b.event_id), kind, price_usdc: price, currency: cur, price_fiat: cur ? fiat : null, payout_wallet: profile.solana_address, note: note || null, updated_at: nowIso() };
      let img = null;
      if (kind === "qr") {
        if (!C.hasSide(row.event_id, String(b.side_id || ""))) return send(res, 400, { ok: false, error: "bad_side" });
        row.side_id = String(b.side_id);
        img = parseImage(b.qr); if (!img) return send(res, 400, { ok: false, error: "bad_qr_image" });
      } else {
        if (e.sideOnly) return send(res, 400, { ok: false, error: "tickets_not_sold_for_this_event" });
        const t = String(b.tier || ""); if (!e.tiers.includes(t)) return send(res, 400, { ok: false, error: "bad_tier" });
        row.tier = t; row.custody = "send";
      }
      await A.limit("u:" + profile.id + ":listings", 15, 3600); // counted only for valid requests
      // live listings cap per user (anti-spam)
      const live = await A.sb("listings?seller_id=eq." + profile.id + "&status=in.(active,reserved)&select=id&limit=51");
      if ((live || []).length >= 50) return send(res, 429, { ok: false, error: "too_many_listings" });
      // v13: new sellers (fewer than NEW_SELLER.sales completed sales) have a price cap and few live listings, so a fake QR can't cost much
      const sales = ((await A.statsFor([profile.id]))[profile.id] || {}).sales || 0;
      if (sales < NEW_SELLER.sales) {
        if (price > NEW_SELLER.maxPrice) return send(res, 409, { ok: false, error: "new_seller_price_cap", max: NEW_SELLER.maxPrice, sales_needed: NEW_SELLER.sales });
        if ((live || []).length >= NEW_SELLER.maxLive) return send(res, 409, { ok: false, error: "new_seller_listing_cap", max: NEW_SELLER.maxLive, sales_needed: NEW_SELLER.sales });
      }
      if (row.client_id) { const ex = await A.sb("listings?seller_id=eq." + profile.id + "&client_id=eq." + row.client_id + "&select=" + COLS); if (ex && ex[0]) return send(res, 200, { ok: true, listing: ex[0], existing: true }); }
      const out = await A.sb("listings?select=" + COLS, { method: "POST", body: row, headers: { prefer: "return=representation" } });
      const l = out && out[0];
      if (img) { const path = l.id + (img.mime === "image/png" ? ".png" : img.mime === "image/webp" ? ".webp" : ".jpg"); await storagePut(path, img); await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { qr_path: path } }); }
      return send(res, 201, { ok: true, listing: l });
    }
    if (req.method === "PATCH") {
      await A.guard(req, "listings_patch", 30, 60);
      const { profile } = await A.requireUser(req);
      const id = A.q(req, "id"); if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      const b = A.body(req);
      if (b.custody !== "check") return send(res, 400, { ok: false, error: "bad_update" });
      const out = await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&kind=eq.transfer&custody=eq.send&select=" + COLS, { method: "PATCH", body: { custody: "check", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      if (!out || !out.length) return send(res, 404, { ok: false, error: "not_found" });
      return send(res, 200, { ok: true, listing: out[0] });
    }
    if (req.method === "DELETE") {
      await A.guard(req, "listings_del", 30, 60);
      const { profile } = await A.requireUser(req);
      const id = A.q(req, "id");
      if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      const out = await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&status=eq.active&select=id,status", { method: "PATCH", body: { status: "removed", removed_reason: "seller", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      if (!out || !out.length) return send(res, 404, { ok: false, error: "not_found_or_sold" });
      return send(res, 200, { ok: true, listing: out[0] });
    }
    send(res, 405, { ok: false, error: "method_not_allowed" });
  } catch (e) { A.fail(res, e); }
};
module.exports.parseImage = parseImage;
module.exports.NEW_SELLER = NEW_SELLER;
