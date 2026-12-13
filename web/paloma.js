/* Paloma, tomas de pixel (Redox, 13-dic).
   Hecho como una animación corta, no como un icono que se desliza.
   Saint11: pocos fotogramas, anticipación, y el movimiento rápido va en el medio.
   Slynyrd: el ala tiene poses extremas; el cuerpo solo acompaña.
   Lienzo chico, colores planos, contorno de un píxel. El tramado solo separa las franjas del cielo. */
(function () {
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var live = null;
  var W = 192, H = 112, FPS = 12;
  var LINE = [16, 12, 28];
  var SKY = [[14, 12, 26], [24, 18, 42], [36, 26, 62], [52, 36, 84]];
  var CREAM = [245, 241, 230], PAPER = [236, 226, 204], SEAL = [132, 112, 214];
  var VIOLET = [150, 132, 240], VIOLET_HI = [198, 186, 255], VIOLET_DIM = [72, 54, 120];
  var BLUE = [110, 168, 246], BLUE_DIM = [52, 86, 140];
  var FRAME = [214, 204, 186], SILL = [150, 136, 116];
  var GLASS = [16, 26, 52], CITY_A = [245, 185, 60], CITY_B = [110, 168, 246];
  var DOOR = [52, 42, 74], DOOR_HI = [78, 64, 108], GROUND = [12, 10, 20];
  var BIRD_C = {
    A: [198, 184, 250], D: [124, 98, 210], H: [244, 240, 252], S: [188, 172, 220],
    T: [154, 140, 186], e: [18, 12, 24], Y: [245, 185, 60], F: [224, 146, 84]
  };
  var WING = {
    up: [
      "..........AAAAA.................",
      ".........ADDDDDA................",
      "........ADDDDDDA..HHHHH.........",
      ".......ADDDDDD.HHHHHHHHY........",
      "....TTTT.HHHHHHHHHHHHeY.........",
      "...TTTTTT.HHHSSSSSHHHH..........",
      "....TTTTT.HHSSSSSSSHH...........",
      "...........HHHHHHHHH............",
      "............FF..FF.............."
    ],
    mid: [
      "................................",
      "....TTTT......HHHHH.............",
      "...TTTTTT...HHHHHHHHY...........",
      "...TTTTTT.AAHHHHHHHHeY..........",
      "....TTTTTADDDHHSSSHHHH..........",
      "........ADDDDDSSSSHH............",
      ".......ADDDDDDHHH...............",
      "........ADDDD...................",
      "............FF..FF.............."
    ],
    down: [
      "................................",
      "....TTTTT....HHHHH..............",
      "...TTTTTHHHH.HHHHHY.............",
      "...TTTTTHHHHHHHHHHeY............",
      "....TTTTHHHSSSSSHHHH............",
      ".........ADDDSSSSSHH............",
      "........ADDDDDDHH...............",
      ".........ADDDDD.................",
      "............FF..FF.............."
    ],
    glide: [
      "....AAAAA.......................",
      "...ADDDDDA......HHHHH...........",
      "..ADDDDDDD...HHHHHHHHY..........",
      ".ADDDDDDD..HHHHHHHHHHeY.........",
      "TTTT.....HHHHSSSSSHHHH..........",
      "TTTTTT..HHHSSSSSSSHH............",
      ".TTTTT...HHHHHHHHH..............",
      "..........FF..FF................",
      "................................"
    ]
  };
  var LETTER = [
    "..................",
    ".CCCCCCCCCCCCCCCC.",
    ".C.....ssss.....C.",
    ".C....s....s....C.",
    ".C....s.DD.s....C.",
    ".C....s....s....C.",
    ".C.....ssss.....C.",
    ".CCCCCCCCCCCCCCCC.",
    ".................."
  ];
  var LETTER_C = { C: PAPER, s: SEAL, D: CREAM };
  var FONT = {
    A: ["010", "101", "111", "101", "101"], C: ["011", "100", "100", "100", "011"],
    D: ["110", "101", "101", "101", "110"], E: ["111", "100", "110", "100", "111"],
    H: ["101", "101", "111", "101", "101"], I: ["111", "010", "010", "010", "111"],
    L: ["100", "100", "100", "100", "111"], N: ["101", "111", "111", "101", "101"],
    O: ["010", "101", "101", "101", "010"], P: ["110", "101", "110", "100", "100"],
    S: ["011", "100", "010", "001", "110"], T: ["111", "010", "010", "010", "010"],
    G: ["011", "100", "101", "101", "011"], R: ["110", "101", "110", "101", "101"],
    U: ["101", "101", "101", "101", "011"], V: ["101", "101", "101", "101", "010"],
    "1": ["010", "110", "010", "010", "111"]
  };
  var STARS = [[8, 8], [24, 18], [46, 6], [70, 14], [96, 8], [140, 6]];

  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function easeInOut(t) { t = clamp01(t); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { t = clamp01(t); return 1 - (1 - t) * (1 - t); }
  function put(d, x, y, c) {
    x = x | 0; y = y | 0;
    if (!c || x < 0 || y < 0 || x >= W || y >= H) return;
    var i = (y * W + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  function rect(d, x, y, w, h, c) {
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) put(d, x + i, y + j, c);
  }
  function blit(d, rows, x0, y0, cmap, flip) {
    var h = rows.length, w = rows[0].length, pix = [], y, x, ch;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      ch = rows[y][flip ? w - 1 - x : x];
      if (ch && ch !== "." && cmap[ch]) pix.push([x0 + x, y0 + y, cmap[ch]]);
    }
    var mark = {};
    for (var i = 0; i < pix.length; i++) mark[pix[i][0] + "," + pix[i][1]] = 1;
    for (i = 0; i < pix.length; i++) {
      var p = pix[i];
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
        var nx = p[0] + o[0], ny = p[1] + o[1];
        if (!mark[nx + "," + ny]) put(d, nx, ny, LINE);
      });
    }
    for (i = 0; i < pix.length; i++) put(d, pix[i][0], pix[i][1], pix[i][2]);
  }
  function text(d, s, x, y, c) {
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], g = FONT[ch];
      if (ch === "Ó") { g = FONT.O; put(d, x + 1, y - 1, c); }
      if (g) for (var row = 0; row < 5; row++) for (var col = 0; col < 3; col++) if (g[row][col] === "1") put(d, x + col, y + row, c);
      x += 4;
    }
  }
  function center(d, s, y, c) { text(d, s, Math.round((W - (s.length * 4 - 1)) / 2), y, c); }
  function wingName(i) { return ["up", "mid", "down", "mid"][i & 3]; }

  function sky(d, f) {
    var cuts = [0, 26, 54, 82, H], b, x, y;
    for (b = 0; b < 4; b++) rect(d, 0, cuts[b], W, cuts[b + 1] - cuts[b], SKY[b]);
    for (b = 1; b < 4; b++) for (x = 0; x < W; x++) if ((x + cuts[b]) & 1) put(d, x, cuts[b], SKY[b - 1]);
    for (var i = 0; i < STARS.length; i++) {
      x = STARS[i][0]; y = STARS[i][1];
      var on = ((f >> 3) + i) & 1;
      put(d, x, y, CREAM);
      if (on) { put(d, x - 1, y, CREAM); put(d, x + 1, y, CREAM); put(d, x, y - 1, CREAM); put(d, x, y + 1, CREAM); }
    }
    var r = 6, ox = 3, oy = -1;
    for (y = -r; y <= r; y++) for (x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r && (x - ox) * (x - ox) + (y - oy) * (y - oy) > r * r) put(d, 172 + x, 12 + y, CREAM);
    }
  }
  function windowFrame(d, x, y, w, h, f) {
    rect(d, x + 2, y + 2, w, h, LINE);
    rect(d, x, y, w, h, GLASS);
    var lights = [[8, 22], [18, 30], [30, 18], [40, 34], [16, 40], [34, 26]];
    for (var i = 0; i < lights.length; i++) {
      if (((f >> 2) + i) % 5 === 0) continue;
      rect(d, x + lights[i][0], y + lights[i][1], 2, 3, i & 1 ? CITY_A : CITY_B);
    }
    rect(d, x, y, w, 2, FRAME); rect(d, x, y + h - 2, w, 2, FRAME);
    rect(d, x, y, 2, h, FRAME); rect(d, x + w - 2, y, 2, h, FRAME);
    rect(d, x + (w >> 1) - 1, y, 2, h, FRAME);
    rect(d, x - 3, y + h - 1, w + 6, 3, SILL);
    rect(d, x - 3, y + h + 2, w + 6, 1, LINE);
  }
  function ticket(d, x, y, pose, squash) {
    var left = 36, right = pose === 0 ? 22 : pose === 1 ? 12 : 5;
    var h = 34, col = pose === 0 ? BLUE : pose === 1 ? BLUE_DIM : VIOLET_DIM;
    if (squash) { y += 1; h -= 2; left += 2; }
    rect(d, x + 2, y + 2, left + right, h, LINE);
    rect(d, x, y, left, h, VIOLET);
    rect(d, x, y, left, 1, VIOLET_HI);
    rect(d, x, y + 13, 3, 8, SKY[2]);
    text(d, "DENTRO", x + 6, y + 4, CREAM);
    text(d, "1 SEAT", x + 6, y + 13, CREAM);
    text(d, "TONIGHT", x + 4, y + 24, CREAM);
    rect(d, x + left, y, right, h, col);
    rect(d, x + left, y, 1, h, CREAM);
  }
  function letterAt(d, x, y, squash) {
    if (!squash) { blit(d, LETTER, x, y, LETTER_C, false); return; }
    var flat = LETTER.filter(function (_, i) { return i !== 2 && i !== 6; });
    blit(d, flat, x, y + 1, LETTER_C, false);
  }
  function bird(d, x, y, pose, flip, smear) {
    blit(d, WING[pose] || WING.down, x, y, BIRD_C, flip);
    if (smear) {
      var sx = flip ? x + 30 : x - 2;
      put(d, sx, y + 4, VIOLET_DIM); put(d, sx + (flip ? 1 : -1), y + 6, VIOLET_DIM);
    }
  }
  function door(d, x, y, w, h) {
    rect(d, x + 2, y + 2, w, h, LINE);
    rect(d, x, y, w, h, DOOR);
    rect(d, x, y, w, 2, DOOR_HI);
    rect(d, x + 8, y + 8, w - 16, 16, GLASS);
    rect(d, x + 8, y + 8, w - 16, 1, VIOLET);
    rect(d, x + 8, y + 8, 1, 16, VIOLET);
    rect(d, x + w - 9, y + 8, 1, 16, VIOLET);
    rect(d, x + 8, y + 23, w - 16, 1, VIOLET);
    rect(d, x + 10, y + 46, w - 20, 4, LINE);
    rect(d, x + w - 14, y + 34, 3, 3, CITY_A);
  }

  function frameSend(d, f) {
    sky(d, f);
    windowFrame(d, 112, 22, 66, 60, f);
    var bx = 122, by = 64, pose = "down", lx = 0, ly = 0, showL = false, smear = false;
    if (f < 8) {
      ticket(d, 8, 36, 0, f >= 6);
    } else if (f < 17) {
      var step = Math.floor((f - 8) / 3);
      ticket(d, 8, 36, step + 1, false);
    } else if (f < 32) {
      var e = easeInOut((f - 17) / 14);
      lx = Math.round(16 + (bx + 16 - 16) * e);
      ly = Math.round(46 + (by - 46) * e - Math.sin(Math.PI * e) * 16);
      showL = true;
    } else if (f < 36) {
      by += 1; pose = "glide";
      lx = bx + 16; ly = by; showL = true;
    } else {
      var e2 = easeInOut((f - 36) / 21);
      bx = Math.round(122 + 52 * e2);
      by = Math.round(64 + (4 - 64) * e2 - Math.sin(Math.PI * e2) * 6);
      pose = wingName(Math.floor((f - 36) / 2));
      smear = e2 > 0.25 && e2 < 0.85;
      lx = bx + 16; ly = by + 1; showL = true;
    }
    if (f < 36) bird(d, f < 32 ? 122 : bx, f < 32 ? 64 + ((f >> 2) & 1) : by, f < 32 ? "down" : pose, false, false);
    else bird(d, bx, by, pose, false, smear);
    if (showL) letterAt(d, lx, ly, false);
    if (f >= 54) center(d, "TU PETICIÓN HA SIDO ENVIADA", 104, CREAM);
  }

  function frameArrive(d, f) {
    sky(d, f);
    rect(d, 0, 100, W, H - 100, GROUND);
    for (var x = 0; x < W; x += 2) put(d, x, 100, SKY[3]);
    door(d, 64, 30, 60, 72);
    var e, bx, by, pose, lx, ly, squash = false;
    if (f < 26) {
      e = easeInOut(f / 25);
      bx = Math.round(168 + (92 - 168) * e);
      by = Math.round(-4 + (16 - -4) * e + Math.sin(Math.PI * e) * 4);
      pose = wingName(Math.floor(f / 2));
      lx = bx - 10; ly = by + 1;
    } else if (f < 30) {
      bx = 92; by = 17; pose = "glide";
      lx = bx - 10; ly = by + 1;
    } else if (f < 34) {
      bx = 90; by = 20; pose = "down";
      lx = 78; ly = 18;
    } else if (f < 46) {
      var drop = [0, 2, 5, 9, 14, 20, 27, 34, 40, 44, 47, 48];
      bx = 90; by = 18 + ((f >> 2) & 1); pose = "down";
      lx = 80; ly = 22 + drop[f - 34];
    } else if (f < 50) {
      bx = 90; by = 18; pose = "down";
      lx = 80; ly = f < 48 ? 66 : 70;
      squash = f < 48;
    } else {
      bx = 90; by = 18; pose = "down";
      lx = 80; ly = 70;
    }
    bird(d, bx, by, pose, true, f < 22);
    letterAt(d, lx, ly, squash);
    if (f >= 50) center(d, "TU ENTRADA HA LLEGADO", 104, CREAM);
  }

  function paint(ctx, kind, f) {
    var img = ctx.createImageData(W, H);
    (kind === "llega" ? frameArrive : frameSend)(img.data, f);
    ctx.putImageData(img, 0, 0);
  }
  function play(kind) {
    if (live) { cancelAnimationFrame(live.raf); live.node.remove(); }
    var node = document.createElement("div");
    node.id = "paloma";
    node.setAttribute("role", "status");
    node.style.cssText = "position:fixed;inset:0;z-index:80;background:#0c0a14;display:flex;align-items:center;justify-content:center";
    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    c.style.cssText = "width:min(960px,100vw);height:auto;aspect-ratio:12/7;image-rendering:pixelated;image-rendering:crisp-edges;display:block";
    node.appendChild(c);
    document.body.appendChild(node);
    var close = function () { if (live && live.node === node) { cancelAnimationFrame(live.raf); live = null; } node.remove(); };
    node.addEventListener("click", close);
    var ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    var total = kind === "llega" ? 56 : 64;
    var t0 = performance.now();
    function draw(now) {
      var f = reduce ? total - 1 : Math.min(total - 1, Math.floor((now - t0) / (1000 / FPS)));
      paint(ctx, kind, f);
      if (f < total - 1) live.raf = requestAnimationFrame(draw);
      else setTimeout(close, 800);
    }
    live = { node: node, raf: requestAnimationFrame(draw) };
  }
  window.Paloma = {
    enviar: function () { play("envio"); },
    llegar: function () { play("llega"); }
  };
  document.addEventListener("dentro:published", function () { window.Paloma.enviar(); });
})();
