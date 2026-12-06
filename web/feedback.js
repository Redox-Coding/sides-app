/* Dentro · in-app feedback (Redox 6-dic: "como en el juego Hookthrone": capture the screen and send it with your comment).
   - A small "Feedback" tab on the right edge of every screen, signed in or not (also over sheets and checkout).
   - Tap -> screenshot of what you see (html2canvas, loaded only now, no browser permissions), you can draw on it, write
     what you think and Send -> POST /api/feedback (stored in the TEST database + private storage). A server job on the VPS
     posts it with the picture to the Dentro Telegram group (tools/avisar_feedback_telegram.py).
   - Admin > Feedback lists everything (this file adds the tab; the API is admin-only).
   Only when /api/config says feedback:true (SIDES_FEEDBACK=1, test app). The main app never shows it. */
(() => {
"use strict";
const CFG = window.SIDES_NET || {};
if (!CFG.feedback) return;
const LIB = "vendor/html2canvas.min.js?v=1.4.1";
const MAXW = 1080;          // screenshot width sent to the server (px); JPEG
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const say = t => { try { if (typeof toast === "function") return toast(t); } catch (_) {} };
const api = (path, opt) => (window.RealUI && RealUI.call) ? RealUI.call(path, opt) : fetch(path, { method: (opt && opt.method) || "GET", headers: { "content-type": "application/json" }, body: opt && opt.body ? JSON.stringify(opt.body) : undefined }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) { const e = new Error(j.error || "http_" + r.status); e.status = r.status; throw e; } return j; });

const css = document.createElement("style");
css.textContent = ".fbtab{position:fixed;right:0;top:46%;z-index:2400;writing-mode:vertical-rl;transform:rotate(180deg);border:1px solid var(--bd2,#333);border-right:0;border-radius:0 10px 10px 0;background:rgba(37,37,43,.92);color:var(--tx,#eee);font:600 12px/1 system-ui,sans-serif;letter-spacing:.04em;padding:12px 6px;min-width:28px;min-height:84px;cursor:pointer;opacity:.82;box-shadow:0 2px 12px rgba(0,0,0,.35)}"
 + ".fbtab:hover,.fbtab:focus-visible{opacity:1;outline:2px solid var(--acc,#a78bfa);outline-offset:1px}.fbtab[disabled]{opacity:.5;cursor:wait}"
 + ".fbov{position:fixed;inset:0;z-index:2600;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center}"
 + "@media(min-width:700px){.fbov{align-items:center}}"
 + ".fbdlg{background:var(--bg2,#18181d);color:var(--tx,#eee);border:1px solid var(--bd,#2a2a33);border-radius:20px 20px 0 0;width:100%;max-width:560px;max-height:94vh;max-height:94dvh;overflow:auto;padding:16px 18px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box}"
 + "@media(min-width:700px){.fbdlg{border-radius:20px}}"
 + ".fbdlg h2{margin:0 0 4px;font-size:20px}.fbdlg .fbsub{font-size:13px;color:var(--mut,#999)}"
 + ".fbshot{position:relative;margin-top:10px;border:1px solid var(--bd2,#333);border-radius:12px;overflow:hidden;background:#000;text-align:center}"
 + ".fbshot canvas{display:block;max-width:100%;max-height:46vh;margin:0 auto;touch-action:none;cursor:crosshair}"
 + ".fbtools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:13px;color:var(--mut,#999)}"
 + ".fbtools button,.fbacts button{min-height:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;padding:0 14px;cursor:pointer}"
 + ".fbtools label{display:flex;align-items:center;gap:6px;min-height:44px}.fbtools input{width:20px;height:20px}"
 + ".fbdlg textarea{width:100%;box-sizing:border-box;min-height:96px;margin-top:10px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg,#0e0e12);color:var(--tx,#eee);font:inherit;font-size:16px;padding:10px}"
 + ".fbacts{display:flex;gap:8px;margin-top:12px}.fbacts .fbsend{flex:1;background:var(--acc,#a78bfa);color:#111;border:0;font-weight:700}.fbacts .fbsend[disabled]{opacity:.6}"
 + ".fberr{color:var(--neg,#f87171);font-size:13px;margin-top:6px}.fbmeta{font-size:12px;color:var(--mut,#999);margin-top:8px}"
 + ".fbadm .card{padding:12px}.fbadm img{max-width:100%;border-radius:10px;margin-top:8px;border:1px solid var(--bd2,#333)}.fbadm .fbtxt{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px}";
document.head.appendChild(css);

