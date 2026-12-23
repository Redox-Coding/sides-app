// /api/admin · Sides moderation + arbitration. Only Privy DIDs listed in the ADMIN_DIDS env var.
// GET ?view=summary|reports|disputes|users|custody|qr_review · ?view=case&id=<order> (v13: both sides' evidence, QR opens, histories)
//     ?view=listing_qr&id=<listing> (QR review: seller screenshot + clean regenerated QR)
// POST {action:"block", profile_id, reason} · {action:"unblock", profile_id}
//      {action:"report", id, status:"actioned"|"dismissed"} · {action:"remove_listing", listing_id, reason?}
//      {action:"delete_message", message_id} · {action:"custody_held", listing_id}
//      {action:"approve_listing", listing_id} · {action:"reject_listing", listing_id, reason?}   (QR review queue)
//      {action:"say", order_id, body}                              (message in the order chat as Sides)
//      {action:"resolve", order_id, seller_pct: 0..100 step 5}     (arbiter decision, on-chain)
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const nowIso = () => new Date().toISOString();
async function needAdmin(req) { const u = await A.requireUser(req, { allowBlocked: true }); if (!u.admin) throw A.err("forbidden", 403); return u; }
async function names(ids) { ids = [...new Set(ids.filter(x => A.UUID.test(String(x))))]; if (!ids.length) return {}; const r = await A.sb("profiles?id=in.(" + ids.join(",") + ")&select=id,display_name,email,blocked_at"); return Object.fromEntries((r || []).map(p => [p.id, p])); }
// Money that ended in Dentro's treasury because its owner's USDC account can't receive it: Dentro owes it until it's returned by hand
async function heldDebts() {
  const os = (await A.sb("orders?resolution->held=not.is.null&resolution->held_paid=is.null&select=id,resolution,closed_at&order=closed_at.asc&limit=50").catch(() => [])) || [];
  const cs = require("./_net").net().collateral ? (await A.sb("listings?collateral->held=not.is.null&collateral->held_paid=is.null&select=id,collateral&limit=50").catch(() => [])) || [] : [];
  return os.map(o => ({ kind: "order", id: o.id, held: o.resolution.held, sig: o.resolution.sig || null, at: o.closed_at })).concat(cs.map(l => ({ kind: "listing", id: l.id, held: l.collateral.held, sig: l.collateral.ret_sig || null, at: l.collateral.at || null })));
}
module.exports = async (req, res) => {
  try {
    await A.guard(req, "admin", 120, 60);
    const u = await needAdmin(req);
    if (req.method === "GET") {
      const v = A.q(req, "view") || "summary";
      if (v === "reports") {
        const r = await A.sb("reports?status=eq.open&select=*&order=created_at.asc&limit=200");
        const N = await names((r || []).map(x => x.reporter_id).concat((r || []).filter(x => x.target_type === "user").map(x => x.target_id)));
        for (const x of r || []) { x.reporter = N[x.reporter_id] ? N[x.reporter_id].display_name : "?"; if (x.target_type === "user" && N[x.target_id]) x.target_name = N[x.target_id].display_name;
          if (x.target_type === "message") { const m = (await A.sb("chat_messages?id=eq." + x.target_id + "&select=body,room,author_id,deleted_at"))[0]; x.target_text = m ? (m.deleted_at ? "(deleted)" : m.body.slice(0, 300)) : "(gone)"; x.target_author = m && m.author_id; }
          if (x.target_type === "listing") { const l = (await A.sb("listings?id=eq." + x.target_id + "&select=event_id,kind,side_id,tier,price_usdc,status,seller_id"))[0]; x.target_text = l ? C.itemName(l) + " · $" + l.price_usdc + " · " + l.status : "(gone)"; x.target_author = l && l.seller_id; } }
        return send(res, 200, { ok: true, reports: r || [] });
      }
      if (v === "disputes") {
        const r = await A.sb("orders?state=in.(issue,dispute)&select=id,listing_id,buyer_id,seller_id,price_usdc,fee_buyer_usdc,state,issue_at,dispute_at,dispute_reason,dispute_detail,escrow_order,review_due,evidence_due,claim_flag" + (require("./_net").net().collateral ? ",collateral" : "") + ",listing:listings(event_id,kind,side_id,tier)&order=dispute_at.asc.nullslast&limit=200"); // 5-dic: + seller collateral at stake
        const N = await names((r || []).flatMap(x => [x.buyer_id, x.seller_id]));
        for (const x of r || []) { x.item = x.listing ? C.itemName(x.listing) : "Order"; x.buyer = (N[x.buyer_id] || {}).display_name; x.seller = (N[x.seller_id] || {}).display_name;
          x.chat = ((await A.sb("chat_messages?room=eq.order:" + x.id + "&deleted_at=is.null&select=id,kind,body,author_id,created_at&order=id.asc&limit=100")) || []).map(m => ({ id: m.id, kind: m.kind, body: m.body, who: m.kind !== "user" ? m.kind : m.author_id === x.buyer_id ? "b" : m.author_id === x.seller_id ? "s" : "x", at: m.created_at })); }
        const hist = await A.sb("orders?resolution=not.is.null&select=id,price_usdc,resolution,dispute_at,closed_at,listing:listings(event_id,kind,side_id,tier)&order=closed_at.desc&limit=30");
        return send(res, 200, { ok: true, disputes: r || [], history: (hist || []).map(h => ({ id: h.id, price: +h.price_usdc, item: h.listing ? C.itemName(h.listing) : "", res: h.resolution, opened: h.dispute_at, closed: h.closed_at })), held: await heldDebts() });
      }
      if (v === "case") { // v13: everything Sides needs to decide one dispute
        const id = A.q(req, "id"); if (!A.UUID.test(String(id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
        const o = (await A.sb("orders?id=eq." + id + "&select=id,listing_id,buyer_id,seller_id,state,paid_at,dispute_at,release_at,review_due,evidence_due,claim_flag,event_id,listing:listings(id,qr_path,qr_orig_path,note,created_at,event_id,kind,side_id,tier)"))[0];
        if (!o) return send(res, 404, { ok: false, error: "not_found" });
        const img = async p => { if (!p) return null; const k = process.env.SUPABASE_SERVICE_ROLE_KEY; const rr = await fetch(process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + p.split("/").map(encodeURIComponent).join("/"), { headers: { apikey: k, authorization: "Bearer " + k } });
          if (!rr.ok) return null; const mime = (rr.headers.get("content-type") || "").split(";")[0]; if (!/^image\/(png|jpeg|webp)$/.test(mime)) return null; return "data:" + mime + ";base64," + Buffer.from(await rr.arrayBuffer()).toString("base64"); };
        const claims = (await A.sb("order_claims?order_id=eq." + id + "&select=role,kind,reason,body,photo_path,created_at&order=created_at.asc&limit=40")) || [];
        for (const c of claims) { c.photo = await img(c.photo_path); delete c.photo_path; }
        const opens = (await A.sb("qr_opens?order_id=eq." + id + "&select=at,client_at,source,ua&order=at.asc&limit=200")) || [];
        // complaint history of the buyer and dispute history of the seller (all orders, newest first)
        const bh = (await A.sb("orders?buyer_id=eq." + o.buyer_id + "&dispute_at=not.is.null&id=neq." + id + "&select=id,state,dispute_at,dispute_reason,resolution&order=dispute_at.desc&limit=30")) || [];
        const sh = (await A.sb("orders?seller_id=eq." + o.seller_id + "&state=in.(released,refunded,dispute)&select=id,state,dispute_at,resolution&order=created_at.desc&limit=100")) || [];
        const st = await A.statsFor([o.buyer_id, o.seller_id]);
        const outc = h => h.resolution ? (h.resolution.complaint || (h.resolution.to === "seller" && h.resolution.by !== "buyer" ? "lost" : h.resolution.to === "buyer" ? "won" : h.resolution.by === "buyer" ? "withdrawn" : "split")) : "open";
        return send(res, 200, { ok: true, case: { id: o.id, state: o.state, paid_at: o.paid_at, dispute_at: o.dispute_at, release_at: o.release_at, review_due: o.review_due, evidence_due: o.evidence_due, claim_flag: o.claim_flag,
          event_end: (t => t ? new Date(t).toISOString() : null)(C.refEnd(o.event_id, o.listing && o.listing.kind, o.listing && o.listing.side_id)), // side event: end of its day
          qr: await img(o.listing && o.listing.qr_path), qr_crop: o.listing && o.listing.qr_path ? await require("./_qr").cropFor(o.listing.id, o.listing.qr_orig_path).catch(() => null) : null, note: o.listing && o.listing.note, listed_at: o.listing && o.listing.created_at,
          claims, opens,
          buyer: { complaints: bh.map(h => ({ id: h.id, at: h.dispute_at, reason: h.dispute_reason, outcome: outc(h) })), lost: bh.filter(h => outc(h) === "lost").length, stats: st[o.buyer_id] || null },
          seller: { sales: sh.filter(h => h.state === "released").length, disputes: sh.filter(h => h.dispute_at).length, lost: sh.filter(h => h.dispute_at && h.resolution && h.resolution.to === "buyer").length, stats: st[o.seller_id] || null } } });
      }
      if (v === "users") {
        const s = A.q(req, "q");
        const filt = s ? (/^[0-9a-f-]{36}$/.test(s) ? "&id=eq." + s : "&display_name=ilike.*" + encodeURIComponent(s.replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 32)) + "*") : "";
        const r = await A.sb("profiles?select=id,display_name,email,solana_address,created_at,last_login_at,blocked_at,blocked_reason" + filt + "&order=created_at.desc&limit=100");
        return send(res, 200, { ok: true, users: r || [] });
      }
      if (v === "qr_review") { // listings the QR reviewer could not match automatically (oldest first)
        const r = await A.sb("listings?status=eq.review&select=id,event_id,kind,side_id,price_usdc,note,created_at,seller_id,qr_luma_evt,qr_check&order=created_at.asc&limit=100");
        const N = await names((r || []).map(x => x.seller_id)), st = await A.statsFor((r || []).map(x => x.seller_id));
        for (const x of r || []) { x.item = C.itemName(x); const p = N[x.seller_id] || {}; x.seller = p.display_name; x.seller_blocked = !!p.blocked_at; x.seller_stats = st[x.seller_id] || { u: 0, d: 0, sales: 0 };
          x.expected_evt = C.sideLuma(x.event_id, x.side_id); }
        return send(res, 200, { ok: true, listings: r || [] });
      }
      if (v === "listing_qr") {
        const id = A.q(req, "id"); if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
        const l = (await A.sb("listings?id=eq." + id + "&kind=eq.qr&select=id,qr_path,qr_orig_path"))[0];
        if (!l) return send(res, 404, { ok: false, error: "not_found" });
        const Q = require("./_qr");
        return send(res, 200, { ok: true, screenshot: l.qr_orig_path ? await Q.storageGet(l.qr_orig_path) : null, clean: l.qr_path ? await Q.storageGet(l.qr_path) : null });
      }
      if (v === "custody_file") { // 5-dic: the file a seller uploaded (flow B) that waits in custody "review" -> Admin looks at it
        const id = A.q(req, "id"); if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
        const l = (await A.sb("listings?id=eq." + id + "&kind=eq.transfer&select=id,event_id,custody,custody_reason,custody_check"))[0];
        if (!l) return send(res, 404, { ok: false, error: "not_found" });
        const ck = l.custody_check || {}, k = process.env.SUPABASE_SERVICE_ROLE_KEY, base = process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/";
        const files = [];
        for (const f of (ck.files || []).filter(x => String(x).startsWith("custody/" + l.id + "/")).slice(0, 3)) {
          const r = await fetch(base + f.split("/").map(encodeURIComponent).join("/"), { headers: { apikey: k, authorization: "Bearer " + k } }).catch(() => null);
          if (!r || !r.ok) continue; const mime = (r.headers.get("content-type") || "").split(";")[0];
          if (!/^(image\/(png|jpeg)|application\/pdf|application\/vnd\.apple\.pkpass)$/.test(mime)) continue;
          files.push({ path: f, mime, data: "data:" + mime + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64") });
        }
        return send(res, 200, { ok: true, reason: l.custody_reason || null, code: ck.code || null, profile: require("./_profiles").view(l.event_id), files });
      }
      if (v === "feedback") { // the Feedback tab (web/feedback.js), opt-in per app (api/_feedback.js)
        return send(res, 200, { ok: true, feedback: await require("./_feedback").adminList(req) });
      }
      if (v === "feedback_img") {
        return send(res, 200, { ok: true, image: await require("./_feedback").adminImage(req) });
      }
      if (v === "custody") {
        const cq = "listings?kind=eq.transfer&status=eq.active&order=created_at.asc&limit=100&select=id,event_id,tier,price_usdc,custody,created_at,seller_id";
        const r = await A.sb(cq + ",custody_reason,custody_check&custody=in.(send,check,review)").catch(e => { if (e.message === "db_error") return A.sb(cq + "&custody=in.(send,check)"); throw e; }); // schema_v16 or not
        const N = await names((r || []).map(x => x.seller_id)); for (const x of r || []) { x.seller = (N[x.seller_id] || {}).display_name; x.custody_email = require("./_net").custodyEmail(x.id); }
        return send(res, 200, { ok: true, listings: r || [] });
      }
      if (v === "transfers") { // 5-dic flow A: platform transfers Dentro must do (accept / send to buyer / send back)
        const F = require("./_flows"), K = require("./_custody");
        const ts = (await A.sb("custody_tasks?status=in.(pending,working,failed)&select=" + F.TCOLS + "&order=id.asc&limit=200")) || [];
        const ls = ts.length ? (await A.sb("listings?id=in.(" + [...new Set(ts.map(t => t.listing_id))].join(",") + ")&select=id,event_id,tier,kind,side_id,price_usdc,status,custody,seller_id,custody_platform,custody_check")) || [] : [];
        const LM = Object.fromEntries(ls.map(x => [x.id, x])), N = await names(ls.map(x => x.seller_id));
        for (const t of ts) { const l = LM[t.listing_id]; t.item = l ? C.itemName(l) : "?"; t.price = l ? +l.price_usdc : null; t.listing_status = l ? l.status : null; t.seller = l ? (N[l.seller_id] || {}).display_name : null;
          if (t.action === "claim" && l) { t.claim_link = await K.claimLink(Object.assign({ custody_flow: "platform" }, l)).catch(() => null); t.dentro_email = require("./_net").custodyEmail(l.id); }
          else if (l) t.platform_ref = (l.custody_check && l.custody_check.platform_ref) || null; }
        return send(res, 200, { ok: true, automation: F.automation("luma"), tasks: ts });
      }
      const cnt = async p => { const r = await A.sb(p + "&select=id&limit=1000"); return (r || []).length; };
      return send(res, 200, { ok: true, me: u.profile.display_name, summary: { open_reports: await cnt("reports?status=eq.open"), disputes: await cnt("orders?state=eq.dispute"), issues: await cnt("orders?state=eq.issue"), blocked: await cnt("profiles?blocked_at=not.is.null"), custody: await cnt("listings?kind=eq.transfer&custody=in.(check,review)&status=eq.active"), transfers: await cnt("custody_tasks?status=in.(pending,working,failed)").catch(() => 0), qr_review: await cnt("listings?status=eq.review") } });
    }
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method_not_allowed" });
    const b = A.body(req), act = b.action;
    if (act === "block" || act === "unblock") {
      if (!A.UUID.test(String(b.profile_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      if (b.profile_id === u.profile.id) return send(res, 400, { ok: false, error: "cannot_block_self" });
      const reason = act === "block" ? A.text(b.reason, 0, 200) : ""; if (reason === null) return send(res, 400, { ok: false, error: "bad_reason" });
      const r = await A.sb("profiles?id=eq." + b.profile_id + "&select=id,blocked_at", { method: "PATCH", body: act === "block" ? { blocked_at: nowIso(), blocked_reason: reason || "moderation" } : { blocked_at: null, blocked_reason: null }, headers: { prefer: "return=representation" } });
      if (!r || !r.length) return send(res, 404, { ok: false, error: "not_found" });
      return send(res, 200, { ok: true, profile: r[0] });
    }
    if (act === "report") {
      if (!A.UUID.test(String(b.id || "")) || !["actioned", "dismissed"].includes(b.status)) return send(res, 400, { ok: false, error: "bad_request" });
      const r = await A.sb("reports?id=eq." + b.id + "&select=id,status", { method: "PATCH", body: { status: b.status, handled_at: nowIso(), handled_by: u.profile.id }, headers: { prefer: "return=representation" } });
      return r && r.length ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, error: "not_found" });
    }
    if (act === "remove_listing") {
      if (!A.UUID.test(String(b.listing_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      const r = await A.sb("listings?id=eq." + b.listing_id + "&status=in.(active,reserved)&select=id,seller_id,status,kind,qr_path,qr_orig_path", { method: "PATCH", body: { status: "removed", removed_reason: "moderation", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      if (!r || !r.length) return send(res, 404, { ok: false, error: "not_found" });
      const td = await require("./listings").takeDown(r[0], "moderation", true); // the seller's ticket and collateral, and the offers' money, go back
      await require("./_inbox").notify(r[0].seller_id, "info", "Dentro took your listing down", (td.collateral ? "Your collateral is on its way back to your wallet. " : "") + (td.returned ? "Your ticket is back with you. " : "") + "Write to Dentro if you think it's a mistake.", "#orders", "mod:" + r[0].id);
      return send(res, 200, { ok: true, returned: td.returned, collateral: td.collateral });
    }
    if (act === "delete_message") {
      if (!/^\d{1,15}$/.test(String(b.message_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      const r = await A.sb("chat_messages?id=eq." + b.message_id + "&deleted_at=is.null&select=id", { method: "PATCH", body: { deleted_at: nowIso() }, headers: { prefer: "return=representation" } });
      return r && r.length ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, error: "not_found" });
    }
    if (act === "approve_listing" || act === "reject_listing") {
      if (!A.UUID.test(String(b.listing_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      const reason = act === "reject_listing" ? A.text(b.reason, 0, 200) : ""; if (reason === null) return send(res, 400, { ok: false, error: "bad_reason" });
      const l = (await A.sb("listings?id=eq." + b.listing_id + "&status=eq.review&select=id,qr_check"))[0];
      if (!l) return send(res, 404, { ok: false, error: "not_found" });
      const chk = Object.assign({}, l.qr_check || {}, { review: { decision: act === "approve_listing" ? "approved" : "rejected", reason: reason || null, by: u.profile.display_name, at: nowIso() } });
      const body = act === "approve_listing" ? { status: "active", qr_verdict: "approved" } : { status: "removed", removed_reason: "review_rejected" };
      try {
        const r = await A.sb("listings?id=eq." + l.id + "&status=eq.review&select=id,status", { method: "PATCH", body: Object.assign(body, { qr_check: chk, reviewed_at: nowIso(), reviewed_by: u.profile.id, updated_at: nowIso() }), headers: { prefer: "return=representation" } });
        return r && r.length ? send(res, 200, { ok: true, listing: r[0] }) : send(res, 404, { ok: false, error: "not_found" });
      } catch (e) { if (e.message === "conflict") return send(res, 409, { ok: false, error: "qr_duplicate" }); throw e; }
    }
    if (act === "custody_held") {
      if (!A.UUID.test(String(b.listing_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      // 4-dic: with automatic custody this is only for emails the pipeline left in "review" (an admin looked at the evidence)
      const r = await A.sb("listings?id=eq." + b.listing_id + "&kind=eq.transfer&custody=in.(send,check,review)&select=id", { method: "PATCH", body: { custody: "held", custody_reason: null, updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      return r && r.length ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, error: "not_found" });
    }
    if (act === "transfer_done" || act === "transfer_failed" || act === "transfer_retry") { // 5-dic flow A, Admin › Transfers
      const F = require("./_flows"), tid = Number(b.task_id); if (!(tid > 0)) return send(res, 400, { ok: false, error: "bad_id" });
      const who = String(u.profile.display_name || "admin");
      const t = act === "transfer_done" ? await F.completeTask(tid, who) : act === "transfer_retry" ? await F.retryTask(tid) : await F.failTask(tid, who, A.text(b.reason, 0, 300) || "failed");
      return t ? send(res, 200, { ok: true, task: t }) : send(res, 409, { ok: false, error: "task_changed" });
    }
    if (act === "feedback_status") {
      await require("./_feedback").adminStatus(b);
      return send(res, 200, { ok: true });
    }
    if (act === "held_paid") { // the money Dentro was holding for somebody has been returned by hand (sig = that transaction)
      const order = b.kind !== "listing", id = String(b.id || ""), sig = String(b.sig || "").trim();
      if (!A.UUID.test(id) || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) return send(res, 400, { ok: false, error: "bad_request" });
      const t = order ? "orders" : "listings", col = order ? "resolution" : "collateral", r = ((await A.sb(t + "?id=eq." + id + "&select=id," + col)) || [])[0];
      if (!r || !r[col] || !r[col].held) return send(res, 404, { ok: false, error: "not_found" });
      await A.sb(t + "?id=eq." + id, { method: "PATCH", body: { [col]: Object.assign({}, r[col], { held_paid: { sig, by: u.profile.display_name, at: nowIso() } }) } });
      return send(res, 200, { ok: true });
    }
    if (act === "say") {
      if (!A.UUID.test(String(b.order_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      const t = A.text(b.body, 1, 1000); if (t === null) return send(res, 400, { ok: false, error: "bad_body" });
      await A.sb("chat_messages", { method: "POST", body: { room: "order:" + b.order_id, body: t, kind: "sides", author_id: u.profile.id } });
      return send(res, 201, { ok: true });
    }
    if (act === "resolve") {
      const X = require("./_chain"), O = require("./orders");
      if (!A.UUID.test(String(b.order_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      const pct = Number(b.seller_pct);
      if (!Number.isInteger(pct) || pct < 0 || pct > 100 || pct % 5) return send(res, 400, { ok: false, error: "bad_pct" });
      const o = (await A.sb("orders?id=eq." + b.order_id + "&select=id,state,escrow_order,buyer_wallet,seller_wallet,dispute_at,sigs,listing_id"))[0];
      if (!o || !["dispute", "issue", "paid"].includes(o.state)) return send(res, 409, { ok: false, error: "not_in_dispute" }); // "issue" is frozen on-chain too
      const on = await X.readOrder(o.escrow_order);
      if (!on || on.status !== "disputed") return send(res, 409, { ok: false, error: o.state === "paid" ? "not_in_dispute" : "escrow_not_disputed" });
      if (o.state === "paid") { await O.adoptDispute(o.id); return send(res, 409, { ok: false, error: "complaint_just_opened" }); } // frozen outside Dentro: the seller has to be able to answer first
      const cfg = await X.config(), arb = X.key("SIDES_ARBITER_KEY");
      // 22-dic: with collateral, the seller has 72 h to answer before a decision can take part of it (the mainnet contract enforces it)
      const until = on.release_at + 3 * 86400; // disputed: release_at = when the complaint was opened
      if (X.net().main && pct < 100 && Date.now() / 1000 < until && await X.readBond(X.bondOrderPda(o.escrow_order))) return send(res, 409, { ok: false, error: "seller_can_still_answer", until: new Date(until * 1000).toISOString() });
      const bps = Buffer.alloc(2); bps.writeUInt16LE(pct * 100);
      const full = Object.assign({}, o, { mint: on.mint, treasury: on.treasury, rent_payer: on.rent_payer });
      // 6-dic review: the program only pays to the buyer's / seller's USDC ATA -> create both if missing (a buyer who closed theirs still gets the refund)
      const sig = await X.serverTx([...await X.ixAtas(cfg.operator, on.mint, [o.seller_wallet, o.buyer_wallet]), X.ixSettle(cfg, "resolve_dispute", arb.publicKey, full, bps)], [arb]);
      const st = await X.waitSig(sig, 18000);
      if (st === "failed") return send(res, 502, { ok: false, error: "tx_failed", url: X.explorer(sig) });
      // Audit 2026-12-03: Supabase only records the decision once it is confirmed on-chain. If it is still confirming, the
      // case stays open here; the escrow executor (api/_escrow_sweep.js) reads the OrderSettled event and closes it, and if
      // the transaction was dropped the escrow is still disputed and the admin can decide again.
      if (st !== "confirmed") return send(res, 202, { ok: true, state: o.state, sig, url: X.explorer(sig), confirming: true });
      const to = pct === 0 ? "buyer" : pct === 100 ? "seller" : "split";
      await A.sb("orders?id=eq." + o.id + "&state=in.(dispute,issue)", { method: "PATCH", body: { state: pct === 0 ? "refunded" : "released", closed_at: nowIso(), updated_at: nowIso(), resolution: { to, pct, by: u.profile.display_name, at: nowIso(), sig, complaint: pct === 100 ? "lost" : pct === 0 ? "won" : "split" }, sigs: (o.sigs || []).concat([{ k: "resolve", sig, st: "confirmed", at: nowIso() }]) } });
      if (pct === 0) await require("./_custody").returnToSeller(o.listing_id, "refunded", o.id).catch(() => null); // 4-dic: the held ticket goes back to the seller
      await require("./_collateral").onSettled(o.id, "arbiter_resolved", pct * 100, sig).catch(() => null); // 5-dic: seller's collateral (if any)
      await O.chatSys("order:" + o.id, "Dentro decision: " + (to === "split" ? pct + "% to the seller, the rest back to the buyer." : to === "buyer" ? "full refund to the buyer (no fees)." : "the seller is paid."), "sides");
      await O.chatSys("order:" + o.id, "Dispute resolved");
      const held = await require("./_escrow_sweep").noteHeld(o, sig); // part of it may be with Dentro instead of with its owner
      return send(res, 200, { ok: true, state: pct === 0 ? "refunded" : "released", sig, url: X.explorer(sig), confirming: false, held: held || undefined });
    }
    send(res, 400, { ok: false, error: "bad_action" });
  } catch (e) { A.fail(res, e); }
};
