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
css.textContent = ":root{--fbgold:#f2c14e}.i-fb{--m:" + BUBBLE + "}"
 + ".fbbub{position:relative;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:999px;border:1px solid rgba(242,193,78,.55);background:var(--bg2,#18181d);color:var(--fbgold,#f2c14e);cursor:pointer;flex:none;padding:0;margin-right:-8px}"
 + ".fbbub i{width:21px;height:21px}.fbbub:hover{color:#ffd66b;border-color:#ffd66b;background:rgba(242,193,78,.12)}#fbT:focus{outline:none}.fbbub:focus-visible{outline:2px solid var(--fbgold,#f2c14e);outline-offset:2px}.fbbub[disabled]{cursor:wait}.fbbub[aria-busy=true] i{animation:fbp .9s ease-in-out infinite}@keyframes fbp{50%{opacity:.25}}"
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
 + ".fbshot canvas{display:block;width:100%;margin:0 auto;touch-action:none;cursor:crosshair;-webkit-user-select:none;user-select:none}.fbzoom{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}.fbzoom button{min-height:44px;min-width:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:15px;padding:0 12px;cursor:pointer}.fbzoom #fbZin,.fbzoom #fbZout{font-size:22px;font-weight:700;padding:0}.fbzoom button[disabled]{opacity:.45;cursor:default}.fbzoom button.on{border-color:var(--fbgold,#f2c14e);color:var(--fbgold,#f2c14e);background:rgba(242,193,78,.12)}.fbzoom #fbZoomV{min-width:48px;text-align:center;font-variant-numeric:tabular-nums;font-size:13px;color:var(--mut,#999)}"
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
    ignoreElements: el => el.id === "fbRoot" || el.id === "gPill" || el.tagName === "IFRAME" || (el.classList && el.classList.contains("toast")),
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

// ---------- zoom maths (pure; tools/probar_feedback.js runs this block on its own) ----------
// View state v = {iw, ih, vw, vh, z, cx, cy}: image size (px), view size (CSS px), zoom (1 = whole picture fits),
// and the image point shown at the centre of the view. Strokes are stored in IMAGE pixels, so they stay on the
// right spot at any zoom and are drawn 1:1 on the full-size picture that is sent.
/*ZOOM-MATH-BEGIN*/
const ZM = {
  MIN: 1, MAX: 8,
  fit: v => Math.min(v.vw / v.iw, v.vh / v.ih),
  scale: v => ZM.fit(v) * v.z,
  toImg(v, x, y) { const s = ZM.scale(v); return [v.cx + (x - v.vw / 2) / s, v.cy + (y - v.vh / 2) / s]; },
  toView(v, ix, iy) { const s = ZM.scale(v); return [(ix - v.cx) * s + v.vw / 2, (iy - v.cy) * s + v.vh / 2]; },
  clamp(v) {
    v.z = Math.min(ZM.MAX, Math.max(ZM.MIN, v.z || 1));
    const s = ZM.scale(v), hw = v.vw / 2 / s, hh = v.vh / 2 / s;
    v.cx = hw * 2 >= v.iw ? v.iw / 2 : Math.min(v.iw - hw, Math.max(hw, v.cx));
    v.cy = hh * 2 >= v.ih ? v.ih / 2 : Math.min(v.ih - hh, Math.max(hh, v.cy));
    return v;
  },
  // zoom by factor k keeping the image point under view point (x, y) where it is
  zoomAt(v, k, x, y) {
    const p = ZM.toImg(v, x, y);
    v.z = Math.min(ZM.MAX, Math.max(ZM.MIN, v.z * k));
    const s = ZM.scale(v); v.cx = p[0] - (x - v.vw / 2) / s; v.cy = p[1] - (y - v.vh / 2) / s;
    return ZM.clamp(v);
  },
  panBy(v, dx, dy) { const s = ZM.scale(v); v.cx -= dx / s; v.cy -= dy / s; return ZM.clamp(v); },
  fitAll(v) { v.z = 1; v.cx = v.iw / 2; v.cy = v.ih / 2; return v; },
  // stroke width in image px: about 3.5 px on screen when you draw it, so it looks the same at any zoom and is
  // thinner on the picture when zoomed in (precise); never under 2 px nor over 2 % of the picture width
  width: v => Math.max(2, Math.min(v.iw * 0.02, 3.5 / ZM.scale(v)))
};
/*ZOOM-MATH-END*/