// ---------- context: what the person is looking at ----------
function screenName() {
  const h = (location.hash || "#market").replace(/^#/, "") || "market";
  const m = document.getElementById("m"), mb = document.getElementById("mBody");
  let s = h.split("/")[0];
  if (m && m.classList.contains("on") && mb) { const t = (mb.getAttribute("aria-label") || (mb.querySelector("h2,b") || {}).textContent || "").trim(); if (t) s += " › " + t.slice(0, 60); }
  return s.slice(0, 120);
}
function who() {
  try { if (S && S.user && S.user.real) return (S.user.rawName || "user") + (S.user.pid ? " (" + S.user.pid.slice(0, 8) + ")" : ""); } catch (_) {}
  return "visitor";
}
function device() {
  const n = navigator;
  return { ua: String(n.userAgent || "").slice(0, 300), w: innerWidth, h: innerHeight, dpr: Math.round((devicePixelRatio || 1) * 100) / 100,
    touch: (n.maxTouchPoints || 0) > 0, standalone: matchMedia("(display-mode: standalone)").matches || n.standalone === true,
    lang: String(n.language || "").slice(0, 20), tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { return ""; } })() };
}

// ---------- screenshot ----------
let libP = null;
function loadLib() {
  if (window.html2canvas) return Promise.resolve();
  if (!libP) libP = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = LIB; s.onload = ok; s.onerror = () => { libP = null; ko(new Error("lib")); }; document.head.appendChild(s); });
  return libP;
}
async function capture() {
  await loadLib();
  const bg = getComputedStyle(document.body).backgroundColor;
  const run = window.html2canvas(document.body, { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight, windowWidth: document.documentElement.clientWidth, windowHeight: innerHeight,
    scale: Math.min(devicePixelRatio || 1, 2), logging: false, useCORS: false, allowTaint: false, backgroundColor: bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "#0e0e12",
    ignoreElements: el => el.id === "fbBtn" || el.id === "fbRoot" || el.tagName === "IFRAME" });
  const cv = await Promise.race([run, new Promise((_, ko) => setTimeout(() => ko(new Error("timeout")), 15000))]);
  if (cv.width <= MAXW) return cv;
  const k = MAXW / cv.width, out = document.createElement("canvas");
  out.width = MAXW; out.height = Math.round(cv.height * k);
  out.getContext("2d").drawImage(cv, 0, 0, out.width, out.height);
  return out;
}

// ---------- the dialog ----------
let ST = null;
function close() { const r = document.getElementById("fbRoot"); if (r) r.remove(); const b = document.getElementById("fbBtn"); if (b) { b.disabled = false; b.focus({ preventScroll: true }); } ST = null; }
function redraw() {
  if (!ST || !ST.cv) return;
  const c = ST.cv, x = c.getContext("2d");
  x.drawImage(ST.base, 0, 0);
  x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = "#ff3b30"; x.lineWidth = Math.max(4, Math.round(c.width * 0.007));
  for (const st of ST.strokes) { if (st.length < 2) { if (st.length === 1) { x.beginPath(); x.arc(st[0][0], st[0][1], x.lineWidth / 2, 0, 7); x.fillStyle = "#ff3b30"; x.fill(); } continue; } x.beginPath(); x.moveTo(st[0][0], st[0][1]); for (const p of st.slice(1)) x.lineTo(p[0], p[1]); x.stroke(); }
}
function bindDraw(c) {
  const pt = e => { const r = c.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * c.width / r.width), Math.round((e.clientY - r.top) * c.height / r.height)]; };
  let cur = null;
  c.addEventListener("pointerdown", e => { e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (_) {} cur = [pt(e)]; ST.strokes.push(cur); redraw(); });
  c.addEventListener("pointermove", e => { if (!cur) return; e.preventDefault(); cur.push(pt(e)); redraw(); });
  const end = () => { cur = null; const u = document.getElementById("fbUndo"); if (u) u.disabled = !ST.strokes.length; };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
}
function openDialog(shot, ctx) {
  ST = { base: shot, cv: null, strokes: [], ctx };
  const root = document.createElement("div");
  root.id = "fbRoot"; root.className = "fbov";
  root.innerHTML = '<div class="fbdlg" role="dialog" aria-modal="true" aria-labelledby="fbT"><h2 id="fbT">Send feedback</h2>'
    + '<div class="fbsub">Tell us what\'s wrong or what you\'d change. It goes straight to the Dentro team.</div>'
    + (shot ? '<div class="fbshot"><canvas id="fbCv" aria-label="Screenshot of this screen. Draw on it to point at something."></canvas></div>'
      + '<div class="fbtools"><span>Draw on it to point at something</span><button type="button" id="fbUndo" disabled>Undo</button><label><input type="checkbox" id="fbInc" checked> Include screenshot</label></div>'
      : '<div class="fberr">Couldn\'t take the screenshot on this device. You can still send your comment.</div>')
    + '<label for="fbTx" class="fbmeta" style="display:block">Your comment</label><textarea id="fbTx" maxlength="2000" placeholder="What happened? What did you expect?"></textarea>'
    + '<div class="fbmeta">Sent with: this screen (' + esc(ctx.screen) + '), ' + (ctx.who === "visitor" ? "you as a visitor" : "your name") + ', your device and the time.</div>'
    + '<div id="fbErr" class="fberr" role="alert"></div>'
    + '<div class="fbacts"><button type="button" id="fbCancel">Cancel</button><button type="button" class="fbsend" id="fbSend">Send</button></div></div>';
  document.body.appendChild(root);
  if (shot) { const c = document.getElementById("fbCv"); c.width = shot.width; c.height = shot.height; ST.cv = c; redraw(); bindDraw(c); }
  root.addEventListener("click", e => { if (e.target === root) close(); });
  root.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } }, true);
  document.getElementById("fbCancel").onclick = close;
  const u = document.getElementById("fbUndo"); if (u) u.onclick = () => { ST.strokes.pop(); redraw(); u.disabled = !ST.strokes.length; };
  document.getElementById("fbSend").onclick = send;
  setTimeout(() => { const t = document.getElementById("fbTx"); if (t) t.focus({ preventScroll: true }); }, 50);
}
const ERRS = { rate_limited: "You've sent several in a short time. Try again in a few minutes.", empty_feedback: "Write a comment (or draw on the screenshot) first.",
  bad_image: "The screenshot was too big. Untick Include screenshot and send again.", body_too_large: "The screenshot was too big. Untick Include screenshot and send again." };
