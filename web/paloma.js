/* Paloma al estilo Nomi (motionsites, 13-dic).
   Fondo claro, mascota blanca con rayas de pantalla, letra gorda y bocadillo. */
(function () {
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var live = null;
  var W = 960, H = 540, INK = "#141414", PAPER = "#f3f3f1";
  var sheet = document.createElement("canvas");
  sheet.width = 320;
  sheet.height = 260;
  var GLYPH = {
    A: "0111010001111111000110001", B: "1111010001111101000111110", C: "0111110000100001000001111",
    D: "1111010001100011000111110", E: "1111110000111101000011111", F: "1111110000111101000010000",
    G: "0111110000101111000101111", H: "1000110001111111000110001", I: "1111100100001000010011111",
    L: "1000010000100001000011111", M: "1000111011101011000110001", N: "1000111001101011001110001",
    O: "0111010001100011000101110", P: "1111010001111101000010000", R: "1111010001111101010010010",
    S: "0111110000011100000111110", T: "1111100100001000010000100", U: "1000110001100011000101110",
    V: "1000110001100010101000100", Z: "1111100010001000100011111",
    "1": "0010001100001000010001110", ".": "0000000000000000000000100",
    "?": "0111010001001000000000100", " ": "0000000000000000000000000"
  };

  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function ease(t) { t = clamp01(t); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function span(t, a, b) { return clamp01((t - a) / (b - a)); }

  function words(ctx, s, x, y, px) {
    ctx.fillStyle = INK;
    for (var i = 0; i < s.length; i++) {
      var g = GLYPH[s[i]] || GLYPH[" "];
      for (var n = 0; n < 25; n++) if (g[n] === "1") ctx.fillRect(x + i * px * 6 + (n % 5) * px, y + ((n / 5) | 0) * px, px, px);
    }
  }

  function pigeon(ctx, x, y, o) {
    var b = sheet.getContext("2d");
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, 320, 260);
    b.save();
    b.translate(160, 132);
    b.scale(o.flip ? -1 : 1, o.squash || 1);
    var wing = Math.max(-0.4, Math.min(0.55, o.wing || 0));
    var fur = b.createRadialGradient(-24, -36, 6, 8, 10, 108);
    fur.addColorStop(0, "#ffffff");
    fur.addColorStop(0.5, "#f2f2f2");
    fur.addColorStop(1, "#d4d4d4");
    b.fillStyle = fur;
    b.beginPath();
    b.ellipse(-6, 22, 92, 64, 0, 0, 6.3);
    b.fill();
    b.beginPath();
    b.ellipse(58, -34, 52, 48, 0.15, 0, 6.3);
    b.fill();
    b.save();
    b.translate(-24, 2);
    b.rotate(-0.55 + wing);
    b.fillStyle = "#fff";
    b.beginPath();
    b.ellipse(0, 0, 62, 18, 0, 0, 6.3);
    b.fill();
    b.restore();
    b.beginPath();
    b.moveTo(-78, 8);
    b.quadraticCurveTo(-130, -18 + wing * 18, -92, 36);
    b.fill();
    b.restore();
    b.globalCompositeOperation = "source-atop";
    for (var row = 1; row < 260; row += 3) {
      b.fillStyle = "rgba(12,12,12," + (0.08 + (row / 260) * 0.22) + ")";
      b.fillRect(0, row, 320, 1);
    }
    b.globalCompositeOperation = "source-over";
    b.save();
    b.translate(160, 132);
    b.scale(o.flip ? -1 : 1, o.squash || 1);
    b.fillStyle = INK;
    if (o.blink) b.fillRect(78, -44, 38, 14);
    else {
      b.beginPath();
      b.arc(96, -36, 16, 0, 6.3);
      b.fill();
      b.fillStyle = "#fff";
      b.fillRect(102, -46, 8, 8);
    }
    b.fillStyle = INK;
    b.beginPath();
    b.moveTo(112, -22);
    b.lineTo(148, o.peck ? 8 : -10);
    b.lineTo(112, 0);
    b.closePath();
    b.fill();
    b.fillRect(8, 78, 10, 22);
    b.fillRect(36, 80, 10, 20);
    b.restore();
    ctx.drawImage(sheet, x - 160, y - 132);
  }

  function ground(ctx, x, wide) {
    ctx.save();
    ctx.translate(x, 456);
    ctx.scale(1, 0.16);
    ctx.fillStyle = "rgba(20,20,20,.25)";
    ctx.beginPath();
    ctx.arc(0, 0, wide, 0, 6.3);
    ctx.fill();
    ctx.restore();
  }

  function streaks(ctx, x, y, dir) {
    ctx.fillStyle = "rgba(20,20,20,.45)";
    for (var i = 0; i < 4; i++) ctx.fillRect(x + dir * (24 + i * 22), y - 16 + i * 14, 36, 2);
  }

  function bubble(ctx, x, y, text, n, cursorOn) {
    var shown = text.slice(0, Math.max(0, n));
    var tw = Math.max(108, shown.length * 16 + 28);
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, tw, 42);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, tw - 2, 40);
    ctx.beginPath();
    ctx.moveTo(x + 22, y + 34);
    ctx.lineTo(x + 34, y + 52);
    ctx.lineTo(x + 50, y + 34);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(x + 22, y + 40);
    ctx.lineTo(x + 34, y + 52);
    ctx.lineTo(x + 50, y + 40);
    ctx.stroke();
    words(ctx, shown, x + 12, y + 10, 2);
    if (cursorOn) {
      ctx.fillStyle = INK;
      ctx.fillRect(x + 14 + shown.length * 12, y + 10, 8, 18);
    }
  }

  function ticket(ctx, x, y, fold) {
    var w = lerp(150, 54, fold);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 3, y - 3, w + 6, 86);
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, w, 80);
    if (fold < 0.2) {
      words(ctx, "ENTRADA", x + 8, y + 12, 2);
      words(ctx, "1 NOCHE", x + 8, y + 40, 2);
    }
    ctx.fillStyle = INK;
    for (var i = 0; i < 5; i++) ctx.fillRect(x + w - 16, y + 10 + i * 13, 8, 6);
  }

  function mail(ctx, x, y) {
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, 168, 196);
    ctx.fillStyle = PAPER;
    ctx.fillRect(x + 18, y + 20, 132, 58);
    ctx.fillRect(x + 22, y + 112, 124, 16);
  }

  function stage(ctx) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(20,20,20,.055)";
    for (var y = 0; y < H; y += 3) ctx.fillRect(430, y, W, 1);
    ctx.fillStyle = "#e6e6e4";
    ctx.fillRect(0, 468, W, 72);
  }

  function send(ctx, t) {
    stage(ctx);
    words(ctx, "SALE", 48, 64, 9);
    var walk = ease(span(t, 0, 0.18));
    var lift = ease(span(t, 0.64, 1));
    var bx = lerp(1080, 700, walk);
    var by = 368;
    if (lift) {
      bx = lerp(700, 1180, lift);
      by = lerp(330, 120, lift);
    }
    var fold = ease(span(t, 0.3, 0.42));
    var grab = ease(span(t, 0.46, 0.6));
    var tx = lerp(-20, 220, ease(span(t, 0.12, 0.3)));
    var ty = 330;
    var beakX = bx - 150;
    var beakY = by - 24;
    if (grab) {
      tx = lerp(220, beakX, grab);
      ty = lerp(330, beakY, grab) - Math.sin(Math.PI * grab) * 70;
    }
    if (lift < 0.15) ground(ctx, bx, 100);
    if (lift > 0.2 && lift < 0.85) streaks(ctx, bx - 70, by, -1);
    if (lift < 0.88) pigeon(ctx, bx, by, {
      flip: t < 0.66,
      wing: t > 0.6 ? Math.sin(t * 42) * 1.25 : 0.05,
      blink: t > 0.2 && t < 0.25,
      peck: t > 0.4 && t < 0.48,
      squash: t > 0.6 && t < 0.66 ? 0.78 : 1
    });
    if (t < 0.68) ticket(ctx, tx, ty, t < 0.46 ? fold : 1);
    if (t > 0.2 && t < 0.64) bubble(ctx, 500, 150, "ME LA LLEVO", span(t, 0.22, 0.42) * 11, t < 0.5);
    if (t > 0.8) {
      words(ctx, "TU PETICION", 48, 250, 4);
      words(ctx, "HA SALIDO", 48, 292, 4);
    }
  }

  function arrive(ctx, t) {
    stage(ctx);
    words(ctx, "LLEGA", 48, 64, 9);
    var fly = ease(span(t, 0, 0.3));
    var bx = t < 0.3 ? lerp(-120, 360, fly) : 360;
    var by = t < 0.3 ? lerp(40, 368, fly) : 368;
    var land = span(t, 0.3, 0.4);
    var squash = 1;
    if (land > 0 && land < 1) squash = land < 0.5 ? lerp(1, 0.7, land * 2) : lerp(0.7, 1, (land - 0.5) * 2);
    var drop = ease(span(t, 0.44, 0.64));
    mail(ctx, 640, 268);
    if (t > 0.12) ground(ctx, bx, t < 0.28 ? 48 : 96);
    if (t < 0.26) streaks(ctx, bx + 150, by, 1);
    var slotX = 662, slotY = 380;
    var lx = lerp(bx + 90, slotX, drop);
    var ly = lerp(by - 50, slotY - 10, drop);
    if (drop > 0 && drop < 1) ly -= Math.sin(drop * 3.14) * 24;
    if (drop > 0.02 && drop < 0.72) ticket(ctx, lx, ly, 1);
    if (drop >= 0.72 && t < 0.8) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(slotX, slotY - 36, 124, 54);
      ctx.clip();
      ticket(ctx, slotX + 8, lerp(slotY - 24, slotY + 6, span(t, 0.6, 0.76)), 1);
      ctx.restore();
    }
    pigeon(ctx, bx, by, {
      wing: t < 0.32 ? Math.sin(t * 48) * 1.3 : 0.08,
      blink: t > 0.38 && t < 0.44,
      squash: squash
    });
    if (t > 0.55) bubble(ctx, 150, 150, "EN EL BUZON", span(t, 0.56, 0.74) * 11, t < 0.8);
  }

  function play(kind) {
    if (live) { cancelAnimationFrame(live.raf); live.node.remove(); }
    var node = document.createElement("div");
    node.id = "paloma";
    node.setAttribute("role", "status");
    node.style.cssText = "position:fixed;inset:0;z-index:80;background:" + PAPER + ";display:flex;align-items:center;justify-content:center";
    var c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    c.style.cssText = "width:min(960px,100vw);height:auto;aspect-ratio:16/9;display:block;background:" + PAPER;
    node.appendChild(c);
    document.body.appendChild(node);
    var close = function () { if (live && live.node === node) { cancelAnimationFrame(live.raf); live = null; } node.remove(); };
    node.addEventListener("click", close);
    var ctx = c.getContext("2d");
    var t0 = performance.now();
    function draw(now) {
      var t = reduce ? 1 : Math.min(1, (now - t0) / 5000);
      (kind === "llega" ? arrive : send)(ctx, t);
      if (t < 1) live.raf = requestAnimationFrame(draw);
      else setTimeout(close, 800);
    }
    live = { node: node, raf: requestAnimationFrame(draw) };
  }

  window.Paloma = {
    enviar: function () { play("envio"); },
    llegar: function () { play("llega"); }
  };
  if (location.protocol === "file:") {
    window.Paloma.foto = function (kind, t) {
      document.body.replaceChildren();
      document.body.style.margin = "0";
      document.body.style.background = PAPER;
      var c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      document.body.appendChild(c);
      (kind === "llega" ? arrive : send)(c.getContext("2d"), t);
    };
  }
  document.addEventListener("dentro:published", function () { window.Paloma.enviar(); });
})();
