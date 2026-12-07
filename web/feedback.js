/* Dentro · in-app feedback (Redox 6-dic: "como en el juego Hookthrone"; 7-dic: speech-bubble icon in the TOP BAR).
   - A speech-bubble icon in the top bar, on every screen, signed in or not, phone and desktop (also above open sheets).
     It is the ONLY way in: the old floating "Feedback" tab on the right edge is gone.
   - Tap -> screenshot of exactly what you see (html2canvas, loaded only now, no browser permissions; the bubble and this
     dialog are left out), a box with the screenshot as a thumbnail (you can draw on it), "What should change?" and Send
     -> POST /api/feedback (stored in the TEST database + private storage).
   - Screenshot fixes (7-dic): html2canvas can't paint CSS-mask icons (they came out as grey squares) nor gradient text
     (the logo came out as a colour block). Before painting, the cloned page gets each icon as a PNG of its own colour and
     the gradient text a plain colour. The sticky top bar is painted where you see it.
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

// speech bubble with two lines (Lucide "message-square-text", same stroke style as the other i-* icons; i-chat is the round one)
const BUBBLE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'/%3E%3Cpath d='M13 8H7'/%3E%3Cpath d='M17 12H7'/%3E%3C/svg%3E\")";
const css = document.createElement("style");
css.textContent = ".i-fb{--m:" + BUBBLE + "}"
 + ".fbbub{position:relative;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:999px;border:1px solid var(--bd,#2a2a33);background:var(--bg2,#18181d);color:var(--tx,#eee);cursor:pointer;flex:none;padding:0;margin-right:-8px}"
 + ".fbbub i{width:21px;height:21px}.fbbub:hover{color:var(--acc,#a78bfa)}.fbbub:focus-visible{outline:2px solid var(--acc,#a78bfa);outline-offset:2px}.fbbub[disabled]{cursor:wait}.fbbub[aria-busy=true] i{animation:fbp .9s ease-in-out infinite}@keyframes fbp{50%{opacity:.25}}"
 + "#fbBtn+#bellBtn,#fbBtn+#acctBtn{margin-left:0}"
 + "@media(max-width:819px){.fbbub{margin-left:auto;margin-right:6px}}"
 // narrow phones: compact the bar so logo + bubble + bell + account always fit (the bubble never hides)
 + "@media(max-width:430px){.nav{gap:8px}.nav .fbbub,.nav .bell{width:40px;height:40px;margin-right:4px}.nav .fbbub i{width:20px;height:20px}.nav .bell{font-size:17px}.logo .demo-b{display:none}}"
 + "@media(max-width:359px){.logo .wm{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}"
 // an open sheet covers the page: keep the bar (dimmed) above the backdrop so the bubble stays reachable, and start the
 // sheet's area below the bar so a tall sheet never hides its title / close button under it (--fbnav = bar bottom, px)
 + "body:has(.modal.on:not(.lite)) nav.top{z-index:1001;background:rgba(7,7,10,.92)}"
 + "body:has(.modal.on:not(.lite)) .modal{top:var(--fbnav,0px)}"
 + "body:has(.modal.on:not(.lite)) .modal .sheet{max-height:calc(100vh - var(--fbnav,0px) - 8px);max-height:calc(100dvh - var(--fbnav,0px) - 8px)}"
 + "body:has(.modal.on:not(.lite)) nav.top .nav>:not(#fbBtn),body:has(.modal.on:not(.lite)) nav.top .netbar{opacity:.4;pointer-events:none}"
 + ".fbov{position:fixed;inset:0;z-index:2600;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center}"
 + "@media(min-width:700px){.fbov{align-items:center}}"
 + ".fbdlg{background:var(--bg2,#18181d);color:var(--tx,#eee);border:1px solid var(--bd,#2a2a33);border-radius:20px 20px 0 0;width:100%;max-width:520px;max-height:94vh;max-height:94dvh;overflow:auto;padding:16px 18px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box}"
 + "@media(min-width:700px){.fbdlg{border-radius:20px}}"
 + ".fbdlg h2{margin:0 0 4px;font-size:20px}.fbdlg .fbsub{font-size:13px;color:var(--mut,#999)}"
 + ".fbshot{position:relative;margin-top:10px;border:1px solid var(--bd2,#333);border-radius:12px;overflow:hidden;background:#000;text-align:center}"
 + ".fbshot canvas{display:block;max-width:100%;max-height:30vh;margin:0 auto;touch-action:none;cursor:crosshair}.fbshot.big canvas{max-height:64vh}"
 + ".fbtools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:13px;color:var(--mut,#999)}"
 + ".fbtools button,.fbacts button{min-height:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;padding:0 14px;cursor:pointer}"
 + ".fbtools label{display:flex;align-items:center;gap:6px;min-height:44px}.fbtools input{width:20px;height:20px}"
 + ".fbdlg .fblbl{display:block;margin-top:12px;font-weight:700;font-size:15px}"
 + ".fbdlg textarea{width:100%;box-sizing:border-box;min-height:96px;margin-top:6px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg,#0e0e12);color:var(--tx,#eee);font:inherit;font-size:16px;padding:10px}"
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
// icon mask (url("data:image/svg+xml,...")) + colour -> PNG data URL painted in that colour (cached)
const ICON_PNG = new Map();
function iconPng(mask, color) {
  const key = mask + "|" + color;
  if (ICON_PNG.has(key)) return ICON_PNG.get(key);
  const p = new Promise(ok => {
    let u = String(mask).trim().replace(/^url\(\s*/, "").replace(/\s*\)$/, "");
    if (/^["']/.test(u)) u = u.slice(1, -1);
    u = u.replace(/\\"/g, '"');
    if (!/^data:image\/svg\+xml(;charset=[^,;]+)?,/.test(u)) return ok(null);
    let svg; try { svg = decodeURIComponent(u.slice(u.indexOf(",") + 1)); } catch (_) { return ok(null); }
    svg = svg.replace(/(stroke|fill)='(black|#000|#000000)'/g, (_, a) => a + "='" + color + "'").replace(/(stroke|fill)="(black|#000|#000000)"/g, (_, a) => a + '="' + color + '"');
    const img = new Image(), S = 72;
    img.onload = () => { try { const c = document.createElement("canvas"); c.width = S; c.height = S; c.getContext("2d").drawImage(img, 0, 0, S, S); ok(c.toDataURL("image/png")); } catch (_) { ok(null); } };
    img.onerror = () => ok(null);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
  ICON_PNG.set(key, p);
  return p;
}
async function fixClone(doc) {
  const win = doc.defaultView || window;
  const jobs = [];
  const VH = win.innerHeight || innerHeight;
  for (const el of doc.querySelectorAll("body *")) {
    if (!el.isConnected || KEEP_TAGS.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < -20 || r.top > VH + 20 || (!r.width && !r.height)) continue; // off screen: never painted
    const cs = win.getComputedStyle(el);
    if (cs.display === "none") continue;
    const mask = cs.getPropertyValue("-webkit-mask-image") || cs.getPropertyValue("mask-image");
    if (mask && mask !== "none" && /data:image\/svg/.test(mask)) {
      const color = cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? cs.backgroundColor : cs.color;
      jobs.push(iconPng(mask, color).then(png => {
        el.style.setProperty("-webkit-mask", "none", "important"); el.style.setProperty("mask", "none", "important");
        if (png) el.style.setProperty("background", 'url("' + png + '") center/contain no-repeat', "important");
        else el.style.setProperty("background", "transparent", "important");
      }));
      continue;
    }
    const clip = cs.getPropertyValue("-webkit-background-clip") || cs.getPropertyValue("background-clip");
    if (clip === "text" && /gradient/.test(cs.backgroundImage)) {
      const c0 = (/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i.exec(cs.backgroundImage) || [])[0] || "#a78bfa";
      el.style.setProperty("background", "none", "important"); el.style.setProperty("color", c0, "important"); el.style.setProperty("-webkit-text-fill-color", c0, "important");
    }
    // SVG pictures without width/height (people avatars) come out as a stray stroke: swap them for a PNG of their size
    if (el.tagName === "IMG" && /\.svg(\?|#|$)/i.test(el.getAttribute("src") || "")) {
      const w = Math.max(1, Math.round(el.clientWidth || 32)), h = Math.max(1, Math.round(el.clientHeight || 32));
      jobs.push(svgPng(el.src, w, h).then(png => { if (png) el.src = png; }));
      continue;
    }
    // html2canvas paints the text of inputs / selects at the top of the content box: shrink that box to one line
    // (same outer size) so the text sits in the middle as on screen
    if ((el.tagName === "INPUT" && !/^(checkbox|radio|range|file|color|hidden)$/i.test(el.type)) || el.tagName === "SELECT") {
      const pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0, ih = el.clientHeight - pt - pb, lh = Math.ceil((parseFloat(cs.fontSize) || 16) * 1.25);
      if (ih > lh + 2) { const extra = (ih - lh) / 2; el.style.setProperty("padding-top", (pt + extra) + "px", "important"); el.style.setProperty("padding-bottom", (pb + extra) + "px", "important"); el.style.setProperty("line-height", lh + "px", "important"); }
    }
  }
  await Promise.all(jobs);
}
const SVG_PNG = new Map();
function svgPng(url, w, h) {
  const key = url + "|" + w + "x" + h;
  if (SVG_PNG.has(key)) return SVG_PNG.get(key);
  const k = 2, p = fetch(url).then(r => r.ok ? r.text() : Promise.reject()).then(t => new Promise(ok => {
    const svg = t.replace(/<svg\b([^>]*)>/i, (all, a) => /\swidth=/.test(a) ? all : "<svg" + a + ' width="' + w * k + '" height="' + h * k + '">');
    const img = new Image();
    img.onload = () => { try { const c = document.createElement("canvas"); c.width = w * k; c.height = h * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL("image/png")); } catch (_) { ok(null); } };
    img.onerror = () => ok(null);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  })).catch(() => null);
  SVG_PNG.set(key, p);
  return p;
}
// html2canvas paints position:sticky where the element sits in the page flow (the top bar vanished once you scrolled):
// pin it in the clone exactly where it is on screen now.
function pinSticky(doc) {
  const live = Array.from(document.querySelectorAll("nav.top"));
  doc.querySelectorAll("nav.top").forEach((el, i) => {
    const r = live[i] && live[i].getBoundingClientRect(); if (!r) return;
    const ph = doc.createElement("div"); ph.style.height = r.height + "px"; el.parentNode.insertBefore(ph, el);
    el.style.setProperty("position", "fixed", "important"); el.style.setProperty("top", r.top + "px", "important");
    el.style.setProperty("left", r.left + "px", "important"); el.style.setProperty("width", r.width + "px", "important");
  });
}
const T = {};
// faster on long pages: drop what is completely BELOW the screen in the normal page flow (never inside sheets, whose
// size depends on their content); nothing above or on screen moves, html2canvas just has much less to read
const KEEP_TAGS = /^(STYLE|SCRIPT|TEMPLATE|LINK|META|NOSCRIPT|HEAD|TITLE)$/;
function pruneBelow(doc, H) {
  const win = doc.defaultView || window;
  // hidden screens/sheets (display:none) are still read in full by html2canvas: empty them (they paint nothing anyway)
  for (const el of doc.body.querySelectorAll("*")) {
    if (!el.isConnected || !el.firstElementChild || KEEP_TAGS.test(el.tagName) || el instanceof win.SVGElement) continue;
    if (win.getComputedStyle(el).display === "none") el.replaceChildren();
  }
  const walk = el => {
    for (const c of Array.from(el.children)) {
      const cs = win.getComputedStyle(c);
      if (cs.position === "fixed" || cs.position === "sticky") continue;
      const r = c.getBoundingClientRect();
      if (r.top > H + 60) { c.remove(); continue; }
      if (r.bottom > -60 && c.children.length) walk(c);
    }
  };
  const main = doc.querySelector("main"); if (main) walk(main);
  doc.querySelectorAll("footer").forEach(f => { if (f.getBoundingClientRect().top > H + 60) f.remove(); });
}
async function capture() {
  const t0 = performance.now();
  await loadLib();
  const bg = getComputedStyle(document.body).backgroundColor;
  const sx = window.scrollX || window.pageXOffset || 0, sy = window.scrollY || window.pageYOffset || 0;
  const W = document.documentElement.clientWidth || innerWidth, H = innerHeight;
  const run = window.html2canvas(document.body, { x: sx, y: sy, width: W, height: H, windowWidth: W, windowHeight: H, scrollX: sx, scrollY: sy,
    scale: Math.min(devicePixelRatio || 1, 2), logging: false, useCORS: true, allowTaint: false, imageTimeout: 6000,
    backgroundColor: bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "#0e0e12",
    // the bubble keeps its place (hidden, so the bar does not shift); the dialog, iframes and toasts are left out
    ignoreElements: el => el.id === "fbRoot" || el.tagName === "IFRAME" || (el.classList && el.classList.contains("toast")),
    onclone: async doc => { const t = performance.now(); const fb = doc.getElementById("fbBtn"); if (fb) fb.style.setProperty("visibility", "hidden", "important"); pinSticky(doc); try { pruneBelow(doc, H); } catch (_) {} await fixClone(doc); T.fix = Math.round(performance.now() - t); } });
  const cv = await Promise.race([run, new Promise((_, ko) => setTimeout(() => ko(new Error("timeout")), 20000))]);
  if (!cv || !cv.width || !cv.height) throw new Error("empty");
  T.total = Math.round(performance.now() - t0);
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
    + '<div class="fbsub">It goes straight to the Dentro team, with a picture of this screen.</div>'
    + (shot ? '<div class="fbshot" id="fbShot"><canvas id="fbCv" aria-label="Screenshot of this screen. Draw on it to point at something."></canvas></div>'
      + '<div class="fbtools"><span>Draw on it to point at something</span><button type="button" id="fbBig">Bigger</button><button type="button" id="fbUndo" disabled>Undo</button><label><input type="checkbox" id="fbInc" checked> Include screenshot</label></div>'
      : '<div class="fberr">Couldn\'t take the screenshot on this device. You can still send your comment.</div>')
    + '<label for="fbTx" class="fblbl">What should change?</label><textarea id="fbTx" maxlength="2000" placeholder="What should change?"></textarea>'
    + '<div class="fbmeta">Sent with: this screen (' + esc(ctx.screen) + '), ' + (ctx.who === "visitor" ? "you as a visitor" : "your name") + ', your device and the time.</div>'
    + '<div id="fbErr" class="fberr" role="alert"></div>'
    + '<div class="fbacts"><button type="button" id="fbCancel">Cancel</button><button type="button" class="fbsend" id="fbSend">Send</button></div></div>';
  document.body.appendChild(root);
  if (shot) { const c = document.getElementById("fbCv"); c.width = shot.width; c.height = shot.height; ST.cv = c; redraw(); bindDraw(c); }
  root.addEventListener("click", e => { if (e.target === root) close(); });
  root.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } }, true);
  document.getElementById("fbCancel").onclick = close;
  const u = document.getElementById("fbUndo"); if (u) u.onclick = () => { ST.strokes.pop(); redraw(); u.disabled = !ST.strokes.length; };
  const bg = document.getElementById("fbBig"); if (bg) bg.onclick = () => { const s = document.getElementById("fbShot"); const on = s.classList.toggle("big"); bg.textContent = on ? "Smaller" : "Bigger"; };
  document.getElementById("fbSend").onclick = send;
  setTimeout(() => { const t = document.getElementById("fbTx"); if (t) t.focus({ preventScroll: true }); }, 50);
}
const ERRS = { rate_limited: "You've sent several in a short time. Try again in a few minutes.", empty_feedback: "Write what should change (or draw on the screenshot) first.",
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
  if (document.getElementById("fbRoot")) return;
  const b = document.getElementById("fbBtn"); if (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); }
  const ctx = { screen: screenName(), who: who() };
  let shot = null;
  try { shot = await capture(); } catch (_) { shot = null; }
  if (b) b.removeAttribute("aria-busy");
  openDialog(shot, ctx);
}
// the bubble lives in the top bar, right before the bell / account button (renderTop only rewrites #acctBtn's content)
function mountButton() {
  const host = document.getElementById("acctBtn"); if (!host || !host.parentNode) return;
  let b = document.getElementById("fbBtn");
  const bell = document.getElementById("bellBtn"), before = bell && bell.parentNode === host.parentNode ? bell : host;
  if (b && b.parentNode === host.parentNode && b.nextElementSibling === before) return;
  if (!b) {
    b = document.createElement("button");
    b.id = "fbBtn"; b.type = "button"; b.className = "fbbub"; b.title = "Feedback";
    b.innerHTML = '<i class="i-fb" aria-hidden="true"></i>';
    b.setAttribute("aria-label", "Feedback: send a picture of this screen and what should change");
    b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); start(); });
  }
  host.parentNode.insertBefore(b, before);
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
    L.innerHTML = '<div class="fbadm"><div class="small mut" style="margin:10px 0">What testers sent with the feedback bubble in the top bar (screenshot, comment, screen, device).</div>'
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

let navQ = 0;
function syncNav() {
  if (navQ) return;
  navQ = requestAnimationFrame(() => { navQ = 0; const n = document.querySelector("nav.top"); if (!n) return;
    const v = Math.max(0, Math.ceil(n.getBoundingClientRect().bottom)) + "px";
    if (document.documentElement.style.getPropertyValue("--fbnav") !== v) document.documentElement.style.setProperty("--fbnav", v); });
}
function boot() {
  mountButton(); syncNav();
  addEventListener("resize", syncNav, { passive: true }); addEventListener("scroll", syncNav, { passive: true });
  new MutationObserver(syncNav).observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true });
  const mo = new MutationObserver(() => { mountButton(); addAdminTab(); });
  mo.observe(document.body, { childList: true, subtree: true });
  addAdminTab();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
window.DentroFeedback = { open: start, screenName, capture, timing: T };
})();