async function send() {
  if (!ST) return;
  const tx = (document.getElementById("fbTx").value || "").trim(), inc = ST.cv && document.getElementById("fbInc") && document.getElementById("fbInc").checked;
  const er = document.getElementById("fbErr"), btn = document.getElementById("fbSend");
  if (!tx && !(inc && ST.strokes.length)) { er.textContent = ERRS.empty_feedback; document.getElementById("fbTx").focus(); return; }
  btn.disabled = true; btn.textContent = "Sending…"; er.textContent = "";
  let image = null;
  if (inc) { image = ST.cv.toDataURL("image/jpeg", 0.82); if (image.length > 1.9e6) image = ST.cv.toDataURL("image/jpeg", 0.6); }
  try {
    await api("/api/feedback", { method: "POST", body: { action: "feedback", text: tx, image, marked: !!(inc && ST.strokes.length), screen: ST.ctx.screen, url: location.href.slice(0, 500), device: device(), client_at: new Date().toISOString() } });
    close(); say("Thanks! Your feedback reached the Dentro team.");
  } catch (e) {
    btn.disabled = false; btn.textContent = "Send";
    er.textContent = ERRS[e.message] || (e.message === "You're offline" ? "You're offline. Try again when you're back online." : "Couldn't send it (" + esc(e.message) + "). Try again.");
  }
}
async function start() {
  const b = document.getElementById("fbBtn"); if (b) b.disabled = true;
  const ctx = { screen: screenName(), who: who() };
  let shot = null;
  try { shot = await capture(); } catch (_) { shot = null; }
  openDialog(shot, ctx);
}
function mountButton() {
  if (document.getElementById("fbBtn")) return;
  const b = document.createElement("button");
  b.id = "fbBtn"; b.type = "button"; b.className = "fbtab"; b.textContent = "Feedback";
  b.setAttribute("aria-label", "Send feedback with a screenshot of this screen");
  b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); start(); });
  document.body.appendChild(b);
}

