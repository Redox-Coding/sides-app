/* Dentro test app · Feedback status page (#feedback-status). 10-dic (Redox, encargo B): FEEDBACK.html is refused as a Telegram
   attachment, so the team reads the state of every feedback here, from the phone: its screenshot(s), its status (the line the team
   keeps in FEEDBACK.md, copied to the test DB by the server job) and a "Try it" button to the Test guide point it came from.
   Test app only (window.SIDES_NET.feedback) and only for Dentro's admin account(s): the list comes from Admin › Feedback
   (api/admin.js view=feedback, admin-only). No IP, device or account ids are shown. */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.feedback) return;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = (p, o) => RealUI.call(p, o || {});
const isAdmin = () => { try { return !!(S.user && S.user.real && S.user.admin); } catch (_) { return false; } };
const signed = () => { try { return !!(S.user && S.user.real); } catch (_) { return false; } };
const ST = s => { const t = String(s || "").toLowerCase(); return /^aplicado|applied/.test(t) ? "ok" : /🔁/.test(t) ? "re" : /^duda|🙋/.test(t) ? "q" : "p"; };
const LAB = { ok: "✅ Applied", re: "🔁 Being redone", q: "🙋 Question", p: "⏳ Pending" };
const KIND = { bug: "🐞 Bug", idea: "💡 Idea", text: "✏️ Text" };
let ALL = null, FIL = "all", BUSY = false;
const css = document.createElement("style");
css.textContent = "#fsBody .fsc{border:1px solid var(--bd,#2a2a33);border-radius:16px;padding:12px;margin-top:12px;background:var(--bg2,#18181d)}#fsBody .fst{font-size:13px;border-radius:99px;padding:2px 10px;font-weight:700}"
  + "#fsBody .fst.p{background:rgba(242,193,78,.15);color:#f2c14e}#fsBody .fst.ok{background:rgba(94,234,212,.15);color:#5eead4}#fsBody .fst.q,#fsBody .fst.re{background:rgba(167,139,250,.18);color:#c4b5fd}"
  + "#fsBody .fsimg img{display:block;max-width:100%;border-radius:10px;border:1px solid var(--bd2,#333);margin-top:8px}#fsBody .fsimg button,#fsBody .fsb button,#fsBody .fsb a{min-height:44px}"
  + "#fsBody .fsf{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}#fsBody .fsf button{min-height:44px;border-radius:99px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:14px;padding:0 14px;cursor:pointer}#fsBody .fsf button.on{background:#f2c14e;color:#1a1408;border-color:#f2c14e;font-weight:700}"
  + "#fsBody .fstx{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px}#fsBody .fsb{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}";
