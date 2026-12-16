/* Dentro test app · the Feedback section (#feedback). Redox 10-dic 22:13: «a Feedback section where we see, as a list, all the
   feedback received, each one with the status of its change (applied, in progress, queued, waiting)… we want to see that everything
   is collected, that everything is worked on and that someone checks it is done; no information may get lost on the way».
   - A tab «Feedback» for the team (test app only: window.SIDES_NET.feedback). Anyone signed in on the test app sees it.
   - Data: GET /api/feedback?team=1 (api/_feedback.js team()). Each feedback carries feedback.track, written every 5 min by the
     server job tools/estado_feedback.py with NO AI from the Estado line of FEEDBACK.md, the PRs and the CEO's verdicts:
     status (8), owner, PRs, verdicts, history with dates, one-line summary and a thumbnail. Nobody sets a status by hand.
   - On top: the last «nothing got lost» audit (tools/auditar_feedback.py, every 10 min): ⚠️ not collected, stalled >24 h…
   Replaces the admin-only «Feedback status» page of #397 (#feedback-status still opens here). */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.feedback) return;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = (p, o) => RealUI.call(p, o || {});
const signed = () => { try { return !!(S.user && S.user.real); } catch (_) { return false; } };
const isAdmin = () => { try { return !!(S.user && S.user.real && S.user.admin); } catch (_) { return false; } };
// the 8 statuses (same keys as tools/estado_feedback.py)
const ST = [
  ["received", "📥", "Received", "#a1a1aa", "Received"], ["queued", "⏳", "Queued", "#f2c14e", "Queued"], ["progress", "🔧", "In progress", "#60a5fa", "In progress"],
  ["applied", "🧪", "Applied · awaiting review", "#c4b5fd", "To review"], ["approved", "✅", "Applied · CEO approved", "#4ade80", "Approved"],
  ["returned", "🔁", "Sent back by the CEO", "#fb923c", "Sent back"], ["waiting", "❓", "Waiting for Redox", "#f472b6", "For Redox"], ["dismissed", "🚫", "Dismissed", "#8b8b94", "Dismissed"]];
