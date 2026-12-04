/* Dentro v12 · "Pay with any token" (CoinGecko × Superteam hackathon, built from 1 Dec 2026).
   - Local-currency prices: sellers price in USD/EUR/AED/GBP; the app shows the live USDC equivalent (CoinGecko simple/price).
   - Checkout: reads the buyer's Solana tokens, values each with CoinGecko (+ on-chain liquidity), says in plain words which
     ones can pay, quotes the swap to USDC (Jupiter) and runs it on Solana MAINNET with the buyer's own wallet.
   - The escrow payment that follows is still on Solana DEVNET (beta), labelled as such.
   All CoinGecko/Jupiter calls go through /api/pay (server-side, cached, key never in the browser).
   Loaded after real.js; demo mode only reuses the local-currency price picker (no wallet, no swap). */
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
// ---------- v13 · Test mode / Real mode switch ----------
// Test mode (default): everything on Solana devnet; "Pay with any token" only reads the wallet and quotes (read-only).
// Real mode (beta): the step-1 swap to USDC is real (Solana mainnet, buyer's own wallet, max $50). The escrow stays on devnet.
// The choice lives in localStorage; the server also refuses to build/send a swap unless the client says mode:"real".
const MKEY = "sides_paymode", MOK = "sides_paymode_ok";
let SWAP_ON = true, SWAP_MAX = 50; // from /api/pay?rates (server flag SIDES_MAINNET_SWAP)
// 3-dic: the main app (mainnet) has no Test/Real switch: it is always real money; the switch only lives in the test app.
const mode = () => { if (NET.main) return "real"; try { return localStorage.getItem(MKEY) === "real" ? "real" : "test"; } catch (_) { return "test"; } };
P.mode = mode;
const TXT = {
  barTest: "Test mode · Solana devnet · no real money",
  barReal: "REAL MODE · swaps use real money (Solana mainnet, max $50) · escrow still on devnet",
  footTest: "Dentro beta · Test mode · demo mode uses sample data · real accounts run on Solana devnet (test network, no real money) · not affiliated with Luma or any event",
  footReal: "Dentro beta · Real mode: swaps to USDC are real money (Solana mainnet, your own wallet, max $50 each). Escrow payments still use free test USDC on Solana devnet until the escrow is audited · not affiliated with Luma or any event",
  barMain: "Beta · real money · USDC on Solana", barSoon: "Beta · payments coming soon",
  footMain: "Dentro beta · payments in real USDC on Solana · not affiliated with Luma or any event",
  noteReal: "<b>Real mode (beta).</b> Only the token swap in step 1 is real money (Solana mainnet, max $50). The escrow payment uses free test USDC on Solana devnet."
};
css.textContent += ".mchip{background:none;border:0;padding:0 2px;min-height:44px;min-width:44px;display:inline-flex;align-items:center;cursor:pointer;margin-left:auto;margin-right:6px}"
 + ".mchip span{font-size:11px;font-weight:800;letter-spacing:.06em;border-radius:999px;padding:4px 9px;text-transform:uppercase;white-space:nowrap}"
 + ".mchip.test span{background:#3b2f0b;color:#fde68a;border:1px solid #6d5a1f}.mchip.real span{background:#b91c1c;color:#fff;border:1px solid #fca5a5;box-shadow:0 0 0 2px rgba(185,28,28,.35)}"
 + "#betaBar.realbar{background:#7f1d1d;color:#fee2e2;border-bottom-color:#b91c1c;font-weight:600}.betab.realn{border-color:#b91c1c;background:rgba(185,28,28,.12);color:#fecaca}"
 + ".mopt{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;padding:12px;border-radius:14px;border:1px solid var(--bd2);background:var(--bg2);color:var(--tx);font:inherit;margin-top:10px;cursor:pointer;min-height:56px}"
 + ".mopt.on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}.mopt b{display:block;margin-bottom:2px}.mopt .ntag{margin-left:6px}.mlist{margin:10px 0 0;padding-left:18px;font-size:14px;line-height:1.45}.mlist li{margin-bottom:6px}"
 + ".mchk{display:flex;gap:10px;align-items:center;margin-top:12px;font-size:14px;min-height:44px}.mchk input{width:22px;height:22px;flex:none;min-height:0}";
