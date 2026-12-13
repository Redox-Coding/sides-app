/* Paloma mensajera (Redox, 13-dic). Al publicar: el anuncio se dobla, entra en una carta y la paloma se lo lleva.
   Al comprar: la paloma deja la carta en el buzón de la puerta. Se salta con un toque. Con menos movimiento, solo el texto. */
(function () {
  var css = '#paloma{position:fixed;inset:0;z-index:80;background:linear-gradient(180deg,#1a1a2e 0%,#12121c 55%,#0c0c14 100%);display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:0 0 calc(env(safe-area-inset-bottom,0px) + 28px);color:#f4f1ea;font:600 18px/1.3 system-ui,sans-serif}'
    + '#paloma .escena{position:relative;width:min(420px,92vw);height:min(520px,68vh);margin-bottom:18px}'
    + '#paloma .cielo{position:absolute;inset:0 0 28% 0;border-radius:18px 18px 0 0;background:linear-gradient(180deg,#6ea0d8,#d7e6f5 70%);overflow:hidden}'
    + '#paloma .suelo{position:absolute;left:0;right:0;bottom:0;height:30%;background:linear-gradient(180deg,#c4a574,#8d6b45);border-radius:0 0 18px 18px}'
    + '#paloma .ventana{position:absolute;right:8%;top:18%;width:34%;height:46%;background:#f7f1e4;border:8px solid #5c4632;border-radius:6px;box-shadow:inset 0 0 0 3px #c9b79a}'
    + '#paloma .ventana:before{content:"";position:absolute;left:50%;top:0;bottom:0;width:4px;background:#5c4632}'
    + '#paloma .puerta{position:absolute;left:50%;bottom:18%;width:42%;height:70%;transform:translateX(-50%);background:linear-gradient(90deg,#6b442c,#8a5a38 40%,#6b442c);border-radius:8px 8px 0 0;box-shadow:0 8px 0 #3d2818}'
    + '#paloma .buzon{position:absolute;left:50%;top:46%;width:54%;height:8px;transform:translateX(-50%);background:#1a120c;border-radius:2px;box-shadow:0 3px 0 #c9a36a}'
    + '#paloma .carta{position:absolute;left:18%;top:34%;width:28%;height:22%;background:#fffdf8;border-radius:3px;box-shadow:0 8px 16px -8px #000;transform-origin:50% 0}'
    + '#paloma.envio .carta{animation:doblar 1.1s ease forwards}'
    + '@keyframes doblar{40%{transform:perspective(400px) rotateX(-8deg)}100%{transform:perspective(400px) rotateX(-78deg) translateY(18%) scale(.86);background:#f3e2b8}}'
    + '#paloma .pal{position:absolute;width:54px;height:34px}'
    + '#paloma .pal i{position:absolute;left:8px;top:10px;width:22px;height:14px;background:#e8e4dc;border-radius:50%}'
    + '#paloma .pal i:before{content:"";position:absolute;left:-10px;top:1px;border:7px solid transparent;border-right:12px solid #f0c14a}'
    + '#paloma .pal b{position:absolute;right:0;top:4px;width:26px;height:10px;background:#d9d3c8;border-radius:0 10px 10px 0;transform-origin:0 50%;animation:ala .35s ease-in-out infinite alternate}'
    + '@keyframes ala{to{transform:rotate(-28deg)}}'
    + '#paloma.envio .pal{right:22%;top:30%;animation:vuela 2.4s ease-in 1.15s forwards}'
    + '@keyframes vuela{0%{transform:translate(0,0) scale(1)}100%{transform:translate(120%,-80%) scale(.28);opacity:.2}}'
    + '#paloma.llega .pal{left:-20%;top:8%;animation:trae 1.8s ease-in forwards}'
    + '@keyframes trae{70%{left:38%;top:22%;opacity:1}100%{left:70%;top:6%;opacity:0}}'
    + '#paloma.llega .sobre{position:absolute;left:18%;top:8%;width:18%;height:12%;background:#f3e2b8;border-radius:2px;animation:buzonea 1.8s ease-in forwards}'
    + '@keyframes buzonea{70%{left:41%;top:42%;opacity:1}85%{left:43%;top:48%;opacity:1;transform:scaleY(.4)}100%{opacity:0}}'
    + '#paloma p{margin:0;text-align:center;padding:0 18px}'
    + '@media(prefers-reduced-motion:reduce){#paloma .carta,#paloma .pal,#paloma .sobre,#paloma .pal b{animation:none!important}}';
  function capa(modo, texto) {
    var ya = document.getElementById("paloma"); if (ya) ya.remove();
    var s = document.getElementById("palomaCss");
    if (!s) { s = document.createElement("style"); s.id = "palomaCss"; s.textContent = css; document.head.appendChild(s); }
    var n = document.createElement("div");
    n.id = "paloma"; n.className = modo; n.setAttribute("role", "status");
    var puerta = modo === "llega";
    n.innerHTML = '<div class="escena"><div class="cielo"></div><div class="suelo"></div>'
      + (puerta ? '<div class="puerta"><div class="buzon"></div></div><div class="sobre"></div>' : '<div class="ventana"></div><div class="carta"></div>')
      + '<div class="pal" aria-hidden="true"><i></i><b></b></div></div><p>' + texto + '</p>';
    n.addEventListener("click", function () { n.remove(); });
    document.body.appendChild(n);
    setTimeout(function () { if (n.parentNode) n.remove(); }, 5200);
  }
  window.Paloma = {
    enviar: function () { capa("envio", "Tu petición ha sido enviada"); },
    llegar: function () { capa("llega", "Tu entrada ha llegado"); }
  };
  document.addEventListener("dentro:published", function () { window.Paloma.enviar(); });
})();
