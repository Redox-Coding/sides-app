/* Dentro · pixel-art banners for the main events (Redox 10-dic, feedback 2f199b34: «arte pixel estilo Metric Edge»).
   Style taken from metricedge.vercel.app (own art, nothing copied): a small canvas (240×66 px) scaled up with hard pixel edges,
   a few colours per scene, skies and sea with ordered (Bayer) dithering, one-pixel stars, a bright crest on the water, mono
   uppercase kicker and corner brackets. Every scene is drawn here from code: no image files. Loaded BEFORE app.js:
   app.js heroArt()/heroPaint() call DentroPixel.art()/paint(). Phone crop of the 240-wide scene ≈ x 65–175 (keep the
   landmark there and nothing bright behind the date line). prefers-reduced-motion: one still frame, no twinkle/ticker. */
(() => {
"use strict";
const W = 240, H = 66, PHONE = [65, 175];
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const RM = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } };
const hx = c => { c = c.replace("#", ""); if (c.length === 3) c = c.split("").map(x => x + x).join(""); return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]; };
function rng(seed) { let h = 2166136261 >>> 0; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return (h % 100000) / 100000; }; }
// ---------------------------------------------------------------- tiny 3×5 font (ticker)
const F3 = { A: "010101111101101", B: "110101110101110", C: "011100100100011", D: "110101101101110", E: "111100110100111", H: "101101111101101", I: "111010010010111", K: "101101110101101",
  L: "100100100100111", N: "110101101101101", O: "010101101101010", S: "011100010001110", T: "111010010010010", U: "101101101101111", Y: "101101010010010", "0": "111101101101111",
  "1": "010110010010111", "2": "110001010100111", "3": "110001010001110", "4": "101101111001001", "5": "111100110001110", "6": "011100111101111", "7": "111001010010010", "8": "111101111101111",
  "9": "111101111001110", ".": "000000000000010", "%": "101001010100101", "^": "010111000000000", v: "000000111010000", " ": "000000000000000" };