function applyMode() {
  if (NET.main) { // main app: no mode chip, no Test texts
    const c0 = $("modeChip"); if (c0) c0.remove();
    const b0 = $("betaBar"); if (b0 && S.real && S.user && !S.user.blocked) b0.textContent = NET.escrow ? TXT.barMain : TXT.barSoon;
    const f0 = $("foot"); if (f0) f0.textContent = TXT.footMain;
    document.documentElement.dataset.paymode = "real"; return;
  }
  const real = mode() === "real", nav = document.querySelector("nav.top .nav"), ab = $("acctBtn");
  let c = $("modeChip");
  if (!c && nav && ab) { c = document.createElement("button"); c.id = "modeChip"; c.type = "button"; c.dataset.pmode = "1"; nav.insertBefore(c, ab); }
  if (c) { c.className = "mchip " + (real ? "real" : "test"); c.innerHTML = "<span>" + (real ? "Real" : "Test") + "</span>";
    c.setAttribute("aria-label", real ? "Real mode is on: swaps use real money. Change mode" : "Test mode: no real money. Change mode"); c.title = real ? "Real mode (beta) · tap to change" : "Test mode · tap to change"; }
  const b = $("betaBar");
  if (b && S.real && S.user && !S.user.blocked) { b.textContent = real ? TXT.barReal : TXT.barTest; b.classList.toggle("realbar", real); }
  const ft = $("foot"); if (ft) ft.textContent = real ? TXT.footReal : TXT.footTest;
  fixNotes();
  document.documentElement.dataset.paymode = mode();
}
P.applyMode = applyMode;
function fixNotes() {
  if (NET.main || mode() !== "real") return;
  document.querySelectorAll("#mBody .betab:not(.realn)").forEach(n => { n.classList.add("realn"); n.innerHTML = '<i class=i-info></i><span>' + TXT.noteReal + "</span>"; });
}
function setMode(m, from) {
  try { localStorage.setItem(MKEY, m); if (m === "real") localStorage.setItem(MOK, "1"); } catch (_) {}
  applyMode();
  toast(m === "real" ? "Real mode on · swaps use real money (max $" + SWAP_MAX + ")" : "Test mode · no real money");
  if (from && from.startsWith("buy:") && S.listings.some(l => l.id === from.slice(4))) return window.openBuy(from.slice(4), 1);
  if (from === "acct") return window.openAccount();
  closeM();
}
function modeSheet(from, confirmStep) {
  const real = mode() === "real", fromA = esc(from || "");
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button>';
  if (confirmStep) {
    h += '<h2 style="margin-top:0">Turn on Real mode?</h2><div class="small mut">Beta · please read this once.</div><ul class="mlist">'
      + "<li><b>Real money.</b> In step 1 of checkout, a real token from your wallet is swapped to real USDC on Solana mainnet. Swaps can't be undone.</li>"
      + "<li><b>Small amounts only.</b> Up to $" + SWAP_MAX + " per swap during the beta, plus a tiny Solana network fee in SOL.</li>"
      + "<li><b>The escrow is still on the test network.</b> Until the Dentro escrow is audited, the order itself is paid with free test USDC on Solana devnet. The real USDC from the swap stays in your wallet.</li>"
      + "<li><b>Your wallet, your approval.</b> Dentro never holds your tokens. You approve every swap in your wallet.</li></ul>"
      + '<label class="mchk"><input type="checkbox" id="mAgree"> I understand this uses real money</label>'
      + '<button class="btn bad" style="width:100%;margin-top:8px" id="mRealGo" data-pmodeset="real" data-from="' + fromA + '" disabled>Turn on Real mode</button>'
      + '<button class="btn sec" style="width:100%;margin-top:8px" data-pmodeset="test" data-from="' + fromA + '">Stay in Test mode</button>';
    return showM(h);
  }
  h += '<h2 style="margin-top:0">Payment mode</h2><div class="small mut">You can change it any time. It is saved on this device.</div>'
    + '<button class="mopt' + (real ? "" : " on") + '" data-pmodeset="test" data-from="' + fromA + '" aria-pressed="' + !real + '"><span><b>Test mode <span class="ntag test">Default</span></b><span class="small mut">Everything runs on Solana devnet with free test USDC. No real money. "Pay with any token" shows your tokens and the swap quote, read-only.</span></span></button>'
    + '<button class="mopt' + (real ? " on" : "") + '" data-pmodeset="real" data-from="' + fromA + '" aria-pressed="' + real + '"><span><b>Real mode <span class="ntag real">Beta · real money</span></b><span class="small mut">"Pay with any token" swaps a real token to real USDC on Solana mainnet, from your own wallet, up to $' + SWAP_MAX + '. The escrow still runs on Solana devnet with test USDC until it is audited.</span></span></button>'
    + (SWAP_ON ? "" : '<div class="sub2 wrn" style="margin-top:10px">Real-money swaps are switched off on the server right now. You can still turn Real mode on, but swaps will be refused.</div>');
  showM(h);
}
P.modeSheet = modeSheet;
document.addEventListener("change", e => { if (e.target && e.target.id === "mAgree" && $("mRealGo")) $("mRealGo").disabled = !e.target.checked; });
document.addEventListener("click", e => {
  const t = e.target.closest("[data-pmode],[data-pmodeset]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.pmode) return modeSheet(t.dataset.pmode === "1" ? "" : t.dataset.pmode);
  const m = t.dataset.pmodeset, from = t.dataset.from || "";
  if (m === "real") {
    if (t.id === "mRealGo") { if (!$("mAgree") || !$("mAgree").checked) return; return setMode("real", from); }
    let seen = null; try { seen = localStorage.getItem(MOK); } catch (_) {}
    if (!seen) return modeSheet(from, true);
    if (mode() === "real" && !from) return closeM();
    return setMode("real", from);
  }
  if (mode() === "test" && !t.closest(".mlist") && !from) return closeM();
  setMode("test", from);
}, true);
// account sheet: show and change the mode
const _openAccount = window.openAccount;
window.openAccount = function () {
  _openAccount();
  const b = $("mBody"); if (!b || !S.user) return;
  const real = mode() === "real";
  if (NET.main) { if (S.user.real && S.user.wallet) walletView(); return; } // no Test/Real switch in the main app
  const row = '<div class="row" id="acctMode" style="margin-top:10px;align-items:center"><span>Payment mode</span><span><span class="ntag ' + (real ? "real" : "test") + '">' + (real ? "Real · beta" : "Test") + '</span> <button class="btn sec" style="min-height:44px;padding:0 14px;margin-left:6px" data-pmode="acct">Change</button></span></div>';
  const h2 = b.querySelector("h2"); const anchor = $("realAcct") || h2;
  if (anchor) anchor.insertAdjacentHTML("afterend", row);
  fixNotes();
  if (S.user.real && S.user.wallet) walletView();
};
// ---------- wallet view (#4): what's in your Solana wallet, valued with CoinGecko, and what can pay ----------
const WCUR_K = "sides_wcur";
function wcur() { let c = null; try { c = localStorage.getItem(WCUR_K); } catch (_) {} return CUR[c] ? c : "USD"; }
async function walletView() {
  const b = $("mBody"); if (!b || $("wView")) return;
  const anchor = $("acctMode") || b.querySelector("h2"); if (!anchor) return;
  anchor.insertAdjacentHTML("afterend", '<div class="anyb" id="wView" aria-live="polite"><h3>Your tokens</h3><div class="sub2" style="margin-top:4px"><i class="i-spin"></i> Reading your wallet…</div></div>');
  const addr = S.user.wallet;
  try {
    const [j] = await Promise.all([call("/api/pay?tokens=1&address=" + encodeURIComponent(addr) + "&need=1", { auth: false }), loadRates()]);
    if (!$("wView") || S.user.wallet !== addr) return;
    WV = j; drawWallet();
  } catch (e) { const w = $("wView"); if (w) w.innerHTML = '<h3>Your tokens</h3><div class="sub2 bad" style="margin-top:6px">Couldn&#39;t read your wallet right now. ' + esc(e.j && e.j.reason || R.emsg(e)) + '</div><button class="btn sec" style="margin-top:8px" data-wre="1">Try again</button>'; }
}
let WV = null;
function drawWallet() {
  const w = $("wView"); if (!w || !WV) return;
  const cur = wcur(), list = (WV.tokens || []).filter(t => t.amount > 0);
  const val = t => t.value_usd !== null && t.value_usd !== undefined && RATES ? toFiat(t.value_usd, cur) : null;
  const total = list.reduce((a, t) => a + (val(t) || 0), 0), priced = list.filter(t => val(t) !== null);
  const pay = list.filter(t => t.status === "ok" || t.status === "usdc");
  let h = '<h3>Your tokens</h3>';
  h += '<div class="price" style="margin-top:6px">' + esc(RATES ? money(total, cur) : "—") + '</div><div class="sub2">' + (list.length ? "Total value of " + priced.length + " of " + list.length + " token" + (list.length === 1 ? "" : "s") + ", priced by CoinGecko." : "No tokens on Solana mainnet yet.") + "</div>";
  h += '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap" role="group" aria-label="Currency">' + Object.keys(CUR).map(c => '<button class="btn sec" style="min-height:36px;padding:0 12px;' + (c === cur ? "border-color:var(--acc)" : "") + '" data-wcur="' + c + '" aria-pressed="' + (c === cur) + '">' + c + "</button>").join("") + "</div>";
  if (list.length) h += '<div class="sub2" style="margin-top:8px">' + (pay.length ? "<b>You can pay with " + pay.slice(0, 3).map(t => esc(t.symbol || "?")).join(", ") + (pay.length > 3 ? " and " + (pay.length - 3) + " more" : "") + ".</b> At checkout Dentro swaps it to USDC for you." : "None of these can pay right now (no price, too little liquidity or too small). USDC, SOL and other popular tokens work.") + "</div>";
  const row = t => { const v = val(t), letter = esc((t.symbol || "?").slice(0, 1).toUpperCase()); const ic = t.image ? '<img src="' + esc(t.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-l="' + letter + '">' : letter;
    const ok = t.status === "ok" || t.status === "usdc";
    return '<div class="tk' + (ok ? "" : " off") + '"><span class="ic">' + ic + '</span><span class="bd"><b>' + esc(t.symbol || short(t.mint)) + " " + (ok ? '<span class="okc">✓ Can pay</span>' : '<span class="sub2">Can&#39;t pay</span>') + '</b><span class="small mut">' + esc(t.name || "") + '</span></span><span class="vl"><span class="m">' + esc(v === null ? "No price" : money(v, cur)) + '</span><br><span class="small mut">' + esc(amt(t.amount)) + "</span></span></div>"; };
  const sorted = list.slice().sort((a, b) => (val(b) || -1) - (val(a) || -1));
  h += sorted.slice(0, 8).map(row).join("");
  if (sorted.length > 8 || WV.hidden) h += '<div class="sub2" style="margin-top:6px">+ ' + (Math.max(0, sorted.length - 8) + (WV.hidden || 0)) + " more without a usable price</div>";
  h += '<div class="sub2" style="margin-top:8px">Read-only: Dentro never moves these tokens unless you approve a payment.</div>' + ATTR2.replace(" · Swap route by Jupiter", "");
  w.innerHTML = h;
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-wcur],[data-wre]"); if (!t) return;
  e.preventDefault();
  if (t.dataset.wre) { const w = $("wView"); if (w) w.remove(); return walletView(); }
  try { localStorage.setItem(WCUR_K, t.dataset.wcur); } catch (_) {}
  drawWallet();
});
const _renderTop2 = window.renderTop;
window.renderTop = function () { _renderTop2(); applyMode(); };
if (R.enter) { const _enter = R.enter; R.enter = function () { const x = _enter.apply(this, arguments); applyMode(); return x; }; }
if (R.leave) { const _leave = R.leave; R.leave = function () { const x = _leave.apply(this, arguments); applyMode(); return x; }; }