const SM = Object.fromEntries(ST.map(([k, e, t, c, sh]) => [k, { e, t, c, sh }]));
const KIND = { bug: "🐞 Bug", idea: "💡 Idea", text: "✏️ Text" };
let D = null, FIL = "all", WHO = "all", ONLY = null, BUSY = false, ERR = "", OPEN = new Set(), LOADED_AT = 0;
// 12-dic (Vacas): screenshots already loaded stay (SHOTS) when the list re-draws (another card opened, a filter, the 2-min refresh);
// LOADING keeps «Loading…» on the card while they arrive, and the answer goes into the card that is on screen then
const SHOTS = new Map(), LOADING = new Set();
const shotBox = id => document.querySelector('[data-fsimg="' + CSS.escape(id) + '"]');
const css = document.createElement("style");
css.textContent = ".tabbar.fb6{grid-template-columns:repeat(6,minmax(0,1fr))}[data-s=feedback][hidden]{display:none!important}"
  // 11-dic (Vacas): at 320 px each of the 6 tabs is 53 px and "Feedback" (11 px) filled it edge to edge, touching the screen edge
  + "@media(max-width:359px){.tabbar.fb6 a{font-size:10px;letter-spacing:0}}"
  + "#fbsBody{padding-bottom:24px}#fbsBody .fsc{border:1px solid var(--bd,#2a2a33);border-radius:16px;padding:12px;margin-top:10px;background:var(--bg2,#18181d)}"
  + "#fbsBody .fsrow{display:flex;gap:12px;align-items:flex-start}#fbsBody .fsth{flex:none;width:64px;height:86px;border-radius:10px;border:1px solid var(--bd2,#333);overflow:hidden;background:#0e0e12;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;color:var(--mut,#999);font-size:11px;text-align:center}"
  + "#fbsBody .fsth img{width:100%;height:100%;object-fit:cover;object-position:top}#fbsBody .fsmain{min-width:0;flex:1}"
  + "#fbsBody .fsbdg{display:inline-block;font-size:13px;border-radius:99px;padding:2px 10px;font-weight:700;border:1px solid currentColor;background:color-mix(in srgb,currentColor 14%,transparent);text-transform:none;letter-spacing:0}#fbsBody .fsg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px}@media(min-width:820px){#fbsBody .fsg{grid-template-columns:repeat(9,minmax(0,1fr))}}#fbsBody .fsg button{min-height:56px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:12px;padding:6px 4px;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;line-height:1.2}#fbsBody .fsg button b{font-size:19px}#fbsBody .fsg button.on{background:#f2c14e;color:#1a1408;border-color:#f2c14e}#fbsBody .fsg button.zero{opacity:.5}"
  + "#fbsBody .fssum{font-weight:600;margin-top:6px;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}"
  + "#fbsBody .fsmeta{font-size:13px;color:var(--mut,#999);margin-top:4px;overflow-wrap:anywhere}#fbsBody .fsown{font-size:13px;margin-top:4px;overflow-wrap:anywhere}"
  + "#fbsBody .fsf{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}#fbsBody .fsf button{min-height:44px;border-radius:99px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:14px;padding:0 12px;cursor:pointer}"
  + "#fbsBody .fsf button.on{background:#f2c14e;color:#1a1408;border-color:#f2c14e;font-weight:700}#fbsBody .fsf button.zero{opacity:.55}"
  + "#fbsBody .fsaud{border-radius:14px;padding:10px 12px;margin-top:12px;font-size:14px;border:1px solid}#fbsBody .fsaud.ok{border-color:rgba(74,222,128,.5);background:rgba(74,222,128,.08)}#fbsBody .fsaud.bad{border-color:rgba(251,146,60,.6);background:rgba(251,146,60,.1)}"
  + "#fbsBody .fsaud button{min-height:44px;margin-top:6px;text-align:left;width:100%;border-radius:10px;border:1px solid rgba(251,146,60,.5);background:transparent;color:var(--tx,#eee);font:inherit;padding:6px 10px;cursor:pointer}"
  + "#fbsBody .fsmore{min-height:44px;margin-top:8px;border:0;background:transparent;color:var(--acc,#8ab4ff);font:inherit;padding:0;cursor:pointer}"
  + "#fbsBody .fsdet{margin-top:8px;border-top:1px solid var(--bd,#2a2a33);padding-top:8px;font-size:14px}#fbsBody .fsdet h3{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut,#999);margin:12px 0 4px}"
  + "#fbsBody .fstx{white-space:pre-wrap;overflow-wrap:anywhere}#fbsBody .fspr a{display:inline-flex;align-items:center;min-height:44px;margin-right:12px}"
  + "#fbsBody .fshist{list-style:none;padding:0;margin:0}#fbsBody .fshist li{padding:4px 0 4px 10px;border-left:2px solid var(--bd2,#333);margin-left:4px;overflow-wrap:anywhere}"
  + "#fbsBody .fsimg img{display:block;max-width:100%;border-radius:10px;border:1px solid var(--bd2,#333);margin-top:8px}#fbsBody .fsb{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}#fbsBody .fsb .btn,#fbsBody .fsb button{min-height:44px}";
document.head.appendChild(css);