// ---------------------------------------------------------------- the pixel buffer
function Buf() {
  const d = new Uint8ClampedArray(W * H * 4);
  const B = { d, W, H };
  B.px = (x, y, c, a) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; if (a === undefined || a >= 1) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } else { d[i] += (c[0] - d[i]) * a; d[i + 1] += (c[1] - d[i + 1]) * a; d[i + 2] += (c[2] - d[i + 2]) * a; d[i + 3] = 255; } };
  B.get = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
  B.rect = (x, y, w, h, c, a) => { c = typeof c === "string" ? hx(c) : c; for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) B.px(i, j, c, a); };
  // vertical gradient through N colours, ordered dithering between neighbours (the Metric-Edge sky/sea look)
  B.grad = (y0, y1, cols, x0, x1) => { cols = cols.map(hx); x0 = x0 || 0; x1 = x1 === undefined ? W : x1; for (let y = y0; y < y1; y++) { const t = (y - y0) / Math.max(1, y1 - y0 - 1) * (cols.length - 1), i = Math.min(cols.length - 2, Math.floor(t)), f = t - i;
    for (let x = x0; x < x1; x++) B.px(x, y, f > (B4[(y & 3) * 4 + (x & 3)] + .5) / 16 ? cols[i + 1] : cols[i]); } };
  B.disc = (cx, cy, r, c, cut) => { c = hx(c); for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const dx = x + .5 - cx, dy = y + .5 - cy; if (dx * dx + dy * dy <= r * r && !(cut && cut(x, y))) B.px(x, y, c); } };
  B.glow = (cx, cy, rx, ry, c, a) => { c = hx(c); for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (q < 1) { const v = (1 - q) * a; if (v > (B4[(y & 3) * 4 + (x & 3)] + .5) / 16 * .9) B.px(x, y, c, Math.min(1, .35 + v * .4)); } } };
  // polygon fill (pixel centres, even-odd)
  B.poly = (pts, c) => { c = typeof c === "string" ? hx(c) : c; let y0 = Infinity, y1 = -Infinity; pts.forEach(p => { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) { const yc = y + .5, xs = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
      xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) B.px(x, y, c); } };
  B.line = (x0, y0, x1, y1, c, a) => { c = typeof c === "string" ? hx(c) : c; const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0; for (let i = 0; i <= n; i++) B.px(Math.round(x0 + (x1 - x0) * i / (n || 1)), Math.round(y0 + (y1 - y0) * i / (n || 1)), c, a); };
  B.text = (s, x, y, c) => { c = hx(c); for (const ch of s) { const g = F3[ch] || F3[" "]; for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === "1") B.px(x + i, y + j, c); x += 4; } return x; };
  return B;
}
// ---------------------------------------------------------------- scene helpers
function kit(B, r) {
  const R = (a, b) => a + r() * (b - a), K = { R, stars: [] };
  K.stars = (n, ymax, x0, x1) => { const out = []; for (let i = 0; i < n; i++) { const x = Math.floor(R(x0 || 0, x1 || W)), y = Math.floor(R(1, ymax)), big = r() < .12; const a = .45 + r() * .55; B.px(x, y, hx("#ffffff"), a);
    if (big) { B.px(x - 1, y, hx("#ffffff"), .35); B.px(x + 1, y, hx("#ffffff"), .35); B.px(x, y - 1, hx("#ffffff"), .35); B.px(x, y + 1, hx("#ffffff"), .35); } out.push([x, y, a, R(0, 6.28)]); } return out; };
  K.ridge = (base, amp, step, c, cap) => { let x = 0; const p = []; while (x <= W + step) { p.push([x, base - r() * amp]); x += step * (.6 + r() * .8); } const pts = [[0, H]].concat(p, [[W + step * 2, H]]); B.poly(pts, c);
    if (cap) for (let i = 1; i < p.length - 1; i++) { const [x1, y1] = p[i]; if (y1 < p[i - 1][1] && y1 < p[i + 1][1] && y1 < base - amp * .5) { const hgt = Math.max(2, Math.round((base - y1) * .22)); for (let j = 0; j < hgt; j++) { const lx = x1 + (p[i - 1][0] - x1) * j / (base - y1 + .01) * 1.1, rx = x1 + (p[i + 1][0] - x1) * j / (base - y1 + .01) * 1.1; for (let xx = Math.round(lx); xx <= Math.round(rx); xx++) if ((xx + j) % 3 || j < 2) B.px(xx, Math.round(y1) + j, hx(cap)); } } }
    return p; };
  K.city = (x0, x1, base, hmin, hmax, c, wc, shape) => { let x = x0; const C = hx(c), WC = wc ? hx(wc) : null, lights = []; while (x < x1) { const bw = Math.round(R(4, 9)), h = Math.round(R(hmin, hmax) * (shape ? shape(x) : 1)); B.rect(x, base - h, bw, h, C);
    if (r() < .25) B.rect(x + 1, base - h - 1, bw - 2, 1, C); if (WC) for (let yy = base - h + 2; yy < base - 1; yy += 2) for (let xx = x + 1; xx < x + bw - 1; xx += 2) if (r() < .32) { B.px(xx, yy, WC, R(.45, 1)); if (r() < .08) lights.push([xx, yy]); } x += bw; } return lights; };
  K.water = (y, c1, c2, crest) => { B.grad(y, H, [c1, c2]); if (crest) { const C = hx(crest); for (let x = 0; x < W; x++) { const yy = y + Math.round(Math.sin(x * .19) * .6 + Math.sin(x * .07 + 1) * .5); B.px(x, yy, C, .9); } } };
  K.refl = (y, n, cols, x0, x1) => { const out = []; for (let i = 0; i < n; i++) { const x = Math.round(R(x0, x1)), yy = Math.round(R(y + 2, H - 2)), w = Math.round(R(2, 8)), c = hx(cols[i % cols.length]); for (let k = 0; k < w; k++) B.px(x + k, yy, c, .55); out.push([x, yy, w, c]); } return out; };
  K.pine = (x, base, h, c) => { const C = hx(c); for (let j = 0; j < h; j++) { const w = Math.floor((j % 3 + j) / 2.2); for (let i = -w; i <= w; i++) B.px(x + i, base - h + j, C); } B.px(x, base, C); };
  K.palm = (x, base, h, lean, c) => { const C = hx(c); for (let j = 0; j < h; j++) B.px(Math.round(x + lean * (j / h) ** 1.6), base - j, C); const tx = Math.round(x + lean), ty = base - h;
    [[-6, 2], [-5, -1], [-2, -3], [2, -3], [5, -1], [6, 2], [0, -4]].forEach(([dx, dy]) => B.line(tx, ty, tx + dx, ty + dy + 1, C)); [[-7, 3], [7, 3]].forEach(([dx, dy]) => B.px(tx + dx, ty + dy, C)); };
  return K;
}
// ---------------------------------------------------------------- the scenes (240×66; each returns the moving bits)
const SC = {
  ethdenver27(B, K) { B.grad(0, H, ["#0b0820", "#1d1652", "#3a3190", "#6a72e8"]); const st = K.stars(42, 36); B.disc(58, 12, 5, "#fff6d8", (x, y) => (x + .5 - 60.5) ** 2 + (y + .5 - 10.5) ** 2 < 17);
    K.ridge(44, 22, 18, "#2e2780", "#e4dfff"); K.ridge(52, 12, 14, "#1f1a5c", null); K.ridge(60, 6, 12, "#120e34", null);
    for (let x = 4; x < W; x += Math.round(K.R(5, 11))) if (x < PHONE[0] - 4 || x > PHONE[1] + 4) K.pine(x, 63, Math.round(K.R(5, 10)), "#0b0824"); return { stars: st }; },
  token27(B, K) { B.grad(0, H, ["#120822", "#3d1a5c", "#8a3a74", "#f08f5e"]); const st = K.stars(26, 26); B.glow(156, 52, 44, 20, "#ffb47e", .9); B.disc(156, 52, 17, "#ffc58f", (x, y) => y > 50 && (y % 3 === 0));
    K.city(0, W, 62, 5, 18, "#1b102f", "#ffcf8f", x => 1 - Math.abs(x - 126) / 200); const bx = 126; B.poly([[bx - 4, 62], [bx - 4, 46], [bx - 3, 46], [bx - 3, 35], [bx - 2, 35], [bx - 1, 18], [bx, 4], [bx + 1, 18], [bx + 2, 35], [bx + 3, 35], [bx + 3, 46], [bx + 4, 46], [bx + 4, 62]], "#1b102f");
    B.px(bx, 4, hx("#ff6b6b")); B.rect(0, 62, W, 4, "#110a1e"); return { stars: st, blink: [[bx, 4, "#ff6b6b"]] }; },
  dasnyc27(B, K) { B.grad(0, H, ["#060a18", "#10203f", "#2a3d68", "#c9974a"]); const st = K.stars(22, 22); B.glow(150, 64, 90, 26, "#f4c06a", .8); B.disc(140, 9, 3, "#ffe9b0");
    const l1 = K.city(0, W, 60, 8, 22, "#1b2a4e", "#f3c879"); B.poly([[134, 60], [134, 36], [136, 36], [136, 30], [138, 30], [138, 25], [139, 25], [140, 9], [141, 25], [142, 25], [142, 30], [144, 30], [144, 36], [146, 36], [146, 60]], "#0d1631");
    B.poly([[164, 60], [164, 33], [165, 33], [165, 29], [168, 22], [171, 29], [172, 29], [172, 33], [173, 33], [173, 60]], "#0d1631"); B.line(168, 22, 168, 14, "#0d1631"); for (let i = 0; i < 3; i++) B.line(166 + i, 29 - i * 2, 170 - i, 29 - i * 2, "#f3c879", .7);
    const l2 = K.city(0, W, 63, 3, 9, "#070d22", "#f3c879"); B.rect(0, 59, W, 7, "#120d03"); B.rect(0, 59, W, 1, "#f3c879", .5); return { stars: st, lights: l1.concat(l2), ticker: { y: 60, c: "#ffd98a", s: "BTC ^2.4%   ETH ^1.8%   SOL ^3.1%   USDC 1.00   DAS NYC   ONDO ^5.2%   LINK v0.6%   " } }; },
  ethconf27(B, K) { B.grad(0, H, ["#0a0718", "#211552", "#2a4f86", "#2fb5c9"]); const st = K.stars(40, 30); B.glow(128, 56, 100, 22, "#5ee6f7", .5);
    const l = K.city(36, 216, 51, 4, 15, "#1d1a4a", "#8be9f5", x => 1 - Math.abs(x - 130) / 190); B.poly([[131, 51], [132, 22], [137, 22], [138, 51]], "#1d1a4a"); B.line(134, 22, 134, 11, "#1d1a4a");
    K.water(51, "#1a1446", "#05040f", "#5ee6f7"); const rf = K.refl(52, 26, ["#5ee6f7", "#a78bfa"], 40, 210);
    const tw = x => { B.rect(x - 4, 21, 9, 30, "#100b28"); B.rect(x - 3, 33, 2, 9, "#2a4f86"); B.rect(x + 2, 33, 2, 9, "#2a4f86"); B.rect(x - 5, 20, 11, 2, "#100b28"); };
    for (let x = 81; x <= 162; x++) { const t = (x - 81) / 81, y = Math.round(22 + 4 * t * (1 - t) * 26); B.px(x, y, hx("#c7bdf5"), .8); if (x % 4 === 0) B.line(x, y, x, 49, "#c7bdf5", .25); }
    B.line(0, 49, 81, 22, "#c7bdf5", .6); B.line(162, 22, W, 49, "#c7bdf5", .6); B.rect(0, 49, W, 2, "#100b28"); tw(81); tw(162); return { stars: st, lights: l, refl: rf }; },
  ethcc27(B, K) { B.grad(0, 52, ["#1a1037", "#4c2462", "#a24a76", "#ff9a76"]); const st = K.stars(14, 16); B.glow(141, 48, 70, 22, "#ffb38a", .8);
    B.disc(141, 47, 11, "#ffd7ae", (x, y) => y > 46 && (y - 46) % 3 === 0); B.poly([[0, 52], [0, 46], [22, 42], [46, 45], [76, 49], [99, 52]], "#3b1d4a"); B.poly([[183, 52], [204, 45], [228, 44], [W, 45], [W, 52]], "#3b1d4a");
    K.water(52, "#6a3466", "#14081f", "#ffd2a6"); const rf = []; for (let i = 0; i < 6; i++) { const w = 18 - i * 2.4, y = 54 + i * 2; B.rect(141 - w / 2, y, w, 1, "#ffd2a6", .75 - i * .1); rf.push([Math.round(141 - w / 2), y, Math.round(w), hx("#ffd2a6")]); }
    B.rect(0, 62, W, 4, "#140818"); K.palm(42, 62, 26, -6, "#1a0b22"); K.palm(196, 62, 30, 7, "#1a0b22"); K.palm(214, 62, 20, 3, "#1a0b22"); return { stars: st, refl: rf }; },
  hkweb3fest27(B, K) { B.grad(0, H, ["#07040f", "#1c0a2c", "#4a1450", "#7a1f6b"]); const st = K.stars(18, 20); K.ridge(38, 14, 22, "#1f0c31"); B.glow(150, 52, 100, 22, "#ff4fb8", .45);
    const l = K.city(0, W, 53, 6, 22, "#160920", "#ff9ee6", x => .6 + .6 * (1 - Math.abs(x - 150) / 150)); B.poly([[137, 53], [137, 18], [138, 15], [142, 15], [143, 18], [143, 53]], "#12071c"); B.line(138, 18, 138, 52, "#22d3ee", .6); B.line(142, 18, 142, 52, "#22d3ee", .6);
    B.poly([[158, 53], [158, 29], [162, 11], [166, 29], [166, 53]], "#12071c"); B.line(158, 45, 166, 37, "#e6f6ff", .45); B.line(166, 45, 158, 37, "#e6f6ff", .45); B.line(158, 37, 166, 29, "#e6f6ff", .45); B.line(166, 37, 158, 29, "#e6f6ff", .45);
    const neon = []; for (let i = 0; i < 12; i++) { const x = Math.round(K.R(36, 228)), y = Math.round(K.R(33, 50)), c = i % 2 ? "#22d3ee" : "#ff5fd2"; if (x > PHONE[0] - 2 && x < PHONE[1] + 2 && y > 44) continue; B.rect(x, y, Math.round(K.R(2, 6)), 1, c, .9); neon.push([x, y, c]); }
    K.water(53, "#2a0b35", "#05030b", "#ff5fd2"); const rf = K.refl(54, 30, ["#ff5fd2", "#22d3ee", "#ffd166"], 30, 230); return { stars: st, lights: l, refl: rf, blink: neon.slice(0, 4).map(n => [n[0], n[1], n[2]]) }; },
  btcprague27(B, K) { B.grad(0, H, ["#120805", "#3a170a", "#6e2c0c", "#f7931a"]); const st = K.stars(20, 20); B.glow(138, 45, 96, 30, "#ffa53a", .6);
    B.disc(90, 17, 6, "#ffcf8a"); B.text("B", 89, 15, "#7a3a06"); B.line(90, 14, 90, 21, "#7a3a06", .6);
    B.poly([[0, H], [0, 53], [60, 48], [114, 46], [168, 45], [W, 52], [W, H]], "#2a1208");
    B.poly([[87, 47], [87, 40], [126, 40], [126, 33], [128, 33], [129, 16], [130, 33], [131, 33], [132, 18], [133, 33], [142, 33], [142, 21], [146, 8], [150, 21], [150, 33], [157, 33], [157, 40], [195, 40], [195, 47]], "#1a0a04");
    for (let x = 90; x < 192; x += 3) if (K.R(0, 1) < .6) B.px(x, Math.round(K.R(41, 45)), hx("#ffb347"), K.R(.5, 1)); K.water(58, "#5a2508", "#100602", "#ffb347"); const rf = K.refl(59, 14, ["#ffb347"], 0, W);
    B.rect(0, 55, W, 4, "#120703"); for (let x = -6; x < W; x += 17) for (let i = 0; i < 13; i++) { const t = i / 12, y = Math.round(59 - Math.sin(t * Math.PI) * 4); B.px(x + 2 + i, y, hx("#120703")); B.rect(x + 2 + i, y, 1, 59 - y, "#120703"); }
    B.poly([[194, 55], [194, 44], [201, 44], [201, 55]], "#120703"); B.poly([[193, 45], [197.5, 34], [202, 45]], "#120703"); return { stars: st, refl: rf }; },
  ethprague27(B, K) { B.grad(0, H, ["#040d14", "#0c2638", "#185058", "#3aa6a0"]); const st = K.stars(56, 34); B.disc(75, 12, 4, "#e8fff8"); B.glow(75, 12, 10, 10, "#e8fff8", .4);
    [[108, 7], [102, 18], [114, 18], [108, 22], [108, 29]].forEach(([x, y]) => B.px(x, y, hx("#d9fffa"))); B.line(108, 7, 102, 18, "#9fe8e0", .4); B.line(108, 7, 114, 18, "#9fe8e0", .4); B.line(102, 18, 108, 22, "#9fe8e0", .4); B.line(114, 18, 108, 22, "#9fe8e0", .4); B.line(102, 20, 108, 29, "#9fe8e0", .4); B.line(114, 20, 108, 29, "#9fe8e0", .4);
    B.glow(148, 58, 60, 20, "#3fd1c4", .45); let x = 0; const wn = []; while (x < W) { const w = Math.round(K.R(7, 12)), h = Math.round(K.R(7, 15)); if (x < 136 || x > 160) { B.rect(x, 62 - h, w, h, "#0c2533"); B.poly([[x, 62 - h], [x + w / 2, 62 - h - K.R(3, 6)], [x + w, 62 - h]], "#0c2533"); for (let i = 0; i < 2; i++) if (K.R(0, 1) < .55) { const p = [Math.round(x + K.R(2, w - 2)), Math.round(62 - K.R(2, h - 2))]; B.px(p[0], p[1], hx("#ffd27a"), .9); wn.push(p); } } x += w + 1; }
    const tw = x0 => { B.rect(x0, 28, 5, 34, "#061520"); B.poly([[x0 - .5, 29], [x0 + 2.5, 14], [x0 + 5.5, 29]], "#061520"); [[x0 - 1, 30], [x0 + 5, 30]].forEach(([a, b]) => B.poly([[a - .5, b + 1], [a + .5, b - 5], [a + 1.5, b + 1]], "#061520")); };
    tw(140); tw(150); B.rect(145, 37, 5, 25, "#061520"); B.poly([[144.5, 38], [147.5, 32], [150.5, 38]], "#061520"); B.rect(0, 62, W, 4, "#05101a"); return { stars: st, lights: wn }; },
  bitcoin27(B, K) { B.grad(0, H, ["#0e0704", "#2e1508", "#5a2a0e", "#e2733a"]); const st = K.stars(22, 20); B.glow(144, 60, 100, 30, "#ff9a4a", .55);
    for (let y = 0; y < 57; y++) { const a = .06 * (1 - y / 57) + .03; B.rect(Math.round(78 - y * .25), y, 3, 1, "#ffd9a8", a); B.rect(Math.round(194 + y * .2), y, 3, 1, "#ffd9a8", a); }
    const l = K.city(0, W, 57, 5, 19, "#1f1008", "#ffc477", x => .7 + .5 * (1 - Math.abs(x - 144) / 144)); B.poly([[144, 57], [144, 23], [145, 8], [146, 19], [150, 17], [154, 19], [155, 8], [156, 23], [156, 57]], "#140904");
    K.water(58, "#3a1a08", "#0a0502", "#ffb066"); const rf = K.refl(59, 14, ["#ffb066"], 0, W); B.rect(0, 55, W, 2, "#140904"); for (let x = 0; x < W; x += 5) { B.line(x, 55, x + 2, 51, "#140904"); B.line(x + 2, 51, x + 5, 55, "#140904"); } B.rect(0, 51, W, 1, "#140904");
    const neon = [[184, 44, "#ff5fa2"], [194, 46, "#5ee6f7"], [208, 43, "#ffd166"], [218, 45, "#ff5fa2"]]; neon.forEach(([x, y, c]) => { B.rect(x, y, 3, 8, "#140904"); B.rect(x, y, 3, 1, c); B.rect(x, y + 7, 3, 1, c); B.rect(x, y, 1, 8, c); B.rect(x + 2, y, 1, 8, c); B.px(x + 1, y + 3, hx(c)); });
    B.disc(196, 30, 3, "#ffd166"); B.line(197, 27, 200, 20, "#ffd166"); return { stars: st, lights: l, refl: rf, blink: neon.map(n => [n[0] + 1, n[1] + 5, n[2]]) }; },
  breakpoint27(B, K) { B.grad(0, H, ["#08071a", "#221248", "#3b1f73", "#1fa58a"]); const st = K.stars(36, 30); B.glow(186, 57, 84, 24, "#14f195", .45); B.glow(78, 18, 78, 24, "#9945ff", .45);
    B.poly([[0, H], [0, 44], [36, 31], [75, 44], [99, 53], [99, H]], "#1a1040"); B.poly([[168, 53], [204, 48], [W, 45], [W, H]], "#160e36"); K.water(53, "#16234a", "#050817", "#14f195"); const rf = K.refl(54, 22, ["#9945ff", "#14f195"], 0, W);
    const sol = x => { const t = Math.max(0, Math.min(1, (x - 54) / 150)); const a = hx("#9945ff"), b = hx("#43b4ca"), c = hx("#14f195"); return t < .55 ? a.map((v, i) => v + (b[i] - v) * t / .55) : b.map((v, i) => v + (c[i] - v) * (t - .55) / .45); };
    for (let x = 90; x <= 168; x++) { const t = (x - 90) / 78, y = Math.round(15 + 4 * t * (1 - t) * 33); B.px(x, y, sol(x)); if (x % 4 === 0) B.line(x, y, x, 49, sol(x), .5); }
    for (let x = 0; x < 90; x++) B.px(x, Math.round(50 - (x / 90) ** 2 * 35), sol(x)); for (let x = 168; x < W; x++) B.px(x, Math.round(15 + ((x - 168) / 72) ** .5 * 35), sol(x));
    for (let x = 0; x < W; x++) { B.px(x, 50, sol(x)); B.px(x, 51, sol(x)); } [90, 168].forEach(x => { for (let y = 14; y < 55; y++) { B.px(x - 3, y, sol(x)); B.px(x - 2, y, sol(x)); B.px(x + 2, y, sol(x)); B.px(x + 3, y, sol(x)); } [16, 26, 36, 45].forEach(y => B.rect(x - 3, y, 7, 1, sol(x))); });
    return { stars: st, refl: rf }; },
  token2049sg27(B, K) { B.grad(0, H, ["#08060f", "#251038", "#5a1d5a", "#ff6b6b"]); const st = K.stars(20, 20); B.glow(153, 51, 99, 30, "#ff7a7a", .5);
    const l = K.city(0, W, 55, 4, 15, "#200b2e", "#ffd1a8"); [[132, 138], [150, 156], [168, 174]].forEach(([a, b], i) => B.poly([[a + (i === 0 ? 1 : 0), 55], [a + 1, 24], [b, 24], [b - (i === 2 ? -1 : 0), 55]], "#150820"));
    B.poly([[127, 22], [153, 19], [184, 20], [185, 23], [153, 22], [127, 25]], "#150820"); B.line(128, 22, 183, 21, "#ffd1a8", .6); B.glow(84, 48, 27, 18, "#c026d3", .45);
    const tree = (x, h) => { B.rect(x, 57 - h, 1, h, "#2a0f3a"); for (let i = -5; i <= 5; i++) B.px(x + i, 57 - h - 2 + Math.round(Math.abs(i) * .5) - (Math.abs(i) < 3 ? 1 : 0), hx("#ff5fd2")); for (let i = -3; i <= 3; i++) B.line(x, 57 - h + 2, x + i * 1.6, 57 - h - 1, "#ff9ee6", .5); };
    tree(74, 20); tree(85, 26); tree(95, 17); K.water(55, "#2c0f3c", "#07030d", "#ffd1a8"); const rf = K.refl(56, 24, ["#ffd1a8", "#ff5fd2"], 54, 210); return { stars: st, lights: l, refl: rf }; },
  devcon9(B, K) { B.grad(0, 54, ["#151027", "#432a5e", "#8a527e", "#f6b98a"]); const st = K.stars(14, 14); B.glow(168, 48, 75, 30, "#ffd9b0", .6); B.disc(168, 48, 9, "#ffe3bf");
    B.poly([[0, H], [0, 45], [27, 37], [60, 38], [99, 44], [132, 53], [132, H]], "#3a2340"); const pc = ["#e98f8a", "#e9c27a", "#8fc9bd", "#a995d8", "#f0b48c"]; let x = 18;
    while (x < 120) { const w = Math.round(K.R(3, 6)), y = Math.round(K.R(39, 47) + (x - 18) * .05); B.rect(x, y, w, 55 - y, pc[Math.floor(K.R(0, 5))], .55); B.rect(x, y - 1, w, 1, "#c4523a", .7); if (K.R(0, 1) < .5) B.px(x + 1, y + 2, hx("#ffe7a3"), .8); x += w + 1; }
    B.poly([[180, H], [180, 51], [207, 39], [W, 42], [W, H]], "#3a2340"); B.poly([[22, 37], [22, 30], [24, 30], [24, 28], [26, 28], [26, 30], [30, 30], [30, 28], [32, 28], [32, 30], [34, 30], [34, 37]], "#2a1830");
    K.water(54, "#5b3a5e", "#140b1b", "#ffd2a6"); const rf = K.refl(55, 18, ["#ffd2a6", "#e98f8a"], 60, 228);
    const tx = 200, ty = 37; B.rect(tx, ty, 16, 6, "#f2c230"); B.rect(tx, ty, 16, 1, "#fff4cf"); for (let i = 0; i < 4; i++) B.rect(tx + 1 + i * 4, ty + 2, 3, 2, "#ffe7a3"); B.rect(tx, ty + 5, 16, 1, "#c98c12"); B.px(tx + 3, ty + 6, hx("#1a0f1e")); B.px(tx + 12, ty + 6, hx("#1a0f1e")); B.line(tx + 8, ty, tx + 8, ty - 4, "#2a1830"); B.line(tx + 6, ty - 4, tx + 11, ty - 4, "#2a1830");
    [[142, 22], [152, 27], [132, 30]].forEach(([a, b]) => { B.px(a, b, hx("#2a1830")); B.px(a + 1, b - 1, hx("#2a1830")); B.px(a + 2, b, hx("#2a1830")); B.px(a + 3, b - 1, hx("#2a1830")); B.px(a + 4, b, hx("#2a1830")); }); return { stars: st, refl: rf }; },
};
function generic(B, K) { B.grad(0, H, ["#0e0e22", "#221c55", "#3d5fc4"]); const st = K.stars(40, 34); K.ridge(50, 12, 18, "#1a1542"); K.ridge(58, 6, 14, "#100c2e"); return { stars: st }; }
// ---------------------------------------------------------------- pixel ticket (the floating ticket of the banner)
let TKURL = null;
function ticketUrl() { if (TKURL) return TKURL; try { const w = 30, h = 16, c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"), im = x.createImageData(w, h), a = hx("#a78bfa"), b = hx("#60a5fa"), dk = hx("#2a2170"), li = hx("#e9e4ff");
  const set = (i, j, col, al) => { const k = (j * w + i) * 4; im.data[k] = col[0]; im.data[k + 1] = col[1]; im.data[k + 2] = col[2]; im.data[k + 3] = al === undefined ? 255 : al; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const corner = (i < 1 || i > w - 2) && (j < 1 || j > h - 2), notch = (i < 2 || i > w - 3) && j >= 6 && j <= 9; if (corner || notch) continue; const t = (i + j) / (w + h); set(i, j, t > (B4[(j & 3) * 4 + (i & 3)] + .5) / 16 ? b : a); }
  for (let j = 1; j < h - 1; j += 2) set(21, j, dk, 200); for (let i = 5; i < 17; i++) set(i, 5, li, 230); for (let i = 5; i < 13; i++) set(i, 8, li, 170); for (let i = 5; i < 15; i++) set(i, 11, li, 120);
  for (let i = 1; i < w - 1; i++) set(i, 0, li, 150); x.putImageData(im, 0, 0); TKURL = c.toDataURL("image/png"); } catch (_) { TKURL = ""; } return TKURL; }
