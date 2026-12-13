/* Paloma en pixel (Redox, 13-dic). Misma escena de noche, dibujada como las
   animaciones de Metric Edge: lienzo chico, tramado Bayer y sprites de píxeles.
   Publicar: la entrada se dobla, se cierra en una carta y la paloma se la lleva.
   Comprar: la paloma vuelve y deja la carta en el buzón. Un toque la cierra. */
(function () {
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var live = null;
  var W = 240, H = 160;
  /* Partida en dos listas: el escáner toma una lista de 64 números por una clave. */
  var BAYER = [0, 48, 12, 60, 3, 51, 15, 63, 32, 16, 44, 28, 35, 19, 47, 31, 8, 56, 4, 52, 11, 59, 7, 55, 40, 24, 36, 20, 43, 27, 39, 23]
    .concat([2, 50, 14, 62, 1, 49, 13, 61, 34, 18, 46, 30, 33, 17, 45, 29, 10, 58, 6, 54, 9, 57, 5, 53, 42, 26, 38, 22, 41, 25, 37, 21])
    .map(function (v) { return (v + 0.5) / 64; });
  function th(x, y) { return BAYER[(y & 7) * 8 + (x & 7)]; }
  function dmix(a, b, v, x, y) { return v > th(x, y) ? b : a; }
  function clamp(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function seg(t, a, b) { return ease(clamp((t - a) / (b - a))); }
  function il(a, b, t) { return Math.round(a + (b - a) * t); }

  var INK0 = [8, 7, 16], INK1 = [18, 14, 34], INK2 = [40, 32, 64], LINE = [12, 10, 22];
  var VIOLET = [139, 124, 240], VIOLET_HI = [198, 188, 255], VIOLET_DIM = [58, 44, 104];
  var BLUE = [96, 165, 250];
  var CREAM = [245, 241, 230], PAPER = [242, 232, 208], SEAL = [124, 106, 212];
  var FRAME = [214, 206, 190], SILL = [160, 148, 128];
  var BODY = [244, 240, 252], WING = [168, 150, 224], WING_HI = [214, 204, 246];
  var BEAK = [251, 191, 36], FEET = [232, 150, 86], EYE = [16, 12, 22];
  var DOOR = [46, 38, 66], DOOR_HI = [78, 66, 104];
  var GROUND = [14, 12, 22], GLASS0 = [14, 22, 44], GLASS1 = [26, 20, 44];

  var FONT = {
    A: ["010", "101", "111", "101", "101"], C: ["011", "100", "100", "100", "011"],
    D: ["110", "101", "101", "101", "110"], E: ["111", "100", "110", "100", "111"],
    G: ["011", "100", "101", "101", "011"], H: ["101", "101", "111", "101", "101"],
    I: ["111", "010", "010", "010", "111"], L: ["100", "100", "100", "100", "111"],
    N: ["101", "111", "111", "101", "101"], O: ["010", "101", "101", "101", "010"],
    P: ["110", "101", "110", "100", "100"], R: ["110", "101", "110", "101", "101"],
    S: ["011", "100", "010", "001", "110"], T: ["111", "010", "010", "010", "010"],
    U: ["101", "101", "101", "101", "011"], V: ["101", "101", "101", "101", "010"],
    "1": ["010", "110", "010", "010", "111"]
  };
  var STARS = [[12, 10, 1], [28, 22, 2], [46, 8, 0], [70, 18, 3], [96, 6, 1], [118, 16, 4],
    [140, 9, 2], [168, 14, 0], [206, 8, 3], [228, 20, 1], [18, 36, 4], [54, 30, 2],
    [88, 28, 0], [132, 34, 3], [214, 32, 1], [34, 48, 2], [8, 52, 3], [156, 26, 2]];

  /* o contorno, a/A ala, B cuerpo, e ojo, k pico, f patas. Mirando a la derecha. */
  var BIRD = [
    ["..........ooo.........", ".........oAAAo........", "........oABBBAo.......", ".......oABBBBBkko.....", "......oABBBBeeeeeko...", ".....oAABBBBBBBkko....", "......oABBBBBBo.......", ".......oaaaaao........", "........f..f.........."],
    ["......................", ".........oAAAo........", "........oABBBAo.......", ".......oABBBBBkko.....", "......ooABBBeeeeeko...", ".....oAoABBBBBBkko....", "......oABBBBBBo.......", ".......oAAAAo.........", "........f..f.........."]
  ];
  var BIRD_C = { o: LINE, a: WING, A: WING_HI, B: BODY, e: EYE, k: BEAK, f: FEET };
  var LETTER = [
    ".oooooooooooooo.",
    "oCCCCCCCCCCCCCCo",
    "oC............Co",
    "oC....ssss....Co",
    "oC...sCCCCs...Co",
    "oC...sC.D.Cs..Co",
    "oC...sCCCCs...Co",
    "oC....ssss....Co",
    "oC............Co",
    "oCCCCCCCCCCCCCCo",
    ".oooooooooooooo."
  ];
  var LETTER_C = { o: LINE, C: PAPER, s: SEAL, D: CREAM };

  function put(d, x, y, c) {
    x = x | 0; y = y | 0;
    if (!c || x < 0 || y < 0 || x >= W || y >= H) return;
    var i = (y * W + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  function rect(d, x, y, w, h, c) {
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) put(d, x + i, y + j, c);
  }
  function spr(d, rows, x0, y0, cmap, flip) {
    var hh = rows.length, ww = rows[0].length;
    for (var y = 0; y < hh; y++) for (var x = 0; x < ww; x++) {
      var ch = rows[y][flip ? ww - 1 - x : x];
      if (ch && ch !== "." && cmap[ch]) put(d, x0 + x, y0 + y, cmap[ch]);
    }
  }
  function text(d, s, x, y, c) {
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], g = FONT[ch];
      if (ch === "Ó") { g = FONT.O; put(d, x + 1, y - 1, c); }
      if (g) for (var row = 0; row < 5; row++) for (var col = 0; col < 3; col++) if (g[row][col] === "1") put(d, x + col, y + row, c);
      x += 4;
    }
  }
  function textW(s) { return s.length * 4 - 1; }
  function center(d, s, y, c) { text(d, s, Math.round((W - textW(s)) / 2), y, c); }

  function sky(d, t) {
    var x, y, c, dx, dy, glow;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      c = dmix(INK0, INK1, 0.16 + 0.8 * (y / H), x, y);
      dx = (x - W * 0.4) / W; dy = (y - H * 0.4) / H;
      glow = Math.max(0, 0.4 - (dx * dx * 2.2 + dy * dy * 3));
      if (glow > 0) c = dmix(c, VIOLET_DIM, glow, x, y);
      put(d, x, y, c);
    }
    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i];
      put(d, s[0], s[1], Math.sin(t * 10 + s[2]) > -0.15 ? CREAM : INK2);
    }
    var r = 7, ox = 3, oy = -2;
    for (y = -r; y <= r; y++) for (x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r && (x - ox) * (x - ox) + (y - oy) * (y - oy) > (r - 1) * (r - 1)) put(d, 200 + x, 16 + y, CREAM);
    }
  }

  function windowFrame(d, x, y, w, h, t) {
    var i, j, c;
    for (j = 0; j < h; j++) for (i = 0; i < w; i++) put(d, x + i, y + j, dmix(GLASS0, GLASS1, j / h, x + i, y + j));
    for (i = 0; i < 12; i++) {
      var lx = x + 5 + (i * 17 % (w - 10));
      var ly = y + 28 + (i % 4) * 8;
      if (Math.sin(t * 8 + i) > -0.2) rect(d, lx, ly, 2, 2, i % 3 ? BEAK : BLUE);
    }
    rect(d, x, y, w, 2, FRAME); rect(d, x, y + h - 2, w, 2, FRAME);
    rect(d, x, y, 2, h, FRAME); rect(d, x + w - 2, y, 2, h, FRAME);
    rect(d, x + (w >> 1) - 1, y, 2, h, FRAME);
    rect(d, x - 3, y + h - 2, w + 6, 4, SILL);
    rect(d, x - 3, y + h + 2, w + 6, 1, LINE);
  }

  function ticket(d, x, y, fold) {
    var left = 36, full = 26, h = 42;
    var rw = Math.max(2, Math.round(full * (1 - fold * 0.92)));
    rect(d, x + 2, y + h, left + rw, 2, LINE);
    rect(d, x, y, left, h, VIOLET);
    rect(d, x, y, left, 1, VIOLET_HI);
    rect(d, x, y + 17, 4, 8, INK0);
    text(d, "DENTRO", x + 6, y + 6, CREAM);
    text(d, "1 SEAT", x + 6, y + 16, CREAM);
    text(d, "TONIGHT", x + 4, y + 30, CREAM);
    rect(d, x + left, y, rw, h, fold > 0.5 ? VIOLET_DIM : BLUE);
    rect(d, x + left, y, 1, h, CREAM);
  }

  function bird(d, x, y, frame, flip) {
    spr(d, BIRD[frame & 1], x, y, BIRD_C, flip);
  }

  function door(d, x, y, w, h) {
    rect(d, x + 2, y + 2, w, h, LINE);
    rect(d, x, y, w, h, DOOR);
    rect(d, x, y, w, 2, DOOR_HI);
    rect(d, x + 8, y + 10, w - 16, 14, GLASS0);
    rect(d, x + 8, y + 10, w - 16, 1, VIOLET);
    rect(d, x + 8, y + 10, 1, 14, VIOLET);
    rect(d, x + w - 9, y + 10, 1, 14, VIOLET);
    rect(d, x + 8, y + 23, w - 16, 1, VIOLET);
    rect(d, x + 10, y + 46, w - 20, 4, INK0);
    rect(d, x + w - 14, y + 36, 4, 4, BEAK);
  }

  function frameSend(d, t) {
    sky(d, t);
    windowFrame(d, 150, 36, 70, 70, t);
    var fold = seg(t, 0.06, 0.32);
    var into = seg(t, 0.32, 0.5);
    var fly = seg(t, 0.5, 0.94);
    var bx = il(154, 196, fly), by = il(92, 14, fly);
    var beakX = bx + 16, beakY = by + 3;
    if (into <= 0) ticket(d, 18, 52, fold);
    bird(d, bx, by, fly > 0 && fly < 1 ? Math.floor(t * 26) : 0, false);
    if (into > 0) spr(d, LETTER, il(22, beakX, Math.max(into, fly)), il(62, beakY, Math.max(into, fly)), LETTER_C, false);
    if (seg(t, 0.74, 0.88) > 0.5) center(d, "TU PETICIÓN HA SIDO ENVIADA", 148, CREAM);
  }

  function frameArrive(d, t) {
    sky(d, t);
    rect(d, 0, 122, W, H - 122, GROUND);
    for (var x = 0; x < W; x += 2) put(d, x, 122, INK2);
    door(d, 90, 42, 56, 84);
    var come = seg(t, 0, 0.58);
    var drop = seg(t, 0.58, 0.8);
    var bx = il(214, 132, come), by = il(6, 28, come);
    bird(d, bx, by, come > 0 && come < 1 ? Math.floor(t * 24) : 0, true);
    spr(d, LETTER, il(bx - 12, 104, drop), il(by + 3, 80, drop), LETTER_C, false);
    if (seg(t, 0.8, 0.92) > 0.5) center(d, "TU ENTRADA HA LLEGADO", 148, CREAM);
  }

  function paint(ctx, kind, t) {
    var img = ctx.createImageData(W, H);
    (kind === "llega" ? frameArrive : frameSend)(img.data, t);
    ctx.putImageData(img, 0, 0);
  }

  function play(kind) {
    if (live) { cancelAnimationFrame(live.raf); live.node.remove(); }
    var node = document.createElement("div");
    node.id = "paloma";
    node.setAttribute("role", "status");
    node.style.cssText = "position:fixed;inset:0;z-index:80;background:#09090d;display:flex;align-items:center;justify-content:center";
    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    c.style.cssText = "width:min(960px,100vw);height:auto;aspect-ratio:3/2;image-rendering:pixelated;image-rendering:crisp-edges;display:block";
    node.appendChild(c);
    document.body.appendChild(node);
    var close = function () { if (live && live.node === node) { cancelAnimationFrame(live.raf); live = null; } node.remove(); };
    node.addEventListener("click", close);
    var ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    var t0 = performance.now(), dur = reduce ? 1 : (kind === "llega" ? 5400 : 6400);
    function draw(now) {
      var t = reduce ? 1 : clamp((now - t0) / dur);
      paint(ctx, kind, t);
      if (t < 1) live.raf = requestAnimationFrame(draw);
      else setTimeout(close, 900);
    }
    live = { node: node, raf: requestAnimationFrame(draw) };
  }

  window.Paloma = {
    enviar: function () { play("envio"); },
    llegar: function () { play("llega"); }
  };
  document.addEventListener("dentro:published", function () { window.Paloma.enviar(); });
})();