// ---------- Admin > Feedback ----------
let FILTER = "new";
function addAdminTab() {
  const body = document.getElementById("admBody"); if (!body) return;
  const tabs = body.querySelector(".rtabs"); if (!tabs || tabs.querySelector("[data-fbtab]")) return;
  const t = document.createElement("span"); t.className = "tab"; t.setAttribute("role", "tab"); t.setAttribute("tabindex", "-1"); t.dataset.fbtab = "1"; t.textContent = "Feedback";
  tabs.appendChild(t);
}
async function adminList() {
  const L = document.getElementById("admList"); if (!L) return;
  L.innerHTML = '<div class="small mut" style="margin:10px 0">Loading feedback…</div>';
  try {
    const j = await api("/api/admin?view=feedback&status=" + FILTER, { auth: "need" });
    const chip = (k, n) => '<button class="btn sec' + (FILTER === k ? " on" : "") + '" data-fbfilter="' + k + '" style="min-height:40px">' + n + "</button>";
    L.innerHTML = '<div class="fbadm"><div class="small mut" style="margin:10px 0">What testers sent with the Feedback button (screenshot, comment, screen, device). New ones are also posted to the Dentro Telegram group.</div>'
      + '<div style="display:flex;gap:8px;margin-bottom:10px">' + chip("new", "New") + chip("all", "All") + "</div>"
      + (j.feedback.length ? '<div class="lst">' + j.feedback.map(f => {
        const d = f.device || {}, when = new Date(f.created_at).toLocaleString();
        return '<div class="card" data-fbid="' + esc(f.id) + '"><b>' + esc(f.visitor ? "Visitor" : (f.user_name || "User")) + "</b> · " + esc(f.screen || "?") + '<div class="small mut">' + esc(when) + " · " + esc((d.w || "?") + "×" + (d.h || "?")) + (d.touch ? " · touch" : "") + (d.standalone ? " · installed app" : "") + " · " + esc(String(d.ua || "").slice(0, 80)) + "</div>"
          + (f.body ? '<div class="fbtxt">' + esc(f.body) + "</div>" : '<div class="small mut fbtxt">(no comment · marked screenshot)</div>')
          + (f.url ? '<div class="small mut" style="overflow-wrap:anywhere;margin-top:4px">' + esc(f.url) + "</div>" : "")
          + '<div class="small mut" style="margin-top:4px">' + (f.notified_at ? "Sent to Telegram" : "Telegram: pending") + (f.status === "done" ? " · Done" : "") + "</div>"
          + '<div class="acts" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">' + (f.has_image ? '<button class="btn sec" data-fbimg="' + esc(f.id) + '">Show screenshot</button>' : "")
          + (f.status === "done" ? '<button class="btn sec" data-fbst="' + esc(f.id) + ':new">Mark as new</button>' : '<button class="btn sec" data-fbst="' + esc(f.id) + ':done">Done</button>') + "</div></div>";
      }).join("") + "</div>" : '<div class="small mut">' + (FILTER === "new" ? "No new feedback." : "No feedback yet.") + "</div>") + "</div>";
  } catch (e) { L.innerHTML = '<div class="small" style="color:var(--neg);margin-top:12px">Couldn\'t load the feedback · ' + esc(e.message) + "</div>"; }
}
function selectTab(t) {
  const tabs = t.parentElement; tabs.querySelectorAll(".tab").forEach(x => { x.classList.toggle("on", x === t); x.setAttribute("aria-selected", x === t ? "true" : "false"); x.setAttribute("tabindex", x === t ? "0" : "-1"); });
  adminList();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-fbtab],[data-fbfilter],[data-fbimg],[data-fbst],[data-radtab]"); if (!t) return;
  if (t.dataset.radtab) { const f = document.querySelector("[data-fbtab]"); if (f) f.classList.remove("on"); return; } // real.js handles its own tabs
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.fbtab) return selectTab(t);
  if (t.dataset.fbfilter) { FILTER = t.dataset.fbfilter; return adminList(); }
  if (t.dataset.fbimg) {
    t.disabled = true; t.textContent = "Loading…";
    try { const j = await api("/api/admin?view=feedback_img&id=" + encodeURIComponent(t.dataset.fbimg), { auth: "need" }); const img = document.createElement("img"); img.alt = "Screenshot sent with this feedback"; img.src = j.image; t.replaceWith(img); }
    catch (er) { t.disabled = false; t.textContent = "Couldn't load · try again"; }
    return;
  }
  if (t.dataset.fbst) { const [id, st] = t.dataset.fbst.split(":"); t.disabled = true; try { await api("/api/admin", { method: "POST", body: { action: "feedback_status", id, status: st }, auth: "need" }); adminList(); } catch (er) { t.disabled = false; say("Couldn't update · " + er.message); } }
}, true);
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target && e.target.dataset && e.target.dataset.fbtab) { e.preventDefault(); selectTab(e.target); } });

function boot() {
  mountButton();
  const mo = new MutationObserver(() => { mountButton(); addAdminTab(); });
  mo.observe(document.body, { childList: true, subtree: true });
  addAdminTab();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
window.DentroFeedback = { open: start, screenName };
})();
