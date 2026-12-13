/* Paloma (Redox, 13-dic, rehecha). Una escena de noche, en el mismo violeta y azul de Dentro.
   Publicar: la entrada se dobla, se cierra en una carta y la paloma se la lleva al horizonte.
   Comprar: la paloma vuelve y deja la carta en el buzón. Un toque la cierra. */
(function () {
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var live = null;

  function ease(t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function clamp(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function seg(t, a, b) { return ease(clamp((t - a) / (b - a))); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function sky(g, w, h, t) {
    var grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#16122a");
    grd.addColorStop(.45, "#0e0e16");
    grd.addColorStop(1, "#09090d");
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    var glow = g.createRadialGradient(w * .5, h * .42, 20, w * .5, h * .42, w * .55);
    glow.addColorStop(0, "rgba(167,139,250,.22)");
    glow.addColorStop(.45, "rgba(96,165,250,.08)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = glow; g.fillRect(0, 0, w, h);
    g.save();
    for (var i = 0; i < 48; i++) {
      var x = (i * 97 % 100) / 100 * w, y = (i * 53 % 70) / 100 * h * .62;
      var tw = .35 + .65 * Math.abs(Math.sin(t * 6 + i));
      g.globalAlpha = .15 + tw * .55;
      g.fillStyle = i % 5 === 0 ? "#c4b5fd" : "#f5f5f0";
      g.beginPath(); g.arc(x, y, i % 7 === 0 ? 1.6 : .8, 0, 7); g.fill();
    }
    g.restore();
    g.fillStyle = "rgba(245,245,240,.85)";
    g.beginPath(); g.arc(w * .78, h * .16, 18, 0, 7); g.fill();
    g.fillStyle = "#0e0e16";
    g.beginPath(); g.arc(w * .78 + 7, h * .16 - 3, 16, 0, 7); g.fill();
  }

  function ticket(g, x, y, sc, fold) {
    g.save();
    g.translate(x, y); g.scale(sc, sc);
    var squash = 1 - fold * .72;
    g.shadowColor = "rgba(96,165,250,.4)"; g.shadowBlur = 32;
    g.fillStyle = "#7c6ad4";
    round(g, -78, -50, 78, 100, 22); g.fill();
    g.save();
    g.translate(0, 0); g.scale(squash, 1);
    var grd = g.createLinearGradient(0, -46, 78, 46);
    grd.addColorStop(0, fold > .5 ? "#2a2440" : "#8b7cf0");
    grd.addColorStop(1, "#60a5fa");
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(0, -50); g.lineTo(78, -50); g.quadraticCurveTo(96, -50, 96, -28);
    g.lineTo(96, 28); g.quadraticCurveTo(96, 50, 78, 50); g.lineTo(0, 50); g.closePath(); g.fill();
    g.restore();
    g.shadowBlur = 0;
    g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -46); g.lineTo(0, 46); g.stroke();
    g.fillStyle = "#121214";
    g.beginPath(); g.arc(-78, 0, 11, -1.6, 1.6); g.fill();
    g.fillStyle = "#f5f5f0";
    g.font = "700 13px ui-sans-serif, system-ui, sans-serif";
    g.fillText("DENTRO", -64, -18);
    g.font = "500 11px ui-sans-serif, system-ui, sans-serif";
    g.fillText("one seat", -64, 2);
    g.fillText("tonight", -64, 18);
    g.restore();
  }

  function round(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function letter(g, x, y, sc, open) {
    g.save(); g.translate(x, y); g.scale(sc, sc);
    g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 18; g.shadowOffsetY = 8;
    g.fillStyle = "#f6f1e6";
    round(g, -46, -32, 92, 64, 6); g.fill();
    g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.fillStyle = "#efe6d4";
    g.beginPath(); g.moveTo(-46, -32); g.lineTo(0, -4 + open * 10); g.lineTo(46, -32); g.closePath(); g.fill();
    g.strokeStyle = "rgba(167,139,250,.9)"; g.lineWidth = 1.4;
    g.stroke();
    g.fillStyle = "#a78bfa";
    g.beginPath(); g.arc(0, 2, 7, 0, 7); g.fill();
    g.fillStyle = "#f5f5f0";
    g.font = "700 8px ui-sans-serif, system-ui";
    g.textAlign = "center"; g.fillText("D", 0, 5);
    g.textAlign = "left";
    g.restore();
  }

  function pigeon(g, x, y, sc, wing, face) {
    g.save(); g.translate(x, y); g.scale(sc * face, sc);
    g.fillStyle = "rgba(0,0,0,.28)";
    g.beginPath(); g.ellipse(2, 22, 18, 4, 0, 0, 7); g.fill();
    g.fillStyle = "#c3bdd6";
    g.beginPath(); g.moveTo(-22, 2); g.quadraticCurveTo(-34, -14, -18, -4); g.quadraticCurveTo(-16, 8, -8, 8); g.fill();
    g.fillStyle = "#e7e2f2";
    g.beginPath(); g.ellipse(-2, 2, 20, 11, -.1, 0, 7); g.fill();
    g.beginPath(); g.ellipse(16, -8, 9, 8, .3, 0, 7); g.fill();
    g.strokeStyle = "#b7b0c9"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-6, 2); g.quadraticCurveTo(8, -6, 14, -2); g.stroke();
    g.fillStyle = "#1b1b1f";
    g.beginPath(); g.arc(20, -10, 1.4, 0, 7); g.fill();
    g.fillStyle = "#fbbf24";
    g.beginPath(); g.moveTo(24, -8); g.lineTo(34, -5); g.lineTo(24, -2); g.closePath(); g.fill();
    g.save();
    g.translate(-6, -4); g.rotate(-.15 - wing);
    g.fillStyle = "#b7a6f0";
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-28, -22 * wing - 6, -6, 14); g.quadraticCurveTo(-8, 4, 0, 0); g.fill();
    g.fillStyle = "rgba(255,255,255,.28)";
    g.beginPath(); g.moveTo(-2, 0); g.quadraticCurveTo(-16, -8 * wing, -4, 8); g.fill();
    g.restore();
    g.strokeStyle = "#f0a35e"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-8, 12); g.lineTo(-10, 20); g.moveTo(-2, 12); g.lineTo(-2, 20); g.stroke();
    g.restore();
  }

  function windowFrame(g, x, y, w, h, t) {
    g.save();
    var glass = g.createLinearGradient(x, y, x, y + h);
    glass.addColorStop(0, "#1a2744"); glass.addColorStop(1, "#12101c");
    g.fillStyle = glass;
    round(g, x, y, w, h, 12); g.fill();
    for (var i = 0; i < 18; i++) {
      var lx = x + 16 + (i * 37 % (w - 32));
      var ly = y + h * .45 + (i % 5) * 12;
      g.globalAlpha = .35 + .4 * Math.abs(Math.sin(t * 4 + i));
      g.fillStyle = i % 3 ? "#fbbf24" : "#93c5fd";
      g.fillRect(lx, ly, 3, 5);
    }
    g.globalAlpha = 1;
    g.strokeStyle = "#cfc6b8"; g.lineWidth = 7;
    round(g, x, y, w, h, 12); g.stroke();
    g.beginPath(); g.moveTo(x + w / 2, y + 6); g.lineTo(x + w / 2, y + h - 6); g.stroke();
    g.fillStyle = "#9a907f";
    g.fillRect(x - 6, y + h - 8, w + 12, 8);
    g.restore();
  }

  function door(g, x, y, w, h) {
    g.save();
    var grd = g.createLinearGradient(x, y, x + w, y);
    grd.addColorStop(0, "#2a2438"); grd.addColorStop(.5, "#3a3350"); grd.addColorStop(1, "#241f30");
    g.fillStyle = grd;
    round(g, x, y, w, h, 8); g.fill();
    g.strokeStyle = "rgba(167,139,250,.45)"; g.lineWidth = 2;
    round(g, x + 10, y + 12, w - 20, h * .42, 6); g.stroke();
    g.fillStyle = "#0c0c10";
    round(g, x + 18, y + h * .46, w - 36, 10, 3); g.fill();
    g.fillStyle = "#fbbf24";
    g.beginPath(); g.arc(x + w * .78, y + h * .58, 4, 0, 7); g.fill();
    g.restore();
  }

  function caption(g, w, h, text, a) {
    g.save(); g.globalAlpha = a;
    g.fillStyle = "#f5f5f0";
    g.font = "600 22px ui-sans-serif, system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(text, w / 2, h - 36);
    g.restore();
  }

  function frameSend(g, w, h, t) {
    sky(g, w, h, t);
    windowFrame(g, w * .62, h * .16, w * .26, h * .46, t);
    var fold = seg(t, .08, .32);
    var into = seg(t, .32, .5);
    var fly = seg(t, .5, .92);
    var bx = lerp(w * .74, w * .9, fly), by = lerp(h * .58, h * .18, fly);
    var bsc = lerp(1.15, .62, fly);
    if (into < .92) ticket(g, w * .38, h * .42, 1 - into * .35, fold);
    if (into > .08) letter(g, lerp(w * .38, bx + 10, Math.max(into, fly)), lerp(h * .42, by - 18, Math.max(into, fly)), lerp(.9, .4, fly), 1 - into);
    pigeon(g, bx, by, bsc, Math.sin(t * 28) * .5 + .5, 1);
    caption(g, w, h, "Tu petición ha sido enviada", seg(t, .72, .9));
  }

  function frameArrive(g, w, h, t) {
    sky(g, w, h, t);
    g.fillStyle = "#14141b";
    g.fillRect(0, h * .72, w, h * .28);
    door(g, w * .34, h * .22, w * .28, h * .56);
    var come = seg(t, 0, .62);
    var drop = seg(t, .62, .82);
    pigeon(g, lerp(-40, w * .62, come), lerp(h * .12, h * .3, come), lerp(.7, 1.05, come), Math.sin(t * 24) * .5 + .5, -1);
    letter(g, lerp(w * .48, w * .46, drop), lerp(h * .34, h * .5, drop), lerp(1, .45, drop), 0);
    caption(g, w, h, "Tu entrada ha llegado", seg(t, .78, .95));
  }

  function play(kind) {
    if (live) { cancelAnimationFrame(live.raf); live.node.remove(); }
    var node = document.createElement("div");
    node.id = "paloma";
    node.setAttribute("role", "status");
    node.style.cssText = "position:fixed;inset:0;z-index:80;background:#09090d;display:flex;align-items:center;justify-content:center";
    var c = document.createElement("canvas");
    c.style.cssText = "width:min(920px,100vw);height:min(640px,100vh);display:block";
    node.appendChild(c);
    document.body.appendChild(node);
    var close = function () { if (live && live.node === node) { cancelAnimationFrame(live.raf); live = null; } node.remove(); };
    node.addEventListener("click", close);
    var ctx = c.getContext("2d");
    var t0 = performance.now(), dur = reduce ? 1 : (kind === "llega" ? 5400 : 6400);
    function draw(now) {
      var dpr = Math.min(devicePixelRatio || 1, 2);
      var r = c.getBoundingClientRect();
      c.width = Math.max(1, r.width * dpr); c.height = Math.max(1, r.height * dpr);
      var t = reduce ? 1 : clamp((now - t0) / dur);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      (kind === "llega" ? frameArrive : frameSend)(ctx, r.width, r.height, t);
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