// ---------- rates (CoinGecko via /api/pay) ----------
function loadRates(force) {
  if (!force && RATES && Date.now() - RATES_AT < 60e3) return Promise.resolve(RATES);
  if (RLOAD) return RLOAD;
  RLOAD = call("/api/pay?rates=1", { auth: false }).then(j => { RATES = j.usdc; RATES_AT = Date.now(); if (typeof j.mainnet_swap === "boolean") SWAP_ON = j.mainnet_swap; if (j.max_swap_usd > 0) SWAP_MAX = j.max_swap_usd; return RATES; }).catch(() => RATES).finally(() => { RLOAD = null; });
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
  if (!l || !l.cur) return _card(l, showEv);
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
  if (!S.real && l && l.cur) { const p0 = $("mBody").querySelector(".price"); if (p0) p0.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; return; }
  if (!S.real || !l || !l.real) return;
  const b = $("mBody"), pr = b.querySelector(".price");
  if (l.cur && pr) { pr.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; pr.insertAdjacentHTML("afterend", ""); }
  const anchor = b.querySelector('[style*="justify-content:space-between"]');
  if (anchor && l.cur) anchor.insertAdjacentHTML("afterend", ATTR.replace("Price data", "Live USDC rate"));
  fixNotes();
  if (l.seller !== ME && !l.sold) { const tag = b.querySelector("[data-buy]"); if (tag) tag.insertAdjacentHTML("afterend", '<div class="sub2" style="margin-top:6px;text-align:center">Pay with USDC or any token in your Solana wallet</div>'); }
};