document.head.appendChild(css);
function ensure() {
  if (document.getElementById("s-fbstatus")) return;
  const s = document.createElement("section"); s.id = "s-fbstatus"; s.innerHTML = '<div id="fsBody"></div>';
  const ref = document.getElementById("s-u"); ref.parentNode.insertBefore(s, ref);
}
const on = () => (location.hash || "").split("/")[0] === "#feedback-status";
function head(extra) { return '<a href="#market" class="back"><i class=i-left></i>Back</a><h1 style="margin:14px 0 0">Feedback status</h1><div class="small mut" style="white-space:normal">Test app · what the team sent with the golden bubble and what happened to each one. ' + (extra || "") + "</div>"; }
function card(f) {
  const c = f.status === "done" && !f.state_text ? "ok" : ST(f.state_text), pr = /PR #(\d+)/.exec(f.state_text || ""), shots = (f.has_image ? 1 : 0) + (f.extra || 0);
  const u = (() => { try { const x = new URL(f.url); return x.origin === location.origin ? x.pathname + x.search + x.hash : ""; } catch (_) { return ""; } })();
  return '<div class="fsc" id="fs-' + esc(f.id) + '"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="fst ' + c + '">' + LAB[c] + "</span>" + (pr ? '<span class="small mut">PR #' + pr[1] + "</span>" : "")
    + '<span class="small mut" style="margin-left:auto">' + esc(new Date(f.created_at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + "</span></div>"
    + '<div class="small" style="margin-top:6px"><b>' + esc(f.visitor ? "Visitor" : (f.user_name || "User")) + "</b> · " + esc(f.screen || "?") + (f.kind ? " · " + KIND[f.kind] : "") + (f.priority ? " · priority " + esc(f.priority) : "") + (f.point ? " · 🧪 " + esc(f.point) : "") + (f.has_audio ? " · 🎙 voice" : "") + "</div>"
    + '<div class="fstx">' + esc(f.body || "(only the marked screenshot)") + "</div>"
    + (f.state_text && c !== "p" ? '<div class="small mut" style="margin-top:6px;overflow-wrap:anywhere">' + esc(String(f.state_text).slice(0, 300)) + "</div>" : "")
    + '<div class="fsimg" data-fsimg="' + esc(f.id) + '" data-n="' + shots + '">' + (shots ? '<button class="btn sec" data-fsload="' + esc(f.id) + '">Show ' + (shots > 1 ? shots + " screenshots" : "screenshot") + "</button>" : '<div class="small mut">No screenshot</div>') + "</div>"
    + '<div class="fsb">' + (f.point && window.SidesGuide ? '<button class="btn" data-gpgo="go:' + esc(f.point) + '">Try it ▸</button>' : u ? '<a class="btn" href="' + esc(u) + '">Try it ▸</a>' : "") + "</div></div>";
}
function draw() {
  const b = document.getElementById("fsBody"); if (!b || !on()) return;
  if (!signed()) { b.innerHTML = head("") + '<div class="small" style="margin-top:14px">Sign in with the team\'s admin account to see it.</div><button class="btn" style="margin-top:10px" data-acct="1">Sign in</button>'; return; }
  if (!isAdmin()) { b.innerHTML = head("") + '<div class="small" style="margin-top:14px">Only Dentro\'s admin account sees everyone\'s feedback. Your own: <button class="btn sec" data-fsmine="1">My feedback</button></div>'; return; }
  if (!ALL) { b.innerHTML = head("") + '<div class="small mut" style="margin-top:14px">Loading…</div>'; load(); return; }
  const n = k => ALL.filter(f => (f.status === "done" && !f.state_text ? "ok" : ST(f.state_text)) === k).length;
  const L = ALL.filter(f => FIL === "all" || (f.status === "done" && !f.state_text ? "ok" : ST(f.state_text)) === FIL || (FIL === "q" && ST(f.state_text) === "re"));
  b.innerHTML = head(ALL.length + " in total · " + n("p") + " pending · " + n("ok") + " applied · " + (n("q") + n("re")) + " with a question or being redone.")
    + '<div class="fsf" role="group" aria-label="Show">' + [["all", "All"], ["p", "⏳ Pending"], ["ok", "✅ Applied"], ["q", "🙋 Questions"]].map(([k, t]) => '<button data-fsfil="' + k + '" class="' + (FIL === k ? "on" : "") + '" aria-pressed="' + (FIL === k) + '">' + t + "</button>").join("") + '<button data-fsre="1" aria-label="Reload">↻</button></div>'
    + (L.length ? L.map(card).join("") : '<div class="small mut" style="margin-top:14px">Nothing here.</div>');
}
async function load() {
  if (BUSY) return; BUSY = true;
  try { const j = await api("/api/admin?view=feedback&status=all", { auth: "need" }); ALL = j.feedback || []; }
  catch (e) { ALL = null; const b = document.getElementById("fsBody"); if (b) b.innerHTML = head("") + '<div class="small" style="color:var(--neg);margin-top:14px">Couldn\'t load · ' + esc(e.message) + "</div>"; BUSY = false; return; }
  BUSY = false; draw();
}
async function imgs(id, box) {
  const n = +box.dataset.n || 1; box.innerHTML = '<div class="small mut">Loading…</div>'; let h = "";
  for (let i = 0; i < n; i++) { try { const j = await api("/api/admin?view=feedback_img&id=" + encodeURIComponent(id) + "&n=" + i, { auth: "need" }); h += '<img alt="Screenshot ' + (i + 1) + ' sent with this feedback" src="' + j.image + '">'; } catch (_) { h += '<div class="small mut">Screenshot ' + (i + 1) + " couldn't load</div>"; } }
  box.innerHTML = h;
}
function show() {
  ensure();
  if (!on()) return;
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === "s-fbstatus"));
  document.title = "Feedback status · Dentro"; try { closeM(); } catch (_) {}
  draw();
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-fsfil],[data-fsre],[data-fsload],[data-fsmine],[data-fsgo]"); if (!t) return;
  e.preventDefault(); e.stopPropagation(); const d = t.dataset;
  if (d.fsfil) { FIL = d.fsfil; draw(); return; }
  if (d.fsre) { ALL = null; draw(); return; }
  if (d.fsmine) { if (window.DentroFeedback && DentroFeedback.mine) DentroFeedback.mine(); return; }
  if (d.fsgo) { try { closeM(); } catch (_) {} location.hash = "#feedback-status"; return; }
  if (d.fsload) imgs(d.fsload, t.closest("[data-fsimg]"));
}, true);
addEventListener("hashchange", show);
// the page re-draws once the session is known (deep link opened from Telegram before the account loaded)
let last = ""; setInterval(() => { if (!on()) return; const k = signed() + ":" + isAdmin(); if (k !== last) { last = k; draw(); } }, 1000);
// entry points: Admin › Feedback (a link at the top) and the admin's Account sheet
new MutationObserver(() => { const L = document.querySelector(".fbadm"); if (L && !L.querySelector("[data-fsgo]")) L.insertAdjacentHTML("afterbegin", '<button class="btn sec" data-fsgo="1" style="margin-top:10px">📋 Status page (for the phone)</button>'); }).observe(document.body, { childList: true, subtree: true });
const _oa = window.openAccount;
window.openAccount = function () { const r = _oa.apply(this, arguments); const m = document.getElementById("mBody"); if (m && isAdmin() && !m.querySelector("[data-fsgo]")) m.insertAdjacentHTML("beforeend", '<button class="btn sec" data-fsgo="1" style="width:100%;margin-top:8px">📋 Feedback status</button>'); return r; };
if (window.SidesGuide) SidesGuide.add({ id: "fb-status", g: "feedback", t: "Feedback status page", who: "admin", need: ["signin", "admin"], what: "Open the status of every feedback (also from Telegram: /#feedback-status).", ok: "Each feedback with its screenshot(s), ⏳/✅/🙋 status and Try it ▸ to its test.", go: [{ h: "#feedback-status" }] });
ensure(); show();
window.DentroFbStatus = { load, draw };
})();