// ---------------------------------------------------------------- live part: twinkle, blinking lights, shimmer, ticker
const LIVE = { raf: 0, t: 0, ev: null };
function frame(cv, base, mv, now) {
  const x = cv.getContext("2d"); if (!x) return; const im = new ImageData(new Uint8ClampedArray(base), W, H), B = Buf(); B.d.set(im.data); const s = now / 1000;
  (mv.stars || []).forEach(([sx, sy, a, ph]) => { const v = .5 + .5 * Math.sin(s * 1.3 + ph * 3); if (v < .25) B.px(sx, sy, B.get(Math.max(0, sx - 1), sy)); else if (v > .9) B.px(sx, sy, hx("#ffffff")); });
  (mv.lights || []).forEach(([lx, ly], i) => { if (Math.sin(s * .7 + i * 1.7) > .82) B.px(lx, ly, B.get(lx, Math.min(H - 1, ly + 1))); });
  (mv.blink || []).forEach(([bx, by, c], i) => { if (Math.sin(s * 2 + i * 2.1) < -.3) B.px(bx, by, hx(c), .25); });
  (mv.refl || []).forEach(([rx, ry, w, c], i) => { const off = Math.round(Math.sin(s * .9 + i) * 1.2); for (let k = 0; k < w; k++) B.px(rx + k, ry, B.get(Math.min(W - 1, rx + k), Math.min(H - 1, ry + 1))); for (let k = 0; k < w; k++) B.px(rx + k + off, ry, c, .55); });
  if (mv.ticker) { const tk = mv.ticker, len = tk.s.length * 4, sh = Math.floor(s * 8) % len; B.rect(0, tk.y, W, 6, "#120d03"); B.text(tk.s + tk.s + tk.s, -sh, tk.y + 1, tk.c); }
  im.data.set(B.d); x.putImageData(im, 0, 0);
}
function art(e) { return '<canvas class="hpx" width="' + W + '" height="' + H + '" data-pxev="' + String(e.id).replace(/[^\w-]/g, "") + '" aria-hidden="true"></canvas><span class="hcb hcb1" aria-hidden="true"></span><span class="hcb hcb2" aria-hidden="true"></span><span class="htk hptk"><img alt="" src="' + ticketUrl() + '"></span>'; }
function paint(e, host) {
  host = host || document; const cv = host.querySelector('canvas.hpx[data-pxev="' + String(e.id).replace(/[^\w-]/g, "") + '"]'); if (!cv) return null;
  const B = Buf(), K = kit(B, rng("dentro-px|" + e.id)); const mv = (SC[e.id] || generic)(B, K) || {}; const base = new Uint8ClampedArray(B.d);
  const x = cv.getContext("2d"); if (!x) return null; x.putImageData(new ImageData(new Uint8ClampedArray(base), W, H), 0, 0); cv.dataset.ready = "1";
  if (host === document) { cancelAnimationFrame(LIVE.raf); LIVE.ev = e.id; if (!RM()) { let last = 0; const loop = now => { if (LIVE.ev !== e.id || !cv.isConnected) return; if (!document.hidden && now - last > 110) { last = now; frame(cv, base, mv, now); } LIVE.raf = requestAnimationFrame(loop); }; LIVE.raf = requestAnimationFrame(loop); } }
  return cv;
}
const CSS = document.createElement("style");
CSS.textContent = ".hero-art .hpx{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;object-position:50% 100%;image-rendering:pixelated;image-rendering:crisp-edges}"
  + ".hero-art .hptk{filter:drop-shadow(3px 3px 0 rgba(8,6,24,.55))}.hero-art .hptk img{display:block;width:100%;height:auto;image-rendering:pixelated;image-rendering:crisp-edges}"
  + ".hero-art .hcb{position:absolute;width:12px;height:12px;border:0 solid rgba(var(--evc,124,108,255),.95);pointer-events:none;z-index:1}.hero-art .hcb1{top:10px;left:10px;border-top-width:2px;border-left-width:2px}.hero-art .hcb2{bottom:10px;right:10px;border-bottom-width:2px;border-right-width:2px}"
  + "#evHero .kick{font-family:ui-monospace,'JetBrains Mono',Menlo,Consolas,monospace;font-weight:600;letter-spacing:.14em}#evHero h1{text-shadow:3px 3px 0 rgba(6,5,18,.55)}";
document.head.appendChild(CSS);
window.DentroPixel = { art, paint, W, H, PHONE, scenes: Object.keys(SC) };
})();