// ---------- sell: currency picker ----------
const _renderSell = window.renderSell;
window.renderSell = function () {
  _renderSell();
  const w = $("sCurWrap");
  if (S.real && !S.user) { if (w) w.remove(); const lab = $("sPrice") && $("sPrice").previousElementSibling; if (lab && lab.tagName === "LABEL") lab.textContent = "Price (USDC)"; return; }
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
  const c = $("sCur"); if (!c) return;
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
  if (!S.real && l && l.cur) { const r0 = [...$("mBody").querySelectorAll(".row")].find(r => /^Price/.test(r.textContent)); if (r0) r0.lastElementChild.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; return; }
  if (!S.real || !l || !l.real || !S.user) return;
  if (!NET.escrow) return; // main app before its escrow exists: "Coming soon", no checkout at all
  const b = $("mBody");
  if (l.cur) { const row = [...b.querySelectorAll(".row")].find(r => /^Price/.test(r.textContent)); if (row) row.lastElementChild.innerHTML = esc(priceLabel(l)) + ' <span class="fiat2">≈ ' + esc(usdc(l.price)) + "</span>"; }
  const tot = buyCost(l.price).tot; // price + Dentro fee + network charge (same total as the escrow payment)
  if (!step) { const c = b.querySelector("[data-rbuy]"); if (c) c.insertAdjacentHTML("beforebegin", '<div class="sub2" style="margin:-4px 0 10px">Next: pay with USDC or swap any token in your Solana wallet.</div>'); if (l.cur) b.insertAdjacentHTML("beforeend", ATTR.replace("Price data", "Live USDC rate")); return; }
  const pb = $("payBox"); if (!pb) return;
  const REAL = mode() === "real";
  // #36 · one payment screen, not two technical steps: no "swap", "Jupiter", "mainnet" or "devnet" in the visible
  // copy — those words only live in the "Details" link (data-anydet) and in the mode sheet explaining Real/Test mode.
  pb.insertAdjacentHTML("beforebegin", '<div class="anyb" id="anyBox" data-mode="' + (REAL ? "real" : "test") + '"><h3>Pay with any token in your wallet</h3>'
    + (REAL ? '<div class="sub2" style="margin-top:4px">We look at what you\'re holding and get it ready to pay ' + esc(usdc(tot)) + '. You approve it once. Up to $' + SWAP_MAX + ' at a time while this is in beta. ' + (NET.main ? "" : '<a href="#" data-pmode="buy:' + esc(id) + '">Change mode</a> · ') + '<a href="#" data-anydet="1">Details</a></div>'
      : '<div class="sub2" style="margin-top:4px">We read your wallet and show what each token is worth. Nothing moves in Test mode — it\'s a preview. <a href="#" data-anydet="1">Details</a></div><button class="btn sec" style="width:100%;margin-top:8px" data-pmodeset="real" data-from="buy:' + esc(id) + '" id="anyToReal">Switch to Real mode to pay with any token</button>')
    + '<div id="anyList" aria-live="polite"><div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading your wallet…</div></div>'
    + '<div id="anyDet" hidden class="sub2" style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--bd2)">Under the hood: we value your tokens with CoinGecko, quote a swap to USDC with Jupiter on Solana mainnet from your own wallet, and you approve it once. ' + (NET.main ? "Then the ticket is paid with that USDC into the Dentro escrow on Solana." : "The ticket itself is still paid and held in the Dentro escrow on the Solana test network (devnet, free test USDC) while that part is being audited — the real USDC from the swap stays in your wallet.") + '</div>'
    + ATTR2 + "</div>"
    + '<div class="sub2" style="margin-top:10px">Then finish the payment below.</div>');
  fixNotes();
  ST.real = REAL; ST.lid = id; ST.tot = tot; ST.cur = l.cur || "USD"; ST.addr = S.user.wallet; ST.ro = false; ST.sel = null; ST.quote = null;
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
  if (list.length) h += '<div class="sub2" style="margin-top:8px">' + (usable ? "<b>You can pay with " + list.filter(t => OKS[t.status]).slice(0, 3).map(t => esc(t.symbol || "?")).join(", ") + (usable > 3 ? " and " + (usable - 3) + " more" : "") + ".</b> " + (ST.real ? "Tap one." : "Tap one to see the quote.") : "None of these can pay this order right now. Here's why:") + "</div>";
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
  else if (!ST.real || mode() !== "real") h += '<button class="btn sec" style="width:100%;margin-top:10px" data-pmodeset="real" data-from="buy:' + esc(ST.lid) + '">Switch to Real mode to pay with any token</button><div class="sub2" style="margin-top:6px">Test mode: this quote is read-only. Nothing leaves your wallet.</div>';
  else if (!SWAP_ON) h += '<div class="sub2 wrn" style="margin-top:8px">Real-money swaps are switched off right now. ' + (NET.main ? "You can still pay with USDC." : "You can still pay the escrow in step 2 with test USDC.") + '</div>';
  else h += '<button class="btn bad" style="width:100%;margin-top:10px" data-anyswap="' + esc(x.mint) + '">Swap to USDC · real money</button><div class="sub2" style="margin-top:6px">Real mode: happens on Solana mainnet from your own wallet (max $' + SWAP_MAX + '). Dentro never holds your tokens.</div>';
  q.innerHTML = h + "</div>";
  const bt = q.querySelector("[data-anyswap]"); if (bt) bt.scrollIntoView({ block: "nearest" });
}
// broken token logos -> first letter (no inline handlers: the CSP forbids them)
document.addEventListener("error", e => { const im = e.target; if (im && im.tagName === "IMG" && im.dataset && im.dataset.l !== undefined && im.parentNode) im.parentNode.textContent = im.dataset.l; }, true);
function qstat(t, cls) { const q = $("anyQ"); if (q) q.innerHTML = '<div class="qbox sub2' + (cls ? " " + cls : "") + '">' + t + "</div>"; }
let SWBUSY = false;
async function swap(mint) {
  if (mode() !== "real" || !ST.real) { modeSheet("buy:" + ST.lid); return; } // Test mode never builds a real swap
  if (SWBUSY) return; SWBUSY = true;
  try {
    qstat('<i class="i-spin"></i> Preparing the swap and testing it on Solana (simulation)…');
    const b = await call("/api/pay", { method: "POST", body: { action: "build", mode: "real", mint, usdc: ST.tot, listing_id: ST.lid }, auth: "need" });
    if (!b.simulation.ok) { qstat("Not sent: " + esc(b.simulation.error || "the swap would fail") + ' <br><button class="btn sec" style="margin-top:8px" data-anytk="' + esc(mint) + '">Try again</button>', "bad"); return; }
    qstat('<i class="i-spin"></i> Approve the swap in your wallet (' + esc(amt(b.quote.in_amount) + " " + b.quote.symbol) + " → " + esc(usdc(b.quote.usdc_out)) + ")…");
    const Pv = await loadPrivy(); if (!Pv.signTx) throw new Error("wallet_not_connected");
    const signed = await Pv.signTx(b.tx, b.sign_with, "solana:mainnet");
    qstat('<i class="i-spin"></i> Sending to Solana…');
    const s = await call("/api/pay", { method: "POST", body: { action: "send", mode: "real", tx: signed, ticket: b.ticket }, auth: "need" });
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
  const t = e.target.closest("[data-anytk],[data-anyswap],[data-anyre],[data-anyro],[data-anyme],[data-anypaste],[data-anygo]"); if (!t) return;
  e.preventDefault(); e.stopPropagation(); const d = t.dataset;
  if (d.anytk) return pick(d.anytk);
  if (d.anyswap) return swap(d.anyswap);
  if (d.anyre) { $("anyList").innerHTML = '<div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading your wallet…</div>'; return loadTokens(); }
  if (d.anyme) { ST.ro = false; ST.addr = S.user.wallet; ST.sel = null; return loadTokens(); }
  if (d.anyro) { // inline form instead of window.prompt (#5 item 9)
    if ($("anyRoBox")) return $("anyRoIn").focus();
    $("anyList").insertAdjacentHTML("afterbegin", '<div id="anyRoBox" style="margin:8px 0 12px"><label for="anyRoIn" class="sub2">Preview any Solana wallet (read-only, nothing is signed)</label>' +
      '<input id="anyRoIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Solana wallet address" aria-describedby="anyRoErr" style="width:100%;font-size:16px;margin:6px 0">' +
      '<div id="anyRoErr" class="sub2" role="alert" style="color:#f87171;min-height:1em"></div>' +
      '<div style="display:flex;gap:8px"><button class="btn sec" data-anypaste="1" style="flex:1">Paste</button><button class="btn" data-anygo="1" style="flex:1">Preview</button></div></div>');
    const i = $("anyRoIn"); i.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); roGo(); } }); i.addEventListener("input", () => { $("anyRoErr").textContent = ""; }); i.focus(); return;
  }
  if (d.anypaste) { if (!navigator.clipboard || !navigator.clipboard.readText) { $("anyRoErr").textContent = "Long-press the box and choose Paste"; return $("anyRoIn").focus(); }
    navigator.clipboard.readText().then(t => { $("anyRoIn").value = (t || "").trim(); roGo(); }, () => { $("anyRoErr").textContent = "Long-press the box and choose Paste"; $("anyRoIn").focus(); }); return; }
  if (d.anygo) return roGo();
}, true);

function roGo() { const a = ($("anyRoIn").value || "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) { $("anyRoErr").textContent = a ? "That isn't a Solana address (32–44 letters and numbers)" : "Paste a wallet address first"; return; }
  ST.ro = true; ST.addr = a; ST.sel = null; $("anyList").innerHTML = '<div class="sub2" style="margin-top:8px"><i class="i-spin"></i> Reading that wallet…</div>'; return loadTokens(); }

// ---------- orders: show the local price ----------
const _renderMarket = window.renderMarket;
window.renderMarket = function () { if (!RATES && S.listings.some(l => l.cur)) loadRates().then(() => { if ((location.hash || "#market").startsWith("#market")) _renderMarketWrap(); }); _renderMarketWrap(); };
function _renderMarketWrap() { _renderMarket(); if (S.listings.some(l => l.cur) && $("listings") && !$("listings").querySelector(".cgat")) $("listings").insertAdjacentHTML("beforeend", '<div style="grid-column:1/-1">' + ATTR.replace("Price data", "Local-currency prices converted with live rates · Price data") + "</div>"); }
loadRates();
applyMode();
setInterval(() => { if (S.real && document.visibilityState === "visible") loadRates(); }, 60e3);
})();
