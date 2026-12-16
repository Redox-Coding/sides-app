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
// 10-dic: the last errors on this page go with the feedback (message + file:line), never more than 8 kept
const ERRLOG = [];
const logErr = m => { m = String(m || "").replace(/\s+/g, " ").slice(0, 200); if (m && ERRLOG[ERRLOG.length - 1] !== m) { ERRLOG.push(m); if (ERRLOG.length > 8) ERRLOG.shift(); } };
addEventListener("error", e => logErr((e.message || "error") + (e.filename ? " @ " + String(e.filename).split("/").pop() + ":" + e.lineno : "")));
addEventListener("unhandledrejection", e => logErr("promise: " + ((e.reason && (e.reason.message || e.reason)) || "rejected")));
try { const ce = console.error; console.error = function () { try { logErr("console: " + Array.from(arguments).map(x => x && x.message ? x.message : String(x)).join(" ")); } catch (_) {} return ce.apply(this, arguments); }; } catch (_) {}
const MAXW = 1080;          // screenshot width sent to the server (px); JPEG
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const say = t => { try { if (typeof toast === "function") return toast(t); } catch (_) {} };
const api = (path, opt) => (window.RealUI && RealUI.call) ? RealUI.call(path, opt) : fetch(path, { method: (opt && opt.method) || "GET", headers: { "content-type": "application/json" }, signal: opt && opt.signal, body: opt && opt.body ? JSON.stringify(opt.body) : undefined }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) { const e = new Error(j.error || "http_" + r.status); e.status = r.status; throw e; } return j; });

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
 + ".fbacts{display:flex;gap:8px;margin-top:12px}.fbacts .fbsend{flex:1;background:var(--acc,#a78bfa);color:#111;border:0;font-weight:700}.fbacts .fbsend[disabled]{opacity:.6}.fbacts #fbCancel[aria-disabled=true]{opacity:.45;cursor:default}.fbdlg[aria-busy=true]>:is(.fbrow,.fbtl,.fbzoom,.fbshot,.fbshots,.fbtools,.fbsm:last-child){opacity:.5}.fbdlg[aria-busy=true] :is(.fbshot,.fbzoom,.fbtl,.fbcols,.fbshots){pointer-events:none}"
 + ".fberr{color:var(--neg,#f87171);font-size:13px;margin-top:6px}.fbmeta{font-size:12px;color:var(--mut,#999);margin-top:8px}"
 + ".fbtl,.fbcols,.fbrow,.fbshots{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}.fbtl button,.fbcols>button[id],.fbrow button,.fbshots .fbadd{min-height:44px;min-width:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:15px;padding:0 10px;cursor:pointer}"
  + ".fbtl button.on,.fbrow .fbchip.on{background:var(--fbgold,#f2c14e);color:#1a1408;border-color:var(--fbgold,#f2c14e);font-weight:700}.fbtl button{font-size:18px;padding:0;width:44px}.fbtl button span{pointer-events:none}"
  + ".fbcols [data-fbcol]{width:34px;height:34px;min-height:34px;border-radius:99px;border:2px solid #555;background:var(--c);cursor:pointer;padding:0;position:relative}.fbcols [data-fbcol]::after{content:'';position:absolute;inset:-6px}.fbcols [data-fbcol].on{outline:3px solid var(--fbgold,#f2c14e);outline-offset:2px}.fbsp{flex:1}"
  + "#fbTxtBox[hidden]{display:none}.fbcols #fbUndo,.fbcols #fbRedo{min-height:44px;min-width:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font-size:20px;padding:0;cursor:pointer}.fbcols #fbUndo[disabled],.fbcols #fbRedo[disabled]{opacity:.4}.fbzoom #fbHand.on{background:var(--fbgold,#f2c14e);color:#1a1408}"
  + ".fbtip{font-size:12px;color:var(--mut,#999);margin-top:4px;min-height:16px}.fbsm{font-size:12px;color:var(--mut,#999)}.fbrow audio{height:40px;max-width:220px}#fbTxtBox input{flex:1;min-height:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg,#0e0e12);color:var(--tx,#eee);font:inherit;font-size:16px;padding:0 10px}"
  + ".fbshots .fbth{position:relative;display:inline-flex}.fbshots .fbth>button:first-child{padding:0;border:2px solid var(--bd2,#333);border-radius:8px;background:none;cursor:pointer;min-height:44px}.fbshots .fbth.on>button:first-child{border-color:var(--fbgold,#f2c14e)}.fbshots img{display:block;height:56px;border-radius:6px}.fbthx{position:absolute;top:-10px;right:-10px;width:28px;height:28px;border-radius:99px;border:1px solid #555;background:#222;color:#eee;cursor:pointer;padding:0}.fbthx::after{content:'';position:absolute;inset:-8px}"
  + ".fbbar{position:fixed;left:50%;transform:translateX(-50%);top:calc(var(--fbnav,60px) + 8px);z-index:2700;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 16px);box-sizing:border-box;background:#1d1a10;border:1px solid #f2c14e;color:#f6e7bf;border-radius:16px;padding:6px 8px 6px 12px;box-shadow:0 8px 30px rgba(0,0,0,.5);font-size:14px}.fbbar button{min-height:44px;border-radius:12px;border:1px solid rgba(242,193,78,.5);background:transparent;color:#f6e7bf;font:inherit;padding:0 12px;cursor:pointer}.fbbar .fbgo{background:#f2c14e;color:#1a1408;border:0;font-weight:700}"
  + "details.fbmeta summary{cursor:pointer;min-height:32px}.fblink{background:none;border:0;color:var(--acc,#a78bfa);text-decoration:underline;font:inherit;cursor:pointer;min-height:44px}"
  + ".fbst{font-size:13px;border-radius:99px;padding:2px 10px}.fbst.p{background:rgba(242,193,78,.15);color:#f2c14e}.fbst.ok{background:rgba(94,234,212,.15);color:#5eead4}.fbst.q,.fbst.re{background:rgba(167,139,250,.18);color:#c4b5fd}"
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
// 10-dic (Redox, encargo B): marking tools on the screenshot (arrow, box, circle, short text, colours, undo/redo, delete a mark,
// blur an area with private data), several screenshots per feedback, "point at it" (tap an element: highlighted on a new
// screenshot), type and priority, a voice note, and what is attached by itself (screen, URL, account, app version, screen size,
// last errors). Marks are stored in IMAGE pixels (like the strokes before), so they stay in place at any zoom and are drawn
// 1:1 on the full-size picture that is sent.
let ST = null;
// 9-dic (QA M8): the phone's Back button closes the Feedback sheet (like the other sheets) instead of moving the page under it.
// Opening pushes one history entry; Back pops it and we close. Closing any other way (Cancel, Send, Esc) pops our entry
// quietly so the app's own Back handling never sees it.
let FBH = false, FBSKIP = false;
// app.js asks this first in its popstate handler (it was registered earlier, so it can't be pre-empted here).
window.fbPop = () => {
  if (FBSKIP) { FBSKIP = false; return true; }
  // 11-dic: while «Sending…» runs the sheet stays (it used to close, the send went on and a failure was lost): Back re-adds our entry
  if (FBH && document.getElementById("fbRoot")) { FBH = false; if (ST && ST.busy) fbPush(); else close(); return true; }
  return false;
};
function fbPush() { try { history.pushState(Object.assign({}, history.state || {}, { fb: 1 }), "", location.href); FBH = true; } catch (_) {} }
function close() {
  if (FBH) { FBH = false; if (history.state && history.state.fb) { FBSKIP = true; history.back(); } }
  if (ST && ST.ro) ST.ro.disconnect(); if (ST && ST.esc) document.removeEventListener("keydown", ST.esc, true);
  if (ST && ST.rec) { try { ST.rec.stop(); } catch (_) {} } stopPick();
  const r = document.getElementById("fbRoot"); if (r) r.remove();
  const b = document.getElementById("fbBtn"); if (b) { b.disabled = false; b.focus({ preventScroll: true }); } ST = null;
}
const COLORS = [["#ff3b30", "Red"], ["#f2c14e", "Gold"], ["#34c759", "Green"], ["#0a84ff", "Blue"], ["#ffffff", "White"], ["#111111", "Black"]];
const TOOLS = [["pen", "✏️", "Draw"], ["arrow", "➚", "Arrow"], ["rect", "▭", "Box"], ["ellipse", "◯", "Circle"], ["text", "T", "Text"], ["blur", "▦", "Blur: hide private data"], ["erase", "⌫", "Delete a mark: tap it"]]; // ✋ Move lives in the zoom row
const MAXSHOTS = 4;
// pixelate one area of the picture (hides private data for real: the sent JPEG only has the big blocks)
function pixelate(x, base, a, b) {
  const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]))), y0 = Math.max(0, Math.round(Math.min(a[1], b[1])));
  const w = Math.min(base.width, Math.round(Math.max(a[0], b[0]))) - x0, h = Math.min(base.height, Math.round(Math.max(a[1], b[1]))) - y0;
  if (w < 2 || h < 2) return;
  const k = Math.max(8, Math.round(Math.min(base.width, base.height) / 45));
  const t = document.createElement("canvas"); t.width = Math.max(1, Math.ceil(w / k)); t.height = Math.max(1, Math.ceil(h / k));
  t.getContext("2d").drawImage(base, x0, y0, w, h, 0, 0, t.width, t.height);
  const sm = x.imageSmoothingEnabled; x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, t.width, t.height, x0, y0, w, h); x.imageSmoothingEnabled = sm;
}
function paintShape(x, s) {
  x.strokeStyle = s.c || "#ff3b30"; x.fillStyle = s.c || "#ff3b30"; x.lineWidth = s.w; x.lineCap = "round"; x.lineJoin = "round";
  if (s.type === "pen") {
    const p = s.pts; if (!p.length) return;
    if (p.length === 1) { x.beginPath(); x.arc(p[0][0], p[0][1], s.w / 2, 0, 7); x.fill(); return; }
    x.beginPath(); x.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) x.lineTo(p[i][0], p[i][1]); x.stroke(); return;
  }
  const [ax, ay] = s.a, [bx, by] = s.b || s.a;
  if (s.type === "rect") { x.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)); return; }
  if (s.type === "ellipse") { x.beginPath(); x.ellipse((ax + bx) / 2, (ay + by) / 2, Math.max(1, Math.abs(bx - ax) / 2), Math.max(1, Math.abs(by - ay) / 2), 0, 0, Math.PI * 2); x.stroke(); return; }
  if (s.type === "arrow") {
    const an = Math.atan2(by - ay, bx - ax), hl = Math.max(s.w * 4, 14);
    x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke();
    x.beginPath(); x.moveTo(bx, by); x.lineTo(bx - hl * Math.cos(an - 0.45), by - hl * Math.sin(an - 0.45)); x.lineTo(bx - hl * Math.cos(an + 0.45), by - hl * Math.sin(an + 0.45)); x.closePath(); x.fill(); return;
  }
  if (s.type === "text") {
    x.font = "700 " + s.size + "px system-ui,-apple-system,Segoe UI,Roboto,sans-serif"; x.textBaseline = "top";
    x.lineWidth = Math.max(2, s.size / 5); x.strokeStyle = s.c === "#111111" ? "#ffffff" : "#000000"; x.strokeText(s.text, ax, ay); x.fillText(s.text, ax, ay);
  }
}
// blurred areas first (they repaint the picture underneath), then every other mark in the order it was made
function paintShapes(x, shapes, base) {
  for (const s of shapes) if (s.type === "blur" && base) pixelate(x, base, s.a, s.b);
  for (const s of shapes) if (s.type !== "blur") paintShape(x, s);
}
// the blur boxes are shown with a dashed outline while editing (not in the sent picture)
function paintBlurFrames(x, shapes, sc) {
  x.save(); x.setLineDash([6 / sc, 4 / sc]); x.lineWidth = 1.5 / sc; x.strokeStyle = "#f2c14e";
  for (const s of shapes) if (s.type === "blur") x.strokeRect(Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.abs(s.b[0] - s.a[0]), Math.abs(s.b[1] - s.a[1]));
  x.restore();
}
// the picture that is sent: full size, with the marks drawn at full resolution
function exportCanvas(sh) {
  if (!ST || !ST.base) return null;
  const s = sh || ST.shots[ST.i], c = document.createElement("canvas"); c.width = s === ST.shots[ST.i] ? ST.base.width : s.base.width; c.height = s.base.height;
  const x = c.getContext("2d"); x.drawImage(s.base, 0, 0); paintShapes(x, s.shapes, s.base); return c;
}
// distance from point p to segment a-b
function dseg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
function hit(p, tol) {
  const sh = ST.shapes;
  for (let i = sh.length - 1; i >= 0; i--) {
    const s = sh[i];
    if (s.type === "pen") { const q = s.pts; if (q.length === 1 ? Math.hypot(p[0] - q[0][0], p[1] - q[0][1]) < tol : q.some((v, j) => j && dseg(p, q[j - 1], v) < tol)) return i; continue; }
    if (s.type === "text") { const w = s.text.length * s.size * 0.62; if (p[0] > s.a[0] - tol && p[0] < s.a[0] + w + tol && p[1] > s.a[1] - tol && p[1] < s.a[1] + s.size + tol) return i; continue; }
    const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), y0 = Math.min(s.a[1], s.b[1]), y1 = Math.max(s.a[1], s.b[1]);
    if (s.type === "arrow" && dseg(p, s.a, s.b) < tol) return i;
    if (s.type === "blur" && p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1) return i;
    if (s.type === "rect" && p[0] > x0 - tol && p[0] < x1 + tol && p[1] > y0 - tol && p[1] < y1 + tol && !(p[0] > x0 + tol && p[0] < x1 - tol && p[1] > y0 + tol && p[1] < y1 - tol)) return i;
    if (s.type === "ellipse") { const rx = (x1 - x0) / 2 || 1, ry = (y1 - y0) / 2 || 1, d = Math.hypot((p[0] - (x0 + rx)) / rx, (p[1] - (y0 + ry)) / ry); if (Math.abs(d - 1) * Math.min(rx, ry) < tol) return i; }
  }
  return -1;
}
// undo / redo: a list of what was done (add a mark, delete a mark) per screenshot
function did(op) { ST.hist.push(op); ST.redo.length = 0; redraw(); }
function undo() { const op = ST.hist.pop(); if (!op) return; if (op.op === "add") { const i = ST.shapes.indexOf(op.s); if (i >= 0) ST.shapes.splice(i, 1); } else ST.shapes.splice(Math.min(op.i, ST.shapes.length), 0, op.s); ST.redo.push(op); redraw(); }
function redoOp() { const op = ST.redo.pop(); if (!op) return; if (op.op === "add") ST.shapes.push(op.s); else { const i = ST.shapes.indexOf(op.s); if (i >= 0) ST.shapes.splice(i, 1); } ST.hist.push(op); redraw(); }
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
  paintShapes(x, ST.shapes, ST.base); paintBlurFrames(x, ST.shapes, s);
  x.setTransform(1, 0, 0, 1, 0, 0);
  const z = document.getElementById("fbZoomV"); if (z) z.textContent = Math.round(v.z * 100) + "%";
  const zi = document.getElementById("fbZin"), zo = document.getElementById("fbZout"), zf = document.getElementById("fbZfit");
  if (zi) zi.disabled = v.z >= ZM.MAX - 1e-6; if (zo) zo.disabled = v.z <= ZM.MIN + 1e-6; if (zf) zf.disabled = v.z <= ZM.MIN + 1e-6;
  const u = document.getElementById("fbUndo"); if (u) u.disabled = !ST.hist.length;
  const r = document.getElementById("fbRedo"); if (r) r.disabled = !ST.redo.length;
}
function setTool(t) {
  if (t !== "move") ST.lastTool = t; ST.tool = t; ST.mode = t === "move" ? "move" : "draw";
  document.querySelectorAll("#fbRoot [data-fbtool]").forEach(b => { const on = b.dataset.fbtool === t; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
  const h = document.getElementById("fbHand"); if (h) { h.setAttribute("aria-pressed", t === "move" ? "true" : "false"); h.classList.toggle("on", t === "move"); }
  if (ST.cv) ST.cv.style.cursor = t === "move" ? "grab" : t === "erase" ? "pointer" : t === "text" ? "text" : "crosshair";
  const tip = document.getElementById("fbTip"); if (tip) tip.textContent = TIPS[t] || "";
}
function setMode(m) { setTool(m === "move" ? "move" : (ST.tool && ST.tool !== "move" ? ST.tool : "pen")); }
const TIPS = { pen: "Draw with your finger or the mouse", arrow: "Drag from where the arrow starts to what it points at", rect: "Drag to draw a box", ellipse: "Drag to draw a circle",
  text: "Tap where the text goes", blur: "Drag over private data (email, wallet…) to hide it", erase: "Tap a mark to delete it", move: "Drag to move the zoomed picture (two fingers also move it)" };
function setColor(c) { ST.color = c; document.querySelectorAll("#fbRoot [data-fbcol]").forEach(b => { const on = b.dataset.fbcol === c; b.classList.toggle("on", on); b.setAttribute("aria-checked", on ? "true" : "false"); }); }
function zoomBy(k) { const v = ST.v; ZM.zoomAt(v, k, v.vw / 2, v.vh / 2); redraw(); }
// one finger / mouse: the chosen tool (or move in hand mode); two fingers: pinch to zoom + move; wheel: zoom at the pointer
function bindView(c) {
  const P = new Map(); let g = null; // gesture: {k:"draw"|"shape"|"text"|"erase"|"pan"|"pinch"|"none", ...}
  const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const two = () => { const a = Array.from(P.values()); return { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, m: [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2] }; };
  const ip = p => { const q = ZM.toImg(ST.v, p[0], p[1]); return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]; };
  const drop = st => { const i = ST.shapes.indexOf(st); if (i >= 0) ST.shapes.splice(i, 1); };
  c.addEventListener("pointerdown", e => {
    e.preventDefault(); if (ST.busy) return; // 14-dic (review of #559): greyed out while «Sending…», so it must not draw, pan or zoom
    try { c.setPointerCapture(e.pointerId); } catch (_) {}
    P.set(e.pointerId, at(e));
    if (P.size === 1) {
      const p = at(e), w = ZM.width(ST.v), col = ST.color;
      if (ST.mode === "move" || e.button === 1 || e.button === 2) { g = { k: "pan", last: p }; c.style.cursor = "grabbing"; }
      else if (ST.tool === "erase" || ST.tool === "text") g = { k: ST.tool, p0: p };
      else if (ST.tool === "pen") { const st = { type: "pen", c: col, w, pts: [ip(p)], t0: performance.now() }; ST.shapes.push(st); g = { k: "draw", st }; redraw(); }
      else { const q = ip(p), st = { type: ST.tool, c: col, w: ST.tool === "blur" ? 0 : w * 1.2, a: q, b: q.slice(), t0: performance.now() }; ST.shapes.push(st); g = { k: "shape", st, p0: p }; redraw(); }
    } else if (P.size === 2) {
      // a second finger: this is a pinch, not a mark; drop the one the first finger had just started
      if (g && (g.k === "draw" || g.k === "shape")) { const st = g.st; if (g.k === "shape" || performance.now() - st.t0 < 400 || st.pts.length < 8) drop(st); }
      const t = two(); g = { k: "pinch", d: t.d, m: t.m }; redraw();
    }
  });
  c.addEventListener("pointermove", e => {
    if (!P.has(e.pointerId)) return; e.preventDefault();
    const p = at(e); P.set(e.pointerId, p);
    if (!g) return;
    if (g.k === "draw") { g.st.pts.push(ip(p)); redraw(); }
    else if (g.k === "shape") { g.st.b = ip(p); redraw(); }
    else if (g.k === "pan") { ZM.panBy(ST.v, p[0] - g.last[0], p[1] - g.last[1]); g.last = p; redraw(); }
    else if (g.k === "pinch" && P.size >= 2) { const t = two(); ZM.zoomAt(ST.v, t.d / g.d, t.m[0], t.m[1]); ZM.panBy(ST.v, t.m[0] - g.m[0], t.m[1] - g.m[1]); g.d = t.d; g.m = t.m; redraw(); }
  });
  const end = e => {
    const p = P.get(e.pointerId); P.delete(e.pointerId);
    if (P.size) { if (g && g.k === "pinch") g = { k: "none" }; return; } // lifting one finger of a pinch never starts a mark
    const G = g; g = null;
    if (G && e.type === "pointerup") {
      if (G.k === "draw") did({ op: "add", s: G.st });
      else if (G.k === "shape") { if (Math.hypot(p[0] - G.p0[0], p[1] - G.p0[1]) < 6) drop(G.st); else did({ op: "add", s: G.st }); }
      else if (G.k === "erase") { const i = hit(ip(p), 14 / ZM.scale(ST.v)); if (i >= 0) { const s = ST.shapes.splice(i, 1)[0]; did({ op: "del", s, i }); } else say("Tap right on a mark to delete it"); }
      else if (G.k === "text" && Math.hypot(p[0] - G.p0[0], p[1] - G.p0[1]) < 12) addText(ip(p));
    } else if (G && (G.k === "draw" || G.k === "shape")) drop(G.st);
    setTool(ST.tool); redraw();
  };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
  c.addEventListener("contextmenu", e => e.preventDefault());
  c.addEventListener("wheel", e => { e.preventDefault(); if (ST.busy) return; const p = at(e); const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; ZM.zoomAt(ST.v, Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.002), p[0], p[1]); redraw(); }, { passive: false });
}
// short text on the picture: a small box right in the dialog (no browser prompt), Enter or OK puts it (not the Enter that confirms a Japanese/Chinese/Korean word)
function addText(at) {
  const box = document.getElementById("fbTxtBox"); if (!box) return;
  box.hidden = false; const i = document.getElementById("fbTxtIn"); i.value = ""; i.focus(); ST.textAt = at;
}
function putText() {
  const i = document.getElementById("fbTxtIn"), t = (i.value || "").trim().slice(0, 60), box = document.getElementById("fbTxtBox");
  box.hidden = true; if (!t || !ST.textAt) return;
  const s = { type: "text", c: ST.color, text: t, size: Math.round(Math.max(12, 20 / ZM.scale(ST.v))), a: ST.textAt }; ST.shapes.push(s); ST.textAt = null; did({ op: "add", s });
}
// ---------- several screenshots + "point at it" ----------
function newShot(base) { return { base, shapes: [], hist: [], redo: [], v: { iw: base.width, ih: base.height, vw: 0, vh: 0, z: 1, cx: base.width / 2, cy: base.height / 2 } }; }
function useShot(i) {
  const s = ST.shots[i]; if (!s) return; ST.i = i; ST.base = s.base; ST.shapes = s.shapes; ST.hist = s.hist; ST.redo = s.redo;
  const keep = ST.v ? { vw: ST.v.vw, vh: ST.v.vh } : null; ST.v = s.v; if (keep && !s.v.vw) Object.assign(s.v, keep);
  ST.strokes = s.shapes; // older code / tests count ST.strokes
  drawThumbs(); layout();
}
function drawThumbs() {
  const el = document.getElementById("fbShots"); if (!el || !ST) return;
  el.innerHTML = ST.shots.map((s, i) => { if (!s.thumb) { const c = document.createElement("canvas"), k = 72 / s.base.height; c.width = Math.max(1, Math.round(s.base.width * k)); c.height = 72; c.getContext("2d").drawImage(s.base, 0, 0, c.width, c.height); s.thumb = c.toDataURL("image/jpeg", 0.6); }
    return '<span class="fbth' + (i === ST.i ? " on" : "") + '"><button type="button" data-fbshot="' + i + '" aria-label="Screenshot ' + (i + 1) + '" aria-pressed="' + (i === ST.i) + '"><img alt="" src="' + s.thumb + '"></button>' + (ST.shots.length > 1 ? '<button type="button" class="fbthx" data-fbshotx="' + i + '" aria-label="Remove screenshot ' + (i + 1) + '">×</button>' : "") + "</span>"; }).join("")
    + (ST.shots.length < MAXSHOTS ? '<button type="button" class="fbadd" data-fbmore="shot" title="Go to another screen and take one more">＋ Screenshot</button><button type="button" class="fbadd" data-fbmore="pick" title="Tap the part of the screen you mean: it gets highlighted">👆 Point at it</button>' : "");
}
let PICK = null;
function stopPick() { if (!PICK) return; document.removeEventListener("pointerdown", PICK.down, true); document.removeEventListener("click", PICK.click, true); const b = document.getElementById("fbBar"); if (b) b.remove(); PICK = null; }
function selOf(el) {
  const parts = []; let e = el;
  for (let n = 0; e && e.nodeType === 1 && n < 4; n++, e = e.parentElement) {
    let s = e.tagName.toLowerCase(); if (e.id) { parts.unshift(s + "#" + e.id); break; }
    const d = Array.from(e.attributes).find(a => /^data-/.test(a.name)); if (d) s += "[" + d.name + (d.value && d.value.length < 40 ? '="' + d.value + '"' : "") + "]";
    else if (e.classList.length) s += "." + Array.from(e.classList).slice(0, 2).join(".");
    parts.unshift(s);
  }
  return parts.join(" > ").slice(0, 200);
}
// the dialog steps aside: a small bar says what to do; "pick" takes the next tap on the page (it does nothing else)
function more(kind) {
  if (!ST || ST.shots.length >= MAXSHOTS) return;
  const root = document.getElementById("fbRoot"); root.style.display = "none";
  const bar = document.createElement("div"); bar.id = "fbBar"; bar.className = "fbbar"; bar.setAttribute("role", "status");
  bar.innerHTML = (kind === "pick" ? "<span>👆 Tap the part of the screen you mean</span>" : '<span>Go to the screen you want, then</span><button type="button" class="fbgo" data-fbtake="1">📸 Take it</button>') + '<button type="button" data-fbback="1">Cancel</button>';
  document.body.appendChild(bar);
  const back = async (shot, el) => {
    stopPick(); root.style.display = "";
    if (!shot) return;
    ST.shots.push(newShot(shot)); const i = ST.shots.length - 1;
    if (el) { // highlight it on the new screenshot: a box around it, in the colour chosen
      const k = shot.width / (document.documentElement.clientWidth || innerWidth), r = el.r, pad = 6;
      const s = { type: "rect", c: ST.color === "#111111" ? "#ff3b30" : ST.color, w: Math.max(3, 3 * k), a: [Math.max(0, (r.left - pad) * k), Math.max(0, (r.top - pad) * k)], b: [Math.min(shot.width, (r.right + pad) * k), Math.min(shot.height, (r.bottom + pad) * k)] };
      ST.shots[i].shapes.push(s); ST.shots[i].hist.push({ op: "add", s }); ST.element = { sel: el.sel, text: el.text };
    }
    useShot(i);
  };
  const take = async el => { bar.remove(); let shot = null; try { shot = await capture(); } catch (_) {} if (!shot) say("Couldn't take the screenshot"); back(shot, el); };
  PICK = { down: null, click: null };
  bar.addEventListener("click", e => { const t = e.target.closest("button"); if (!t) return; e.preventDefault(); e.stopPropagation(); if (t.dataset.fbback) back(null); else if (t.dataset.fbtake) { PICK.down && document.removeEventListener("pointerdown", PICK.down, true); take(null); } });
  if (kind === "pick") {
    PICK.down = e => { if (e.target.closest && e.target.closest("#fbBar")) return; e.preventDefault(); e.stopPropagation();
      const el = e.target.nodeType === 1 ? e.target : e.target.parentElement; if (!el) return;
      const r = el.getBoundingClientRect(), info = { r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, sel: selOf(el), text: String(el.innerText || el.getAttribute("aria-label") || el.getAttribute("alt") || "").replace(/\s+/g, " ").trim().slice(0, 120) };
      document.removeEventListener("pointerdown", PICK.down, true); setTimeout(() => take(info), 60); };
    PICK.click = e => { if (e.target.closest && e.target.closest("#fbBar")) return; e.preventDefault(); e.stopPropagation(); };
    document.addEventListener("pointerdown", PICK.down, true); document.addEventListener("click", PICK.click, true);
  }
}
// ---------- what is attached by itself ----------
function appVersion() {
  const v = Array.from(document.scripts).map(s => /\/(app|real|tickets|inbox|guide|feedback|pay|market)\.js\?v=(\d+)/.exec(s.src || "")).filter(Boolean).map(m => m[1] + " " + m[2]);
  return ((CTXV.sw ? CTXV.sw + " · " : "") + v.join(" · ")).slice(0, 200);
}
const CTXV = { sw: "" };
try { if (window.caches) caches.keys().then(k => { CTXV.sw = (k.find(x => /^sides-shell-/.test(x)) || "").replace("sides-shell-", "shell "); }).catch(() => {}); } catch (_) {}
// ---------- voice note (if the browser can record) ----------
// the page's Permissions-Policy (vercel.json) may forbid the microphone: then the button is not shown at all (it could never work)
const MICOK = (() => { try { const p = document.permissionsPolicy || document.featurePolicy; return !p || !p.allowsFeature || p.allowsFeature("microphone"); } catch (_) { return true; } })();
const CANREC = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder) && MICOK;
async function recToggle() {
  const b = document.getElementById("fbRec"); if (!b || !ST) return;
  if (ST.rec) { try { ST.rec.stop(); } catch (_) {} return; }
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (_) { say("No microphone access · you can still write"); return; }
  const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (_) { return false; } }) || "";
  let mr; try { mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : undefined); } catch (_) { stream.getTracks().forEach(t => t.stop()); say("Can't record on this browser"); return; }
  const chunks = [], t0 = Date.now(); ST.rec = mr;
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); clearInterval(tick); if (!ST) return; ST.rec = null;
    const blob = new Blob(chunks, { type: (mr.mimeType || mime || "audio/webm").split(";")[0] }); ST.voice = { blob, secs: Math.max(1, Math.round((Date.now() - t0) / 1000)) };
    drawVoice(); };
  const tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); b.textContent = "■ Stop · 0:" + String(s).padStart(2, "0"); if (s >= 60) { try { mr.stop(); } catch (_) {} } }, 250);
  mr.start(); b.textContent = "■ Stop · 0:00"; b.classList.add("on");
}
function drawVoice() {
  const box = document.getElementById("fbVoice"); if (!box || !ST) return;
  if (!ST.voice) { box.innerHTML = CANREC ? '<button type="button" id="fbRec" data-fbrec="1">🎙 Voice note</button><span class="fbsm">up to 60 s</span>' : ""; return; }
  if (ST.voiceUrl) URL.revokeObjectURL(ST.voiceUrl); ST.voiceUrl = URL.createObjectURL(ST.voice.blob);
  box.innerHTML = '<audio controls src="' + ST.voiceUrl + '"></audio><button type="button" data-fbrecx="1" aria-label="Delete the voice note">🗑</button>';
}
const blobUrl = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(b); });
// ---------- the sheet ----------
function chips(name, list, cur) { return list.map(([k, n]) => '<button type="button" class="fbchip' + (cur === k ? " on" : "") + '" data-fb' + name + '="' + k + '" aria-pressed="' + (cur === k) + '">' + n + "</button>").join(""); }
function openDialog(shot, ctx) {
  ST = { shots: shot ? [newShot(shot)] : [], i: 0, base: null, cv: null, shapes: [], hist: [], redo: [], strokes: [], ctx, mode: "draw", tool: "pen", color: COLORS[0][0], kind: null, prio: null, v: null };
  const root = document.createElement("div");
  root.id = "fbRoot"; root.className = "fbov";
  if (!FBH) fbPush();
  root.innerHTML = '<div class="fbdlg" role="dialog" aria-modal="true" aria-labelledby="fbT"><h2 id="fbT" tabindex="-1">Send feedback</h2>'
    + '<div class="fbsub">It goes straight to the Dentro team, with a picture of this screen.</div>'
    + (ctx.point ? '<div class="fbmeta" style="color:var(--fbgold,#f2c14e)">🧪 About the test: <b>' + esc(ctx.pointTitle || ctx.point) + "</b></div>" : "")
    // the comment first: below the screenshot + zoom tools it opened under the fold on an iPhone 13 (y 643 of 664) and in landscape
    + '<label for="fbTx" class="fblbl">What should change?</label><textarea id="fbTx" maxlength="2000" placeholder="What should change?"></textarea><div id="fbTxErr" class="fberr" role="alert"></div>'
    + '<div class="fbrow" role="group" aria-label="Type">' + chips("kind", [["bug", "🐞 Bug"], ["idea", "💡 Idea"], ["text", "✏️ Text"]], null) + '</div>'
    + '<div class="fbrow" role="group" aria-label="Priority (optional)"><span class="fbsm">Priority</span>' + chips("prio", [["low", "Low"], ["normal", "Normal"], ["high", "High"]], null) + "</div>"
    + '<div id="fbVoice" class="fbrow"></div>'
    + (shot ? '<div class="fbtl" role="toolbar" aria-label="Marking tools">' + TOOLS.map(([k, ic, n]) => '<button type="button" data-fbtool="' + k + '"' + (k === "move" ? ' id="fbHand"' : "") + ' aria-pressed="false" title="' + n + '" aria-label="' + n + '"><span aria-hidden="true">' + ic + "</span></button>").join("") + "</div>"
      + '<div class="fbcols" role="radiogroup" aria-label="Colour">' + COLORS.map(([c, n]) => '<button type="button" role="radio" aria-checked="false" data-fbcol="' + c + '" aria-label="' + n + '" title="' + n + '" style="--c:' + c + '"></button>').join("")
      + '<span class="fbsp"></span><button type="button" id="fbUndo" disabled title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button type="button" id="fbRedo" disabled title="Redo (Ctrl+Y)" aria-label="Redo">↷</button></div>'
      + '<div class="fbtip" id="fbTip" aria-live="polite"></div>'
      + '<div class="fbshot" id="fbShot"><canvas id="fbCv" aria-label="Screenshot of this screen. Mark it with the tools above. Pinch or use + and − to zoom."></canvas></div>'
      + '<div id="fbTxtBox" class="fbrow" hidden><input id="fbTxtIn" maxlength="60" enterkeyhint="done" placeholder="Short text" aria-label="Text to put on the picture"><button type="button" data-fbtxtok="1">OK</button></div>'
      + '<div class="fbzoom" role="toolbar" aria-label="Zoom"><button type="button" id="fbZout" aria-label="Zoom out">−</button><span id="fbZoomV" aria-live="polite">100%</span><button type="button" id="fbZin" aria-label="Zoom in">+</button>'
      + '<button type="button" id="fbZfit" title="See the whole screenshot">Fit</button><button type="button" id="fbHand" data-fbtool="move" aria-pressed="false" title="Move the zoomed picture (two fingers also move it)">✋ Move</button><button type="button" id="fbBig">Bigger</button></div>'
      + '<div class="fbshots" id="fbShots"></div>'
      + '<div class="fbtools"><label><input type="checkbox" id="fbInc" checked> Include screenshots</label></div>'
      : '<div class="fberr">Couldn\'t take the screenshot on this device. You can still send your comment.</div>')
    + '<details class="fbmeta"><summary>Sent with it: this screen (' + esc(ctx.screen) + "), " + (ctx.who === "visitor" ? "you as a visitor" : "your name") + ', the app version, your screen size and the last errors</summary><div class="fbsm" style="white-space:normal;overflow-wrap:anywhere">'
      + esc(location.href.slice(0, 160)) + "<br>" + esc(ctx.who) + " · " + esc(ctx.version || appVersion()) + " · " + innerWidth + "×" + innerHeight + (ERRLOG.length ? "<br>Errors: " + esc(ERRLOG.slice(-3).join(" | ")) : "<br>No errors seen") + "</div></details>"
    + '<div id="fbErr" class="fberr" role="alert"></div>'
    + '<div class="fbacts"><button type="button" id="fbCancel">Cancel</button><button type="button" class="fbsend" id="fbSend">Send</button></div>'
    + '<div class="fbsm" style="margin-top:10px;text-align:center"><button type="button" class="fblink" data-fbmine="1">My feedback and its status</button></div></div>';
  document.body.appendChild(root);
  drawVoice();
  if (shot) {
    ST.cv = document.getElementById("fbCv"); bindView(ST.cv); useShot(0); setTool("pen"); setColor(COLORS[0][0]);
    if (window.ResizeObserver) { ST.ro = new ResizeObserver(() => layout()); ST.ro.observe(document.getElementById("fbShot")); }
    // 14-dic (review of #559): these looked off while «Sending…» but still zoomed, undid and resized
    const idle = f => () => { if (ST && !ST.busy) f(); };
    document.getElementById("fbZin").onclick = idle(() => zoomBy(1.5));
    document.getElementById("fbZout").onclick = idle(() => zoomBy(1 / 1.5));
    document.getElementById("fbZfit").onclick = idle(() => { ZM.fitAll(ST.v); ZM.clamp(ST.v); redraw(); });
    document.getElementById("fbUndo").onclick = idle(undo);
    document.getElementById("fbRedo").onclick = idle(redoOp);
    const bg = document.getElementById("fbBig"); bg.onclick = idle(() => { const s = document.getElementById("fbShot"); const on = s.classList.toggle("big"); bg.textContent = on ? "Smaller" : "Bigger"; layout(); });
    document.getElementById("fbTxtIn").addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); putText(); } });
  }
  // 11-dic: the «write something first» message clears as soon as you type
  document.getElementById("fbTx").addEventListener("input", e => { if (e.target.getAttribute("aria-invalid") !== "true") return; e.target.removeAttribute("aria-invalid"); e.target.removeAttribute("aria-describedby"); document.getElementById("fbTxErr").textContent = ""; });
  root.addEventListener("click", e => {
    if (ST && ST.busy) return; // 11-dic: nothing changes or closes while «Sending…» runs (see fbLock)
    if (e.target === root) return close();
    const t = e.target.closest && e.target.closest("button"); if (!t || !ST) return; const d = t.dataset;
    if (d.fbtool) setTool(d.fbtool === "move" && ST.tool === "move" ? (ST.lastTool || "pen") : d.fbtool);
    else if (d.fbcol) setColor(d.fbcol);
    else if (d.fbkind) { ST.kind = ST.kind === d.fbkind ? null : d.fbkind; root.querySelectorAll("[data-fbkind]").forEach(b => { const on = b.dataset.fbkind === ST.kind; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); }
    else if (d.fbprio) { ST.prio = ST.prio === d.fbprio ? null : d.fbprio; root.querySelectorAll("[data-fbprio]").forEach(b => { const on = b.dataset.fbprio === ST.prio; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); }
    else if (d.fbshot) useShot(+d.fbshot);
    else if (d.fbshotx) { const i = +d.fbshotx; ST.shots.splice(i, 1); useShot(Math.min(ST.i >= i ? Math.max(0, ST.i - 1) : ST.i, ST.shots.length - 1)); }
    else if (d.fbmore) more(d.fbmore);
    else if (d.fbrec) recToggle();
    else if (d.fbrecx) { ST.voice = null; drawVoice(); }
    else if (d.fbtxtok) putText();
    else if (d.fbmine && window.DentroFeedback && DentroFeedback.mine) DentroFeedback.mine();
  });
  // Escape on document: on touch the dialog may not hold focus (keys go to body), #253
  // Tab stays inside the dialog (like the other sheets); it used to walk out to the page behind
  ST.esc = e => {
    if (!document.getElementById("fbRoot") || document.getElementById("fbRoot").style.display === "none") { if (e.key === "Escape" && PICK) { e.preventDefault(); stopPick(); const r = document.getElementById("fbRoot"); if (r) r.style.display = ""; } return; }
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); if (!ST.busy) close(); return; }
    if (e.key !== "Tab") return;
    const d = root.querySelector(".fbdlg"); e.stopPropagation();
    const f = [...d.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  };
  document.addEventListener("keydown", ST.esc, true);
  root.addEventListener("keydown", e => {
    if (!ST || !ST.cv || ST.busy || (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName))) return;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomBy(1.5); } else if (e.key === "-") { e.preventDefault(); zoomBy(1 / 1.5); }
    else if (e.key === "0") { e.preventDefault(); ZM.fitAll(ST.v); ZM.clamp(ST.v); redraw(); }
    else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); redoOp(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  }, true);
  document.getElementById("fbCancel").onclick = () => { if (!ST || !ST.busy) close(); };
  document.getElementById("fbSend").onclick = send;
  setTimeout(() => { const t = document.getElementById("fbTx"); if (t && !matchMedia("(pointer:coarse)").matches) t.focus({ preventScroll: true }); else { const h = document.getElementById("fbT"); if (h) h.focus({ preventScroll: true }); } }, 50);
}
// 16-dic (review of #582): API codes (sign_in_required…) shown in plain words via RealUI.emsg, never raw
const emsg = e => window.RealUI && RealUI.emsg ? RealUI.emsg(e) : String(e && e.message || "error");
const ERRS = { rate_limited: "You've sent several in a short time. Try again in a few minutes.", empty_feedback: "Write what should change (or mark the screenshot) first.",
  bad_image: "The screenshots were too big. Remove one or untick Include screenshots.", body_too_large: "The screenshots were too big. Remove one or untick Include screenshots.", bad_audio: "The voice note couldn't be sent. Delete it and try again.",
  timeout: "Couldn't send it. Try again." };