const on = () => { const h = (location.hash || "").split("/")[0]; return h === "#feedback" || h === "#feedback-status"; };
// 12-dic (Vacas): #fbsBody, not #fsBody — the Filters sheet (market.js) uses #fsBody, and the copy here came first in the page, so the sheet stopped repainting
function ensure() {
  if (!document.getElementById("s-feedback")) {
    const s = document.createElement("section"); s.id = "s-feedback"; s.innerHTML = '<div id="fbsBody"></div>';
    const ref = document.getElementById("s-u"); ref.parentNode.insertBefore(s, ref);
  }
  const tb = document.querySelector("nav.tabbar");
  if (tb && !tb.querySelector('[data-s="feedback"]')) tb.insertAdjacentHTML("beforeend", '<a href="#feedback" data-s="feedback" hidden><i class="i-fb"></i><span>Feedback</span></a>');
  const ln = document.querySelector("nav.top .links");
  if (ln && !ln.querySelector('[data-s="feedback"]')) ln.insertAdjacentHTML("beforeend", '<a href="#feedback" data-s="feedback" title="Feedback" hidden><i class="i-fb"></i>Feedback</a>');
  tabs();
}
// 11-dic (Vacas): the team tab only shows once signed in (a new visitor or a judge saw an internal «Feedback» tab next to Market…Chats);
// /#feedback from Telegram still opens and asks to sign in
function tabs() {
  const s = signed();
  document.querySelectorAll('nav.tabbar [data-s="feedback"], nav.top .links [data-s="feedback"]').forEach(a => { a.hidden = !s; });
  const tb = document.querySelector("nav.tabbar"); if (tb) tb.classList.toggle("fb6", s);
}
const when = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const ago = t => { const m = Math.round((Date.now() - new Date(t).getTime()) / 60000); return !isFinite(m) ? "" : m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
const stage = f => (f.track && SM[f.track.stage]) ? f.track.stage : "received";
// 12-dic (Vacas): a status the app doesn't know yet (a new one from the server job, in a verdict or the history) showed nothing:
// SM[k].c threw and «Details» never opened. Now it shows as «• <key>» in grey and the rest of the card still draws.
const sm = k => SM[k] || { e: "•", t: String(k || "?"), c: "#a1a1aa" };
const badge = k => { const m = sm(k); return '<span class="fsbdg" style="color:' + m.c + '">' + m.e + " " + esc(m.t) + "</span>"; };

function head() {
  return '<h1 style="margin:14px 0 0">Feedback</h1><div class="small mut" style="white-space:normal;margin-top:4px">Everything the team sent with the golden bubble, newest first. '
    + "The status moves by itself every 5 min from the PRs and the CEO's verdicts; nobody sets it by hand.</div>";
}
function auditBox() {
  const a = D && D.audit; if (!a) return '<div class="fsaud bad">⚠️ The «nothing got lost» check has not run yet.</div>';
  const old = Date.now() - new Date(a.at).getTime() > 30 * 60000, info = a.info || {};
  const al = (a.alerts || []).slice();
  if (old) al.unshift({ kind: "old", ids: [], en: "⚠️ The check itself has not run for " + ago(a.at).replace(" ago", "") });
  if (!al.length) return '<div class="fsaud ok" role="status">🛡️ Checked ' + esc(ago(a.at)) + " · all " + (info.in_doc || 0) + " of " + (info.total || 0)
    + " collected with their screenshots · each one has a status and an owner · nothing stalled.</div>";
  return '<div class="fsaud bad" role="status"><b>' + al.length + " alert" + (al.length > 1 ? "s" : "") + "</b> · checked " + esc(ago(a.at))
    + al.map((x, i) => x.ids && x.ids.length ? '<button data-fsal="' + i + '" aria-pressed="' + (ONLY && ONLY.k === i) + '">' + esc(x.en) + " · " + esc(x.ids.join(", ")) + " ›</button>" : '<div style="margin-top:6px">' + esc(x.en) + "</div>").join("") + "</div>";
}
function filters(L) {
  const n = k => L.filter(f => stage(f) === k).length;
  const people = [...new Set(L.map(f => f.who))].sort((a, b) => a.localeCompare(b));
  const pc = w => L.filter(f => f.who === w).length;
  return '<div class="fsg" role="group" aria-label="Status">' + '<button data-fsfil="all" data-n="' + L.length + '" class="' + (FIL === "all" ? "on" : "") + '" aria-pressed="' + (FIL === "all") + '"><b>' + L.length + "</b><span>All</span></button>"
    + ST.map(([k, e, t, , sh]) => { const c = n(k); return '<button data-fsfil="' + k + '" data-n="' + c + '" class="' + (FIL === k ? "on" : "") + (c ? "" : " zero") + '" aria-pressed="' + (FIL === k) + '" title="' + esc(t) + '" aria-label="' + esc(t) + ": " + c + '"><b>' + c + "</b><span>" + e + " " + esc(sh) + "</span></button>"; }).join("") + "</div>"
    + '<div class="fsf" role="group" aria-label="Person"><button data-fswho="all" class="' + (WHO === "all" ? "on" : "") + '" aria-pressed="' + (WHO === "all") + '">Everyone</button>'
    + people.map(w => '<button data-fswho="' + esc(w) + '" class="' + (WHO === w ? "on" : "") + '" aria-pressed="' + (WHO === w) + '">' + esc(w) + " " + pc(w) + "</button>").join("")
    + '<button data-fsre="1" aria-label="Reload">↻</button></div>';
}
function card(f) {
  const t = f.track || {}, k = stage(f), open = OPEN.has(f.id), shots = f.shots || 0;
  const note = t.note ? '<div class="fsown">' + (k === "waiting" ? "❓ <b>Question:</b> " : k === "returned" || k === "dismissed" ? "<b>Why:</b> " : "") + esc(t.note) + "</div>" : "";
  const prs = (t.prs || []).filter(p => p.state !== "closed");
  let h = '<article class="fsc" id="fs-' + esc(f.id) + '" data-fsid="' + esc(f.id) + '"><div class="fsrow">'
    + '<button class="fsth" data-fsshot="' + esc(f.id) + '" aria-label="' + (shots ? "Show the screenshot" + (shots > 1 ? "s (" + shots + ")" : "") : "No screenshot") + '"' + (shots ? "" : " disabled") + ">"
    + (t.thumb ? '<img alt="" src="' + esc(t.thumb) + '">' : shots ? "🖼" : "No screenshot") + "</button>"
    + '<div class="fsmain">' + badge(k)
    + '<div class="fssum">' + esc(t.summary || f.body || "(only the marked screenshot)") + "</div>"
    + '<div class="fsmeta"><b>' + esc(f.who) + "</b> · " + esc(when(f.created_at)) + " · " + esc(f.screen || "?") + (f.kind ? " · " + KIND[f.kind] : "") + (f.voice ? " · 🎙" : "") + (shots > 1 ? " · " + shots + " screenshots" : "") + "</div>"
    + '<div class="fsown">👤 ' + esc(t.owner || "—") + (t.since ? ' <span class="mut">· since ' + esc(when(t.since)) + "</span>" : "") + "</div>"
    + note
    + (prs.length ? '<div class="fsmeta fspr">' + prs.map(p => '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">PR #' + p.n + (p.state === "open" ? " (open)" : "") + " ↗</a>").join("") + "</div>" : "")
    + '<button class="fsmore" data-fsopen="' + esc(f.id) + '" aria-expanded="' + open + '">' + (open ? "Hide details ▴" : "Details, verdicts and history ▾") + "</button>"
    + "</div></div>";
  if (open) {
    h += '<div class="fsdet"><h3>What they said</h3><div class="fstx">' + esc(f.body || "(only the marked screenshot)") + "</div>";
    if (f.state) h += "<h3>Status line in FEEDBACK.md</h3><div class=\"fstx small\">" + esc(f.state) + "</div>";
    h += "<h3>Direction's verdict</h3>" + ((t.verdicts || []).length ? (t.verdicts || []).map(v => '<div style="margin-top:6px">' + badge(v.stage) + ' <span class="small mut">PR #' + v.pr + " · " + esc(when(v.fecha)) + (v.por ? " · reviewed by " + esc(v.por) : "") + '</span><div class="fstx small" style="margin-top:4px">' + esc(v.nota || v.linea) + "</div></div>").join("")
      : '<div class="small mut">' + (prs.some(p => p.state === "merged") ? "Not reviewed yet: the Direction reviews merged PRs one by one (cross review, about 15 min each)." : "No PR yet.") + "</div>");
    h += "<h3>History</h3><ol class=\"fshist\">" + (t.history || []).map(x => "<li>" + esc(sm(x.stage).e) + ' <span class="mut small">' + esc(when(x.at)) + "</span> " + esc(x.text) + "</li>").join("") + "</ol>";
    h += '<div class="fsimg" data-fsimg="' + esc(f.id) + '"' + (SHOTS.has(f.id) ? ' data-done="1">' + SHOTS.get(f.id) : LOADING.has(f.id) ? ' data-done="1" aria-busy="true"><div class="small mut">Loading…</div>' : ">") + "</div>";
    h += '<div class="fsb">' + (f.point && window.SidesGuide ? '<button class="btn" data-gpgo="go:' + esc(f.point) + '">Try it ▸</button>' : f.path ? '<a class="btn" href="' + esc(f.path) + '">Try it ▸</a>' : "")
      + (shots ? '<button class="btn sec" data-fsshot="' + esc(f.id) + '">Show ' + (shots > 1 ? shots + " screenshots" : "screenshot") + "</button>" : "") + "</div></div>";
  }
  return h + "</article>";
}
function draw() {
  const b = document.getElementById("fbsBody"); if (!b || !on()) return;
  if (!signed()) { b.innerHTML = head() + '<div class="small" style="margin-top:14px">Sign in on the test app to see the team\'s feedback.</div><button class="btn" style="margin-top:10px;min-height:44px" data-acct="1">Sign in</button>'; return; }
  if (ERR && !D) { b.innerHTML = head() + '<div class="small" style="color:var(--neg);margin-top:14px">Couldn\'t load · ' + esc(ERR) + '</div><div class="fsf"><button data-fsre="1">↻ Try again</button></div>'; return; }
  if (!D) { b.innerHTML = head() + '<div class="small mut" style="margin-top:14px">Loading…</div>'; load(); return; }
  const L = D.feedback || [];
  let V = L.filter(f => (FIL === "all" || stage(f) === FIL) && (WHO === "all" || f.who === WHO));
  if (ONLY) V = L.filter(f => ONLY.ids.includes(f.id.slice(0, 8)));
  b.innerHTML = head() + auditBox() + filters(L)
    + (ONLY ? '<div class="small" style="margin-top:10px">Showing the ' + V.length + ' of the alert · <button class="fsmore" data-fsclr="1">show all</button></div>' : "")
    + (V.length ? V.map(card).join("") : '<div class="small mut" style="margin-top:14px">Nothing here.</div>');
}
async function load() {
  if (BUSY) return; BUSY = true; ERR = "";
  try { const j = await api("/api/feedback?team=1", { auth: "need" }); D = { feedback: j.feedback || [], audit: j.audit || null }; LOADED_AT = Date.now(); }
  catch (e) { ERR = window.RealUI && RealUI.emsg ? RealUI.emsg(e) : (e && e.message || "error"); // 16-dic (review of #582): API codes like sign_in_required in plain words, not raw
    if (D) { LOADED_AT = Date.now() - 90000; BUSY = false; return; } } // 12-dic (Vacas): a failed 2-min refresh retried every second and re-drew the list each time; keep the list, retry in 30 s
  BUSY = false; draw();
}
async function shotsOf(id) {
  if (!OPEN.has(id)) { OPEN.add(id); draw(); }
  if (SHOTS.has(id) || LOADING.has(id)) { const c = shotBox(id); if (c) c.scrollIntoView({ block: "nearest" }); return; }
  const box = shotBox(id); if (!box) return;
  const f = (D.feedback || []).find(x => x.id === id); const n = (f && f.shots) || 1; LOADING.add(id); box.dataset.done = "1"; box.setAttribute("aria-busy", "true"); box.innerHTML = '<div class="small mut">Loading…</div>'; let h = "", ok = true;
  for (let i = 0; i < n; i++) { try { const j = await api("/api/feedback?team=1&img=" + encodeURIComponent(id) + "&n=" + i, { auth: "need" }); h += '<img alt="Screenshot ' + (i + 1) + ' sent with this feedback" src="' + j.image + '">'; } catch (_) { ok = false; h += '<div class="small mut">Screenshot ' + (i + 1) + " couldn't load</div>"; } }
  LOADING.delete(id); if (ok) SHOTS.set(id, h); // a failed one is tried again on the next tap
  const nb = shotBox(id); if (!nb) return;
  nb.innerHTML = h; nb.dataset.done = "1"; nb.removeAttribute("aria-busy"); if (nb === box) nb.scrollIntoView({ block: "nearest" });
}
function show() {
  ensure();
  if (!on()) return;
  if ((location.hash || "").split("/")[0] === "#feedback-status") { try { history.replaceState(history.state, "", location.pathname + location.search + "#feedback"); } catch (_) {} }
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === "s-feedback"));
  document.querySelectorAll("a[data-s]").forEach(a => { const o = a.dataset.s === "feedback"; a.classList.toggle("on", o); o ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  document.title = "Feedback · Dentro";
  if (D && Date.now() - LOADED_AT > 120000) { D = null; }
  draw();
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-fsfil],[data-fswho],[data-fsre],[data-fsshot],[data-fsopen],[data-fsal],[data-fsclr],[data-fsgo]"); if (!t) return;
  e.preventDefault(); e.stopPropagation(); const d = t.dataset;
  if (d.fsfil) { FIL = d.fsfil; ONLY = null; draw(); return; }
  if (d.fswho) { WHO = d.fswho; ONLY = null; draw(); return; }
  if (d.fsre) { D = null; ERR = ""; draw(); return; }
  if (d.fsclr) { ONLY = null; draw(); return; }
  if (d.fsal) { const a = D && D.audit && D.audit.alerts[+d.fsal]; ONLY = a && !(ONLY && ONLY.k === +d.fsal) ? { k: +d.fsal, ids: a.ids || [] } : null; draw(); return; }
  if (d.fsopen) { OPEN.has(d.fsopen) ? OPEN.delete(d.fsopen) : OPEN.add(d.fsopen); draw(); const c = document.getElementById("fs-" + d.fsopen); if (c) c.scrollIntoView({ block: "nearest" }); return; }
  if (d.fsshot) { shotsOf(d.fsshot); return; }
  if (d.fsgo) { try { closeM(); } catch (_) {} location.hash = "#feedback"; return; }
}, true);
addEventListener("hashchange", show);
// the page re-draws once the session is known (link opened from Telegram before the account loaded); fresh data every 2 min
let last = ""; setInterval(() => { tabs(); if (!on()) return; const k = String(signed()); if (k !== last) { last = k; draw(); } if (D && !BUSY && Date.now() - LOADED_AT > 120000 && document.visibilityState === "visible") load(); }, 1000);
// Admin › Feedback keeps a way here
new MutationObserver(() => { const L = document.querySelector(".fbadm"); if (L && !L.querySelector("[data-fsgo]")) L.insertAdjacentHTML("afterbegin", '<button class="btn sec" data-fsgo="1" style="margin-top:10px;min-height:44px">📋 Feedback section (status of each one)</button>'); }).observe(document.body, { childList: true, subtree: true });
if (window.SidesGuide) SidesGuide.add({ id: "fb-status", g: "feedback", t: "Feedback section", who: "any account", need: ["signin"], what: "Open the Feedback tab: every feedback the team sent, newest first (also from Telegram: /#feedback).", ok: "Each one with its thumbnail, who and when, a one-line summary, its status (📥 ⏳ 🔧 🧪 ✅ 🔁 ❓ 🚫) and owner, PRs, CEO verdict, history and Try it ▸; filters by status and person; alerts on top if something got lost.", go: [{ h: "#feedback" }] });
ensure();
if (on()) { try { if (typeof route === "function") route(); } catch (_) {} show(); }
window.DentroFbStatus = { load, draw };
})();