// ---------- the dialog ----------
let ST = null;
// 9-dic (QA M8): the phone's Back button closes the Feedback sheet (like the other sheets) instead of moving the page under it.
// Opening pushes one history entry; Back pops it and we close. Closing any other way (Cancel, Send, Esc) pops our entry
// quietly so the app's own Back handling never sees it.
let FBH = false, FBSKIP = false;
// app.js asks this first in its popstate handler (it was registered earlier, so it can't be pre-empted here).
window.fbPop = () => {
  if (FBSKIP) { FBSKIP = false; return true; }
  if (FBH && document.getElementById("fbRoot")) { FBH = false; close(); return true; }
  return false;
};
function fbPush() { try { history.pushState(Object.assign({}, history.state || {}, { fb: 1 }), "", location.href); FBH = true; } catch (_) {} }
function close() { if (FBH) { FBH = false; if (history.state && history.state.fb) { FBSKIP = true; history.back(); } } if (ST && ST.ro) ST.ro.disconnect(); if (ST && ST.esc) document.removeEventListener("keydown", ST.esc, true); const r = document.getElementById("fbRoot"); if (r) r.remove(); const b = document.getElementById("fbBtn"); if (b) { b.disabled = false; b.focus({ preventScroll: true }); } ST = null; }
function paintStrokes(x, strokes) {
  x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = "#ff3b30"; x.fillStyle = "#ff3b30";
  for (const st of strokes) {
    const p = st.pts; x.lineWidth = st.w; if (!p.length) continue;
    if (p.length === 1) { x.beginPath(); x.arc(p[0][0], p[0][1], st.w / 2, 0, 7); x.fill(); continue; }
    x.beginPath(); x.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) x.lineTo(p[i][0], p[i][1]); x.stroke();
  }
}
// the picture that is sent: full size, with the strokes drawn at full resolution
function exportCanvas() {
  if (!ST || !ST.base) return null;
  const c = document.createElement("canvas"); c.width = ST.base.width; c.height = ST.base.height;
  const x = c.getContext("2d"); x.drawImage(ST.base, 0, 0); paintStrokes(x, ST.strokes); return c;
}
function layout() {
  if (!ST || !ST.cv) return;
  const box = document.getElementById("fbShot"), c = ST.cv, v = ST.v;
  const vw = Math.max(1, box.clientWidth), big = box.classList.contains("big");
  const maxH = Math.round((big ? 0.62 : 0.34) * (window.visualViewport ? visualViewport.height : innerHeight));
  const vh = Math.max(120, Math.min(maxH, Math.round(vw * v.ih / v.iw)));
  const keep = v.vw ? ZM.toImg(v, v.vw / 2, v.vh / 2) : null;
  v.vw = vw; v.vh = vh; if (keep) { v.cx = keep[0]; v.cy = keep[1]; } ZM.clamp(v);
  const d = Math.min(devicePixelRatio || 1, 3);
  c.style.width = vw + "px"; c.style.height = vh + "px"; c.width = Math.round(vw * d); c.height = Math.round(vh * d); ST.dpr = d;
  redraw();
}
function redraw() {
  if (!ST || !ST.cv) return;
  const c = ST.cv, x = c.getContext("2d"), v = ST.v, s = ZM.scale(v), d = ST.dpr || 1;
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
  x.setTransform(d * s, 0, 0, d * s, d * (v.vw / 2 - v.cx * s), d * (v.vh / 2 - v.cy * s));
  x.imageSmoothingEnabled = v.z < 3; x.drawImage(ST.base, 0, 0);
  paintStrokes(x, ST.strokes);
  x.setTransform(1, 0, 0, 1, 0, 0);
  const z = document.getElementById("fbZoomV"); if (z) z.textContent = Math.round(v.z * 100) + "%";
  const zi = document.getElementById("fbZin"), zo = document.getElementById("fbZout"), zf = document.getElementById("fbZfit");
  if (zi) zi.disabled = v.z >= ZM.MAX - 1e-6; if (zo) zo.disabled = v.z <= ZM.MIN + 1e-6; if (zf) zf.disabled = v.z <= ZM.MIN + 1e-6;
  const u = document.getElementById("fbUndo"); if (u) u.disabled = !ST.strokes.length;
}
function setMode(m) {
  ST.mode = m; const b = document.getElementById("fbHand");
  if (b) { b.setAttribute("aria-pressed", m === "move" ? "true" : "false"); b.classList.toggle("on", m === "move"); }
  ST.cv.style.cursor = m === "move" ? "grab" : "crosshair";
}
function zoomBy(k) { const v = ST.v; ZM.zoomAt(v, k, v.vw / 2, v.vh / 2); redraw(); }
// one finger / mouse: draw (or move in hand mode); two fingers: pinch to zoom + move; wheel: zoom at the pointer
function bindView(c) {
  const P = new Map(); let g = null; // gesture: {k:"draw"|"pan"|"pinch"|"none", ...}
  const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const two = () => { const a = Array.from(P.values()); return { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, m: [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2] }; };
  const ip = p => { const q = ZM.toImg(ST.v, p[0], p[1]); return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]; };
  c.addEventListener("pointerdown", e => {
    e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (_) {}
    P.set(e.pointerId, at(e));
    if (P.size === 1) {
      const p = at(e);
      if (ST.mode === "move" || e.button === 1 || e.button === 2) { g = { k: "pan", last: p }; c.style.cursor = "grabbing"; }
      else { const st = { w: ZM.width(ST.v), pts: [ip(p)], t: performance.now() }; ST.strokes.push(st); g = { k: "draw", st }; redraw(); }
    } else if (P.size === 2) {
      // a second finger: this is a pinch, not a drawing; drop the stroke the first finger had just started
      if (g && g.k === "draw") { const st = g.st; if (performance.now() - st.t < 400 || st.pts.length < 8) { const i = ST.strokes.indexOf(st); if (i >= 0) ST.strokes.splice(i, 1); } }
      const t = two(); g = { k: "pinch", d: t.d, m: t.m }; redraw();
    }
  });
  c.addEventListener("pointermove", e => {
    if (!P.has(e.pointerId)) return; e.preventDefault();
    const p = at(e); P.set(e.pointerId, p);
    if (!g) return;
    if (g.k === "draw") { g.st.pts.push(ip(p)); redraw(); }
    else if (g.k === "pan") { ZM.panBy(ST.v, p[0] - g.last[0], p[1] - g.last[1]); g.last = p; redraw(); }
    else if (g.k === "pinch" && P.size >= 2) { const t = two(); ZM.zoomAt(ST.v, t.d / g.d, t.m[0], t.m[1]); ZM.panBy(ST.v, t.m[0] - g.m[0], t.m[1] - g.m[1]); g.d = t.d; g.m = t.m; redraw(); }
  });
  const end = e => {
    P.delete(e.pointerId);
    if (!P.size) { g = null; setMode(ST.mode); redraw(); }
    else if (g && g.k === "pinch") g = { k: "none" }; // lifting one finger of a pinch never starts a stroke
  };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
  c.addEventListener("contextmenu", e => e.preventDefault());
  c.addEventListener("wheel", e => { e.preventDefault(); const p = at(e); const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; ZM.zoomAt(ST.v, Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.002), p[0], p[1]); redraw(); }, { passive: false });
}
function openDialog(shot, ctx) {
  ST = { base: shot, cv: null, strokes: [], ctx, mode: "draw", v: shot ? { iw: shot.width, ih: shot.height, vw: 0, vh: 0, z: 1, cx: shot.width / 2, cy: shot.height / 2 } : null };
  const root = document.createElement("div");
  root.id = "fbRoot"; root.className = "fbov";
  if (!FBH) fbPush();
  root.innerHTML = '<div class="fbdlg" role="dialog" aria-modal="true" aria-labelledby="fbT"><h2 id="fbT" tabindex="-1">Send feedback</h2>'
    + '<div class="fbsub">It goes straight to the Dentro team, with a picture of this screen.</div>'
    // the comment first: below the screenshot + zoom tools it opened under the fold on an iPhone 13 (y 643 of 664) and in landscape
    + '<label for="fbTx" class="fblbl">What should change?</label><textarea id="fbTx" maxlength="2000" placeholder="What should change?"></textarea>'
    + (shot ? '<div class="fbshot" id="fbShot"><canvas id="fbCv" aria-label="Screenshot of this screen. Draw on it to point at something. Pinch or use + and − to zoom."></canvas></div>'
      + '<div class="fbzoom" role="toolbar" aria-label="Zoom"><button type="button" id="fbZout" aria-label="Zoom out">−</button><span id="fbZoomV" aria-live="polite">100%</span><button type="button" id="fbZin" aria-label="Zoom in">+</button>'
      + '<button type="button" id="fbZfit" title="See the whole screenshot">Fit</button><button type="button" id="fbHand" aria-pressed="false" title="Move the zoomed picture (two fingers also move it)">✋ Move</button>'
      + '<button type="button" id="fbUndo" disabled>Undo</button><button type="button" id="fbBig">Bigger</button></div>'
      + '<div class="fbtools"><span>Draw to point at something · pinch or +/− to zoom · two fingers or ✋ to move</span><label><input type="checkbox" id="fbInc" checked> Include screenshot</label></div>'
      : '<div class="fberr">Couldn\'t take the screenshot on this device. You can still send your comment.</div>')
    + (ctx.point ? '<div class="fbmeta" style="color:var(--fbgold,#f2c14e)">🧪 About the test: <b>' + esc(ctx.pointTitle || ctx.point) + '</b></div>' : '')
    + '<div class="fbmeta">Sent with: this screen (' + esc(ctx.screen) + '), ' + (ctx.who === "visitor" ? "you as a visitor" : "your name") + ', your device and the time.</div>'
    + '<div id="fbErr" class="fberr" role="alert"></div>'
    + '<div class="fbacts"><button type="button" id="fbCancel">Cancel</button><button type="button" class="fbsend" id="fbSend">Send</button></div></div>';
  document.body.appendChild(root);
  if (shot) {
    ST.cv = document.getElementById("fbCv"); bindView(ST.cv); setMode("draw"); layout();
    if (window.ResizeObserver) { ST.ro = new ResizeObserver(() => layout()); ST.ro.observe(document.getElementById("fbShot")); }
    document.getElementById("fbZin").onclick = () => zoomBy(1.5);
    document.getElementById("fbZout").onclick = () => zoomBy(1 / 1.5);
    document.getElementById("fbZfit").onclick = () => { ZM.fitAll(ST.v); ZM.clamp(ST.v); redraw(); };
    document.getElementById("fbHand").onclick = () => setMode(ST.mode === "move" ? "draw" : "move");
    document.getElementById("fbUndo").onclick = () => { ST.strokes.pop(); redraw(); };
    const bg = document.getElementById("fbBig"); bg.onclick = () => { const s = document.getElementById("fbShot"); const on = s.classList.toggle("big"); bg.textContent = on ? "Smaller" : "Bigger"; layout(); };
  }
  root.addEventListener("click", e => { if (e.target === root) close(); });
  // Escape on document: on touch the dialog may not hold focus (keys go to body), #253
  // Tab stays inside the dialog (like the other sheets); it used to walk out to the page behind
  ST.esc = e => {
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key !== "Tab") return;
    const d = root.querySelector(".fbdlg"); e.stopPropagation();
    const f = [...d.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea,[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  };
  document.addEventListener("keydown", ST.esc, true);
  root.addEventListener("keydown", e => {
    if (!ST || !ST.cv || (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName))) return;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomBy(1.5); } else if (e.key === "-") { e.preventDefault(); zoomBy(1 / 1.5); }
    else if (e.key === "0") { e.preventDefault(); ZM.fitAll(ST.v); ZM.clamp(ST.v); redraw(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); ST.strokes.pop(); redraw(); }
  }, true);
  document.getElementById("fbCancel").onclick = close;
  document.getElementById("fbSend").onclick = send;
  setTimeout(() => { const t = document.getElementById("fbTx"); if (t && !matchMedia("(pointer:coarse)").matches) t.focus({ preventScroll: true }); else { const h = document.getElementById("fbT"); if (h) h.focus({ preventScroll: true }); } }, 50);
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
  if (inc) { const full = exportCanvas(); image = full.toDataURL("image/jpeg", 0.82); if (image.length > 1.9e6) image = full.toDataURL("image/jpeg", 0.6); }
  try {
    await api("/api/feedback", { method: "POST", body: { action: "feedback", text: tx, image, marked: !!(inc && ST.strokes.length), screen: ST.ctx.screen, point: ST.ctx.point || undefined, url: location.href.slice(0, 500), device: device(), client_at: new Date().toISOString() } });
    close(); say("Thanks! Your feedback reached the Dentro team.");
  } catch (e) {
    btn.disabled = false; btn.textContent = "Send";
    er.textContent = ERRS[e.message] || (e.message === "You're offline" ? "You're offline. Try again when you're back online." : "Couldn't send it (" + esc(e.message) + "). Try again.");
  }
}
async function start(opts) {
  if (document.getElementById("fbRoot")) return;
  const b = document.getElementById("fbBtn"); if (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); }
  const ctx = { screen: screenName(), who: who() };
  if (opts && typeof opts.point === "string") { ctx.point = opts.point.slice(0, 40); ctx.pointTitle = String(opts.title || "").slice(0, 80); } // 10-dic: sent from the Test guide (guide.js)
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
  // 10-dic (#41): only what can move the bar's bottom edge. Watching every class change in the page meant a rAF + forced layout
  // on each UI change (sheet, tab, card); the bar's own size changes come from ResizeObserver, page-level states from body/html classes
  const cls = { attributes: true, attributeFilter: ["class"] }, nt = document.querySelector("nav.top");
  new MutationObserver(syncNav).observe(document.body, cls); new MutationObserver(syncNav).observe(document.documentElement, cls);
  if (nt && window.ResizeObserver) new ResizeObserver(syncNav).observe(nt); else new MutationObserver(syncNav).observe(document.body, Object.assign({ subtree: true }, cls));
  const mo = new MutationObserver(() => { mountButton(); addAdminTab(); });
  mo.observe(document.body, { childList: true, subtree: true });
  addAdminTab();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
window.DentroFeedback = { open: start, screenName, capture, timing: T, zoom: ZM, setZoom: z => { if (ST && ST.v) { ST.v.z = z; ZM.clamp(ST.v); redraw(); } }, view: () => ST && ST.v ? Object.assign({}, ST.v, { strokes: ST.strokes.length, mode: ST.mode }) : null, exportCanvas };
})();