// JPEGs that fit the request (the API takes 2.5 MB of text in total): lower quality / size until they fit
function jpegs(list, budget) {
  for (const [q, k] of [[0.82, 1], [0.66, 1], [0.5, 1], [0.5, 0.75], [0.4, 0.6]]) {
    const out = list.map(c => { if (k === 1) return c.toDataURL("image/jpeg", q); const s = document.createElement("canvas"); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext("2d").drawImage(c, 0, 0, s.width, s.height); return s.toDataURL("image/jpeg", q); });
    if (out.reduce((a, x) => a + x.length, 0) <= budget) return out;
  }
  return null;
}
// 11-dic: while «Sending…» runs, Cancel / Esc / Back / the backdrop used to close the sheet: the feedback was still sent, and if it
// failed the error went to a closed sheet and the text, screenshots and voice note were gone. Now the sheet stays (aria-busy), the
// box is read-only and the type/priority/tools don't change (they were already read); all comes back if it fails.
function fbLock(on) {
  if (!ST) return; ST.busy = on;
  const d = document.querySelector("#fbRoot .fbdlg"), c = document.getElementById("fbCancel"), t = document.getElementById("fbTx"), b = document.getElementById("fbSend");
  if (d) { if (on) d.setAttribute("aria-busy", "true"); else d.removeAttribute("aria-busy"); }
  if (c) { if (on) c.setAttribute("aria-disabled", "true"); else c.removeAttribute("aria-disabled"); }
  if (t) { t.readOnly = on; if (on) t.setAttribute("aria-busy", "true"); else t.removeAttribute("aria-busy"); }
  if (b) { if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
  // 12-dic (review of #477): «Include screenshots» could still be unticked while sending, so a retry went without them
  const i = document.getElementById("fbInc"); if (i) i.disabled = on;
}
// 12-dic (review of #477): a POST that never answers (bad mobile network, ~2 MB of screenshots) left the sheet locked on «Sending…»
// with no way out. After FB_TMO it is cancelled and the error comes back with the text, screenshots and voice note intact.
const FB_TMO = 40000;
async function send() {
  if (!ST) return;
  const tx = (document.getElementById("fbTx").value || "").trim(), inc = !!(ST.shots.length && document.getElementById("fbInc") && document.getElementById("fbInc").checked);
  const er = document.getElementById("fbErr"), btn = document.getElementById("fbSend");
  const marked = inc && ST.shots.some(s => s.shapes.length);
  // 11-dic: an empty Send wrote the message next to the Send button, but focus jumped to the box at the top: with a screenshot
  // (canvas + tools in between) the message was off screen on a phone. Now it shows under the box, which is marked aria-invalid.
  if (!tx && !marked && !ST.voice) { const b = document.getElementById("fbTx"); er.textContent = ""; document.getElementById("fbTxErr").textContent = ERRS.empty_feedback; b.setAttribute("aria-invalid", "true"); b.setAttribute("aria-describedby", "fbTxErr"); b.focus(); return; }
  btn.disabled = true; btn.textContent = "Sending…"; fbLock(true); er.textContent = ""; document.getElementById("fbTxErr").textContent = "";
  let image = null, images = [], audio = null;
  if (ST.voice) { audio = await blobUrl(ST.voice.blob); if (audio && audio.length > 6e5) { audio = null; say("The voice note was too long · sent without it"); } }
  // screenshots in the order they were taken (the first one is the main picture)
  if (inc) { const full = exportCanvas(ST.shots[0]); const all = jpegs([full].concat(ST.shots.slice(1).map(s => exportCanvas(s))), 2.2e6 - (audio ? audio.length : 0)); if (all) { image = all[0]; images = all.slice(1); } else { image = full.toDataURL("image/jpeg", 0.5); images = []; } }
  const meta = { version: ST.ctx.version || appVersion(), account: ST.ctx.who, errors: ERRLOG.slice(-5), element: ST.element || undefined, voice_s: ST.voice ? ST.voice.secs : undefined, shots: inc ? 1 + images.length : 0 };
  let tmo = 0;
  try {
    const ac = window.AbortController ? new AbortController() : null;
    const late = new Promise((_, no) => { tmo = setTimeout(() => { no(new Error("timeout")); if (ac) ac.abort(); }, FB_TMO); });
    const j = await Promise.race([late, api("/api/feedback", { method: "POST", signal: ac ? ac.signal : undefined, body: { action: "feedback", text: tx, image, images, marked, kind: ST.kind || undefined, priority: ST.prio || undefined, audio: audio || undefined, meta,
      screen: ST.ctx.screen, point: ST.ctx.point || undefined, url: location.href.slice(0, 500), device: device(), client_at: new Date().toISOString() } })]);
    clearTimeout(tmo);
    try { const k = "sides_fb_sent", a = JSON.parse(localStorage.getItem(k) || "[]"); if (j && j.id) { a.unshift(j.id); localStorage.setItem(k, JSON.stringify(a.slice(0, 50))); } } catch (_) {}
    close(); say("Thanks! Your feedback reached the Dentro team.");
  } catch (e) {
    clearTimeout(tmo); fbLock(false); btn.disabled = false; btn.textContent = "Send";
    er.textContent = ERRS[e.message] || (e.message === "You're offline" ? "You're offline. Try again when you're back online." : "Couldn't send it (" + emsg(e) + "). Try again.");
  }
}
async function start(opts) {
  if (document.getElementById("fbRoot")) return;
  const b = document.getElementById("fbBtn"); if (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); }
  const ctx = { screen: screenName(), who: who(), version: appVersion() };
  if (opts && typeof opts.point === "string") { ctx.point = opts.point.slice(0, 40); ctx.pointTitle = String(opts.title || "").slice(0, 80); } // 10-dic: sent from the Test guide (guide.js)
  else { try { const a = sessionStorage.getItem("sides_guide_active"); if (a && window.SidesGuide) { const p = SidesGuide.all().find(x => x.id === a); if (p) { ctx.point = p.id; ctx.pointTitle = p.t; } } } catch (_) {} }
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


// ---------- My feedback: what I sent and its status (10-dic, encargo B) ----------
// Status = the line the team keeps in FEEDBACK.md (copied to the test DB by the server job): pending / applied (PR #…) / question.
const STATE = s => { const t = String(s || "").toLowerCase(); return /^aplicado|applied/.test(t) ? ["ok", "✅ Applied"] : /^duda|🙋|question/.test(t) ? ["q", "🙋 Question for you"] : /🔁/.test(t) ? ["re", "🔁 Being redone"] : ["p", "⏳ Pending"]; };
const KIND = { bug: "🐞 Bug", idea: "💡 Idea", text: "✏️ Text" };
function shortState(s) { const m = /PR #(\d+)/.exec(String(s || "")); return m ? "PR #" + m[1] : ""; }
const fdate = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }; // same as the rest of the app, not the phone language
let MINE_N = 0;
async function mine() {
  if (document.getElementById("fbRoot")) close();
  if (typeof showM !== "function") return;
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">My feedback</h2><div class="small mut" data-fbmload="' + (++MINE_N) + '">Loading…</div>');
  const tok = String(MINE_N), here = () => { const b = document.getElementById("mBody"), m = document.getElementById("m"); return b && b.querySelector('[data-fbmload="' + tok + '"]') && (!m || m.classList.contains("on")) ? b : null; }; // closed it or opened another sheet while loading → leave that one alone
  let ids = []; try { ids = JSON.parse(localStorage.getItem("sides_fb_sent") || "[]"); } catch (_) {}
  try {
    const j = await api("/api/social?feedback=1&mine=1" + (ids.length ? "&ids=" + ids.slice(0, 50).join(",") : ""), {});
    const L = j.feedback || [];
    const h = L.length ? L.map(f => { const [c, lab] = f.status === "done" && !f.state ? ["ok", "✅ Done"] : STATE(f.state), pr = shortState(f.state);
      return '<div class="card fbmine" style="padding:12px;margin-top:10px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b class="fbst ' + c + '">' + lab + "</b>" + (pr ? '<span class="small mut">' + esc(pr) + "</span>" : "") + '<span class="small mut" style="margin-left:auto">' + esc(fdate(f.created_at)) + "</span></div>"
        + '<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px">' + esc(f.body || "(only the marked screenshot)") + "</div>"
        + '<div class="small mut" style="margin-top:4px">' + [f.kind ? KIND[f.kind] : "", f.screen ? esc(f.screen) : "", f.shots ? f.shots + " screenshot" + (f.shots > 1 ? "s" : "") : "", f.voice ? "🎙 voice" : ""].filter(Boolean).join(" · ") + "</div>"
        + (f.state && c !== "p" ? '<div class="small" style="margin-top:4px;overflow-wrap:anywhere">' + esc(String(f.state).slice(0, 220)) + "</div>" : "")
        + (f.point && window.SidesGuide ? '<button class="btn sec" style="margin-top:8px" data-gpgo="go:' + esc(f.point) + '">Try it ▸</button>' : "") + "</div>"; }).join("")
      : '<div class="small mut" style="margin-top:10px">Nothing sent from this account or this phone yet.</div>';
    const b = here(); if (b) b.innerHTML = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">My feedback</h2><div class="small mut">What you sent with the golden bubble and what the team did with it.</div>' + h;
  } catch (e) { const b = here(); if (b) b.innerHTML = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">My feedback</h2><div class="small" style="color:var(--neg)">Couldn\'t load it · ' + esc(emsg(e)) + '</div><button class="btn sec" style="margin-top:10px" data-fbmre="1">↻ Try again</button>'; }
}

// ---------- Admin > Feedback ----------
let FILTER = "new";
function addAdminTab() {
  const body = document.getElementById("admBody"); if (!body) return;
  const tabs = body.querySelector(".rtabs"); if (!tabs || tabs.querySelector("[data-fbtab]")) return;
  const t = document.createElement("span"); t.className = "tab"; t.setAttribute("role", "tab"); t.setAttribute("tabindex", "-1"); t.dataset.fbtab = "1"; t.textContent = "Feedback";
  tabs.appendChild(t);
}
let FBN = 0;
async function adminList() {
  const L = document.getElementById("admList"); if (!L) return;
  // 12-dic (Vacas): mark this load; a later tab, filter or real.js load takes over the list and this one stays quiet
  const tk = L.dataset.load = "fb" + (++FBN), stale = () => L.dataset.load !== tk;
  L.innerHTML = '<div class="small mut" style="margin:10px 0">Loading feedback…</div>';
  try {
    const j = await api("/api/admin?view=feedback&status=" + FILTER, { auth: "need" }); if (stale()) return;
    const chip = (k, n) => '<button class="btn sec' + (FILTER === k ? " on" : "") + '" data-fbfilter="' + k + '" style="min-height:40px">' + n + "</button>";
    L.innerHTML = '<div class="fbadm"><div class="small mut" style="margin:10px 0">What testers sent with the feedback bubble in the top bar (screenshot, comment, screen, device).</div>'
      + '<div style="display:flex;gap:8px;margin-bottom:10px">' + chip("new", "New") + chip("all", "All") + "</div>"
      + (j.feedback.length ? '<div class="lst">' + j.feedback.map(f => {
        const d = f.device || {}, when = fdate(f.created_at);
        return '<div class="card" data-fbid="' + esc(f.id) + '"><b>' + esc(f.visitor ? "Visitor" : (f.user_name || "User")) + "</b> · " + esc(f.screen || "?") + '<div class="small mut">' + esc(when) + " · " + esc((d.w || "?") + "×" + (d.h || "?")) + (d.touch ? " · touch" : "") + (d.standalone ? " · installed app" : "") + " · " + esc(String(d.ua || "").slice(0, 80)) + "</div>"
          + (f.kind || f.priority || f.point ? '<div class="small" style="margin-top:4px">' + [f.kind ? KIND[f.kind] : "", f.priority ? "priority " + esc(f.priority) : "", f.point ? "🧪 " + esc(f.point) : "", f.extra ? (f.extra + 1) + " screenshots" : "", f.has_audio ? "🎙 voice note" : ""].filter(Boolean).join(" · ") + "</div>" : "")
           + (f.body ? '<div class="fbtxt">' + esc(f.body) + "</div>" : '<div class="small mut fbtxt">(no comment · marked screenshot)</div>')
           + (f.state_text ? '<div class="small" style="margin-top:4px">' + esc(STATE(f.state_text)[1]) + " · " + esc(String(f.state_text).slice(0, 160)) + "</div>" : "")
          + (f.url ? '<div class="small mut" style="overflow-wrap:anywhere;margin-top:4px">' + esc(f.url) + "</div>" : "")
          + '<div class="small mut" style="margin-top:4px">' + (f.notified_at ? "Sent to Telegram" : "Telegram: pending") + (f.status === "done" ? " · Done" : "") + "</div>"
          + '<div class="acts" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">' + (f.has_image ? '<button class="btn sec" data-fbimg="' + esc(f.id) + '">Show screenshot</button>' : "")
          + (f.status === "done" ? '<button class="btn sec" data-fbst="' + esc(f.id) + ':new">Mark as new</button>' : '<button class="btn sec" data-fbst="' + esc(f.id) + ':done">Done</button>') + "</div></div>";
      }).join("") + "</div>" : '<div class="small mut">' + (FILTER === "new" ? "No new feedback." : "No feedback yet.") + "</div>") + "</div>";
  } catch (e) { if (stale()) return; L.innerHTML = '<div class="small" style="color:var(--neg);margin-top:12px">Couldn\'t load the feedback · ' + esc(emsg(e)) + "</div>"; }
}
function selectTab(t) {
  const tabs = t.parentElement; tabs.querySelectorAll(".tab").forEach(x => { x.classList.toggle("on", x === t); x.setAttribute("aria-selected", x === t ? "true" : "false"); x.setAttribute("tabindex", x === t ? "0" : "-1"); });
  adminList();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-fbtab],[data-fbfilter],[data-fbimg],[data-fbst],[data-radtab],[data-fbmre]"); if (!t) return;
  if (t.dataset.radtab) { const f = document.querySelector("[data-fbtab]"); if (f) f.classList.remove("on"); return; } // real.js handles its own tabs
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.fbmre) return mine(); // 12-dic (Vacas): My feedback failed to load → ask again in the same sheet, not close + bubble + reopen
  if (t.dataset.fbtab) return selectTab(t);
  if (t.dataset.fbfilter) { FILTER = t.dataset.fbfilter; return adminList(); }
  if (t.dataset.fbimg) {
    t.disabled = true; t.textContent = "Loading…";
    try { const j = await api("/api/admin?view=feedback_img&id=" + encodeURIComponent(t.dataset.fbimg), { auth: "need" }); const img = document.createElement("img"); img.alt = "Screenshot sent with this feedback"; img.src = j.image; t.replaceWith(img); }
    catch (er) { t.disabled = false; t.textContent = "Couldn't load · try again"; }
    return;
  }
  // 12-dic (Vacas): if you switched to Reports/Disputes (or left Admin) while Done was saving, the feedback list was painted under that tab
  if (t.dataset.fbst) { const [id, st] = t.dataset.fbst.split(":"); t.disabled = true; try { await api("/api/admin", { method: "POST", body: { action: "feedback_status", id, status: st }, auth: "need" }); if (location.hash === "#admin" && document.querySelector("[data-fbtab].on")) adminList(); } catch (er) { t.disabled = false; say("Couldn't update · " + er.message); } }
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
window.DentroFeedback = { open: start, screenName, capture, timing: T, zoom: ZM, setZoom: z => { if (ST && ST.v) { ST.v.z = z; ZM.clamp(ST.v); redraw(); } }, view: () => ST && ST.v ? Object.assign({}, ST.v, { strokes: ST.shapes.length, shapes: ST.shapes.map(x => x.type), shots: ST.shots.length, hist: ST.hist.length, redo: ST.redo.length, tool: ST.tool, mode: ST.mode, kind: ST.kind, prio: ST.prio, element: ST.element || null }) : null, exportCanvas, mine, errors: () => ERRLOG.slice(), add: (sh) => { if (ST && sh) { ST.shots.push(newShot(sh)); useShot(ST.shots.length - 1); } } };
})();
