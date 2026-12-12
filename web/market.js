// 9-dic-2026 (feedback 7c814ae0, Mano) Market: Filters sheet + active-filter pills under the bar, and the Activity tab
// (like OpenSea's Activity: sales, sales from an accepted offer and new listings, with price, time and who → whom).
// Data: GET /api/listings?activity=1[&event=<id>] (public names only). The pure demo (sample listings, no account) falls back to the
// sample sales, marked "Sample". No sample numbers next to real listings.
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const F = () => S.f;
  const onMarket = () => { const s = $("s-market"); return !!(s && s.offsetParent !== null); };

  // ---------- active pills + result summary under the bar ----------
  window.mkAfter = function (e, ls) {
    const f = F(), box = $("fActive"); if (!box) return;
    const P = [];
    if (S.kind !== "qr" && f.tier !== "all") P.push(["tier", f.tier]);
    if (S.kind !== "transfer" && f.day !== "all") P.push(["day", f.day]);
    if (prKey(f) !== "any") P.push(["pr", prLabel(f)]);
    if (f.trusted) P.push(["trusted", "Trusted sellers"]);
    if (f.coll) P.push(["coll", "With collateral"]);
    if (f.saved) P.push(["saved", "Saved"]);
    if (f.q) P.push(["q", "“" + f.q + "”"]);
    const lo = ls.length ? Math.min.apply(null, ls.map(ep)) : 0;
    box.innerHTML = '<span class="fsum"><b>' + ls.length + '</b> ' + (ls.length === 1 ? "result" : "results") + (ls.length ? ' · from <b class="m">' + usd(lo) + '</b>' : '') + '</span>' +
      P.map(([k, n]) => '<button type="button" class="fpill" data-fun="' + k + '" aria-label="Remove filter: ' + esc(n) + '">' + esc(n) + '<i class=i-x></i></button>').join("") +
      (P.length > 1 ? '<button type="button" class="lnk fclr" data-fclear="1">Clear all</button>' : '');
    fsRefresh();
  };

  // ---------- Filters sheet (mobile first, also on desktop) ----------
  const SEC = (t, b) => '<div class="fsec"><div class="fst">' + t + '</div>' + b + '</div>';
  const CH = (a, v, n, on) => '<button type="button" class="chip' + (on ? ' on' : '') + '" data-' + a + '="' + esc(v) + '" aria-pressed="' + !!on + '">' + n + '</button>';
  function fsH() {
    const f = F(), M = window.MK || {}, nOf = M.nOf || (() => 0);
    const so = [...$("mSort").options].map(o => [o.value, o.textContent]);
    let h = SEC("Sort by", '<div class="fchips">' + so.map(([v, n]) => CH("fs-so", v, esc(n), f.sort === v)).join("") + '</div>');
    h += SEC("Price (USD)", '<div class="fprice"><label class="fpin"><span>Min</span><input id="fsMin" type="text" autocomplete="off" inputmode="decimal" enterkeyhint="next" min="0" step="1" placeholder="0" value="' + (f.min === "" || f.min === undefined ? "" : esc(f.min)) + '"></label><span class="fdash" aria-hidden="true">–</span><label class="fpin"><span>Max</span><input id="fsMax" type="text" autocomplete="off" inputmode="decimal" enterkeyhint="done" min="0" step="1" placeholder="Any" value="' + (f.max === "any" || f.max === undefined ? "" : esc(f.max)) + '"></label></div><div id="fsPrW" class="small fprw" aria-live="polite"></div><div class="fchips">' + PRS.map(([k, n]) => CH("fs-pr", k, n, prKey(f) === k)).join("") + '</div>');
    if (S.kind !== "qr" && (M.tiers || []).length) h += SEC("Ticket type", '<div class="fchips">' + CH("fs-ti", "all", "Any", f.tier === "all") + M.tiers.map(t => CH("fs-ti", t, esc(t) + ' <small>' + nOf(l => l.kind === "transfer" && l.tier === t) + '</small>', f.tier === t)).join("") + '</div>');
    if (S.kind !== "transfer" && (M.days || []).length) h += SEC("Day", '<div class="fchips">' + CH("fs-dy", "all", "Any day", f.day === "all") + M.days.map(d => CH("fs-dy", d, esc(d), f.day === d)).join("") + '</div>');
    const tg = (k, n, sub) => '<button type="button" class="ftog' + (f[k] ? ' on' : '') + '" data-fs-tg="' + k + '" role="switch" aria-checked="' + !!f[k] + '"><span><b>' + n + '</b><small>' + sub + '</small></span><i class="sw" aria-hidden="true"></i></button>';
    h += SEC("Seller", tg("trusted", "Trusted sellers", "10+ thumbs up and 90% positive") + ((window.SIDES_NET || {}).collateral ? tg("coll", "With collateral", "The seller locked money as a guarantee") : "") + tg("saved", "Saved only", "Listings you saved with the heart"));
    return h;
  }
  function fsGo() {
    const b = $("fsGo"), n = (window.MK || {}).n || 0; if (b) b.textContent = "Show " + n + " " + (n === 1 ? "listing" : "listings");
    const bad = ["fsMin", "fsMax"].filter(id => $(id) && Number.isNaN(prNum($(id).value)));
    ["fsMin", "fsMax"].forEach(id => { if ($(id)) $(id).toggleAttribute("aria-invalid", bad.includes(id)); });
    const w = $("fsPrW"); if (w) w.textContent = bad.length ? "Type " + (bad.length > 1 ? "numbers" : "a number") + " for " + bad.map(id => id === "fsMin" ? "Min" : "Max").join(" and ") + ", like 100" : prInv(F()) ? "Min is above Max · showing " + prLabel(F()) : "";
  }
  // 10-dic: what a price box means — "" (none), a number, or NaN (not a number: the filter keeps its last value and fsGo says so).
  // "$100" / "100 USD" are 100 (they were ignored, so the box said $100 while every price showed); "1.000" is a European 1,000, not $1 (a price filter has no 3-decimal prices).
  function prNum(s) {
    let v = String(s).trim().replace(/^(\$|usdc?)\s*|\s*(\$|usdc?)$/gi, "");
    if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
    return v === "" ? "" : +v >= 0 ? +v : NaN;
  }
  function fsRefresh() {
    const b = $("fsBody"); if (!b) return;
    const a = document.activeElement;
    if (!(a && b.contains(a) && a.tagName === "INPUT")) {
      const key = a && b.contains(a) ? [...a.attributes].filter(x => /^data-fs-/.test(x.name)).map(x => "[" + x.name + '="' + CSS.escape(x.value) + '"]').join("") : "";
      const st = $("mBody").scrollTop; b.innerHTML = fsH(); $("mBody").scrollTop = st;
      if (key) { const n = b.querySelector(key); if (n) n.focus({ preventScroll: true }); }
    }
    fsGo();
  }
  function openFilters() {
    showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Filters</h2><div class="small mut">' + esc(ev(S.ev).name) + '</div><div id="fsBody">' + fsH() + '</div><div class="fsfoot"><button type="button" class="btn sec" data-fs-clr="1">Clear all</button><button type="button" class="btn" data-fs-go="1" id="fsGo"></button></div>');
    fsGo();
  }
  const apply = () => { save(); renderMarket(); };
  let T = 0;
  document.addEventListener("input", e => {
    const t = e.target; if (t.id !== "fsMin" && t.id !== "fsMax") return;
    const n = prNum(t.value); if (Number.isNaN(n)) return fsGo();
    if (t.id === "fsMin") F().min = n === "" || n === 0 ? "" : String(n); else F().max = n === "" ? "any" : String(n);
    clearTimeout(T); T = setTimeout(apply, 220);
  });
  // 12-dic (Vacas): the keyboard's Next/Done in the price boxes — Min jumps to Max, Max closes the keyboard so "Show N listings" is visible
  document.addEventListener("keydown", e => {
    const t = e.target; if (e.key !== "Enter" || e.isComposing || !t || (t.id !== "fsMin" && t.id !== "fsMax")) return;
    e.preventDefault(); if (t.id === "fsMin" && $("fsMax")) $("fsMax").focus(); else t.blur();
  });

  // ---------- Activity ----------
  const ACT = {};
  const AT = [["all", "All"], ["sale", "Bought"], ["offer", "Offers accepted"], ["list", "Listings"]];
  const TY = { sale: ["Bought", "i-receipt"], offer: ["Offer accepted", "i-ok"], list: ["Listed", "i-plus"] };
  const actKey = () => F().asc === "all" ? "*" : S.ev;
  function loadAct(force) {
    const k = actKey(), c = ACT[k];
    if (c && (c.busy || (!force && Date.now() - c.t < 30000))) return;
    ACT[k] = Object.assign({}, c || {}, { busy: true });
    fetch("/api/listings?activity=1" + (k === "*" ? "" : "&event=" + encodeURIComponent(k)), { headers: { accept: "application/json" } })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(j => { ACT[k] = { t: Date.now(), rows: Array.isArray(j.activity) ? j.activity : [] }; })
      .catch(() => { ACT[k] = { t: Date.now(), rows: (c && c.rows) || null, err: 1 }; })
      .then(() => { if (F().view === "act" && onMarket()) renderMarket(); });
  }
  const BUY = ["alex.eth", "sam_k", "nora.sol", "jules", "kenji", "lia_b", "omar.eth", "pia"];
  function sampleRows(e) {
    const names = Object.values(typeof SELLERS !== "undefined" ? SELLERS : {}).map(x => x.n);
    return (SALES[e.id] || []).filter(x => !e.sideOnly || x[0] === "q").map((x, i) => ({ t: i % 4 === 2 ? "offer" : "sale", at: new Date(Date.now() - x[3] * 864e5 - i * 3.6e6).toISOString(), price: x[2], ev: e.id, kind: x[0] === "q" ? "qr" : "transfer", side: x[0] === "q" ? x[1] : null, tier: x[0] === "q" ? null : x[1], from: { name: names[i % (names.length || 1)] || "seller" }, to: { name: BUY[i % BUY.length] }, sample: 1 }));
  }
  const itTitle = x => x.kind === "qr" ? ((ev(x.ev) && side(x.ev, x.side)) || {}).name || "Side event QR" : x.tier || "Ticket";
  function ago2(t) { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + "m ago" : s < 86400 ? Math.floor(s / 3600) + "h ago" : s < 86400 * 30 ? Math.floor(s / 86400) + "d ago" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  const full = t => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const who = p => !p ? '<span class="mut">—</span>' : p.id ? '<a class="ul" href="#u/u:' + esc(p.id) + '">' + esc(p.name) + '</a>' : '<span>' + esc(p.name) + '</span>';
  function chart(rows) {
    const s = rows.filter(x => x.t !== "list").slice(0, 60); if (s.length < 2) return "";
    const t0 = Math.min.apply(null, s.map(x => Date.parse(x.at))), t1 = Math.max.apply(null, s.map(x => Date.parse(x.at))), p1 = Math.max.apply(null, s.map(x => x.price)) || 1;
    const X = t => 8 + (t1 > t0 ? (t - t0) / (t1 - t0) : .5) * 584, Y = p => 74 - (p / p1) * 62;
    const pts = s.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return '<svg class="achart" viewBox="0 0 600 80" preserveAspectRatio="none" role="img" aria-label="Sale prices over time"><path d="M8 74H592" stroke="currentColor" opacity=".12"/><polyline fill="none" stroke="url(#acg)" stroke-width="1.6" vector-effect="non-scaling-stroke" points="' + pts.map(x => X(Date.parse(x.at)).toFixed(1) + "," + Y(x.price).toFixed(1)).join(" ") + '"/><defs><linearGradient id="acg" x1="0" x2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#60a5fa"/></linearGradient></defs></svg><div class="achl small mut"><span>' + ago2(new Date(t0).toISOString()) + '</span><span>top ' + usd(p1) + '</span><span>' + ago2(new Date(t1).toISOString()) + '</span></div>';
  }
  window.renderActivity = function (e) {
    const f = F(); if (!f.at) f.at = "all"; if (!f.asc) f.asc = "ev";
    const k = actKey(), c = ACT[k]; loadAct(false);
    const L = $("listings"); if (!L) return;
    let rows = c && c.rows, sample = false;
    const demo = !S.real && !document.body.classList.contains("vreal");
    if (rows && !rows.length && demo && k !== "*") { rows = sampleRows(e); sample = true; }
    const qw = fold(f.q).split(/\s+/).filter(Boolean);
    const all = (rows || []).filter(x => !qw.length || (h => qw.every(w => h.includes(w)))(fold(itTitle(x) + " " + ((ev(x.ev) || {}).name || "") + " " + (x.from && x.from.name || "") + " " + (x.to && x.to.name || ""))));
    const cnt = t => all.filter(x => t === "all" || x.t === t).length;
    let h = '<div class="acth" style="grid-column:1/-1"><div class="chips actt" role="group" aria-label="Activity type">' + AT.map(([t, n]) => '<button type="button" class="chip' + (f.at === t ? ' on' : '') + '" data-at="' + t + '" aria-pressed="' + (f.at === t) + '">' + n + (rows ? ' <small>' + cnt(t) + '</small>' : '') + '</button>').join("") + '<span class="fsep" aria-hidden="true"></span><button type="button" class="chip' + (f.asc === "all" ? ' on' : '') + '" data-asc="1" aria-pressed="' + (f.asc === "all") + '"><i class=i-cal></i>All events</button></div></div>';
    // 12-dic (Vacas): while «Try again» reloads it shows the skeleton, not the same error (it looked like the tap did nothing)
    if (!rows) { L.innerHTML = h + '<div class="card acard" style="grid-column:1/-1">' + (c && c.err && !c.busy ? emptyH("info", "Activity didn't load", "Check your connection and try again.", '<button class="btn sec" data-areload="1">Try again</button>') : '<div class="askel"></div><div class="askel"></div><div class="askel"></div>') + '</div>'; return; }
    const sales = all.filter(x => x.t !== "list" && Date.now() - Date.parse(x.at) < 30 * 864e5), nB = sales.filter(x => x.t === "sale").length, nO = sales.length - nB;
    const vol = sales.reduce((a, x) => a + x.price, 0);
    const live = S.listings.filter(l => l.ev === S.ev && vis(l)), floor = live.length ? Math.min.apply(null, live.map(ep)) : 0;
    const kpi = (n, v, sub) => '<div><span>' + n + '</span><b>' + v + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    h += '<div class="card acard" style="grid-column:1/-1">' + (sample ? '<div class="anote small"><span class="tag">Sample</span> Sample activity · real sales show up here as soon as they happen.</div>' : '') +
      '<div class="akpi">' + kpi("Sales · 30d", sales.length, sales.length ? nB + " bought + " + nO + " offer" + (nO === 1 ? "" : "s") : "") + kpi("Volume · 30d", usd(vol)) + kpi("Avg sale", sales.length ? usd(Math.round(vol / sales.length * 100) / 100) : "—") + (k === "*" ? kpi("Last sale", sales.length ? usd(sales[0].price) : "—") : kpi("Floor now", floor ? usd(floor) : "—")) + '</div>' + chart(all);
    const v = all.filter(x => f.at === "all" || x.t === f.at), N = ACT._n || 30;
    if (!v.length) h += emptyH("chart", f.at === "list" ? "No listings yet" : "No sales yet", (k === "*" ? "Nothing on Dentro" : "Nothing for " + esc(e.name)) + (f.at === "all" ? " yet." : " of this kind yet.") + (qw.length ? " Try another search." : ""), f.at !== "all" ? '<button class="btn sec" data-at="all">Show all activity</button>' : '');
    else {
      h += '<div class="atab" role="table" aria-label="Activity"><div class="arow ahd" role="row"><span role="columnheader">Event</span><span role="columnheader">Item</span><span role="columnheader">Price</span><span role="columnheader">From</span><span role="columnheader">To</span><span role="columnheader">Time</span></div>' +
        v.slice(0, N).map(x => {
          const ty = TY[x.t] || TY.sale, open = x.lid && S.listings.some(l => l.id === x.lid && vis(l));
          return '<div class="arow t-' + x.t + (open ? ' aopen' : '') + '" role="row"' + (open ? ' data-alst="' + esc(x.lid) + '" tabindex="0" aria-label="' + esc(ty[0] + ": " + itTitle(x) + ", " + usd(x.price)) + '"' : '') + '>' +
            '<span class="aty" role="cell"><i class="' + ty[1] + '" aria-hidden="true"></i><span>' + ty[0] + '</span></span>' +
            '<span class="ait" role="cell"><span class="aic ' + (x.kind === "qr" ? 'q' : 't') + '" aria-hidden="true"><i class=i-' + (x.kind === "qr" ? 'qr' : 'ticket') + '></i></span><span class="ain"><b>' + esc(itTitle(x)) + (x.sample ? ' <span class="tag">Sample</span>' : '') + '</b><small>' + esc((ev(x.ev) || {}).name || "") + ' · ' + (x.kind === "qr" ? "Side event QR" : "Ticket") + '</small></span></span>' +
            '<span class="apr m" role="cell">' + usd(x.price) + '</span>' +
            '<span class="afr" role="cell">' + who(x.from) + '</span><span class="ato" role="cell">' + who(x.to) + '</span>' +
            '<span class="awho" role="cell"><span class="atyl">' + ty[0] + '</span> · ' + who(x.from) + (x.to ? ' <i class=i-right aria-hidden="true"></i> ' + who(x.to) : '') + '</span>' +
            '<span class="atm small mut" role="cell" title="' + esc(full(x.at)) + '"><time datetime="' + esc(x.at) + '">' + ago2(x.at) + '</time></span></div>';
        }).join("") + '</div>' + (v.length > N ? '<button class="btn sec amore" data-amore="1">Show more · ' + (v.length - N) + ' left</button>' : '');
    }
    L.innerHTML = h + '</div>';
  };

  // ---------- clicks ----------
  document.addEventListener("click", ev2 => {
    const t = ev2.target.closest("[data-fun],[data-fsheet],[data-fs-so],[data-fs-pr],[data-fs-ti],[data-fs-dy],[data-fs-tg],[data-fs-go],[data-fs-clr],[data-at],[data-asc],[data-amore],[data-areload],[data-alst]"); if (!t) return;
    const d = t.dataset, f = F();
    if (ev2.target.closest("a[href]") && d.alst) return; // a name inside an Activity row opens the profile
    if (d.fun) { if (d.fun === "tier") f.tier = "all"; else if (d.fun === "day") f.day = "all"; else if (d.fun === "pr") { f.min = ""; f.max = "any"; } else if (d.fun === "q") { f.q = ""; if ($("mQ")) $("mQ").value = ""; } else f[d.fun] = false; return apply(); }
    if (d.fsheet) return openFilters();
    if (d.fsSo) { f.sort = d.fsSo; $("mSort").value = d.fsSo; return apply(); }
    if (d.fsPr) { if (prKey(f) === d.fsPr) { f.min = ""; f.max = "any"; } else { const p = d.fsPr.split("-"); f.min = p[0] === "0" ? "" : p[0]; f.max = p[1] === "" ? "any" : p[1]; } const a = $("fsMin"), b = $("fsMax"); if (a) a.value = f.min; if (b) b.value = f.max === "any" ? "" : f.max; return apply(); }
    if (d.fsTi) { f.tier = d.fsTi; return apply(); }
    if (d.fsDy) { f.day = d.fsDy; return apply(); }
    if (d.fsTg) { f[d.fsTg] = !f[d.fsTg]; return apply(); }
    if (d.fsClr) { Object.assign(f, { tier: "all", day: "all", min: "", max: "any", trusted: false, saved: false, coll: false }); const a = $("fsMin"), b = $("fsMax"); if (a) a.value = ""; if (b) b.value = ""; return apply(); }
    if (d.fsGo) { closeM(); const g = $("fBar"); if (g && g.getBoundingClientRect().top < 0) g.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
    if (d.at) { f.at = d.at; ACT._n = 30; return apply(); }
    if (d.asc) { f.asc = f.asc === "all" ? "ev" : "all"; ACT._n = 30; return apply(); }
    if (d.amore) { ACT._n = (ACT._n || 30) + 30; return renderMarket(); }
    if (d.areload) { loadAct(true); return renderMarket(); }
    if (d.alst) return openListing(d.alst);
  });
  document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".arow[data-alst]")) { e.preventDefault(); openListing(e.target.dataset.alst); } });
  // new sales show up while the tab is open
  setInterval(() => { if (F().view === "act" && onMarket() && !document.hidden) loadAct(false); }, 30000);
})();
