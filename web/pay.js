/* Sides v12 · "Pay with any token" (CoinGecko × Superteam hackathon, built from 1 Dec 2026).
   - Local-currency prices: sellers price in USD/EUR/AED/GBP; the app shows the live USDC equivalent (CoinGecko simple/price).
   - Checkout: reads the buyer's Solana tokens, values each with CoinGecko (+ on-chain liquidity), says in plain words which
     ones can pay, quotes the swap to USDC (Jupiter) and runs it on Solana MAINNET with the buyer's own wallet.
   - The escrow payment that follows is still on Solana DEVNET (beta), labelled as such.
   All CoinGecko/Jupiter calls go through /api/pay (server-side, cached, key never in the browser).
   Loaded after real.js; demo mode (signed out) is untouched. */
(() => {
"use strict";
const R = window.RealUI; if (!R) return;
const esc = R.esc, call = R.call;
const CUR = { USD: "US dollar", EUR: "Euro", AED: "UAE dirham", GBP: "British pound" };
const SOL = "So11111111111111111111111111111111111111112";
const CG_LINK = "https://www.coingecko.com/?utm_source=sides&utm_medium=referral", GT_LINK = "https://www.geckoterminal.com/?utm_source=sides&utm_medium=referral";
const ATTR = '<div class="cgat">Price data by <a href="' + CG_LINK + '" target="_blank" rel="noopener">CoinGecko</a></div>';
const ATTR2 = '<div class="cgat">Price data by <a href="' + CG_LINK + '" target="_blank" rel="noopener">CoinGecko</a> · On-chain data by <a href="' + GT_LINK + '" target="_blank" rel="noopener">GeckoTerminal</a> · Swap route by Jupiter</div>';
let RATES = null, RATES_AT = 0, RLOAD = null;
const P = window.PayAny = {};

const css = document.createElement("style");
css.textContent = ".cgat{font-size:11px;color:var(--mut);margin-top:6px}.cgat a{color:var(--mut);text-decoration:underline}"
 + ".anyb{margin-top:12px;border:1px solid var(--bd2);border-radius:14px;padding:12px;background:var(--bg2)}.anyb h3{margin:0;font-size:16px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}"
 + ".ntag{display:inline-block;font-size:10px;line-height:1.4;font-weight:800;letter-spacing:.05em;border-radius:6px;padding:1px 6px;vertical-align:middle;text-transform:uppercase}.ntag.real{background:#7f1d1d;color:#fecaca}.ntag.test{background:#fbbf24;color:#1b1b1f}.anyd summary{cursor:pointer;color:var(--mut);font-size:13px;margin-top:10px;min-height:32px}"
 + ".tk{display:flex;gap:10px;align-items:center;padding:10px;border-radius:12px;border:1px solid var(--bd);margin-top:8px;background:var(--bg);width:100%;text-align:left;color:var(--tx);font:inherit;min-height:56px}"
 + "button.tk{cursor:pointer}button.tk:hover{border-color:var(--acc)}.tk.sel{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}.tk.off{opacity:.72}"
 + ".tk .ic{width:32px;height:32px;border-radius:50%;flex:none;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;overflow:hidden}.tk .ic img{width:32px;height:32px}"
 + ".tk .bd{flex:1;min-width:0}.tk .bd b{display:block}.tk .bd .small{display:block;overflow-wrap:anywhere}.tk .vl{text-align:right;font-size:13px;white-space:nowrap}"
 + ".okc{color:var(--ok)}.bad{color:var(--neg)}.wrn{color:var(--warn)}.qbox{margin-top:10px;padding:10px;border-radius:12px;border:1px dashed var(--bd2)}.stp{font-size:12px;font-weight:800;color:var(--mut);letter-spacing:.06em;text-transform:uppercase;margin:14px 0 4px}"
 + ".sub2{font-size:12px;color:var(--mut)}.fiat2{font-size:12px;color:var(--mut);font-weight:500}";
document.head.appendChild(css);

// ---------- rates (CoinGecko via /api/pay) ----------
function loadRates(force) {
  if (!force && RATES && Date.now() - RATES_AT < 60e3) return Promise.resolve(RATES);
  if (RLOAD) return RLOAD;
  RLOAD = call("/api/pay?rates=1", { auth: false }).then(j => { RATES = j.usdc; RATES_AT = Date.now(); return RATES; }).catch(() => RATES).finally(() => { RLOAD = null; });
  return RLOAD;
}
P.rates = () => RATES;
P.toUsdc = (amt, cur) => RATES && RATES[cur.toLowerCase()] ? Math.round(amt / RATES[cur.toLowerCase()] * 100) / 100 : null;
const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: (Math.round(n * 100) % 100) ? 2 : 0, maximumFractionDigits: 2 }).format(n); } catch (_) { return cur + " " + n.toFixed(2); } };
const usdc = n => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USDC";
const toFiat = (usd, cur) => RATES ? usd / RATES.usd * RATES[cur.toLowerCase()] : null; // value_usd -> buyer's currency
const amt = n => n >= 1e12 ? (n / 1e12).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "T" : n >= 1e9 ? (n / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "B" : n >= 1e6 ? (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : n >= 1000 ? Math.round(n).toLocaleString("en-US") : n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : Number(n.toPrecision(3)).toString();
// live USDC price of a fiat listing
function live(l) { if (l && l.cur && l.fiat && RATES) { const u = P.toUsdc(l.fiat, l.cur); if (u) l.price = u; } return l; }
P.live = live;
const priceLabel = l => l.cur ? money(l.fiat, l.cur) : null;

// ---------- market cards + listing sheet ----------
const _card = window.cardHtml;
window.cardHtml = function (l, showEv) {
  if (!S.real || !l || !l.cur) return _card(l, showEv);
  live(l);
  let h = _card(l, showEv);
  return h.replace(/<div class="pr"><div class="price">[^<]*<\/div><div class="small mut">\+ fee<\/div><\/div>/,
    '<div class="pr"><div class="price">' + esc(priceLabel(l)) + '</div><div class="small mut">≈ ' + esc(usdc(l.price)) + ' + fee</div></div>');
};
const _openListing = window.openListing;
window.openListing = function (id) {
  const l = S.listings.find(x => x.id === id);
  if (l) live(l);
  _openListing(id);
  if (!S.real || !l || !l.real) return;
  const b = $("mBody"), pr = b.querySelector(".price");
  if (l.cur && pr) { pr.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; pr.insertAdjacentHTML("afterend", ""); }
  const anchor = b.querySelector('[style*="justify-content:space-between"]');
  if (anchor && l.cur) anchor.insertAdjacentHTML("afterend", ATTR.replace("Price data", "Live USDC rate"));
  if (l.seller !== ME && !l.sold) { const tag = b.querySelector("[data-buy]"); if (tag) tag.insertAdjacentHTML("afterend", '<div class="sub2" style="margin-top:6px;text-align:center">Pay with USDC or any token in your Solana wallet</div>'); }
};

// ---------- sell: currency picker ----------
const _renderSell = window.renderSell;
window.renderSell = function () {
  _renderSell();
  const w = $("sCurWrap");
  if (!S.real || !S.user) { if (w) w.remove(); const lab = $("sPrice") && $("sPrice").previousElementSibling; if (lab && lab.tagName === "LABEL") lab.textContent = "Price (USDC)"; return; }
  const inp = $("sPrice"), lab = inp.previousElementSibling;
  if (!w) {
    if (lab && lab.tagName === "LABEL") { lab.textContent = "Price"; lab.setAttribute("for", "sPrice"); }
    inp.insertAdjacentHTML("beforebegin", '<div id="sCurWrap" style="display:flex;gap:8px"><select id="sCur" aria-label="Currency" style="width:auto;flex:none">' + Object.keys(CUR).map(c => '<option value="' + c + '">' + c + "</option>").join("") + "</select></div>");
    $("sCurWrap").appendChild(inp);
    $("sCurWrap").insertAdjacentHTML("afterend", '<div class="sub2" id="sCurHint" aria-live="polite"></div>');
    const pref = localStorage.getItem("sides_cur") || (/^en-GB/.test(navigator.language) ? "GBP" : /^(ar|en)-AE/.test(navigator.language) ? "AED" : /^(es|fr|de|it|pt|nl)/.test(navigator.language) ? "EUR" : "USD");
    $("sCur").value = CUR[pref] ? pref : "USD";
    $("sCur").addEventListener("change", () => { localStorage.setItem("sides_cur", $("sCur").value); sellCalc(); });
    inp.addEventListener("input", sellCalc);
  }
  loadRates().then(sellCalc); sellCalc();
};
function sellCalc() {
  const c = $("sCur"); if (!c || !S.real) return;
  const cur = c.value, p = +$("sPrice").value || 0, h = $("sCurHint"), u = P.toUsdc(p, cur);
  $("sList").textContent = money(p, cur); $("sFee").textContent = "−" + money(p * FEE_S, cur); $("sNet").textContent = money(p * (1 - FEE_S), cur);
  if (h) h.innerHTML = !RATES ? "Loading the live rate…" : p ? "Buyers pay in USDC: today " + esc(money(p, cur)) + " ≈ <b>" + esc(usdc(u)) + "</b>. It follows the live rate until someone buys. " + ATTR.replace('<div class="cgat">', '<span class="cgat">').replace("</div>", "</span>") : "Set the price in " + CUR[cur].toLowerCase() + "s. Buyers see the live USDC amount. " + ATTR.replace('<div class="cgat">', '<span class="cgat">').replace("</div>", "</span>");
}

// ---------- checkout: pay with any token ----------
const ST = {}; // per checkout: { lid, data, sel, quote, swapped }
const _openBuy = window.openBuy;
window.openBuy = function (id, step) {
  const l = S.listings.find(x => x.id === id);
  if (l) live(l);
  _openBuy(id, step);
  if (!S.real || !l || !l.real || !S.user) return;
  const b = $("mBody");
  if (l.cur) { const row = [...b.querySelectorAll(".row")].find(r => /^Price/.test(r.textContent)); if (row) row.lastElementChild.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; }
  const tot = Math.round((l.price + Math.floor(l.price * FEE_B * 100) / 100) * 100) / 100;
  if (!step) { const c = b.querySelector("[data-rbuy]"); if (c) c.insertAdjacentHTML("beforebegin", '<div class="sub2" style="margin:-4px 0 10px">Next: pay with USDC or swap any token in your Solana wallet.</div>'); if (l.cur) b.insertAdjacentHTML("beforeend", ATTR.replace("Price data", "Live USDC rate")); return; }
  const pb = $("payBox"); if (!pb) return;
  pb.insertAdjacentHTML("beforebegin", '<div class="stp">Step 1 · Get the USDC</div><div class="anyb" id="anyBox"><h3>Pay with any token <span class="ntag real">Real · Solana mainnet</span></h3>'
    + '<div class="sub2" style="margin-top:4px">We look at the tokens in your wallet, value them with CoinGecko and swap one to ' + esc(usdc(tot)) + ' with Jupiter. You approve it in your wallet. Real tokens, small amounts only.</div><div id="anyList" aria-live="polite"><div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading your wallet on Solana…</div></div>' + ATTR2 + "</div>"
    + '<div class="stp">Step 2 · Lock it in the escrow <span class="ntag test">Test · devnet</span></div><div class="sub2">Beta: the escrow runs on the Solana test network, so this step uses free test USDC. Your real USDC from step 1 stays in your wallet.</div>');
  ST.lid = id; ST.tot = tot; ST.cur = l.cur || "USD"; ST.addr = S.user.wallet; ST.ro = false; ST.sel = null; ST.quote = null;
  loadRates().then(() => loadTokens());
};
async function loadTokens() {
  const box = $("anyList"); if (!box) return;
  const addr = ST.addr;
  if (!addr) { box.innerHTML = '<div class="sub2 bad" style="margin-top:8px">Your account has no Solana wallet yet.</div>'; return; }
  try {
    const j = await call("/api/pay?tokens=1&address=" + encodeURIComponent(addr) + "&need=" + ST.tot, { auth: false });
    ST.data = j; drawTokens();
  } catch (e) { if ($("anyList")) $("anyList").innerHTML = '<div class="sub2 bad" style="margin-top:8px">' + esc(e.j && e.j.reason || R.emsg(e)) + '</div><button class="btn sec" style="margin-top:8px" data-anyre="1">Try again</button>'; }
}
const OKS = { usdc: 1, ok: 1 };
function statusTxt(t) {
  if (t.status === "usdc") return '<span class="okc">✓ Ready</span>';
  if (t.status === "ok") return '<span class="okc">✓ Can pay</span>';
  if (t.status === "not_enough") return '<span class="wrn">Not enough</span>';
  if (t.status === "over_beta_limit") return '<span class="wrn">Beta limit</span>';
  return '<span class="bad">Can\'t use</span>';
}
function drawTokens() {
  const box = $("anyList"); if (!box || !ST.data) return;
  const j = ST.data, cur = ST.cur, list = j.tokens || [];
  let h = ST.ro ? '<div class="sub2 wrn" style="margin-top:8px">Preview of ' + esc(short(ST.addr)) + ' · read-only, nothing can be swapped from here. <a href="#" data-anyme="1">Back to my wallet</a></div>' : "";
  if (!list.length) h += '<div class="sub2" style="margin-top:8px">No tokens found in ' + (ST.ro ? "this wallet" : "your wallet") + ' on Solana mainnet. ' + (ST.ro ? "" : "Send a few dollars of any popular token (or USDC) to <span class=\"m\">" + esc(short(ST.addr)) + '</span> to try it, or skip to step 2.') + "</div>";
  const usable = list.filter(t => OKS[t.status]).length;
  if (list.length) h += '<div class="sub2" style="margin-top:8px">' + (usable ? "<b>You can pay with " + list.filter(t => OKS[t.status]).slice(0, 3).map(t => esc(t.symbol || "?")).join(", ") + (usable > 3 ? " and " + (usable - 3) + " more" : "") + ".</b> Tap one." : "None of these can pay this order right now. Here's why:") + "</div>";
  const row = t => {
    const v = t.value_usd !== null && t.value_usd !== undefined && RATES ? money(toFiat(t.value_usd, cur), cur) : "—";
    const can = !ST.ro && (t.status === "ok" || t.status === "usdc"), letter = esc((t.symbol || "?").slice(0, 1).toUpperCase());
    const ic = t.image ? '<img src="' + esc(t.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-l="' + letter + '">' : letter;
    const tag = can ? "button" : "div";
    return "<" + tag + ' class="tk' + (OKS[t.status] ? "" : " off") + (ST.sel === t.mint ? " sel" : "") + '"' + (can ? ' data-anytk="' + esc(t.mint) + '" aria-label="Pay with ' + esc(t.symbol) + '"' : "") + '><span class="ic">' + ic + '</span><span class="bd"><b>' + esc(t.symbol || short(t.mint)) + " " + statusTxt(t) + '</b><span class="small mut">' + esc(t.reason) + '</span></span><span class="vl"><span class="m">' + esc(v) + '</span><br><span class="small mut">' + esc(amt(t.amount)) + "</span></span></" + tag + ">";
  };
  const good = list.filter(t => OKS[t.status] || t.status === "not_enough" || t.status === "over_beta_limit"), rest = list.filter(t => !good.includes(t));
  h += good.map(row).join("") + '<div id="anyQ"></div>';
  if (rest.length) h += '<details class="anyd"' + (good.length ? "" : " open") + "><summary>Can't use " + (rest.length + (j.hidden || 0)) + " other token" + (rest.length + (j.hidden || 0) === 1 ? "" : "s") + " · why</summary>" + rest.slice(0, 15).map(row).join("") + (rest.length > 15 || j.hidden ? '<div class="sub2" style="margin-top:6px">+ ' + (rest.length - Math.min(15, rest.length) + (j.hidden || 0)) + " more without a usable price or market</div>" : "") + "</details>";
  if (!ST.ro && j.sol < 0.004 && list.some(t => t.status === "ok" && t.mint !== SOL)) h += '<div class="sub2 wrn" style="margin-top:8px">You need a little SOL (about 0.005) in this wallet for the network fee of the swap.</div>';
  h += '<div class="sub2" style="margin-top:8px">Rules: a token can pay if CoinGecko prices it, it has at least $' + Math.round(j.rules.minLiquidityUsd / 1000) + 'k of liquidity and some trading today, the payment is under 2% of its main pool, and 1% margin for price moves. <a href="#" data-anyro="1">Preview another wallet</a></div>';
  box.innerHTML = h;
  if (ST.sel && ST.quote) drawQuote();
}
async function pick(mint) {
  ST.sel = mint; ST.quote = null; drawTokens();
  const q = $("anyQ"); if (!q) return;
  q.innerHTML = '<div class="qbox sub2"><i class="i-spin"></i> Getting the best swap price (Jupiter) and checking it against CoinGecko…</div>';
  q.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  try {
    const t = (ST.data.tokens || []).find(x => x.mint === mint);
    if (t && t.status === "usdc") { q.innerHTML = '<div class="qbox"><b class="okc">✓ You already have ' + esc(usdc(t.amount)) + ".</b><div class=\"sub2\">No swap needed. Continue with step 2.</div></div>"; return; }
    const j = await call("/api/pay?quote=1&mint=" + encodeURIComponent(mint) + "&usdc=" + ST.tot, { auth: false });
    ST.quote = j.quote; drawQuote();
  } catch (e) { if ($("anyQ")) $("anyQ").innerHTML = '<div class="qbox sub2 bad">' + esc(e.j && e.j.reason || R.emsg(e)) + "</div>"; }
}
function drawQuote() {
  const q = $("anyQ"), x = ST.quote; if (!q || !x) return;
  const cur = ST.cur;
  let h = '<div class="qbox"><div class="row"><span>You swap about</span><span class="m">' + esc(amt(x.in_amount) + " " + x.symbol) + '</span></div><div class="row"><span>You get</span><span class="m">' + esc(usdc(x.usdc_out)) + '</span></div>'
    + '<div class="row"><span>Worth (CoinGecko)</span><span class="m">' + esc(RATES ? money(toFiat(x.cost_usd, cur), cur) : "$" + x.cost_usd.toFixed(2)) + '</span></div><div class="row"><span>Price impact</span><span class="m">' + (x.price_impact * 100).toFixed(2) + '%</span></div>'
    + '<div class="sub2">At most ' + esc(amt(x.in_max) + " " + x.symbol) + " if the price moves (1% margin). Route: " + esc((x.route || []).join(" → ") || "Jupiter") + ". Plus a tiny Solana network fee in SOL.</div>";
  if (!x.ok) h += '<div class="sub2 bad" style="margin-top:6px">' + esc(x.reason) + "</div>";
  else h += '<button class="btn" style="width:100%;margin-top:10px" data-anyswap="' + esc(x.mint) + '">Swap to USDC · real money</button><div class="sub2" style="margin-top:6px">Happens on Solana mainnet from your own wallet. Sides never holds your tokens.</div>';
  q.innerHTML = h + "</div>";
  const bt = q.querySelector("[data-anyswap]"); if (bt) bt.scrollIntoView({ block: "nearest" });
}
// broken token logos -> first letter (no inline handlers: the CSP forbids them)
document.addEventListener("error", e => { const im = e.target; if (im && im.tagName === "IMG" && im.dataset && im.dataset.l !== undefined && im.parentNode) im.parentNode.textContent = im.dataset.l; }, true);
function qstat(t, cls) { const q = $("anyQ"); if (q) q.innerHTML = '<div class="qbox sub2' + (cls ? " " + cls : "") + '">' + t + "</div>"; }
let SWBUSY = false;
async function swap(mint) {
  if (SWBUSY) return; SWBUSY = true;
  try {
    qstat('<i class="i-spin"></i> Preparing the swap and testing it on Solana (simulation)…');
    const b = await call("/api/pay", { method: "POST", body: { action: "build", mint, usdc: ST.tot, listing_id: ST.lid }, auth: "need" });
    if (!b.simulation.ok) { qstat("Not sent: " + esc(b.simulation.error || "the swap would fail") + ' <br><button class="btn sec" style="margin-top:8px" data-anytk="' + esc(mint) + '">Try again</button>', "bad"); return; }
    qstat('<i class="i-spin"></i> Approve the swap in your wallet (' + esc(amt(b.quote.in_amount) + " " + b.quote.symbol) + " → " + esc(usdc(b.quote.usdc_out)) + ")…");
    const Pv = await loadPrivy(); if (!Pv.signTx) throw new Error("wallet_not_connected");
    const signed = await Pv.signTx(b.tx, b.sign_with, "solana:mainnet");
    qstat('<i class="i-spin"></i> Sending to Solana…');
    const s = await call("/api/pay", { method: "POST", body: { action: "send", tx: signed, ticket: b.ticket }, auth: "need" });
    for (let i = 0; i < 30; i++) {
      qstat('<i class="i-spin"></i> Waiting for Solana to confirm… <a href="' + esc(s.explorer) + '" target="_blank" rel="noopener">View</a>');
      await new Promise(r => setTimeout(r, 2000));
      const st = await call("/api/pay?swap=" + encodeURIComponent(s.sig), { auth: "need" }).catch(() => null);
      if (st && st.state === "confirmed") { ST.swapped = st; qstat('<b class="okc">✓ Swapped.</b> ' + (st.usdc_received !== null ? "+" + esc(usdc(st.usdc_received)) + " (real) in your wallet. " : "") + '<a href="' + esc(st.explorer) + '" target="_blank" rel="noopener">See it on Solscan</a><div class="sub2" style="margin-top:4px">Now step 2: lock the payment in the escrow.</div>'); return; }
      if (st && st.state === "failed") { qstat('The swap failed on Solana; your tokens didn\'t move (only the network fee). <a href="' + esc(s.explorer) + '" target="_blank" rel="noopener">Details</a>', "bad"); return; }
    }
    qstat('Still confirming. Check it on <a href="' + esc(s.explorer) + '" target="_blank" rel="noopener">Solscan</a>.', "wrn");
  } catch (e) { qstat(esc(e.j && e.j.reason || R.emsg(e)) + ' <button class="btn sec" style="margin-top:8px" data-anytk="' + esc(mint) + '">Try again</button>', "bad"); }
  finally { SWBUSY = false; }
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-anytk],[data-anyswap],[data-anyre],[data-anyro],[data-anyme]"); if (!t) return;
  e.preventDefault(); e.stopPropagation(); const d = t.dataset;
  if (d.anytk) return pick(d.anytk);
  if (d.anyswap) return swap(d.anyswap);
  if (d.anyre) { $("anyList").innerHTML = '<div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading your wallet…</div>'; return loadTokens(); }
  if (d.anyme) { ST.ro = false; ST.addr = S.user.wallet; ST.sel = null; return loadTokens(); }
  if (d.anyro) { const a = (prompt("Paste any Solana wallet address to preview what it could pay with (read-only):") || "").trim(); if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) { if (a) toast("That isn't a Solana address"); return; } ST.ro = true; ST.addr = a; ST.sel = null; $("anyList").innerHTML = '<div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading that wallet…</div>'; return loadTokens(); }
}, true);

// ---------- orders: show the local price ----------
const _renderMarket = window.renderMarket;
window.renderMarket = function () { if (S.real && !RATES) loadRates().then(() => { if ((location.hash || "#market").startsWith("#market")) _renderMarketWrap(); }); _renderMarketWrap(); };
function _renderMarketWrap() { _renderMarket(); if (S.real && S.listings.some(l => l.cur) && $("listings") && !$("listings").querySelector(".cgat")) $("listings").insertAdjacentHTML("beforeend", '<div style="grid-column:1/-1">' + ATTR.replace("Price data", "Local-currency prices converted with live rates · Price data") + "</div>"); }
loadRates();
setInterval(() => { if (S.real && document.visibilityState === "visible") loadRates(); }, 60e3);
})();
