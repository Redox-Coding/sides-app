/* Paloma con el movimiento del gato de Nomi, no un deslizamiento.
   Se queda, se agacha, da un paso y se queda. La cola y el ala van detrás. */
(function () {
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var live = null;
  var W = 960, H = 540, INK = "#141414", PAPER = "#f3f3f1";
  var sheet = document.createElement("canvas");
  sheet.width = 440;
  sheet.height = 520;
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
  function lerp(a, b, t) { return a + (b - a) * t; }
  function span(t, a, b) { return clamp01((t - a) / (b - a)); }
  function ease(t) {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function between(t, a, b) { return t >= a && t < b; }

  function words(ctx, s, x, y, px) {
    ctx.fillStyle = INK;
    for (var i = 0; i < s.length; i++) {
      var g = GLYPH[s[i]] || GLYPH[" "];
      for (var n = 0; n < 25; n++) if (g[n] === "1") ctx.fillRect(x + i * px * 6 + (n % 5) * px, y + ((n / 5) | 0) * px, px, px);
    }
  }

  /* Un paso: se agacha, se estira al despegar, aterriza y se queda. */
  function stepPose(f) {
    var up = f < 0.42 ? ease(f / 0.42) : 1;
    var airborne = f < 0.42;
    var bob = airborne ? -Math.sin(up * Math.PI) * 14 : 0;
    var squash = 1;
    if (f < 0.12) squash = lerp(1, 0.9, ease(f / 0.12));
    else if (airborne) squash = lerp(0.9, 1.05, up);
    else if (f < 0.58) squash = lerp(1.05, 0.9, ease((f - 0.42) / 0.16));
    else squash = lerp(0.9, 1, ease((f - 0.58) / 0.42));
    return {
      bob: bob,
      squash: squash,
      wing: airborne ? -1.15 * Math.sin(up * Math.PI) : lerp(0.35, 0, ease((f - 0.42) / 0.58)),
      lift: airborne ? Math.sin(up * Math.PI) : 0,
      tail: Math.sin((f - 0.22) * Math.PI * 2) * 1
    };
  }

  function idlePose(t) {
    return {
      bob: Math.sin(t * 5.2) * 4,
      squash: 1 + Math.sin(t * 3.4) * 0.03,
      wing: 0.06 + Math.sin(t * 2.1) * 0.06,
      lift: 0,
      tail: Math.sin(t * 2.6) * 0.42,
      nod: Math.sin(t * 1.5) * 3
    };
  }

  /* Tira atrás, pica, se queda y vuelve. u va de 0 a 1. */
  function peckPose(u) {
    var back = u < 0.28 ? ease(u / 0.28) : u < 0.62 ? 1 - ease((u - 0.42) / 0.2) : 0;
    if (u >= 0.28 && u < 0.42) back = 1;
    var strike = 0;
    if (u < 0.28) strike = -ease(u / 0.28);
    else if (u < 0.42) strike = lerp(-1, 1, ease((u - 0.28) / 0.14));
    else if (u < 0.68) strike = 1;
    else strike = lerp(1, 0, ease((u - 0.68) / 0.32));
    return { strike: strike, nod: strike * 10, back: back };
  }

  function pigeon(ctx, x, y, o) {
    var b = sheet.getContext("2d");
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, 440, 520);
    var strike = o.strike || 0;
    var nod = o.nod || 0;
    var hx = -24 + strike * 10;
    var hy = -268 + nod + Math.max(0, strike) * 6;
    b.save();
    b.translate(230, 470);
    b.scale(o.flip ? -1 : 1, o.squash || 1);
    var fur = b.createRadialGradient(-10, -180, 12, 20, -80, 220);
    fur.addColorStop(0, "#ffffff");
    fur.addColorStop(0.4, "#ffffff");
    fur.addColorStop(1, "#cfcfcf");
    b.fillStyle = fur;
    b.beginPath();
    b.moveTo(36, -70);
    b.quadraticCurveTo(150, -40 + (o.tail || 0) * 26, 118, -8);
    b.quadraticCurveTo(70, -30, 40, -48);
    b.fill();
    b.beginPath();
    b.ellipse(16, -150, 100, 124, 0, 0, 6.3);
    b.fill();
    b.save();
    b.translate(52, -150);
    b.rotate(0.25 + (o.wing || 0) * 0.35);
    b.beginPath();
    b.ellipse(0, 0, 46, 86, 0, 0, 6.3);
    b.fill();
    b.restore();
    b.beginPath();
    b.ellipse(hx * 0.35, -230, 34, 42, 0.5, 0, 6.3);
    b.fill();
    b.beginPath();
    b.ellipse(hx, hy, 78, 72, -0.05, 0, 6.3);
    b.fill();
    var lift = o.lift || 0;
    var upL = o.foot ? lift : 0;
    var upR = o.foot ? 0 : lift;
    leg(b, -16, upL);
    leg(b, 22, upR);
    b.restore();
    b.globalCompositeOperation = "source-atop";
    for (var row = 0; row < 520; row += 4) {
      b.fillStyle = "rgba(12,12,12," + (0.22 + (row / 520) * 0.2) + ")";
      b.fillRect(0, row, 440, 1);
    }
    b.globalCompositeOperation = "source-over";
    b.save();
    b.translate(230, 470);
    b.scale(o.flip ? -1 : 1, o.squash || 1);
    b.fillStyle = "#111";
    if (o.blink) b.fillRect(hx - 28, hy - 4, 40, 10);
    else {
      b.beginPath();
      b.arc(hx - 16, hy + 4, 26, 0, 6.3);
      b.fill();
      b.fillStyle = "#fff";
      b.fillRect(hx - 4, hy - 8, 8, 8);
    }
    b.fillStyle = "#c5c5c5";
    b.beginPath();
    b.moveTo(hx - 46, hy + 14);
    b.lineTo(hx - 102, hy + 24);
    b.lineTo(hx - 42, hy + 38);
    b.closePath();
    b.fill();
    b.restore();
    ctx.drawImage(sheet, x - 230, y - 470);
  }

  function leg(b, x, lift) {
    var y = -lift * 18;
    b.strokeStyle = "#8d8d8d";
    b.fillStyle = "#8d8d8d";
    b.lineWidth = 5;
    b.lineCap = "round";
    b.beginPath();
    b.moveTo(x, -28);
    b.lineTo(x - 2, y);
    b.stroke();
    b.beginPath();
    b.moveTo(x - 2, y);
    b.lineTo(x - 20, y + 10);
    b.moveTo(x - 2, y);
    b.lineTo(x - 6, y + 16);
    b.moveTo(x - 2, y);
    b.lineTo(x + 14, y + 12);
    b.stroke();
  }

  function beakOf(x, y, o) {
    var dir = o.flip ? -1 : 1;
    var strike = o.strike || 0;
    var nod = o.nod || 0;
    var lx = -24 + strike * 10 - 102;
    var ly = -268 + nod + Math.max(0, strike) * 6 + 16;
    return { x: x + lx * dir, y: y + ly * (o.squash || 1) };
  }

  function ground(ctx, x, wide) {
    ctx.save();
    ctx.translate(x, 470);
    ctx.scale(1, 0.16);
    ctx.fillStyle = "rgba(20,20,20,.28)";
    ctx.beginPath();
    ctx.arc(0, 0, wide, 0, 6.3);
    ctx.fill();
    ctx.restore();
  }

  function bubble(ctx, x, y, text, n, cursorOn) {
    var shown = text.slice(0, Math.max(0, n));
    var tw = Math.max(108, shown.length * 16 + 36);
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
    ctx.beginPath();
    ctx.moveTo(x + 22, y + 40);
    ctx.lineTo(x + 34, y + 52);
    ctx.lineTo(x + 50, y + 40);
    ctx.stroke();
    words(ctx, shown, x + 12, y + 10, 2);
    if (cursorOn) ctx.fillRect(x + 16 + shown.length * 12, y + 10, 8, 18);
  }

  function ticket(ctx, x, y, fold) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.35);
    var w = lerp(150, 118, fold);
    var h = lerp(86, 74, fold);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-w * 0.55, -h * 0.48);
    ctx.lineTo(w * 0.45, -h * 0.4);
    ctx.lineTo(w * 0.4, h * 0.46);
    ctx.lineTo(-w * 0.5, h * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-w * 0.55, -h * 0.48);
    ctx.lineTo(-w * 0.05, h * 0.05);
    ctx.lineTo(w * 0.45, -h * 0.4);
    ctx.stroke();
    ctx.fillStyle = "#c0392b";
    ctx.beginPath();
    ctx.arc(-w * 0.04, 0, 13, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = "#8e241c";
    ctx.beginPath();
    ctx.arc(-w * 0.04, 0, 6, 0, 6.3);
    ctx.fill();
    ctx.restore();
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
    ctx.fillStyle = "rgba(20,20,20,.05)";
    for (var y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    ctx.fillStyle = "#e7e7e4";
    ctx.fillRect(0, 478, W, 62);
  }

  function walk(t, a, b, steps, from, to) {
    var u = span(t, a, b);
    var n = steps;
    var p = Math.min(n - 0.0001, u * n);
    var i = Math.floor(p);
    var f = p - i;
    var pose = stepPose(f);
    var moved = (i + (f < 0.42 ? ease(f / 0.42) : 1)) / n;
    pose.x = lerp(from, to, moved);
    pose.foot = i % 2 === 0;
    pose.moving = true;
    return pose;
  }

  function place(base, extra) {
    var o = {};
    var k;
    for (k in base) o[k] = base[k];
    for (k in extra) o[k] = extra[k];
    return o;
  }

  function send(ctx, t) {
    stage(ctx);
    words(ctx, "SALE", 48, 58, 9);
    var pose;
    var flip = false;
    var strike = 0;
    var nod = 0;
    if (t < 0.14) {
      pose = idlePose(t * 8);
      if (between(t, 0.05, 0.09)) pose.blink = true;
    } else if (t < 0.22) {
      var c = ease(span(t, 0.14, 0.22));
      pose = idlePose(2);
      pose.squash = lerp(1, 0.78, c);
      pose.bob = lerp(pose.bob, 16, c);
      pose.wing = lerp(pose.wing, 0.35, c);
    } else if (t < 0.5) {
      pose = walk(t, 0.22, 0.5, 3, 700, 360);
      flip = false;
    } else if (t < 0.58) {
      pose = idlePose(t * 8);
      pose.nod = 8;
    } else if (t < 0.78) {
      var pk = peckPose(span(t, 0.58, 0.78));
      pose = idlePose(4);
      strike = pk.strike;
      nod = pk.nod;
      pose.squash = strike > 0.6 ? 0.9 : 1;
    } else if (t < 0.88) {
      pose = idlePose(t * 8);
      if (between(t, 0.8, 0.84)) pose.blink = true;
      strike = 0.35;
    } else if (t < 0.94) {
      var c2 = ease(span(t, 0.88, 0.94));
      pose = idlePose(5);
      pose.squash = lerp(1, 0.76, c2);
      pose.bob = 14 * c2;
      flip = c2 < 0.5;
      strike = lerp(0.35, 0, c2);
    } else {
      pose = walk(t, 0.94, 1, 2, 360, 1100);
      flip = true;
      strike = 0.25;
    }
    var o = place(pose, { flip: flip, strike: strike, nod: (pose.nod || 0) + nod, blink: pose.blink });
    var py = 468 + (pose.bob || 0);
    var px = pose.x || 700;
    ground(ctx, px, o.squash < 0.9 ? 118 : 92);
    var beak = beakOf(px, py, o);
    var fold = t < 0.66 ? ease(span(t, 0.5, 0.64)) : 1;
    var tx = 150;
    var ty = 250;
    if (t >= 0.64 && t < 0.76) {
      var g2 = ease(span(t, 0.64, 0.76));
      tx = lerp(150, beak.x - 52, g2);
      ty = lerp(250, beak.y + 8, g2) - Math.sin(g2 * Math.PI) * 30;
    } else if (t >= 0.76) {
      tx = beak.x + (o.flip ? 36 : -36);
      ty = beak.y + 8;
    }
    if (px < 1040) pigeon(ctx, px, py, o);
    if (t < 0.98 && px < 1040) ticket(ctx, tx, ty, fold);
    if (t > 0.16 && t < 0.9) bubble(ctx, Math.max(24, px - 280), py - 360, "ME LA LLEVO", span(t, 0.18, 0.4) * 11, t < 0.46);
  }

  function arrive(ctx, t) {
    stage(ctx);
    words(ctx, "LLEGA", 48, 58, 9);
    mail(ctx, 700, 230);
    var pose;
    var flip = true;
    var strike = 0;
    var carry = true;
    if (t < 0.34) {
      pose = walk(t, 0, 0.34, 3, 40, 460);
    } else if (t < 0.46) {
      pose = idlePose(t * 8);
      pose.x = 460;
      if (between(t, 0.36, 0.4)) pose.blink = true;
      pose.nod = -4;
    } else if (t < 0.54) {
      var c = ease(span(t, 0.46, 0.54));
      pose = idlePose(3);
      pose.x = 460;
      pose.squash = lerp(1, 0.78, c);
      pose.bob = 14 * c;
      pose.wing = lerp(0.06, 0.4, c);
    } else if (t < 0.78) {
      pose = idlePose(4);
      pose.x = 460;
      var u = span(t, 0.54, 0.78);
      strike = u < 0.4 ? ease(u / 0.4) * 0.45 : lerp(0.45, 0, ease((u - 0.4) / 0.6));
      pose.nod = 8 * strike / 0.45;
    } else {
      pose = idlePose(t * 8);
      pose.x = 460;
      carry = false;
      if (between(t, 0.78, 0.9)) pose.wing = 1.05;
      if (t >= 0.9) pose.wing = lerp(1.05, 0.05, ease(span(t, 0.9, 1)));
      if (between(t, 0.82, 0.86)) pose.blink = true;
    }
    var o = place(pose, { flip: flip, strike: strike, blink: pose.blink });
    var px = pose.x;
    var py = 468 + (pose.bob || 0);
    ground(ctx, px, o.squash < 0.9 ? 118 : 92);
    var beak = beakOf(px, py, o);
    var slotX = 730, slotY = 360;
    if (carry && t < 0.68) ticket(ctx, beak.x + 52, beak.y + 8, 1);
    else if (carry) {
      var into = ease(span(t, 0.68, 0.76));
      ticket(ctx, lerp(beak.x + 52, slotX + 40, into), lerp(beak.y + 8, slotY, into), 1);
    }
    else if (t < 0.84) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(slotX, slotY - 20, 120, 48);
      ctx.clip();
      ticket(ctx, slotX + 10, lerp(slotY - 28, slotY + 8, span(t, 0.74, 0.84)), 1);
      ctx.restore();
    }
    pigeon(ctx, px, py, o);
    if (t > 0.4) bubble(ctx, 150, 150, "EN EL BUZON", span(t, 0.42, 0.62) * 11, t < 0.7);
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
      var t = reduce ? 1 : Math.min(1, (now - t0) / 5600);
      (kind === "llega" ? arrive : send)(ctx, t);
      if (t < 1) live.raf = requestAnimationFrame(draw);
      else setTimeout(close, 500);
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
