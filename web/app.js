const FEE_B=0.025, FEE_S=0.025;
// 3-dic · network of THIS deployment, from /api/config (window.SIDES_NET). Two separate apps, no switch: the test app
// (sides-preview, devnet, test USDC) and the main app (mainnet, real USDC). Missing config = test app behaviour.
const NET=(()=>{const n=window.SIDES_NET||{},main=n.network==="mainnet";return Object.freeze({main,netFee:Math.max(0,+(n.network_fee==null?0.05:n.network_fee)||0),test:!main,escrow:main?!!n.escrow:n.escrow!==false,faucet:!main&&n.faucet!==false,
 chain:main?"solana:mainnet":"solana:devnet",q:main?"":"?cluster=devnet",name:main?"Solana":"Solana devnet",usdc:main?"USDC":"test USDC",label:main?(n.label||""):(n.label==null?"Test network":n.label),maxOrder:+n.max_order||0,
 custodyDomain:n.custody_domain||"",custodyMode:n.custody_mode==="plus"?"plus":"domain",custodyMailbox:n.custody_mailbox||"",custodySample:n.custody_sample!==false,custodySim:!main&&n.custody_sim!==false,custodyAuto:!!n.custody_auto,sampleQr:!main&&n.sample_qr!==false})})();
// 3-dic (Redox) · what the buyer pays: price + Dentro fee (2.5%) + fixed network charge (SIDES_NETWORK_FEE_USDC, 0.05 by
// default, to the treasury in the same approval). The screen shows "Fees" (Dentro fee + network) and the Total; Details explains.
// Same integer math as the escrow program (6-decimal base units, fee rounded down): $1 -> fee 0.025, total 1.075.
const buyCost=p=>{const u=Math.round(p*100)*1e4,fu=Math.floor(u*Math.round(FEE_B*1e4)/1e4),nu=Math.round(NET.netFee*1e6);return {fee:fu/1e6,net:nu/1e6,fees:(fu+nu)/1e6,tot:(u+fu+nu)/1e6}};
// money with sub-cent precision when it matters (fees in USDC have 6 decimals): $1.075, $10.30
const usdx=n=>{const v=Math.round(n*1e6)/1e6;return "$"+v.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:6})};
// 4-dic UX: exact amounts (Redox 3-dic) stay exact; digits after the cents are drawn smaller, so $1.72075 reads as $1.72
// Short "You pay" lines: whole cents, rounded UP so the summary never shows less than the exact charge (exact total in title + checkout).
const usdUp=n=>{const c=Math.ceil(Math.round(n*1e6)/1e4-1e-9);return "$"+(c/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})};
const usdxH=n=>{const s=usdx(n),u=usdUp(n);return u===s?s:'<span title="Exactly '+s+' USDC">'+u+'</span>'};
const CLK="[data-e],[data-eshare],[data-lshare],[data-lrm],[data-sonote],[data-k],[data-buy],[data-close],[data-pay],[data-confirm],[data-o],[data-act],[data-rate],[data-r],[data-cust],[data-lc],[data-send],[data-me],[data-day],[data-msc],[data-mwk],[data-side],[data-goqr],[data-want],[data-unfocus],[data-th],[data-gochat],[data-chat],[data-act2],[data-askx],[data-rs],[data-rsgo],[data-acct],[data-lg],[data-logout],[data-exp],[data-wd],[data-cpw],[data-topup],[data-nt],[data-wantgo],[data-unwant],[data-qrrep],[data-qrdel],[data-u],[data-lst],[data-offer],[data-fav],[data-oq],[data-offgo],[data-ctr],[data-qr],[data-pass],[data-simme],[data-unsim],[data-fx],[data-alert],[data-an],[data-algo],[data-aldel],[data-mv],[data-fclear],[data-link],[data-share],[data-report],[data-repgo],[data-watch],[data-unwatch],[data-vtx],[data-onb],[data-inst],[data-adm],[data-admm],[data-admsend],[data-admgo],[data-sfoc]";
const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
const EVENTS=[
 {id:"ethdenver27",name:"ETHDenver 2027",city:"Denver",tz:"America/Denver",end:"2027-03-26T07:00:00Z",start:"2027-03-24",dates:"Mar 24–25, 2027",venue:"Venue TBA",free:true,sideOnly:true,prov:"Official dates · venue not announced yet",
  center:[39.752,-104.990],sides:[{id:"s1",name:"Solana Builders Breakfast",host:"Superteam",time:"Mar 21 · 09:00",day:"2027-03-21",going:180,ll:[39.7527,-104.9997],place:"Union Station"},{id:"s5",name:"Restaking Coffee",host:"EigenLayer",time:"Mar 20 · 11:00",day:"2027-03-20",going:95,ll:[39.7392,-104.9849],place:"Civic Center"},{id:"s6",name:"Stablecoins & Payments Lunch",host:"Circle",time:"Mar 22 · 13:30",day:"2027-03-22",going:150,ll:[39.7618,-104.9817],place:"RiNo Art District"},{id:"s2",name:"AI Agents Night",host:"Base",time:"Mar 23 · 19:00",day:"2027-03-23",going:420,ll:[39.7570,-104.9870],place:"Larimer Square"},{id:"s7",name:"Robotics Demo Day",host:"peaq",time:"Mar 22 · 16:00",day:"2027-03-22",going:210,ll:[39.7686,-104.9790],place:"Denver Central Market"},{id:"s3",name:"RWA Founders Dinner",host:"Ondo",time:"Mar 24 · 20:00",day:"2027-03-24",going:60,ll:[39.7480,-104.9950],place:"LoDo"},{id:"s8",name:"Tokenized Stocks Panel",host:"Robinhood",time:"Mar 24 · 15:00",day:"2027-03-24",going:330,ll:[39.7436,-104.9920],place:"Convention Center"},{id:"s4",name:"DePIN Rooftop",host:"Helium",time:"Mar 25 · 18:00",day:"2027-03-25",going:300,ll:[39.7510,-104.9890],place:"Downtown rooftop"}]},
 {id:"token27",name:"TOKEN2049 Dubai",city:"Dubai",tz:"Asia/Dubai",end:"2027-04-23T00:00:00Z",start:"2027-04-21",dates:"Apr 21–22, 2027",venue:"Madinat Jumeirah",
  center:[25.17,55.23],sides:[{id:"t1",name:"Stablecoin Summit Afterparty",host:"Circle",time:"Apr 22 · 22:00",day:"2027-04-22",going:700,ll:[25.1972,55.2744],place:"Downtown Dubai"},{id:"t3",name:"Agents Hack Night",host:"Virtuals",time:"Apr 21 · 18:00",day:"2027-04-21",going:260,ll:[25.0805,55.1403],place:"Dubai Marina"},{id:"t2",name:"Robotics x Crypto Brunch",host:"peaq",time:"Apr 20 · 11:00",day:"2027-04-20",going:90,ll:[25.2110,55.2780],place:"DIFC"},{id:"t4",name:"RWA Breakfast",host:"Securitize",time:"Apr 19 · 09:00",day:"2027-04-19",going:120,ll:[25.2180,55.2820],place:"Museum of the Future"}]},
 // 5-dic 16:37 (Redox): every big event is in; how Dentro receives each ticket follows its ticket profile (api/_ticket_profiles.json). Mirror of api/_catalog.js
 {id:"dasnyc27",name:"Digital Asset Summit NYC 2027",city:"New York",tz:"America/New_York",end:"2027-04-02T04:00:00Z",start:"2027-03-30",dates:"Mar 30 – Apr 1, 2027",venue:"Javits Center (North)",prov:"On Luma · ticket transfer on",tiers:["General Admission","GA Plus","VIP"],center:[40.7578,-74.0024],sides:[]},
 {id:"ethcc27",name:"EthCC[10]",city:"Cannes",tz:"Europe/Paris",end:"2027-04-15T22:00:00Z",start:"2027-04-12",dates:"Apr 12–15, 2027",venue:"Palais des Festivals",prov:"Tickets on Billy",tiers:["Full Pass","Day Pass"],center:[43.5513,7.0170],sides:[]},
 {id:"hkweb3fest27",name:"Hong Kong Web3 Festival 2027",city:"Hong Kong",tz:"Asia/Hong_Kong",end:"2027-04-21T16:00:00Z",start:"2027-04-19",dates:"Apr 19–21, 2027",venue:"HKCEC",prov:"On Luma · ticket transfer off",tiers:["Three Day Pass"],center:[22.2830,114.1733],sides:[]},
 {id:"btcprague27",name:"BTC Prague 2027",city:"Prague",tz:"Europe/Prague",end:"2027-05-08T22:00:00Z",start:"2027-05-06",dates:"May 6–8, 2027",venue:"PVA Expo Letňany",prov:"Anonymous QR tickets",tiers:["Bitcoin Expo","2-day All Access","3-day All Access","VIP"],center:[50.1330,14.5160],sides:[]},
 {id:"ethprague27",name:"ETHPrague 2027",city:"Prague",tz:"Europe/Prague",end:"2027-05-30T22:00:00Z",start:"2027-05-28",dates:"May 28–30, 2027",venue:"Venue TBA",free:true,prov:"On Luma · free",tiers:["Standard"],center:[50.0870,14.4210],sides:[]},
 {id:"ethconf27",name:"ETHConf 2027",city:"New York",tz:"America/New_York",end:"2027-06-17T04:00:00Z",start:"2027-06-14",dates:"Jun 14–16, 2027",venue:"Javits Center",prov:"On Luma · ticket transfer off",tiers:["General Pass","Pro Pass","VIP Pass"],center:[40.7578,-74.0024],sides:[]},
 {id:"bitcoin27",name:"Bitcoin 2027",city:"Nashville",tz:"America/Chicago",end:"2027-07-18T05:00:00Z",start:"2027-07-15",dates:"Jul 15–17, 2027",venue:"Music City Center",prov:"Tickets on tickets.b.tc",tiers:["Conference pass"],center:[36.1576,-86.7761],sides:[]},
 // 5-dic (Redox: Luma only) · a real Luma event with Luma ticket transfer ON: its tickets go through the transfer flow (mirror of api/_catalog.js)
 {id:"breakpoint27",name:"Solana Breakpoint 2027",city:"San Francisco",tz:"America/Los_Angeles",end:"2027-09-11T07:00:00Z",start:"2027-09-08",dates:"Sep 8–10, 2027",venue:"Pier 48",prov:"On Luma · ticket transfer on",tiers:["General Admission"],
  center:[37.7758,-122.3853],sides:[]},
 {id:"token2049sg27",name:"TOKEN2049 Singapore 2027",city:"Singapore",tz:"Asia/Singapore",end:"2027-10-07T16:00:00Z",start:"2027-10-06",dates:"Oct 6–7, 2027",venue:"Marina Bay Sands",prov:"Own ticketing · e-ticket by email",tiers:["General Admission","VIP"],center:[1.2834,103.8607],sides:[]},
 {id:"devcon9",name:"Devcon IX",city:"Lisbon",tz:"Europe/Lisbon",end:"2027-10-14T23:00:00Z",start:"2027-10-12",dates:"Oct 12–14, 2027",venue:"CCL – Lisbon Congress Centre",prov:"Tickets on pretix · waitlist today",tiers:["General Admission"],center:[38.6966,-9.2006],sides:[]}
];
// 3-dic (Redox) · mirror of api/_catalog.js: the reference date of a side-event QR is the side event's OWN day (day + the
// event's time zone tz); the escrow's event_end is the end of that local day (23:59:59) and the seller is paid 24 h later.
// Main-event tickets use the conference end (end). Sample side events: some happen days before the main event.
function tzOff(tz,ms){const p={};new Intl.DateTimeFormat("en-US",{timeZone:tz,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).formatToParts(new Date(ms)).forEach(x=>p[x.type]=x.value);return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour%24,+p.minute,+p.second)-Math.floor(ms/1000)*1000}
function endOfDay(day,tz){const [y,m,d]=String(day).split("-").map(Number),w=Date.UTC(y,m-1,d,23,59,59);let t=w-tzOff(tz,w);return w-tzOff(tz,t)}
function refEnd(l){const e=EVENTS.find(x=>x.id===l.ev);if(!e)return 0;const sd=l.kind==="qr"?e.sides.find(x=>x.id===l.side):null;return sd&&sd.day?endOfDay(sd.day,sd.tz||e.tz):(Date.parse(e.end||"")||0)}
const bySide=e=>e.sides.slice().sort((a,b)=>(a.day||"").localeCompare(b.day||"")||a.time.localeCompare(b.time));
const SELLERS={mia:{n:"mia.sol",u:30,d:1,since:"Mar 2025",sales:31,resp:"~5\u00a0min",ver:["Email","𝕏 @mia_onchain","Telegram","Wallet"],evs:["Breakpoint 2026","TOKEN2049 Singapore","ETHDenver 2026","Devcon 7"]},tom:{n:"tomeh",u:11,d:1,since:"Jul 2025",sales:12,resp:"~20\u00a0min",ver:["Email","𝕏 @tomeh_eth"],evs:["ETHDenver 2026","EthCC 2026"]},ana:{n:"ana_k",u:3,d:0,since:"Sep 2026",sales:3,resp:"~1\u00a0h",ver:["Email","Telegram"],evs:["Breakpoint 2026"]},new:{n:"newuser42",u:0,d:0,since:"Nov 2026",sales:0,resp:"—",ver:["Email"],evs:[]}};
const FACEV={ethdenver27:{"General Admission":199,"VIP":599,"Builder pass":149},token27:{"General Admission":499,"VIP":1099,"Builder pass":349},breakpoint27:{"General Admission":75},dasnyc27:{"General Admission":899,"GA Plus":1099,"VIP":1999},hkweb3fest27:{"Three Day Pass":299},ethconf27:{"General Pass":149,"Pro Pass":299,"VIP Pass":699},ethcc27:{"Full Pass":590,"Day Pass":200},btcprague27:{"Bitcoin Expo":53,"2-day All Access":249,"3-day All Access":339,"VIP":1490}};
const SALES={ethdenver27:[["t","General Admission",230,1],["t","VIP",640,3],["q","s1",20,4],["t","General Admission",225,7],["t","Builder pass",130,11],["q","s3",110,15],["t","General Admission",250,20],["t","VIP",700,26],["q","s2",40,31],["t","General Admission",210,52]],token27:[["t","General Admission",540,2],["q","t1",70,6],["t","VIP",1150,9],["t","General Admission",500,30]]};
const rep=k=>{const s=SELLERS[k]||(S.users&&S.users[k])||{n:escH((S.user&&S.user.name)||"you"),u:0,d:0};const x=(S.rep&&S.rep[k])||{u:0,d:0};return {n:s.n,u:s.u+x.u,d:s.d+x.d}};
const SEED=[
 {id:"L1",ev:"ethdenver27",kind:"transfer",tier:"General Admission",price:240,seller:"mia",custody:"held",ago:3},
 {id:"L8",ev:"ethdenver27",kind:"transfer",tier:"General Admission",price:205,seller:"ana",custody:"held",ago:1},
 {id:"L9",ev:"ethdenver27",kind:"transfer",tier:"General Admission",price:265,seller:"new",custody:"held",ago:30},
 {id:"L2",ev:"ethdenver27",kind:"transfer",tier:"VIP",price:690,seller:"tom",custody:"held",ago:20},
 {id:"L10",ev:"ethdenver27",kind:"transfer",tier:"Builder pass",price:120,seller:"tom",custody:"held",ago:6},
 {id:"L3",ev:"ethdenver27",kind:"qr",side:"s2",price:45,seller:"ana",ago:2},
 {id:"L4",ev:"ethdenver27",kind:"qr",side:"s3",price:120,seller:"mia",ago:5},
 {id:"L11",ev:"ethdenver27",kind:"qr",side:"s3",price:90,seller:"tom",ago:0.5},
 {id:"L5",ev:"ethdenver27",kind:"qr",side:"s1",price:15,seller:"new",ago:12},
 {id:"L14",ev:"ethdenver27",kind:"qr",side:"s5",price:20,seller:"mia",ago:4},
 {id:"L15",ev:"ethdenver27",kind:"qr",side:"s6",price:35,seller:"tom",ago:7},
 {id:"L16",ev:"ethdenver27",kind:"qr",side:"s7",price:25,seller:"ana",ago:2.5},
 {id:"L17",ev:"ethdenver27",kind:"qr",side:"s8",price:60,seller:"mia",ago:9},
 {id:"L18",ev:"ethdenver27",kind:"qr",side:"s2",price:55,seller:"tom",ago:1.5},
 {id:"L6",ev:"token27",kind:"transfer",tier:"General Admission",price:520,seller:"tom",custody:"held",ago:8},
 {id:"L12",ev:"token27",kind:"transfer",tier:"VIP",price:1180,seller:"mia",custody:"held",ago:4},
 {id:"L7",ev:"token27",kind:"qr",side:"t1",price:80,seller:"ana",ago:3},
 {id:"L13",ev:"token27",kind:"qr",side:"t3",price:40,seller:"mia",ago:1}
];
const ME="you", VER=10;
const freshS=real=>({v:VER,real:real?1:0,users:{},listings:real?[]:SEED,orders:[],ev:"ethdenver27",kind:"all",role:"buyer",user:null,rep:{},want:{},fav:{},alerts:[],f:{q:"",sort:"deal",tier:"all",day:"all",max:"any",trusted:false,saved:false,view:"list"}});
const SKEY=r=>r?"sides_real":"sides";
// demo: drop orders whose listing is gone (a sold listing could be removed, which broke Orders › Sales for good)
// an event can leave the list in an update (consensus27 did): a saved pick of it threw on every visit → fall back to the first event; demo listings of it go too
function loadS(real){let x=null;try{x=JSON.parse(localStorage.getItem(SKEY(real))||"null")}catch(_){}const s=x&&x.v===VER&&!!x.real===!!real?x:freshS(real);const known=id=>EVENTS.some(e=>e.id===id);if(!known(s.ev)){s.ev=EVENTS[0].id;s.kind="all";s.focus=null;if(s.f){s.f.tier="all";s.f.day="all"}}if(!s.real){s.listings=s.listings.filter(l=>known(l.ev));s.orders=s.orders.filter(o=>s.listings.some(l=>l.id===o.listing))}return s}
let S=loadS(localStorage.getItem("sides_mode")==="real");
if(S.f)S.f.q=""; // typed search is for this visit only: coming back (or a reload) must not open the market on a stale query showing "No matches" (sort and filters stay saved)
// QR images are never cached on the device in real mode (k==="qr")
const save=()=>{try{localStorage.setItem(SKEY(S.real),JSON.stringify(S,(k,v)=>S.real&&(k==="qr"||k==="qrImg")?undefined:v))}catch(_){}};
const $=id=>document.getElementById(id);
const ev=id=>EVENTS.find(e=>e.id===id);
// a shared event link (?e=<id>, the hero's Share button) opens the Market on that event with its filters reset; the param then leaves the address bar (an unknown id is just dropped)
const EVLINK=new URLSearchParams(location.search).has("e"); // read before the param is dropped below: the welcome skips it like ?l= and #u/
;(()=>{const q=new URLSearchParams(location.search),id=q.get("e");if(id===null)return;const e=ev(id);if(e)window.SIDES_EV_LINK=id;if(e&&S.ev!==id){S.ev=id;S.focus=null;S.kind=e.sideOnly?"qr":"all";if(S.f){S.f.tier="all";S.f.day="all"}save()}q.delete("e");try{history.replaceState(history.state,"",location.pathname+(q.toString()?"?"+q:"")+location.hash)}catch(_){}})();
const side=(e,s)=>ev(e).sides.find(x=>x.id===s);
const usd=n=>"$"+(Math.round(n*100)/100).toLocaleString("en-US",{minimumFractionDigits:(Math.round(n*100)%100)?2:0,maximumFractionDigits:2});
// Toasts stay up long enough to read (~60 ms per character, 2.2–10 s; a fixed 2.2 s cut ~100-character messages mid-sentence), pause while hovered, tap to dismiss.
// The live region is never display:none (it left the accessibility tree, so screen readers could miss the message) and a repeated message is re-inserted so it is announced again.
const toastOff=()=>{const x=$("toast");clearTimeout(x._t);x.classList.remove("on");x._c=setTimeout(()=>{if(!x.classList.contains("on"))x.innerHTML=""},250)};
const toastArm=ms=>{const x=$("toast");clearTimeout(x._t);x._t=setTimeout(toastOff,ms)};
const toast=t=>{const x=$("toast");clearTimeout(x._c);clearTimeout(x._r);const put=()=>{x.innerHTML=t;x.classList.add("on");x._ms=Math.min(10000,Math.max(2200,x.textContent.trim().length*60));toastArm(x._ms)};
 if(x.classList.contains("on")&&x.innerHTML===t){x.innerHTML="";x._r=setTimeout(put,120)}else put()};
(()=>{const x=$("toast");if(!x)return;x.addEventListener("mouseenter",()=>clearTimeout(x._t));x.addEventListener("mouseleave",()=>{if(x.classList.contains("on"))toastArm(2000)});x.addEventListener("click",toastOff)})();
// demo QR: announced as an image with a name, like the real one in tickets.js
const qrSvg=()=>{let s='<svg width="150" height="150" viewBox="0 0 21 21" shape-rendering="crispEdges" role="img" aria-label="Your ticket QR">';for(let y=0;y<21;y++)for(let x=0;x<21;x++){const f=(x<7&&y<7)||(x>13&&y<7)||(x<7&&y>13);const on=f?((x%14<7&&y%14<7)&&((x%14==0||x%14==6||y%14==0||y%14==6)||(x%14>1&&x%14<5&&y%14>1&&y%14<5))):((x*7+y*13+x*y)%3==0);if(on)s+='<rect x="'+x+'" y="'+y+'" width="1" height="1"/>'}return s+'</svg>'};
// demo sample address: reserved .test domain (RFC 2606, receives nothing), same as the test app default (api/_net.js); never a real domain
const custodyMail=l=>{const c="t-"+l.id.toLowerCase().slice(-6);return NET.custodyMode==="plus"&&NET.custodyMailbox?NET.custodyMailbox.replace("@","+"+c+"@"):c+"@custody.dentro.test"}; // demo listings; plus mode = <mailbox>+t-<code>@<domain>
function emptyH(ic,t,txt,btn,h1,cls){return '<div class="empty'+(cls?' '+cls:'')+'"><span class="eic" aria-hidden="true"><i class=i-'+ic+'></i></span>'+(h1?'<h1 class="eh">'+t+'</h1>':'<b>'+t+'</b>')+(txt?'<div class="small">'+txt+'</div>':'')+(btn||'')+'</div>'}
// where the event is, without repeating the city already in its name ("TOKEN2049 Dubai · Dubai")
function evWhere(e){const c=new RegExp('\\b'+e.city+'\\b','i').test(e.name)?'':e.city;return [c,e.venue].filter(Boolean).join(' \u00b7 ')||e.city}
function evMetaH(e){return '<span><i class=i-cal></i>'+e.dates+'</span><span><i class=i-pin></i>'+e.city+(e.venue?' \u00b7 '+e.venue:'')+'</span>'+(e.prov&&!PROVPLAT.test(e.prov)?'<span class="prov">'+e.prov+'</span>':'')+(e.free?'<span><i class=i-info></i>Official admission is free with registration</span>':'')}
// 9-dic (7c814ae0) price range of the market filter: F.min ("" = none) and F.max ("any" = none)
const PRS=[["0-50","Under $50"],["50-100","$50 – $100"],["100-250","$100 – $250"],["250-500","$250 – $500"],["500-1000","$500 – $1,000"],["1000-","Over $1,000"]];
function prKey(F){const a=F.min===""||F.min===undefined?"":String(F.min),b=F.max==="any"||F.max===undefined||F.max===""?"":String(F.max);return !a&&!b?"any":(a||"0")+"-"+b}
// 9-dic: Min above Max (500 – 100) reads as 100 – 500 instead of an empty market with no reason
function prInv(F){const a=F.min===""||F.min===undefined?"":+F.min,b=F.max==="any"||F.max===undefined||F.max===""?"":+F.max;return a!==""&&b!==""&&a>b}
function prLabel(F){let a=F.min===""||F.min===undefined?"":+F.min,b=F.max==="any"||F.max===undefined||F.max===""?"":+F.max;if(prInv(F))[a,b]=[b,a];return a===""?"Up to $"+b.toLocaleString("en-US"):b===""?"From $"+a.toLocaleString("en-US"):"$"+a.toLocaleString("en-US")+" – $"+b.toLocaleString("en-US")}
function title(l){return l.kind==="transfer"?l.tier:side(l.ev,l.side).name}
// inert: seller row inside a market card is information only, so the whole card opens the listing (#249); the profile opens from the listing sheet.
function sellerHtml(k,inert){const s=rep(k);return (inert?'<div class="seller" data-pu="'+k+'">':'<div class="seller" data-u="'+k+'" style="cursor:pointer">')+'<span class="av">'+s.n[0].toUpperCase()+'</span><span class="sn">'+s.n+'</span>'+(s.u+s.d?'<span aria-hidden="true">·</span><span class="rep"><i class=i-up></i> '+s.u+'</span> <span class="mut"><i class=i-down></i> '+s.d+'</span>':'')+(inert?'':'<span class="sprof">Profile <i class=i-right></i></span>')+'</div>'}
// 10-dic (CEO 🔁 #299): in the listing sheet the seller row says «Profile ›» (the profile has «Report this user»); on cards it stays info only (#249)
const vis=l=>!l.sold&&!l.review&&(l.kind==="qr"||l.custody==="held")&&!(l.kind==="transfer"&&ev(l.ev).sideOnly);
const ep=l=>l.offer&&l.offer.st==="accepted"&&l.offer.by===ME?l.offer.amt:l.price;
const gk=l=>l.kind==="transfer"?"t|"+l.tier:"q|"+l.side;
const faceOf=l=>l.kind==="transfer"?((FACEV[l.ev]||{})[l.tier]||0):0;
const lago=l=>l.ts?(Date.now()-l.ts)/36e5:(l.ago||0);
const ago=h=>h<1?"just now":h<24?Math.round(h)+"h ago":Math.round(h/24)+"d ago";
const trusted=k=>{const r=rep(k);return r.u>=10&&r.u/(r.u+r.d)>=.9};
// #42: trust line under the seller on a listing: sales, % positive, member since; nobody yet → neutral escrow note
const NEWSELLER='<span class="vb"><i class=i-shield></i> New seller · protected by escrow</span>';
const trustH=k=>{const s=SELLERS[k]||(S.users&&S.users[k]);if(!s)return '';const r=rep(k),tot=r.u+r.d,n=s.sales||0;if(!n&&!tot)return NEWSELLER;return n+(n===1?' sale':' sales')+' · '+(tot?Math.round(r.u/tot*100)+'% positive ('+tot+')':'no ratings yet')+(s.since&&s.since!=='—'?' · member since '+s.since:'')+(s.resp?' · replies '+s.resp:'')+(trusted(k)?' · <span style="color:var(--ok)"><i class=i-shield></i> Trusted</span>':'')};
function median(a){if(!a.length)return 0;a=[...a].sort((x,y)=>x-y);const m=a.length>>1;return a.length%2?a[m]:(a[m-1]+a[m])/2}
function grp(l){const g=gk(l);const live=S.listings.filter(x=>x.ev===l.ev&&vis(x)&&gk(x)===g);const hist=(SALES[l.ev]||[]).filter(x=>(x[0]==="t"?"t|":"q|")+x[1]===g).map(x=>x[2]);return {live,med:median(live.map(x=>x.price).concat(hist))}}
// "Top sellers": rank by the lower bound of the share of thumbs up (Wilson, 95%), so thumbs down count and a long clean record beats a short one (6/0 > 1/0 > 1/1; 12/0 > 20/15); same score → more sales, then cheapest
function topS(k){const r=rep(k),n=r.u+r.d;if(!n)return 0;const z=1.96,p=r.u/n;return (p+z*z/(2*n)-z*Math.sqrt((p*(1-p)+z*z/(4*n))/n))/(1+z*z/n)}
const salesN=k=>{const s=SELLERS[k]||(S.users&&S.users[k]);return (s&&s.sales)||0};
function dealR(l){const g=grp(l);return (g.med?ep(l)/g.med:1)-(trusted(l.seller)?.03:0)}
// "Happening soonest" key: a side-event QR sorts by its own date and hour (ISO day, so Apr 19 comes before Apr 21 and Mar 9 before Mar 21); a main ticket by the first day of the event, so a pre-party on Apr 19 is listed before General Admission for Apr 21
function when(l){const e=ev(l.ev)||{};if(l.kind!=="qr")return (e.start||"9999")+" 00:00";const sd=side(l.ev,l.side);return sd&&sd.day?sd.day+" "+(hourOf(sd)||""):"9999 "+((sd&&sd.time)||"")}
// a seller's profile mixes events: soonest first (event day, then side-event hour), cheapest first on the same day — not the order the API returned them
const byProf=(a,b)=>{const k=l=>{const sd=l.kind==="qr"&&side(l.ev,l.side);return sd?sd.day+" "+hourOf(sd):(ev(l.ev)||{}).start+" 00"};return k(a).localeCompare(k(b))||ep(a)-ep(b)};
function spark(key,base){let h=0;for(const c of key)h=(h*31+c.charCodeAt(0))>>>0;const pts=[];let v=base*1.12;for(let i=0;i<14;i++){h=(h*1103515245+12345)>>>0;v=v*(.95+(h%1000)/1000*.09);pts.push(v)}pts[13]=base;const mn=Math.min(...pts),mx=Math.max(...pts),sc=y=>36-(mx===mn?18:(y-mn)/(mx-mn)*32);return {svg:'<svg viewBox="0 0 140 40" preserveAspectRatio="none" style="width:100%;height:56px"><defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#60a5fa"/></linearGradient></defs><polyline fill="none" stroke="url(#sg)" stroke-width="2" points="'+pts.map((y,i)=>(i*140/13).toFixed(1)+','+sc(y).toFixed(1)).join(" ")+'"/></svg>',mn,mx}}
// 8-dic (feedback 8de88364): the card tag says only "Verified"; "held by Dentro" is the tooltip (and stays in the screen-reader text)
function kindTag(l){return l.kind==="transfer"?'<span class="tag t tip" data-tip="Held by Dentro until it\'s sold"><i class=i-shield></i>Verified<span class="vh"> · held by Dentro</span></span>':'<span class="tag q"><i class=i-qr></i>Guest-list QR</span>'}
// 4-dic rediseño · date stub of a listing (month, day, time) and the event hero (scene per city, tilted Dentro ticket)
// 9-dic (Redox): the event header never names the ticketing platform ("Tickets on Billy", "On Luma · …", pretix…); it only keeps date/venue notes
const PROVPLAT=/^(tickets on|on luma|own ticketing|anonymous qr)/i;
const MO=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
function dMo(d){const m=/^\d{4}-(\d\d)/.exec(d||"");return m?MO[+m[1]-1]:""}
function dDay(d){const m=/^\d{4}-\d\d-(\d\d)/.exec(d||"");return m?String(+m[1]):""}
const tstubH=l=>{const s=stubOf(l);return '<span class="tstub '+(l.kind==="qr"?'q':'t')+'" aria-hidden="true"><b>'+s.mo+'</b><span>'+s.dd+'</span><small>'+s.hh+'</small></span>'};
function stubOf(l){const e=ev(l.ev),sd=l.kind==="qr"?side(l.ev,l.side):null;const d=sd?sd.day:e.start;return {mo:dMo(d),dd:dDay(d),hh:sd?(sd.time.split(" · ")[1]||""):"Main"}}
function hRng(s){let h=1779033703^s.length;for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),3432918353);h=h<<13|h>>>19}return()=>{h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);return((h^=h>>>16)>>>0)/4294967296}}
const TKSVG='<svg viewBox="0 0 120 62" aria-hidden="true"><defs><linearGradient id="htg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#60a5fa"/></linearGradient></defs><path d="M10 0H110A10 10 0 0 1 120 10V22A9 9 0 0 0 120 40V52A10 10 0 0 1 110 62H10A10 10 0 0 1 0 52V40A9 9 0 0 0 0 22V10A10 10 0 0 1 10 0Z" fill="url(#htg)"/><line x1="86" y1="9" x2="86" y2="53" stroke="#14141a" stroke-width="2.6" stroke-dasharray="4 4.4" stroke-linecap="round"/><rect x="14" y="17" width="50" height="7" rx="3.5" fill="#14141a" opacity=".6"/><rect x="14" y="31" width="34" height="6" rx="3" fill="#14141a" opacity=".35"/><rect x="14" y="43" width="22" height="5" rx="2.5" fill="#14141a" opacity=".25"/></svg>';
// 9-dic (feedback 18e18e11) every main event gets its own scene: landmark + palette + one small living detail (stars, windows,
// water shimmer, fog, spotlights). 800×220 anchored at the bottom: phones see x≈216–584, so each landmark sits in that band.
const HACC={ethdenver27:"110,120,255",token27:"240,143,94",dasnyc27:"201,151,74",ethconf27:"47,181,201",ethcc27:"255,140,110",hkweb3fest27:"236,72,153",btcprague27:"247,147,26",ethprague27:"58,166,160",bitcoin27:"226,115,58",breakpoint27:"153,69,255",token2049sg27:"255,107,107",devcon9:"246,185,138"};
function heroArt(e){const r=hRng(e.id),k=e.id.replace(/\W/g,""),f=n=>n.toFixed(1),R=(a,b)=>a+r()*(b-a);let defs="";
 const stars=(n,ym)=>{let s="";for(let i=0;i<n;i++)s+='<circle cx="'+f(r()*800)+'" cy="'+f(r()*ym)+'" r="'+(r()*1.1+.35).toFixed(2)+'" class="hs" style="animation-delay:'+(r()*5).toFixed(2)+'s"/>';return s};
 const glow=(id,cx,cy,rx,ry,c,o)=>{defs+='<radialGradient id="'+id+k+'"><stop offset="0" stop-color="'+c+'" stop-opacity="'+o+'"/><stop offset="1" stop-color="'+c+'" stop-opacity="0"/></radialGradient>';return '<ellipse cx="'+cx+'" cy="'+cy+'" rx="'+rx+'" ry="'+ry+'" fill="url(#'+id+k+')"/>'};
 const water=(y,c1,c2)=>{defs+='<linearGradient id="hw'+k+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+c1+'"/><stop offset="1" stop-color="'+c2+'"/></linearGradient>';return '<rect y="'+y+'" width="800" height="'+(220-y)+'" fill="url(#hw'+k+')"/>'};
 const refl=(y,n,cols,x0,x1)=>{let s='<g class="hwv">';for(let i=0;i<n;i++){const x=R(x0,x1),w=R(6,34);s+='<rect x="'+f(x)+'" y="'+f(R(y+2,214))+'" width="'+f(w)+'" height="1.4" rx=".7" fill="'+cols[i%cols.length]+'" opacity="'+R(.25,.7).toFixed(2)+'"/>'}return s+'</g>'};
 const city=(x0,x1,base,hmin,hmax,fill,wc,wn,shape)=>{let x=x0,d="M"+f(x0)+" 220V"+f(base),w="";while(x<x1){const bw=R(12,30),h=R(hmin,hmax)*(shape?shape(x):1);d+="H"+f(x)+"V"+f(base-h)+"H"+f(x+bw)+"V"+f(base);if(wc)for(let i=0;i<wn;i++)if(r()<.55){w+='<rect x="'+f(x+R(2,bw-4))+'" y="'+f(base-R(4,Math.max(6,h-4)))+'" width="1.6" height="2.2" fill="'+wc+'" opacity="'+R(.3,.9).toFixed(2)+'"'+(r()<.1?' class="hw" style="animation-delay:'+R(0,7).toFixed(1)+'s"':'')+'/>'}x+=bw}return '<path d="'+d+"H"+f(x)+'V220Z" fill="'+fill+'"/>'+w};
 const ridge=(base,amp,step,fill,caps)=>{let x=0,p=[],d="M0 220";while(x<=800+step){const y=base-r()*amp;p.push([x,y]);x+=step*(.6+r()*.8)}p.forEach(q=>d+="L"+f(q[0])+" "+f(q[1]));d+="L800 220Z";let c="";
  if(caps)for(let i=1;i<p.length-1;i++){const [x0,y0]=p[i-1],[x1,y1]=p[i],[x2,y2]=p[i+1];if(y1<y0&&y1<y2&&y1<base-amp*.55){const t=.26;c+="M"+f(x1)+" "+f(y1)+"L"+f(x1+(x2-x1)*t)+" "+f(y1+(y2-y1)*t)+"L"+f(x1+(x2-x1)*t*.5)+" "+f(y1+(y2-y1)*t*.75)+"L"+f(x1)+" "+f(y1+(Math.min(y0,y2)-y1)*t*.9)+"L"+f(x1-(x1-x0)*t*.5)+" "+f(y1+(y0-y1)*t*.75)+"L"+f(x1-(x1-x0)*t)+" "+f(y1+(y0-y1)*t)+"Z"}}
  return '<path d="'+d+'" fill="'+fill+'"/>'+(c?'<path d="'+c+'" fill="#e4dfff" opacity=".55"/>':"")};
 // suspension bridge: towers at a and b (tower drawer t), deck at y, cable sag to y+s
 const susp=(a,b,top,y,col,tower)=>{const q=(x0,y0,cx,cy,x1,y1)=>"M"+x0+" "+y0+"Q"+cx+" "+cy+" "+x1+" "+y1;let s='<path d="'+q(a,top,(a+b)/2,y+(y-top)*.55,b,top)+'" stroke="'+col+'" stroke-width="2" fill="none"/><path d="'+q(-60,y-2,a*.55,y-6,a,top)+q(b,top,b+(800-b)*.45,y-6,860,y-2)+'" stroke="'+col+'" stroke-width="2" fill="none"/>';
  let v="";for(let x=a+12;x<b;x+=12){const t=(x-a)/(b-a),cy=(1-t)*(1-t)*top+2*t*(1-t)*(y+(y-top)*.55)+t*t*top;v+="M"+x+" "+f(cy)+"V"+y}
  return s+'<path d="'+v+'" stroke="'+col+'" stroke-width=".8" opacity=".55"/><rect y="'+(y-1)+'" width="800" height="5" fill="'+col+'"/>'+tower(a)+tower(b)};
 const palm=(x,y,h,lean,c)=>{const tx=x+lean,ty=y-h;let s='<path d="M'+x+" "+y+"Q"+f(x+lean*.2)+" "+f(y-h*.6)+" "+tx+" "+ty+'" stroke="'+c+'" stroke-width="4.5" fill="none" stroke-linecap="round"/>';
  [[-38,10],[-30,-6],[-14,-14],[14,-14],[32,-4],[38,12],[-4,-18]].forEach(([dx,dy])=>{s+='<path d="M'+tx+" "+ty+"Q"+f(tx+dx*.55)+" "+f(ty+dy-10)+" "+f(tx+dx)+" "+f(ty+dy+8)+'" stroke="'+c+'" stroke-width="3.2" fill="none" stroke-linecap="round"/>'});return s};
 const SC={
  ethdenver27:()=>[["#0f0a26","#2a2170","#5a6fe0"],stars(46,120)+'<ellipse cx="400" cy="200" rx="420" ry="70" fill="#7f8cff" opacity=".22"/>'+ridge(150,70,70,"#3a3190",1)+ridge(178,42,55,"#251f63",0)+ridge(204,18,45,"#141034",0)],
  token27:()=>{let x=0,d="M0 220";while(x<800){const w=14+r()*26,h=(x>370&&x<470)?0:20+r()*70*(1-Math.abs(x-420)/700);if(h){d+="L"+f(x)+" "+f(206-h)+"L"+f(x+w)+" "+f(206-h)}x+=w}d+="L800 206L800 220Z";
   return [["#150a28","#5a2470","#f08f5e"],stars(40,110)+'<circle cx="520" cy="176" r="62" fill="#ffb47e" opacity=".9"/><circle cx="520" cy="176" r="96" fill="#ffb47e" opacity=".12"/><path d="'+d+'" fill="#1b102f"/><path d="M398 206L398 150L408 150L408 112L414 112L416 56L419 14L422 56L424 112L430 112L430 150L440 150L440 206Z" fill="#1b102f"/><rect y="204" width="800" height="16" fill="#120a21"/>']},
  dasnyc27:()=>{const tk="BTC \u25B2 2.4%   ETH \u25B2 1.8%   SOL \u25B2 3.1%   USDC 1.00   DAS NYC   ONDO \u25B2 5.2%   LINK \u25BC 0.6%   ";
   const tick='<g class="htick">'+[0,800].map(x=>'<text x="'+x+'" y="217.4" font-size="6.2" font-weight="700" letter-spacing=".6" font-family="ui-monospace,Menlo,monospace" fill="#ffd98a" textLength="800" lengthAdjust="spacing">'+tk+tk+'</text>').join("")+'</g>';
   return [["#070b1c","#16264d","#c9974a"],stars(26,80)+glow("g1",500,215,360,130,"#f4c06a",.6)+glow("g3",470,30,26,26,"#ffd98a",.9)+city(0,800,200,25,70,"#1b2a4e","#f3c879",4)+
   '<path d="M448 206V120H456V100H462V82H466V66H469L470 28L471 66H474V82H478V100H484V120H492V206Z" fill="#0d1631"/><path d="M545 206V110H549V98Q560 72 571 98V110H575V206Z" fill="#0d1631"/><path d="M552 98Q560 80 568 98M555 98Q560 86 565 98" stroke="#f3c879" stroke-width="1" fill="none" opacity=".8"/><path d="M558.6 80L560 44L561.4 80Z" fill="#0d1631"/><circle cx="470" cy="30" r="1.6" fill="#fff3d0" class="hw"/>'+
    city(0,800,220,8,34,"#070d22","#f3c879",2)+'<rect x="-4" y="211" width="808" height="9" fill="#120d03"/><rect x="-4" y="211" width="808" height=".8" fill="#f3c879" opacity=".55"/>'+tick]},
  ethconf27:()=>{const tw=x=>'<path fill-rule="evenodd" d="M'+(x-15)+' 176V70H'+(x+15)+'V176ZM'+(x-10)+' 150V112Q'+(x-6)+' 100 '+(x-2)+' 112V150ZM'+(x+2)+' 150V112Q'+(x+6)+' 100 '+(x+10)+' 112V150Z" fill="#0a0718"/><rect x="'+(x-17)+'" y="66" width="34" height="5" fill="#0a0718"/>';
   let st="";for(let i=1;i<6;i++){st+="M270 72L"+(270+i*22)+" 166M540 72L"+(540-i*22)+" 166"}
   return [["#0b0820","#2a1a5e","#2fb5c9"],stars(52,110)+glow("g1",420,190,360,90,"#5ee6f7",.35)+city(120,720,172,14,52,"#1d1a4a","#8be9f5",2,x=>1-Math.abs(x-430)/600)+'<path d="M437 172L441 74H459L463 172Z" fill="#1d1a4a"/><rect x="449.5" y="36" width="1.2" height="38" fill="#1d1a4a"/>'+water(170,"#1a1446","#07061a")+refl(172,26,["#5ee6f7","#a78bfa"],150,700)+
    '<path d="'+st+'" stroke="#c7bdf5" stroke-width=".7" opacity=".35"/>'+susp(270,540,72,166,"#120d2e",tw)]},
  ethcc27:()=>{let sun="";for(let i=0;i<9;i++){const w=70-i*7;sun+='<rect x="'+(470-w/2+R(-6,6)).toFixed(1)+'" y="'+(174+i*5)+'" width="'+w+'" height="1.6" rx=".8" fill="#ffd2a6" opacity="'+(.75-i*.06).toFixed(2)+'"/>'}
   return [["#1a1037","#7b3d78","#ff9a76"],stars(18,60)+glow("g1",470,168,240,90,"#ffb38a",.55)+'<circle cx="470" cy="170" r="34" fill="#ffd7ae"/><path d="M0 172V156Q70 140 150 152Q230 160 330 168L330 172ZM610 172Q680 150 760 146Q790 145 800 150V172Z" fill="#3b1d4a"/>'+water(170,"#6a3466","#1a0f2b")+'<g class="hwv">'+sun+'</g>'+refl(176,14,["#ffc49a"],120,760)+
    '<path d="M372 171L380 150L380 171ZM381 171L381 154L388 171Z" fill="#2a1235"/><path d="M596 171L602 156L602 171ZM603 171L603 158L608 171Z" fill="#2a1235"/><rect y="204" width="800" height="16" fill="#140818"/>'+palm(250,206,92,-18,"#1a0b22")+palm(640,206,108,22,"#1a0b22")+palm(700,206,70,10,"#1a0b22")]},
  hkweb3fest27:()=>{let neon="";for(let i=0;i<14;i++){const x=R(120,760),y=R(110,170);neon+='<rect x="'+f(x)+'" y="'+f(y)+'" width="'+f(R(8,22))+'" height="1.6" fill="'+(i%2?"#22d3ee":"#ff5fd2")+'" opacity=".85"'+(i%4===0?' class="hw" style="animation-delay:'+R(0,6).toFixed(1)+'s"':'')+'/>'}
   return [["#090615","#2b0d3f","#7a1f6b"],stars(20,70)+glow("g1",500,175,360,90,"#ff4fb8",.35)+ridge(128,46,80,"#1f0c31",0)+city(0,800,178,22,72,"#160920","#ff9ee6",3,x=>.6+.6*(1-Math.abs(x-500)/500))+
    '<path d="M458 178V62L462 52H466V46H470V52H474L478 62V178Z" fill="#12071c"/><path d="M462 62V178M474 62V178" stroke="#22d3ee" stroke-width=".9" opacity=".7"/><path d="M528 178V96L540 38L552 96V178Z" fill="#12071c"/><path d="M528 150L552 122M552 150L528 122M528 122L552 96M552 122L528 96M531 82L540 38L549 82" stroke="#e6f6ff" stroke-width=".8" fill="none" opacity=".55"/>'+neon+water(178,"#2a0b35","#06030c")+refl(180,30,["#ff5fd2","#22d3ee","#ffd166"],120,760)]},
  btcprague27:()=>{let br="M0 184H800V206H0Z";for(let x=-22;x<800;x+=58)br+="M"+(x+6)+" 206V200Q"+(x+29)+" 184 "+(x+52)+" 200V206Z";
   let win="";for(let x=300;x<640;x+=9)if(r()<.7)win+='<rect x="'+x+'" y="'+f(R(137,147))+'" width="2" height="3" fill="#ffb347" opacity="'+R(.4,.9).toFixed(2)+'"'+(r()<.1?' class="hw" style="animation-delay:'+R(0,6).toFixed(1)+'s"':'')+'/>';
   return [["#140a06","#4a1f0c","#f7931a"],stars(22,70)+glow("g1",460,150,320,110,"#ffa53a",.5)+'<circle cx="300" cy="58" r="20" fill="#ffcf8a" opacity=".85"/><text x="300" y="66" text-anchor="middle" font-size="22" font-weight="700" font-family="Inter,system-ui,sans-serif" fill="#7a3a06" opacity=".55">₿</text>'+
    '<path d="M0 220V178Q200 160 380 153Q560 149 800 174V220Z" fill="#2a1208"/><path d="M290 158V132H420V110H425L429 52L433 110H437L441 60L445 110H474V70L487 26L500 70V110H522V132H650V158Z" fill="#1a0a04"/>'+win+water(192,"#5a2508","#120703")+refl(194,18,["#ffb347"],0,800)+'<path fill-rule="evenodd" d="'+br+'" fill="#120703"/><path d="M648 184V146H672V184ZM644 148L660 114L676 148Z" fill="#120703"/>']},
  ethprague27:()=>{let rf="",wn="",x=0;while(x<800){const w=R(24,40),h=R(22,50);if(x<462||x>522){rf+="M"+f(x)+" 206V"+f(206-h)+"L"+f(x+w/2)+" "+f(206-h-R(10,18))+"L"+f(x+w)+" "+f(206-h)+"V206Z";for(let i=0;i<3;i++)if(r()<.5)wn+='<rect x="'+f(x+R(4,w-6))+'" y="'+f(206-R(6,h-4))+'" width="2" height="3" fill="#ffd27a" opacity="'+R(.4,.9).toFixed(2)+'"'+(r()<.1?' class="hw" style="animation-delay:'+R(0,6).toFixed(1)+'s"':'')+'/>'}x+=w+R(0,4)}
   const sp=(x,y,h,w)=>"M"+x+" "+y+"L"+(x+w/2)+" "+(y-h)+"L"+(x+w)+" "+y+"Z";
   return [["#06121a","#0f2f45","#3aa6a0"],stars(70,120)+'<path d="M360 22L338 60L360 72L382 60ZM338 66L360 96L382 66" stroke="#9fe8e0" stroke-width=".9" fill="none" opacity=".45"/><g fill="#d9fffa" opacity=".8"><circle cx="360" cy="22" r="1.6"/><circle cx="338" cy="60" r="1.4"/><circle cx="382" cy="60" r="1.4"/><circle cx="360" cy="72" r="1.2"/><circle cx="360" cy="96" r="1.4"/></g>'+glow("g1",250,40,40,40,"#e8fff8",.6)+'<circle cx="250" cy="40" r="11" fill="#e8fff8"/>'+glow("g2",494,190,200,90,"#3fd1c4",.4)+
    '<path d="M486 206V124L493 112L500 124V206Z'+sp(484,124,20,18)+'" fill="#061520"/><path d="M468 206V92H486V206ZM500 206V92H518V206Z'+sp(467,94,48,20)+sp(499,94,48,20)+sp(464,100,18,6)+sp(483,100,18,6)+sp(496,100,18,6)+sp(515,100,18,6)+'" fill="#061520"/><path d="'+rf+'" fill="#0c2533"/>'+wn+'<rect y="204" width="800" height="16" fill="#05101a"/>']},
  bitcoin27:()=>{let tr="";for(let x=0;x<800;x+=16)tr+="M"+x+" 188L"+(x+8)+" 174L"+(x+16)+" 188";
   const neon=[[604,150,"#ff5fa2"],[638,156,"#5ee6f7"],[690,148,"#ffd166"],[724,154,"#ff5fa2"]] /* 10-dic (CEO 🔁 #292): all 4 right of the phone crop (x≈216–584) so none crosses the date on a 390 phone */.map(([x,y,c],i)=>'<rect x="'+x+'" y="'+y+'" width="6" height="24" rx="1.5" fill="#140904" stroke="'+c+'" stroke-width="1.1" opacity=".95"'+(i%2?' class="hw" style="animation-delay:'+(i*1.7).toFixed(1)+'s"':'')+'/>'+[0,1,2,3].map(j=>'<rect x="'+(x+2)+'" y="'+(y+3+j*5)+'" width="2" height="2.6" fill="'+c+'" opacity=".8"/>').join("")).join("")+
    '<g opacity=".95" transform="translate(300 -6)"><path d="M262 176c-7 0-10-5-8-10 1.5-3.5 5-4 6-7 .8-2.4 4-3 5.6-.8 1.3 1.8 4.8 2 5.6 5 .9 3.4-1.4 6-4 7-1.6.7-2.8 5.8-5.2 5.8Z" fill="none" stroke="#ffd166" stroke-width="1.3"/><path d="M266 160l9-24" stroke="#ffd166" stroke-width="1.3"/><circle cx="263" cy="168" r="1.6" fill="#ffd166"/></g>';
   return [["#120a05","#3d1d0a","#e2733a"],stars(24,70)+'<g class="hbeam"><path d="M300 220L250 0H290Z" fill="#ffd9a8" opacity=".07"/><path d="M620 220L640 0H690Z" fill="#ffd9a8" opacity=".06"/></g>'+glow("g1",480,200,330,100,"#ff9a4a",.45)+city(0,800,190,16,62,"#1f1008","#ffc477",3,x=>.7+.5*(1-Math.abs(x-480)/480))+
    '<path d="M480 190V78L484 26L488 64Q500 58 512 64L516 26L520 78V190Z" fill="#140904"/><path d="M490 90V186M500 88V186M510 90V186" stroke="#ffc477" stroke-width=".8" opacity=".35" stroke-dasharray="2 4"/>'+water(192,"#3a1a08","#0c0602")+refl(194,16,["#ffb066"],0,800)+'<rect y="186" width="800" height="4" fill="#140904"/><path d="'+tr+'M0 174H800" stroke="#140904" stroke-width="1.6" fill="none"/>'+neon]},
  breakpoint27:()=>{defs+='<linearGradient id="hsol'+k+'" gradientUnits="userSpaceOnUse" x1="180" y1="0" x2="680" y2="0"><stop offset="0" stop-color="#9945ff"/><stop offset=".55" stop-color="#43b4ca"/><stop offset="1" stop-color="#14f195"/></linearGradient>';const SOL="url(#hsol"+k+")";
   const tw=x=>'<path d="M'+(x-11)+' 182V48H'+(x-5)+'V182ZM'+(x+5)+' 182V48H'+(x+11)+'V182Z" fill="'+SOL+'"/><path d="M'+(x-11)+' 52H'+(x+11)+'V57H'+(x-11)+'ZM'+(x-11)+' 84H'+(x+11)+'V88H'+(x-11)+'ZM'+(x-11)+' 116H'+(x+11)+'V120H'+(x-11)+'ZM'+(x-11)+' 146H'+(x+11)+'V150H'+(x-11)+'Z" fill="#0b0a1f" opacity=".35"/>';
   return [["#0b0a1f","#3b1f73","#1fa58a"],stars(40,100)+glow("g1",620,190,280,80,"#14f195",.35)+glow("g2",260,60,260,80,"#9945ff",.35)+'<path d="M0 220V146Q120 104 250 146Q290 160 330 176V220Z" fill="#1a1040"/><path d="M560 178Q680 160 800 150V220H560Z" fill="#160e36"/>'+water(178,"#16234a","#060a1a")+refl(180,22,["#9945ff","#14f195"],0,800)+
    susp(300,560,50,168,SOL,tw)+'<g class="hfog"><ellipse cx="200" cy="166" rx="230" ry="12" fill="#fff" opacity=".07"/><ellipse cx="640" cy="160" rx="260" ry="10" fill="#fff" opacity=".06"/></g>']},
  token2049sg27:()=>{const tree=(x,h)=>{const y=190-h;let s='<path d="M'+(x-2.5)+' 190L'+(x-1.2)+" "+y+"H"+(x+1.2)+"L"+(x+2.5)+' 190Z" fill="#2a0f3a"/><path d="M'+(x-20)+" "+(y-2)+"Q"+x+" "+(y-14)+" "+(x+20)+" "+(y-2)+'" stroke="#ff5fd2" stroke-width="2" fill="none" opacity=".85"/>';for(let i=-3;i<=3;i++)s+='<path d="M'+x+" "+(y+8)+"L"+(x+i*6.5)+" "+(y-5+Math.abs(i))+'" stroke="#ff9ee6" stroke-width=".7" opacity=".55"/>';return s};
   return [["#0a0716","#3a1450","#ff6b6b"],stars(22,70)+glow("g1",510,170,330,100,"#ff7a7a",.4)+city(0,800,182,12,52,"#200b2e","#ffd1a8",2)+
    '<path d="M440 182L444 80H462L460 182ZM498 182L500 78H520L520 182ZM556 182L558 80H578L582 182Z" fill="#150820"/><path d="M424 74Q510 64 612 70L614 77Q510 72 424 82Z" fill="#150820"/><path d="M426 76Q510 67 610 72" stroke="#ffd1a8" stroke-width=".8" opacity=".6" fill="none"/>'+glow("g2",280,160,90,60,"#c026d3",.4)+tree(246,66)+tree(282,88)+tree(318,58)+water(182,"#2c0f3c","#08040e")+refl(184,24,["#ffd1a8","#ff5fd2"],180,700)]},
  devcon9:()=>{ /* 10-dic (CEO 🔁 #292): tram 28 moved onto the right hill (x≈606–658), out of the phone crop (x≈216–584) where it covered the date */let hs="";const pc=["#e98f8a","#e9c27a","#8fc9bd","#a995d8","#f0b48c"];let x=150;while(x<430){const w=R(10,18),y=R(132,168)+(x-150)*.06;hs+='<rect x="'+f(x)+'" y="'+f(y)+'" width="'+f(w)+'" height="'+f(184-y)+'" fill="'+pc[Math.floor(r()*5)]+'" opacity=".38"/><path d="M'+f(x-1)+" "+f(y)+"L"+f(x+w/2)+" "+f(y-5)+"L"+f(x+w+1)+" "+f(y)+'Z" fill="#c4523a" opacity=".55"/>';x+=w+R(1,4)}
   return [["#1a1430","#6a3f7e","#f6b98a"],stars(16,50)+glow("g1",560,160,250,100,"#ffd9b0",.55)+'<circle cx="560" cy="162" r="30" fill="#ffe3bf"/><path d="M0 220V150Q90 118 200 128Q330 140 440 176V220Z" fill="#3a2340"/>'+hs+'<path d="M600 220V170Q690 130 800 140V220Z" fill="#3a2340"/><path d="M694 140V112H690V106H706V112H702V140Z" fill="#2a1830"/><path d="M688 110H708" stroke="#2a1830" stroke-width="3"/>'+water(180,"#5b3a5e","#160d1e")+refl(182,20,["#ffd2a6","#e98f8a"],200,760)+
    '<g transform="translate(-118 0)"><path d="M612 184V160H616V154H620V160H626V154H630V160H636V154H640V160H646V154H650V160H654V184Z" fill="#2a1830"/><path d="M621 160V124H617V118H621V114H625V118H629V114H633V118H637V114H641V118H645V124H641V160Z" fill="#2a1830"/><path d="M624 114L631 98L638 114Z" fill="#2a1830"/><path d="M613 156V150H619V156ZM649 156V150H655V156Z" fill="#2a1830"/><rect x="629" y="130" width="4" height="7" rx="2" fill="#ffd2a6" opacity=".7"/><rect x="629" y="144" width="4" height="7" rx="2" fill="#ffd2a6" opacity=".5"/></g>'+
    '<g transform="translate(300 -10) rotate(-4 330 176)"><path d="M332 160V148M330 148H346" stroke="#2a1830" stroke-width="1.2"/><rect x="306" y="160" width="52" height="20" rx="4" fill="#f2c230"/><rect x="306" y="160" width="52" height="3.5" rx="1.75" fill="#fff4cf" opacity=".85"/><rect x="310" y="166" width="44" height="6.5" rx="1.5" fill="#3a2340"/><g fill="#ffe7a3" opacity=".9"><rect x="312" y="167.5" width="7" height="3.5"/><rect x="322" y="167.5" width="7" height="3.5"/><rect x="332" y="167.5" width="7" height="3.5"/><rect x="342" y="167.5" width="7" height="3.5"/></g><rect x="306" y="176" width="52" height="2.2" fill="#c98c12"/><text x="352" y="164.6" font-size="4.4" font-weight="800" font-family="Inter,system-ui,sans-serif" fill="#3a2340" text-anchor="end">28</text><circle cx="316" cy="181" r="2.6" fill="#1a0f1e"/><circle cx="348" cy="181" r="2.6" fill="#1a0f1e"/></g>'+
    '<g class="hwv" stroke="#2a1830" stroke-width="1.3" fill="none" stroke-linecap="round"><path d="M470 96q5-5 10 0q5-5 10 0"/><path d="M506 112q4-4 8 0q4-4 8 0"/><path d="M438 122q3-3 6 0q3-3 6 0"/></g>']}
 };
 const sc=SC[e.id]?SC[e.id]():[["#121226","#2c2463","#3d5fc4"],stars(46,120)+ridge(180,40,60,"#1a1542",0)];
 return '<svg class="hsc" viewBox="0 0 800 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="hs'+k+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+sc[0][0]+'"/><stop offset=".6" stop-color="'+sc[0][1]+'"/><stop offset="1" stop-color="'+sc[0][2]+'"/></linearGradient>'+defs+'</defs><rect width="800" height="220" fill="url(#hs'+k+')"/>'+sc[1]+'</svg><span class="htk">'+TKSVG+'</span>'}
function heroPaint(e){const h=$("evHero");if(!h||h.dataset.ev===e.id)return;h.dataset.ev=e.id;document.documentElement.style.setProperty("--evc",HACC[e.id]||"124,108,255");$("evArt").innerHTML=heroArt(e);$("evKick").textContent=(e.sideOnly?"Side events":"Tickets & side events")+" · "+e.city}
function offerLine(l){const o=l.offer;if(!o||o.by!==ME)return "";if(o.st==="pending")return '<div class="offl"><i class=i-clock></i> Your offer '+usd(o.amt)+' · waiting for seller</div>';if(o.st==="accepted")return '<div class="offl" style="border-color:#1f4b45"><i class=i-ok></i> Offer accepted · '+usd(o.amt)+'</div>';if(o.st==="countered")return '<div class="offl"><i class=i-undo></i> Seller counters '+usd(o.ctr)+'<button class="btn useqr" data-ctr="'+l.id+'">Accept</button></div>';return ""}
function cardHtml(l,showEv){const sd=l.kind==="qr"?side(l.ev,l.side):null,e=ev(l.ev);const mine=l.seller===ME;const acc=l.offer&&l.offer.st==="accepted"&&l.offer.by===ME;const fv=!!S.fav[l.id];const st=stubOf(l);
 const sampleTag='<span class="smpt">Sample</span>';
 return '<article class="card lst tkt '+(l.kind==="qr"?'q':'t')+'" data-lst="'+l.id+'" aria-label="'+title(l)+', '+usd(ep(l))+'"><div class="stub" aria-hidden="true"><span class="mo">'+st.mo+'</span><span class="dd">'+st.dd+'</span><span class="hh">'+st.hh+'</span></div><div class="tbody"><div class="top"><div class="ttl"><h3>'+title(l)+(sd?sampleTag:'')+'</h3><div class="small mut">'+(showEv?e.name+' · ':'')+(sd?sd.host+' · '+sd.place:showEv?evWhere(e):e.city+(e.venue?' · '+e.venue:''))+'</div></div>'+(mine?'':'<button class="fav'+(fv?' on':'')+'" data-fav="'+l.id+'" aria-pressed="'+fv+'" aria-label="'+(fv?'Remove from saved':'Save')+'"><i class=i-heart'+(fv?'f':'')+'></i></button>')+'</div><div class="meta">'+kindTag(l)+'<span class="small mut">'+ago(lago(l))+'</span></div>'+(showEv?'':sellerHtml(l.seller,1))+offerLine(l)+
 '<div class="buyrow"><div class="pr"><div class="price">'+usd(ep(l))+'</div></div>'+(mine?'<button class="btn sec" disabled>Your listing</button>':'<button class="btn" data-buy="'+l.id+'">Buy'+(acc?' at '+usd(l.offer.amt):'')+'</button>')+'</div></div></article>'}
let NOTE_OPEN=false;
// 8-dic (feedback 18e18e11 + 239e1520) · event bar: each event as a small card like the side events (date, name, city · listings),
// in a strip that moves: drag with the mouse (with inertia), arrows on wide screens, fades on the side that has more, and the
// picked event glides to the middle. prefers-reduced-motion: no glide, no inertia, no hint.
const EVRM=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function evBarH(){const t=$("evTabs");if(!t)return;const cn={};S.listings.forEach(l=>{if(vis(l))cn[l.ev]=(cn[l.ev]||0)+1});
 const k=EVENTS.map(x=>x.id+":"+(cn[x.id]||0)).join(",")+"|"+S.ev;if(t.dataset.k===k){evBarHint();return}const first=!t.dataset.k;t.dataset.k=k;
 t.innerHTML=EVENTS.map(x=>{const n=cn[x.id]||0,on=x.id===S.ev;return '<span class="tab evt'+(on?' on':'')+'" role="tab" tabindex="'+(on?0:-1)+'" aria-selected="'+on+'" data-e="'+x.id+'"><span class="edt" aria-hidden="true"><span>'+dMo(x.start)+'</span><b>'+dDay(x.start)+'</b></span><span class="eci"><b>'+x.name+'</b><span class="vh">, '+x.dates+', </span><small>'+x.city+(n?' · '+n+' for sale':'')+'</small></span></span>'}).join("");
 const mv=t.dataset.ev!==S.ev;t.dataset.ev=S.ev;evBarInit();requestAnimationFrame(()=>{if(document.body.classList.contains("onbon"))return; /* measured when the welcome closes (onbGo): reading it now would lay out the hidden page */if(mv)evBarCenter(first);evBarEdges();evBarHint()})}
function evBarEdges(){const t=$("evTabs"),b=$("evBar");if(!t||!b)return;const mx=t.scrollWidth-t.clientWidth;b.classList.toggle("ml",t.scrollLeft>4);b.classList.toggle("mr",t.scrollLeft<mx-4)}
function evBarCenter(now){const t=$("evTabs"),o=t&&t.querySelector(".evt.on");if(!o)return;const x=Math.max(0,Math.min(t.scrollWidth-t.clientWidth,o.offsetLeft-t.offsetLeft-(t.clientWidth-o.offsetWidth)/2));if(Math.abs(t.scrollLeft-x)<2)return;t.scrollTo({left:x,behavior:now||EVRM()?"auto":"smooth"})}
let EVHINT=false;
function evBarHint(){const t=$("evTabs"),ob=$("onbRoot");if(EVHINT||!t||EVRM()||!t.clientWidth||t.scrollWidth<=t.clientWidth+8||(ob&&ob.innerHTML))return;EVHINT=true;try{if(sessionStorage.getItem("evHint"))return;sessionStorage.setItem("evHint","1")}catch(_){}
 // a re-render of the bar (counts arriving) during the nudge cancels the way back, and the bar stayed 56 px off with the chosen event cut and its date hidden (320 px, first visit) → after the nudge, snap back if no one touched the bar
 const s=t.scrollLeft;let me=false;const u=()=>{me=true};["pointerdown","keydown","wheel"].forEach(n=>t.addEventListener(n,u,{once:true,passive:true}));const fix=()=>{if(!me&&Math.abs(t.scrollLeft-s)>2)t.scrollTo({left:s})};
 setTimeout(()=>{t.scrollTo({left:s+56,behavior:"smooth"});setTimeout(()=>{t.scrollTo({left:s,behavior:"smooth"});setTimeout(fix,900);setTimeout(fix,2000)},520)},700)}
function evBarInit(){const t=$("evTabs"),b=$("evBar");if(!t||!b||b.dataset.on)return;b.dataset.on="1";
 t.addEventListener("scroll",evBarEdges,{passive:true});addEventListener("resize",evBarEdges);
 b.querySelectorAll("[data-evs]").forEach(a=>a.addEventListener("click",e=>{e.stopPropagation();t.scrollBy({left:+a.dataset.evs*Math.max(160,t.clientWidth*.7),behavior:EVRM()?"auto":"smooth"})}));
 // vertical mouse wheel scrolls the strip sideways (only when it can move that way)
 t.addEventListener("wheel",e=>{if(Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;const mx=t.scrollWidth-t.clientWidth;if(mx<=0||(e.deltaY<0&&t.scrollLeft<=0)||(e.deltaY>0&&t.scrollLeft>=mx))return;e.preventDefault();t.scrollLeft+=e.deltaY},{passive:false});
 // mouse drag with inertia (touch already scrolls natively with momentum); a drag never counts as a click on an event
 let d=null,raf=0,moved=false;
 t.addEventListener("pointerdown",e=>{if(e.pointerType!=="mouse"||e.button!==0)return;cancelAnimationFrame(raf);d={x:e.clientX,s:t.scrollLeft,lx:e.clientX,lt:performance.now(),v:0};moved=false});
 addEventListener("pointermove",e=>{if(!d)return;const dx=e.clientX-d.x;if(!moved&&Math.abs(dx)<5)return;if(!moved){moved=true;t.classList.add("drag")}t.scrollLeft=d.s-dx;const now=performance.now(),dt=now-d.lt;if(dt>0)d.v=.8*((d.lx-e.clientX)/dt)+.2*d.v;d.lx=e.clientX;d.lt=now});
 addEventListener("pointerup",()=>{if(!d)return;let v=d.v*16;d=null;t.classList.remove("drag");if(!moved||EVRM())return;const step=()=>{if(Math.abs(v)<.4)return;t.scrollLeft+=v;v*=.94;raf=requestAnimationFrame(step)};raf=requestAnimationFrame(step)});
 t.addEventListener("click",e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false}},true);
 // keyboard: arrows move between events (tablist pattern)
 t.addEventListener("keydown",e=>{const a=[...t.querySelectorAll(".evt")],i=a.indexOf(document.activeElement);if(i<0)return;let j=e.key==="ArrowRight"?i+1:e.key==="ArrowLeft"?i-1:e.key==="Home"?0:e.key==="End"?a.length-1:-2;if(j===-2){if(e.key==="Enter"||e.key===" "){e.preventDefault();a[i].click()}return}e.preventDefault();j=Math.max(0,Math.min(a.length-1,j));a[j].focus();a[j].scrollIntoView({inline:"nearest",block:"nearest",behavior:EVRM()?"auto":"smooth"})})}
function renderMarket(){
 const e=ev(S.ev),F=S.f;$("evTitle").textContent=e.name;$("evMeta").innerHTML=evMetaH(e);heroPaint(e);
 evBarH();
 if(e.sideOnly&&S.kind!=="qr")S.kind="qr";
 const noSides=!e.sideOnly&&!(e.sides||[]).length;if(noSides&&S.kind==="qr")S.kind="all"; // no side events in the catalogue yet: no "Side events" tab
 const all=S.listings.filter(l=>l.ev===S.ev&&vis(l));
 if(e.sideOnly){const cnt={};all.forEach(l=>{cnt[l.side]=(cnt[l.side]||0)+1});const ss=e.sides.filter(x=>cnt[x.id]).sort((a,b)=>a.time.localeCompare(b.time));
  $("evSides").innerHTML=!ss.length?'':'<div class="sohd"><h2>Side events with QRs</h2><button class="lnk" data-sonote="1" aria-expanded="'+NOTE_OPEN+'">'+(NOTE_OPEN?'Hide info':'Sample data \u00b7 info')+'</button></div>'+(NOTE_OPEN?'<div class="sonote" role="note"><i class=i-info></i><span><b>Side events only.</b> ETHDenver admission is free with registration on ethdenver.com, so Dentro doesn\'t resell main tickets here. Swap side-event QRs instead. <b>The side events below are sample data</b> (names like Superteam, EigenLayer, Circle, peaq or Base are placeholders) \u2014 ETHDenver 2027\'s real side-event calendar on Luma isn\'t published yet.</span></div>':'')+'<div class="sstrip">'+ss.map(x=>'<div class="sc'+(S.focus===x.id?' on':'')+'" role="button" tabindex="0" data-sfoc="'+x.id+'" aria-pressed="'+(S.focus===x.id)+'"><span class="sdt" aria-hidden="true"><span>'+dMo(x.day)+'</span><b>'+dDay(x.day)+'</b></span><span class="sci"><b>'+x.name+'</b><span class="vh">, '+dMo(x.day)+' '+dDay(x.day)+', </span><span class="small mut ell"><span class="smp">Sample</span> '+(x.time.split(" · ")[1]||x.time)+' · '+x.host+'</span><span class="vh">, </span><span class="n"><i class=i-qr></i>'+cnt[x.id]+' QR · '+x.going+' going</span></span></div>').join("")+'</div>'}
 else $("evSides").innerHTML="";
 if(document.activeElement!==$("mQ"))$("mQ").value=F.q;$("mSort").value=F.sort;
 $("kindTabs").innerHTML=(e.sideOnly?[["qr","<i class=i-qr></i> Side event QRs"]]:[["all","All"],["transfer","<i class=i-ticket></i> Tickets"]].concat(noSides?[]:[["qr","<i class=i-qr></i> Side events"]])).map(([k,n])=>'<span class="chip'+(S.kind===k?' on':'')+'" data-k="'+k+'">'+n+'</span>').join("")+(S.focus&&side(S.ev,S.focus)?'<span class="chip on" data-unfocus="1" aria-label="Remove filter">'+side(S.ev,S.focus).name+' <i class=i-x></i></span>':'');
 $("kindTabs").style.display=e.sideOnly&&!S.focus?"none":"";
 // a main ticket is good for every day of the event, so "Apr 21" also finds the General Admission tickets, not only that day's side-event QRs
 // last day = the end's date in UTC or in the event's time zone, whichever is earlier (an end at local midnight in Denver/NY/LA is already the next day in UTC: Breakpoint Sep 8–10 offered "Sep 11")
 const mainDays=[];if(!e.sideOnly&&e.start&&e.end){const eM=Date.parse(e.end)-1,lastD=[new Date(eM).toISOString().slice(0,10),new Date(eM).toLocaleDateString("en-CA",{timeZone:e.tz||"UTC"})].sort()[0];for(let t=Date.parse(e.start+"T00:00:00Z");new Date(t).toISOString().slice(0,10)<=lastD;t+=864e5)mainDays.push(new Date(t).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"}));}
 const onDay=(l,d)=>l.kind==="qr"?dayOf(side(l.ev,l.side))===d:mainDays.includes(d);
 const tiers=Object.keys(FACEV[S.ev]||{}),days=[...new Set([...bySide(e).map(dayOf),...mainDays])];
 // a shared link (?l=), the Map or a chat can switch the event without the event bar: a day, ticket type or side event picked on the previous event would hide every listing here ("0 results" with a stale "Mar 21" chip) → drop what this event doesn't have
 if(F.day!=="all"&&!days.includes(F.day))F.day="all";if(F.tier!=="all"&&!tiers.includes(F.tier))F.tier="all";if(S.focus&&!side(S.ev,S.focus))S.focus=null;
 // each option says how many listings of the open tab it has ("VIP · 0"), so nobody picks a type, day or price that only leads to "No matches"
 const base=all.filter(l=>(S.kind==="all"||l.kind===S.kind)&&(!S.focus||l.side===S.focus)),nOf=f=>base.filter(f).length;
 // 9-dic (feedback 7c814ae0) filter bar like OpenSea/StubHub: a Filters sheet (market.js) + quick chips · price range, type, day, trusted, collateral, saved
 if(F.pr!==undefined){const v=String(F.pr);delete F.pr;if(v==="any"){F.min="";F.max="any"}else if(/^\d*-\d*$/.test(v)){const p=v.split("-");F.min=p[0]==="0"?"":p[0];F.max=p[1]===""?"any":p[1]}}
 if(F.min===undefined||F.min===null)F.min="";if(F.max===undefined||F.max===null||F.max==="")F.max="any";
 const pLo=prInv(F)?F.max:F.min,pHi=prInv(F)?F.min:F.max,inPr=l=>(pLo===""||ep(l)>=+pLo)&&(pHi==="any"||ep(l)<=+pHi),prK=prKey(F);
 let fh='<select aria-label="Price" class="chip'+(prK!=="any"?' on':'')+'" data-f="pr"><option value="any">Any price</option>'+PRS.map(([k,n])=>{const p=k.split("-");return '<option value="'+k+'"'+(prK===k?' selected':'')+'>'+n+' · '+nOf(l=>ep(l)>=+(p[0]||0)&&(p[1]===""||ep(l)<=+p[1]))+'</option>'}).join("")+(prK!=="any"&&!PRS.some(p=>p[0]===prK)?'<option value="'+prK+'" selected>'+prLabel(F)+'</option>':'')+'</select>';
 if(S.kind!=="qr")fh+='<select aria-label="Ticket type" class="chip'+(F.tier!=="all"?' on':'')+'" data-f="tier"><option value="all">Ticket type</option>'+tiers.map(t=>'<option value="'+t+'"'+(F.tier===t?' selected':'')+'>'+t+' · '+nOf(l=>l.kind==="transfer"&&l.tier===t)+'</option>').join("")+'</select>';
 if(S.kind!=="transfer")fh+='<select aria-label="Day" class="chip'+(F.day!=="all"?' on':'')+'" data-f="day"><option value="all">Any day</option>'+days.map(d=>'<option value="'+d+'"'+(F.day===d?' selected':'')+'>'+d+' · '+nOf(l=>onDay(l,d))+'</option>').join("")+'</select>';
 fh+=[["trusted","<i class=i-shield></i>Trusted sellers"]].concat((window.SIDES_NET||{}).collateral?[["coll","<i class=i-lock></i>With collateral"]]:[]).concat([["saved","<i class=i-heart></i>Saved"]]).map(([k,n])=>'<span class="chip'+(F[k]?' on':'')+'" data-fx="'+k+'">'+n+'</span>').join("")+'<span class="fsep" aria-hidden="true"></span><span class="chip" data-alert="1"><i class=i-bell></i>Price alert'+((n=>n?' · '+n:'')(S.alerts.filter(a=>a.ev===S.ev).length))+'</span>';
 $("mFilters").innerHTML=fh;
 const nF=(S.kind!=="qr"&&F.tier!=="all")+(S.kind!=="transfer"&&F.day!=="all")+(prK!=="any")+!!F.trusted+!!F.saved+!!F.coll;
 if($("fBtn")){$("fBtn").innerHTML='<i class=i-sliders></i><span>Filters</span>'+(nF?'<b class="fcnt">'+nF+'</b>':'');$("fBtn").classList.toggle("on",!!nF);$("fBtn").setAttribute("aria-label","Filters"+(nF?", "+nF+" on":""))}
 const qw=fold(F.q).split(/\s+/).filter(Boolean);
 let ls=all.filter(l=>(S.kind==="all"||l.kind===S.kind)&&(!S.focus||l.side===S.focus)&&(F.tier==="all"||S.kind==="qr"||(l.kind==="transfer"&&l.tier===F.tier))&&(F.day==="all"||S.kind==="transfer"||onDay(l,F.day))&&inPr(l)&&(!F.trusted||trusted(l.seller))&&(!F.saved||S.fav[l.id])&&(!F.coll||!!(l.coll&&l.coll.usdc>0))&&(!qw.length||(h=>qw.every(w=>h.includes(w)))(fold(title(l)+" "+rep(l.seller).n+" "+(l.kind==="qr"?side(l.ev,l.side).host+" "+side(l.ev,l.side).place:l.tier)+" "+e.name+" "+e.city+" "+(e.venue||"")))));
 const SO={deal:(a,b)=>dealR(a)-dealR(b)||ep(a)-ep(b),asc:(a,b)=>ep(a)-ep(b),desc:(a,b)=>ep(b)-ep(a),new:(a,b)=>lago(a)-lago(b),soon:(a,b)=>when(a).localeCompare(when(b))||ep(a)-ep(b),trust:(a,b)=>topS(b.seller)-topS(a.seller)||salesN(b.seller)-salesN(a.seller)||ep(a)-ep(b),coll:(a,b)=>((b.coll&&+b.coll.usdc)||0)-((a.coll&&+a.coll.usdc)||0)||ep(a)-ep(b)};
 ls.sort(SO[F.sort]||SO.deal);
 window.MK={n:ls.length,tiers,days,nOf,prK,nF};
 // 9-dic (feedback 7c814ae0) Listings | Activity (sales, accepted offers and new listings, market.js) like OpenSea's Activity tab
 const act=F.view==="act";
 $("mView").innerHTML='<span class="mt'+(!act?' on':'')+'" role="tab" tabindex="0" aria-selected="'+!act+'" data-mv="list"><i class=i-ticket></i>Listings <b>'+ls.length+'</b></span><span class="mt'+(act?' on':'')+'" role="tab" tabindex="0" aria-selected="'+act+'" data-mv="act"><i class=i-chart></i>Activity</span>';
 // nothing listed yet: the two actions share one row (.ebr) and the note is compact on a phone (.ecmp) so both buttons sit above the tab bar
 // nothing listed for this event and no filter or search on: no chips, Filters, sort or "0 results" to fiddle with, so on a phone the "No tickets for sale yet" note sits right under the tabs instead of below the tab bar
 const bare=!all.length&&!nF&&!F.q;
 ["kindTabs","fBar","fActive"].forEach(id=>{const x=$(id);if(x){x.classList.toggle("offv",act);x.classList.toggle("offn",bare)}});
 if(act){if(window.renderActivity)renderActivity(e);else $("listings").innerHTML="";return}
 if(window.mkAfter)mkAfter(e,ls);
 // Saved on with nothing saved for this event: say so (not "No matches · try another search")
 const noSaved=F.saved&&!all.some(l=>S.fav[l.id]);
 // Nothing listed for this event at all: say so (not "No matches · try another search" when nobody searched); side-event-only events (ETHDenver) talk about QRs, not tickets
 const noneYet=!all.length&&!noSaved;
 // The event has listings, just none of the tab's kind (e.g. Side events with only tickets listed): say so and offer All, not "No matches · try another search"
 const noKind=all.length&&!noSaved&&S.kind!=="all"&&!e.sideOnly&&!all.some(l=>l.kind===S.kind),nAll=all.length;
 // Trusted sellers on and nobody selling here qualifies yet (10+ 👍, 90% positive): say what the badge means and offer everyone, not "No matches · try another search"
 const noTrusted=F.trusted&&!noSaved&&all.length&&!all.some(l=>trusted(l.seller));
 $("listings").innerHTML=ls.length?ls.map(l=>cardHtml(l)).join(""):'<div style="grid-column:1/-1">'+(noneYet&&!navigator.onLine?emptyH("info","You're offline","Listings for "+e.name+" show up here as soon as you're back online."):noneYet?(e.sideOnly?emptyH("qr","No side-event QRs yet","Nobody is selling a side-event QR for "+e.name+" yet. Set a price alert and we'll tell you when one shows up, or sell yours.",'<div class="ebr"><button class="btn sec" data-alert="1"><i class=i-bell></i>Price alert</button><a class="btn sec" href="#sell">Sell a QR</a></div>',0,"ecmp"):emptyH("ticket","No tickets for sale yet","Nobody is selling for "+e.name+" yet. Set a price alert and we'll tell you when one shows up, or sell yours.",'<div class="ebr"><button class="btn sec" data-alert="1"><i class=i-bell></i>Price alert</button><a class="btn sec" href="#sell">Sell a ticket</a></div>',0,"ecmp")):noKind?(B=>S.kind==="qr"?emptyH("qr","No side-event QRs yet","Nobody is selling a side-event QR for "+e.name+" yet. "+nAll+(nAll>1?" tickets are":" ticket is")+" listed under All.",B):emptyH("ticket","No tickets for sale yet","Only side-event QRs are listed for "+e.name+" so far. "+nAll+(nAll>1?" QRs are":" QR is")+" listed under All.",B))('<button class="btn sec" data-k="all">See all listings</button> <button class="btn sec" data-alert="1"><i class=i-bell></i>Price alert</button>'):noTrusted?emptyH("shield","No trusted sellers here yet","Trusted means 10+ thumbs up and at least 90% positive. Nobody selling for "+e.name+" has that yet. Every purchase is held by Dentro until it works at the door.",'<button class="btn sec" data-fx="trusted">Show all sellers</button>'):noSaved?emptyH("heart","Nothing saved yet","Tap the heart <i class=i-heart aria-hidden=true></i> on a listing to keep it here.",'<button class="btn sec" data-fclear="1">Show all listings</button>'):emptyH("search","No matches","Try another search or clear the filters.",'<button class="btn sec" data-fclear="1">Clear filters</button>'))+'</div>';
}
function openListing(id){const l=S.listings.find(x=>x.id===id); // 10-dic (CEO 🔁 PR #280, feedback 232b9268, C-22): the sheet shows only the price; fee and network charge are shown in the pay step
 // the list was refreshed while a sheet was open (sold, removed, samples swapped for real listings) and the card on screen is stale: say so and redraw, not a dead tap + JS error
 if(!l){toast("This listing isn't available anymore");if(!$("m").classList.contains("on")&&$("s-market").classList.contains("on"))renderMarket();return}
 const sd=l.kind==="qr"?side(l.ev,l.side):null,e=ev(l.ev);const g=grp(l),f=faceOf(l);const sp=spark(id,ep(l));const mine=l.seller===ME;
 let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+title(l)+'</h2><div class="small mut">'+e.name+(sd?' · '+sd.host+' · '+sd.time+' · '+sd.place:' · '+evWhere(e)+' · <span style="white-space:nowrap">'+e.dates+'</span>')+'</div>';
 h+='<div class="pblk" style="justify-content:space-between"><div class="price" style="font-size:34px">'+usd(ep(l))+'</div></div><div style="margin-top:8px">'+kindTag(l)+'</div>';
 h+='<div style="margin-top:12px">'+(f?'<div class="row"><span>Face value</span><span class="m">'+usd(f)+'</span></div>':'')+'<div class="row"><span>Typical price</span><span class="m">'+(g.med?usd(Math.round(g.med)):'—')+'</span></div><div class="row"><span>Listed</span><span>'+ago(lago(l))+'</span></div>'+(sd?'<div class="row"><span>Going</span><span class="m">'+sd.going+'</span></div>':'')+'</div>';
 h+='<label>Price history · 14 days</label>'+sp.svg;
 h+='<div class="card" style="margin-top:10px;padding:12px">'+sellerHtml(l.seller)+'<div class="small mut" style="margin-top:6px">'+(mine?'':trustH(l.seller))+'</div></div>';
 h+='<div class="lock" style="margin-top:10px"><i class=i-lock></i> <span>Seller is paid only when it works at the door.</span></div>'+offerLine(l);
 h+=l.sold?soldH(l):mine?'<button class="btn sec" style="width:100%;margin-top:12px" data-lshare="'+id+'"><i class=i-share></i>Share this listing</button>'+rmH(l):'<div class="acts2" style="margin-top:12px;grid-template-columns:1fr auto 48px 48px"><button class="btn" data-buy="'+id+'">Buy'+(l.offer&&l.offer.by===ME&&l.offer.st==="accepted"?' at '+usd(l.offer.amt):'')+'</button><button class="btn sec" data-offer="'+id+'">Make offer</button><button class="fav'+(S.fav[id]?' on':'')+'" data-fav="'+id+'" aria-pressed="'+!!S.fav[id]+'" aria-label="Save"><i class=i-heart'+(S.fav[id]?'f':'')+'></i></button><button class="fav" data-lshare="'+id+'" aria-label="Share this listing"><i class=i-share></i></button></div>';
 showM(h);$("mBody").dataset.lst=id}
let OFF=0;
// demo seller answers a pending offer: ≥ 90% is accepted, lower gets a counter halfway. Only the offer it was asked about (a newer one replaced it → that one has its own timer)
function answerOffer(id,o){const l=S.listings.find(x=>x.id===id);if(!l||l.offer!==o||o.st!=="pending")return;if(o.amt>=l.price*.9){o.st="accepted";toast("<i class=i-ok></i> "+rep(l.seller).n+" accepted your offer")}else{o.st="countered";o.ctr=Math.round((o.amt+l.price)/2);toast("<i class=i-undo></i> "+rep(l.seller).n+" sent a counter offer")}save();if(!$("m").classList.contains("on"))route()}
// an offer you already made shows up here: an accepted one is a deal (no form that would silently replace it with a new pending offer), a pending/countered one is prefilled and says it gets replaced
function openOffer(id){const l=S.listings.find(x=>x.id===id);const o=l.offer&&l.offer.by===ME?l.offer:null;OFF=OFF||(o&&o.st==="pending"?o.amt:Math.round(l.price*.9));
 const hd='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Make an offer</h2><div class="small mut">'+title(l)+' · listed at '+usd(l.price)+'</div>';
 if(o&&o.st==="accepted")return showM(hd+'<div class="offl" style="border-color:#1f4b45;margin-top:12px"><i class=i-ok></i> '+rep(l.seller).n+' accepted '+usd(o.amt)+'</div><div class="small mut" style="margin-top:8px">The deal stands · you pay '+usd(o.amt)+' + fee when you buy.</div><button class="btn" style="width:100%;margin-top:12px" data-buy="'+id+'">Buy at '+usd(o.amt)+'</button>');
 const nt=o&&o.st==="pending"?'<div class="small mut" style="margin-top:8px">Sending replaces your pending offer of '+usd(o.amt)+'.</div>':o&&o.st==="countered"?'<div class="offl" style="margin-top:12px"><i class=i-undo></i> Seller counters '+usd(o.ctr)+'<button class="btn useqr" data-ctr="'+id+'" aria-label="Accept counter offer of '+usd(o.ctr)+'">Accept</button></div><div class="small mut" style="margin-top:8px">Or send a new offer instead:</div>':'';
 showM(hd+nt+'<label for="offIn">Your offer (USD)</label><input id="offIn" type="text" min="0.01" step="0.01" inputmode="decimal" enterkeyhint="send" value="'+OFF+'"><div class="chips">'+[5,10,15,20].map(p=>'<span class="chip" data-oq="'+Math.round(l.price*(1-p/100))+'">−'+p+'% · '+usd(Math.round(l.price*(1-p/100)))+'</span>').join("")+'</div><div class="small mut">Seller has 24h to answer. You only pay if they accept.</div><button class="btn" style="width:100%;margin-top:12px" data-offgo="'+id+'">Send offer</button>')}
let AN={mail:true,tg:false};
function alMatch(w){return S.alerts.find(a=>a.ev===S.ev&&a.w===w)}
function alChan(a){return [a.mail?"Email":"",a.tg?"Telegram"+(a.tgh?" "+escH(a.tgh):""):""].filter(Boolean).join(" + ")}
function alTgDef(){const a=S.alerts.find(x=>x.tgh);if(a)return a.tgh;const w=Object.values(S.want||{}).find(x=>x&&x.tg);return w?w.tg:""}
function openAlert(){const e=ev(S.ev);const tiers=Object.keys(FACEV[S.ev]||{});const mine=S.alerts.filter(a=>a.ev===S.ev),cur=mine[mine.length-1]; // #alerts: reopening shows your alert, not a blank form
 if(cur){AN={mail:!!cur.mail,tg:!!cur.tg}}const sel=w=>(cur&&cur.w===w)?' selected':'';
 let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Price alert</h2><div class="small mut">'+e.name+'</div><label for="alW">Ticket</label><select id="alW"><option'+sel("Any ticket")+'>Any ticket</option>'+tiers.map(t=>'<option'+sel(t)+'>'+t+'</option>').join("")+'<option'+sel("Any side event QR")+'>Any side event QR</option></select><label for="alP">Tell me when one is listed under (USD)</label><input id="alP" type="text" min="0.01" step="0.01" inputmode="decimal" enterkeyhint="done" value="'+(cur?cur.p:200)+'"><label id="alNL">Notify me by</label><div class="seg" role="group" aria-labelledby="alNL"><div data-an="mail" class="'+(AN.mail?'on':'')+'"><b><i class=i-mail></i> Email</b></div><div data-an="tg" class="'+(AN.tg?'on':'')+'"><b><i class=i-send></i> Telegram</b></div></div><div id="alTgW"'+(AN.tg?'':' hidden')+'><label for="alTg">Your Telegram @</label><input id="alTg" type="text" placeholder="@yourname" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" value="'+escH((cur&&cur.tgh)||alTgDef())+'"></div><button class="btn" style="width:100%;margin-top:12px" data-algo="1">'+(cur?'Update alert':'Set alert')+'</button>';
 if(S.alerts.length)h+='<label>Your alerts</label>'+S.alerts.map((a,i)=>'<div class="row" style="align-items:center"><span>'+a.w+' · '+ev(a.ev).name+(alChan(a)?'<br><span class="small mut">'+alChan(a)+'</span>':'')+'</span><span><span class="m">< '+usd(a.p)+'</span> <button class="lnk" style="margin-left:8px" data-aldel="'+i+'" aria-label="Remove alert: '+a.w+' under '+usd(a.p)+'">Remove</button></span></div>').join("");
 showM(h)}
function openBuy(id,step){
 const l=S.listings.find(x=>x.id===id);if(!l||l.sold){closeM();return toast("This ticket was just sold")}const bc=buyCost(ep(l)),fee=bc.fees,tot=bc.tot;
 let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+title(l)+'</h2><div class="small mut">'+ev(l.ev).name+'</div>';
 if(!step){
  h+='<div style="margin-top:14px"><div class="row"><span>Price</span><span class="m">'+usd(ep(l))+'</span></div><div class="row"><span>Fees</span><span class="m">'+usdx(fee)+'</span></div><div class="row t"><span>Total</span><span class="m">'+usdx(tot)+' USDC</span></div></div><details class="small mut" style="margin-top:6px"><summary>Details</summary>Fees = Dentro fee 2.5% ('+usdx(bc.fee)+') + '+usdx(bc.net)+' network. The total already includes them.</details>';
  h+='<div class="lock" style="margin:12px 0"><i class=i-lock></i> <span>'+(l.kind==="transfer"?'Ticket already held by Dentro. Unlocks in the app when you pay.':'QR unlocks in the app when you pay.')+' Seller is paid only when the QR works.</span></div>';
  h+='<button class="btn" style="width:100%" data-pay="'+id+'">Continue</button>';
 } else {
  const b=S.user.bal;
  h+='<div style="margin-top:14px"><div class="row"><span>Total</span><span class="m">'+usdx(tot)+' USDC</span></div><div class="row"><span>Your wallet</span><span class="m">'+usd(b)+' USDC</span></div></div>';
  if(b>=tot)h+='<button class="btn" style="width:100%;margin-top:14px" data-confirm="'+id+'">'+(IOS?'<i class=i-face></i>':'<i class=i-finger></i>')+'Pay '+usdx(tot)+' with '+BIO+'</button>';
  else h+='<label for="tuAddr">Top up · send USDC (Solana) to your wallet</label><div class="chatbar" style="margin-top:0"><textarea id="tuAddr" class="addr" rows="2" readonly autocomplete="off" spellcheck="false">'+escH(S.user.wallet||"")+'</textarea><button class="btn sec" data-cpw="tuAddr" aria-label="Copy wallet address">Copy</button></div><div class="small mut" style="margin-top:6px">Missing '+usdx(tot-b)+'. Detected automatically.</div><button class="btn demo" style="width:100%;margin-top:12px" data-topup="'+id+'">Demo · deposit arrived</button>';
 }
 showM(h);$("mBody").dataset.l=id;
}
// feeB/feeN = same integer math as the buy sheet (buyCost), so the demo charges exactly the Total it showed
function newOrder(l,buyer){const p=buyer===ME?ep(l):l.price,bc=buyCost(p);return {id:"O"+Date.now().toString().slice(-6),listing:l.id,buyer,seller:l.seller,price:p,feeB:bc.fee,feeN:bc.net,feeS:p*FEE_S,state:"unlocked",chat:[],at:Date.now(),tx:genSig()}}
function createOrder(id){
 const l=S.listings.find(x=>x.id===id);if(!l||l.sold){closeM();return toast("This ticket was just sold")}const o=newOrder(l,ME);S.user.bal=Math.round((S.user.bal-buyCost(o.price).tot)*1e6)/1e6;
 l.sold=true;S.orders.unshift(o);S.role="buyer";save();document.querySelectorAll("[data-r]").forEach(x=>x.classList.toggle("on",x.dataset.r==="buyer"));closeM();toast("Paid · ticket unlocked");location.hash="#orders/"+o.id;
}
// Order timeline (#39): the four escrow steps in plain words, shared by demo and real orders (real.js reuses openOrder).
const STEPS=[["paid","Paid · money held by Dentro","The seller can't touch it yet."],["unlocked","Ticket unlocked in the app","Your QR is ready below."],["door","Event day","Show the QR at the door. Something wrong? Tap ⚠️ Report a problem until 24\u00a0h after the event."],["released","Seller paid","Money released from the escrow."]];
const STEP_IDX={unlocked:2,ask:2,issue:2,dispute:2,released:4,refunded:2};
const stepOf=o=>Math.min(STEP_IDX[o.state]??1,3)+1;
const txSig=o=>{const s=(o.sigs&&o.sigs[0]&&o.sigs[0].sig)||o.tx||"";return /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(s)?s:""};
// a step's state is only a coloured dot: say it to screen readers too (hidden "Done:", aria-current on the step in progress)
function tlLi(c,inner){return '<li class="'+c+'"'+(/\bnow\b/.test(c)?' aria-current="step"':'')+'>'+(/\bdone\b/.test(c)?'<span class="vh">Done: </span>':'')+inner+'</li>'}
function timelineH(o,buyer){const idx=STEP_IDX[o.state]??1,bad=["issue","dispute","refunded"].includes(o.state),sig=txSig(o);
 let h='<ul class="tl" aria-label="Order progress">';
 STEPS.forEach((s,i)=>{let c=i<idx?'done':i===idx?(bad?'bad now':'now'):'';let sub=i===idx||(i===0&&S.real)?s[2]:'';
  if(i===2&&!buyer&&i===idx&&!bad)sub="The buyer uses the QR at the door. You get paid automatically 24\u00a0h after the event, unless they report a problem.";
  if(i===0&&S.real)sub+=(NET.test?' <span class="tlb">Test · devnet</span>':'')+(sig?' <a href="https://explorer.solana.com/tx/'+sig+NET.q+'" target="_blank" rel="noopener">See on explorer <i class=i-ext></i></a>':'');
  h+=tlLi(c,s[1]+(sub?'<div class="tls">'+sub+'</div>':''))});
 if(o.state==="issue")h+='<li class="bad now">Problem reported · solving with seller<div class="tls">Money stays frozen until it\'s sorted out.</div></li>';
 if(o.state==="dispute")h+='<li class="bad now">Dentro stepped in · see the dispute below</li>';
 if(o.state==="refunded")h+=tlLi("bad done","Refunded to buyer");
 return h+'</ul>'}
const LABEL={unlocked:"Ready to use",issue:"Problem reported",dispute:"Dentro reviewing",released:"Completed",refunded:"Refunded"};
let CURO=null;
const dirUrl=ll=>IOS?'https://maps.apple.com/?daddr='+ll.join(","):'https://www.google.com/maps/dir/?api=1&destination='+ll.join(",");
const linkU=k=>'<a class="ul" href="#u/'+k+'">'+(k===ME?'you':rep(k).n)+'</a>';
function openOrder(oid){if(location.hash!=="#orders/"+oid){closeM();location.hash="#orders/"+oid;return}TH=null;CURO=oid;
 const o=S.orders.find(x=>x.id===oid);if(!o){location.hash="#orders";return}
 // the order decides the view, not the last tab: Back after switching to My tickets must not show your own sale as a purchase
 const own=o.seller===ME?"seller":o.buyer===ME?"buyer":null;if(own&&S.role!==own){S.role=own;save();document.querySelectorAll("[data-r]").forEach(x=>x.classList.toggle("on",x.dataset.r===own))}
 const l=S.listings.find(x=>x.id===o.listing);const buyer=S.role==="buyer";
 let h='<a href="#orders" class="back"><i class=i-left></i>'+(buyer?'Purchases':'Sales')+'</a><h1 style="margin:14px 0 2px">'+title(l)+'</h1><div class="small mut">'+ev(l.ev).name+' · order '+o.id+' · <b style="color:var(--tx)">'+LABEL[o.state]+'</b> · step '+stepOf(o)+' of 4</div>'+timelineH(o,buyer)+dispH(o);
 const net=o.price-o.feeS;
 const lk={released:['rel','<i class=i-ok></i> '+usdx(net)+' paid to seller'],issue:['dis','<i class=i-pause></i> Money frozen while you sort it out'],dispute:['dis','<i class=i-pause></i> Money frozen · Dentro reviewing'],refunded:['dis','<i class=i-undo></i> '+usdx(o.price+o.feeB)+' refunded to buyer']}[o.state]||['','<i class=i-lock></i> '+usd(o.price+o.feeB)+' locked by Dentro'];
 h+='<div class="lock '+lk[0]+'">'+lk[1]+'</div><div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">';
 if(buyer&&o.state!=="refunded")h+='<div style="text-align:center"><div class="qrshow" data-qr="'+o.id+'" style="cursor:pointer" aria-label="Your ticket QR · show full screen">'+(l.qr?'<img src="'+l.qr+'" alt="Your ticket QR" style="max-width:150px">':qrSvg())+'</div><div class="small mut">'+(o.state==="released"?'Used · kept here as your receipt':'Tap to show full screen at the door')+'</div><button class="btn sec useqr" style="margin-top:8px" data-qr="'+o.id+'">Show QR full screen</button></div>';
 if(o.state==="unlocked"&&buyer)h+='<div class="small mut">Seller gets paid 24\u00a0h after the event unless you report a problem.</div><button class="btn bad sec" data-act="issue">⚠️ Report a problem</button>';
 if(o.state==="unlocked"&&!buyer)h+='<div class="small mut">Sold. You get '+usdx(net)+' when the buyer\'s QR works.</div>';
 if(o.state==="unlocked")h+='<button class="btn demo" data-act="released">Demo · 24h passed</button>';
 if(o.state==="issue"||o.state==="dispute"){
  h+='<button class="btn" data-gochat="'+o.id+'"><i class=i-chat></i> Open chat with '+(buyer?'seller':'buyer')+'</button>';
 }
 if(o.state==="released"&&buyer&&!o.rated){h+='<label id="rateL">Rate the seller</label><div class="thumbs" id="thumbs" role="group" aria-labelledby="rateL"><div data-th="up" aria-label="Thumbs up"><i class=i-up></i></div><div data-th="down" aria-label="Thumbs down"><i class=i-down></i></div></div><button class="btn" id="rateGo" data-rate="1" disabled>Send rating</button>'}
 if(o.rated)h+='<div class="small mut">You rated '+(o.rated==="up"?'<i class=i-up></i>':'<i class=i-down></i>')+'</div>';
 if(o.chat&&o.chat.length&&!["issue","dispute"].includes(o.state))h+='<button class="btn sec" data-chat="'+o.id+'"><i class=i-chat></i> See chat</button>';
 h+='</div>';
 const sd=l.kind==="qr"?side(l.ev,l.side):null,e=ev(l.ev);
 h+='<h2>Details</h2><div class="row"><span>Event</span><span>'+e.name+'</span></div>'+(sd?'<div class="row"><span>Side event</span><span style="text-align:right">'+sd.name+'</span></div><div class="row"><span>Host</span><span>'+sd.host+'</span></div><div class="row"><span>When</span><span class="m">'+sd.time+'</span></div><div class="row"><span>Where</span><span>'+sd.place+' · <a href="'+dirUrl(sd.ll)+'" target="_blank" rel="noopener">Directions <i class=i-ext></i></a></span></div>':'<div class="row"><span>Ticket</span><span>'+l.tier+'</span></div><div class="row"><span>When</span><span>'+e.dates+'</span></div><div class="row"><span>Where</span><span style="text-align:right">'+e.city+(e.venue?' · '+e.venue:'')+'</span></div>');
 h+='<div class="row"><span>'+(buyer?'Seller':'Buyer')+'</span><span>'+linkU(buyer?o.seller:o.buyer)+'</span></div>';
 h+='<h2>Payment</h2><div class="row"><span>Price</span><span class="m">'+usd(o.price)+'</span></div><div class="row"><span>'+'Dentro fee (2.5%)</span><span class="m">'+usdx(buyer?o.feeB:o.feeS)+'</span></div>'+(buyer&&o.feeN?'<div class="row"><span>Network</span><span class="m">'+usdx(o.feeN)+'</span></div>':'')+'<div class="row t"><span>'+(buyer?'You paid':'You get')+'</span><span class="m">'+usdx(buyer?o.price+o.feeB+(o.feeN||0):o.price-o.feeS)+' USDC</span></div>';
 h+='<div class="row"><span>Date</span><span>'+new Date(o.at||Date.now()).toLocaleString("en-US",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})+'</span></div><div class="row"><span>Transaction</span><span class="m">'+short(o.tx||"demo0000")+'</span></div><div class="row"><span>On Solana</span><span id="txSt" class="txst demo"><i class="i-spin"></i>Checking…</span></div><div class="row"><span>Order ID</span><span class="m">'+o.id+'</span></div>';
 $("ordTitle").style.display="none";$("roleSeg").style.display="none";$("ordList").innerHTML='<div>'+h+'</div>';checkTx(o);
}
function openQR(oid){const o=S.orders.find(x=>x.id===oid),l=S.listings.find(x=>x.id===o.listing);const sd=l.kind==="qr"?side(l.ev,l.side):null;
 showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><div style="text-align:center"><b style="font-size:18px">'+title(l)+'</b><div class="small mut">'+(sd?sd.time+' · '+sd.place:ev(l.ev).name)+'</div><div class="qrbig" style="margin:16px 0">'+(l.qr?'<img src="'+l.qr+'" alt="Your ticket QR">':qrSvg())+'</div><div class="small mut">'+(o.state==="released"?'Already used · receipt':'Turn your brightness up and show it at the door')+'</div><button class="btn sec" style="width:100%;margin-top:14px" data-pass="1">'+(IOS?' Add to Apple Wallet':'Save to Google Wallet')+'</button></div>')}
// demo: your own unsold listing can be taken down (Real mode has its own button in real.js), e.g. wrong price or can't sell anymore
const rmH=l=>l.real||l.remote||l.sold?'':'<button class="btn bad" style="width:100%;margin-top:10px" data-lrm="'+l.id+'">Remove listing</button>';
// a sold listing has no Buy/Offer/Remove: the seller gets a link to the sale, anyone else just sees it's gone
const soldH=l=>{const o=S.orders.find(x=>x.listing===l.id);return '<div class="lock rel" style="margin-top:12px"><i class=i-ok></i> <span>'+(l.seller===ME?'Sold · the buyer has the ticket':'Sold · no longer for sale')+'</span></div>'+(l.seller===ME&&o?'<button class="btn" style="width:100%;margin-top:10px" data-o="'+o.id+'">See the sale</button>':'')};
function openCustody(lid){
 const l=S.listings.find(x=>x.id===lid);if(!l)return;
 if(l.kind==="qr")return openListing(lid); // a QR has no custody steps: show its listing (as Real mode does)
 let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+title(l)+'</h2><div class="small mut">'+ev(l.ev).name+' · '+usd(l.price)+'</div><ul class="tl" aria-label="Listing progress">';
 const st=[["send","Send the ticket to Dentro"],["check","Dentro checks it's real"],["held","Listed · held by Dentro"]];const i={send:0,check:1,held:2}[l.custody];
 st.forEach((s,j)=>h+=tlLi(j<i||l.custody==="held"?'done':j===i?'now':'',s[1]));h+='</ul>';
 if(l.custody==="send")h+='<label for="custMail">Transfer the ticket from the event\'s site to:</label><div class="chatbar" style="margin-top:0"><textarea id="custMail" class="addr" rows="2" readonly autocomplete="off" spellcheck="false">'+custodyMail(l)+'</textarea><button class="btn sec" data-cpw="custMail" aria-label="Copy Dentro custody email">Copy</button></div><div class="small mut" style="margin-top:6px">Dentro keeps it safe until someone buys. If it doesn\'t sell, we send it back.</div><button class="btn" style="margin-top:10px;width:100%" data-cust="check">I\'ve sent it</button>';
 if(l.custody==="check")h+='<div class="lock"><i class=i-search></i> Checking the ticket…</div><button class="btn demo" style="margin-top:10px;width:100%" data-cust="held">Demo · Dentro confirms</button>';
 if(l.sold)h+=soldH(l);else if(l.custody==="held")h+='<div class="lock rel"><i class=i-ok></i> Live on the market</div>';
 h+=rmH(l);showM(h);$("mBody").dataset.l=lid;
}
function renderOrders(){
 const sub=location.hash.split("/")[1];if(sub)return openOrder(sub);CURO=null;$("ordTitle").style.display="";
 const buyer=S.role==="buyer";$("ordTitle").textContent=buyer?"My tickets":"Sales";$("roleSeg").style.display="";
 const os=S.orders.filter(o=>buyer?o.buyer===ME:o.seller===ME);
 const mine=S.listings.filter(l=>l.seller===ME&&!l.sold);
 const card=o=>{const l=S.listings.find(x=>x.id===o.listing);return '<article class="card ord" data-o="'+o.id+'" aria-label="'+title(l)+', '+LABEL[o.state]+'">'+tstubH(l)+'<div class="ttl"><b>'+title(l)+'</b><div class="small mut">'+ev(l.ev).name+' · '+usd(o.price)+'</div><span class="st s-'+o.state+'" style="margin-top:6px">'+LABEL[o.state]+'</span> <span class="small mut">· step '+stepOf(o)+' of 4</span></div>'+(buyer&&o.state!=="refunded"?'<button class="btn sec useqr" data-qr="'+o.id+'" aria-label="Show QR"><i class=i-qr></i>QR</button>':'')+'</article>'};
 // 9-dic (QA M11): what's live first: for sale (seller), then orders in progress, then the finished ones under their own heading
 const DONE=new Set(["released","refunded","cancelled","expired"]),act=os.filter(o=>!DONE.has(o.state)),old=os.filter(o=>DONE.has(o.state)),lst=!buyer&&mine.length;
 let h=(act.length&&(old.length||lst)?'<h2>In progress · '+act.length+'</h2>':'')+act.map(card).join("")+(old.length&&(act.length||lst)?'<h2>Completed · '+old.length+'</h2>':'')+old.map(card).join(""); // #227 follow-up: <article> like the market cards: a role=button card held the QR button (axe nested-interactive, VoiceOver can't reach it)
 if(lst)h='<h2>For sale · '+mine.length+'</h2>'+mine.map(l=>'<div class="card ord" data-lc="'+l.id+'">'+tstubH(l)+'<div class="ttl"><b>'+title(l)+'</b><div class="small mut">'+ev(l.ev).name+' · '+usd(l.price)+'</div></div><span class="st">'+(l.review?"In review":l.kind==="qr"||l.custody==="held"?"For sale":l.custody==="send"?"Send ticket":"Checking")+'</span></div>').join("")+h;
 $("ordList").innerHTML=h||(!S.user&&!S.real?emptyH("lock",buyer?"Sign in to see your tickets":"Sign in to see your sales",buyer?"Tickets you bought are kept in your account, with the QR ready for the door.":"Your listings and sales are kept in your account.",'<button class="btn" data-acct="1">Sign in</button> <a class="btn sec" href="'+(buyer?'#market">Browse tickets':'#sell">Sell a ticket')+'</a>'):buyer?emptyH("receipt","No purchases yet","Tickets you buy show up here, with the QR ready for the door.",'<a class="btn" href="#market">Browse tickets</a>'):emptyH("ticket","No sales yet","List a ticket or a side event QR and follow it here.",'<a class="btn" href="#sell">Sell a ticket</a>'));
}
let sKind="transfer",qrData=null;
// re-entering Sell (tab away and back, or after signing in from Publish) rebuilt the selects and silently jumped back to the first event/side while price and QR stayed → keep the seller's choice; first open, or after picking another event in Market/Map → start on the event being browsed (not always ETHDenver)
let sellEv=null;function renderSell(){const mv=sellEv!==S.ev,e0=mv?S.ev:$("sEvent").value,s0=$("sSide").value;sellEv=S.ev;$("sEvent").innerHTML=EVENTS.map(e=>'<option value="'+e.id+'">'+e.name+'</option>').join("");if(EVENTS.some(e=>e.id===e0))$("sEvent").value=e0;fillSides();if([...$("sSide").options].some(o=>o.value===s0))$("sSide").value=s0;setTimeout(sellGuard,0);netCalc();priceCheck();if($("sBuyNote"))$("sBuyNote").textContent="Buyers pay the listing price + 2.5% Dentro fee"+(NET.netFee?" + "+usdx(NET.netFee)+" network":"")+".";if($("sHowFee"))$("sHowFee").textContent="You set the price; buyers pay it plus the 2.5% Dentro fee"+(NET.netFee?" and a "+usdx(NET.netFee)+" network charge":"")+".";$("sPayTo").innerHTML=S.user?'<i class=i-wallet></i> <span>Paid to your wallet · <span class="m small">'+short(S.user.wallet)+'</span></span>':'<i class=i-lock></i> <span>Sign in to publish. Your account comes with a Dentro wallet where you get paid.</span>';renderQrBox()}
// once uploaded the box holds its own Replace/Remove buttons, so it stops being a button itself (no nested controls)
function renderQrBox(){const b=$("qrBox");if(qrData){const e=$("sQrErr");if(e){e.hidden=true;e.textContent=""}b.setAttribute("aria-describedby","sQrHint");b.removeAttribute("role");b.removeAttribute("tabindex");b.setAttribute("aria-label","Your QR, uploaded")}else{b.setAttribute("role","button");b.setAttribute("tabindex","0");b.removeAttribute("aria-label")}
 b.innerHTML=qrData?'<img src="'+qrData+'" alt="Your QR screenshot"><div class="small">Hidden until sold</div><div class="qrbtns"><button class="btn sec" data-qrrep="1">Replace</button><button class="btn bad" data-qrdel="1">Remove</button></div>':'Tap to upload QR screenshot';}
function sellGuard(){const e=ev($("sEvent").value);const tr=document.querySelector('#sKind [data-k="transfer"]');tr.classList.toggle("off",!!e.sideOnly);tr.setAttribute("aria-disabled",e.sideOnly?"true":"false");tr.querySelector(".small").textContent=e.sideOnly?"Not on ETHDenver · admission is free":"Held by Dentro until sold";if(e.sideOnly&&sKind==="transfer")document.querySelector('#sKind [data-k="qr"]').click();
 // events without side events in the catalogue yet (EthCC, Devcon…): no side-event QR to pick, so Main ticket only
 const ns=!e.sides||!e.sides.length,qq=document.querySelector('#sKind [data-k="qr"]');qq.classList.toggle("off",ns);qq.setAttribute("aria-disabled",ns?"true":"false");qq.querySelector(".small").textContent=ns?"No side events listed yet":"You're approved, can't go";if(ns&&sKind==="qr")document.querySelector('#sKind [data-k="transfer"]').click()}
function fillSides(){$("sSide").innerHTML=bySide(ev($("sEvent").value)).map(s=>'<option value="'+s.id+'">'+s.name+' · '+s.time+'</option>').join("")}
function netCalc(){const p=+$("sPrice").value||0;$("sList").textContent=usd(p);$("sFee").textContent="−"+usd(p*FEE_S);$("sNet").textContent=usd(p*(1-FEE_S))}
// Price check for the sell form (demo + real). Real mode may price in USD/EUR/AED/GBP: the 10,000 cap is in USDC, like api/listings.js.
const PRICE_MAX=10000;
// search: every word must appear, any order; case- and accent-insensitive ("cafe" finds "Café")
function fold(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")}
// 10-dic: the 2-decimal check looked at the number, so "1.200" (a European 1,200) passed as 1.2 and listed at $1.20 → read the text: a point and 3+ digits is refused, and a thousands-shaped one says how to type it
function decErr(v){if(/^[1-9]\d{0,2}(\.\d{3})+$/.test(v))return "Did you mean "+(+v.replace(/\./g,"")).toLocaleString("en-US")+"? Type it without the point: "+v.replace(/\./g,"");return /\.\d{3,}$/.test(v)?"Use at most 2 decimals":""}
function priceErr(){const i=$("sPrice");if(i.validity&&i.validity.badInput)return "Enter a number, like 25";const v=i.value.trim();if(v==="")return "";const p=+v;
 if(decErr(v))return decErr(v);if(!Number.isFinite(p))return "Enter a number, like 25";if(p<1)return "The price must be at least 1";if(Math.round(p*100)!==Math.round(p*1e6)/1e4)return "Use at most 2 decimals";
 const c=$("sCur"),cur=c?c.value:"",u=cur&&window.PayAny?PayAny.toUsdc(p,cur)??(cur==="USD"?p:null):p;if(u!==null&&u>PRICE_MAX){const R=cur&&window.PayAny&&PayAny.rates?PayAny.rates():null,r=R&&R[cur.toLowerCase()],mx=r?Math.floor(PRICE_MAX*r*100)/100:0;return "Too high: max "+PRICE_MAX.toLocaleString("en-US")+" USDC per listing"+(mx?" (about "+mx.toLocaleString("en-US",{style:"currency",currency:cur})+" at today's rate)":"")}return ""} // 10-dic: the cap is in USDC and USDC is not exactly $1 (0.9999) — $9,999.99 / $10,000 were refused with no hint why; show the max in the seller's currency
// Offer / price-alert amounts: same messages as the sell price (a comma decimal on a phone keypad is badInput → value "") · 10-dic: the fields are text now, so "$40" / "abc" reach here: say "Enter a number", not "above 0"
function amtErr(i){if(i.validity&&i.validity.badInput)return "Enter a number, like 25";const v=i.value.trim();if(v==="")return "Enter an amount";const p=+v;if(decErr(v))return decErr(v);if(!Number.isFinite(p))return "Enter a number, like 25";if(p<=0)return "Enter an amount above 0";if(Math.round(p*100)!==Math.round(p*1e6)/1e4)return "Use at most 2 decimals";return ""}
// Publish with no price / no QR only flashed a toast: the field wasn't marked, the cursor stayed on Publish and on a long form the problem was off-screen.
// Now the message sits under the field (role=alert), the field is aria-invalid and gets the cursor. Also used by RealUI.publish.
function sellBad(w,t){if(w==="qr"){const e=$("sQrErr"),b=$("qrBox");e.textContent=t;e.hidden=false;b.setAttribute("aria-describedby","sQrHint sQrErr");b.scrollIntoView({block:"center"});b.focus({preventScroll:true});return}
 const b=$("sPriceErr"),i=$("sPrice");b.textContent=t;b.hidden=false;$("sSum").classList.toggle("bad",true);i.setAttribute("aria-invalid","true");i.scrollIntoView({block:"center"});i.focus({preventScroll:true})}
function priceCheck(){const e=priceErr(),b=$("sPriceErr");b.textContent=e;b.hidden=!e;$("sSum").classList.toggle("bad",!!e);$("sPrice").setAttribute("aria-invalid",e?"true":"false");$("sGo").disabled=!!e;return !e}
const TITLE0=document.title,PAGE_T={map:"Side events map",sell:"Sell a ticket",chats:"Chats",u:"Profile",admin:"Admin",orders:"My tickets"};
// #u: the tab / app switcher / history title names whose profile it is (it stayed «Profile · Dentro»). Watches #uBody because the real profile renders async; route() resets the title on leaving
new MutationObserver(()=>{if((location.hash||"").split("/")[0]!=="#u")return;const t=$("uBody").querySelector("h1"),n=t&&t.textContent.replace(/\s+/g," ").trim();if(n&&document.title!==n+" · Dentro")document.title=n+" · Dentro"}).observe($("uBody"),{childList:true,subtree:true,characterData:true});
let ROUTES=0,HK=0,HCUR=null;const HPOS={};
// Back from a profile/order put you at the top of the Market feed: every route() did scrollTo(0,0). Each history entry gets a key;
// route() remembers how far the screen it leaves was scrolled and Back/Forward (or a re-render of the same screen) returns there; new screens still open at the top
try{history.scrollRestoration="manual"}catch(_){}
function route(){
 if(HCUR!=null)HPOS[HCUR]=scrollY;
 let hs=history.state||{};if(hs.k==null){hs=Object.assign({},hs,{k:Date.now()+"."+(++HK)});try{history.replaceState(hs,"",location.href)}catch(_){}}HCUR=hs.k;
 let h=(location.hash||"#market").slice(1).split("/")[0];
 if(!document.getElementById("s-"+h))h="market"; // skip link (#main), old or mistyped links: show Market instead of a blank page
 document.querySelectorAll("section").forEach(s=>s.classList.toggle("on",s.id==="s-"+h));
 document.querySelectorAll("a[data-s]").forEach(a=>{const on=a.dataset.s===h||(h==="u"&&a.dataset.s==="market");a.classList.toggle("on",on);on?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current")});
 document.title=(PAGE_T[h]?PAGE_T[h]+" · Dentro":TITLE0); // each screen gets its own tab/history/switcher title (Market keeps the share title)
 renderTop();if(h==="chats")renderChats((location.hash.split("/")[1])||null);if(h==="market")renderMarket();if(h==="map")renderMap();if(h==="orders")renderOrders();if(h==="sell")renderSell();if(h==="u")renderProfile(hsub()||ME);if(h==="admin")renderAdmin(location.hash.split("/")[1]||null);
 if(window.RealUI)RealUI.afterRoute(h);
 const y=HPOS[HCUR]||0;window.scrollTo(0,y);if(y)requestAnimationFrame(()=>window.scrollTo(0,y));
 // in-page links (Back, a profile, an order) hide the section holding focus → it fell to <body> and a screen reader restarted at «Skip to content»; land on the new screen's heading instead (the first visible h1: an open order hides #ordTitle and has its own h1)
 const fa=document.activeElement;if(ROUTES++&&!$("m").classList.contains("on")&&(!fa||fa===document.body||!fa.getClientRects().length)){const t=[...$("s-"+h).querySelectorAll("h1")].find(x=>x.getClientRects().length)||$("main");if(t.tagName==="H1")t.tabIndex=-1;t.focus({preventScroll:true})}
}
let MAP=null,LAYER=null,mapDay=null,NOFIT=0;
function pr(k){if(k===ME){const u=S.user||{};const v=[u.via==="email"?"Email":u.via?u.via:"",u.links&&u.links.x?"𝕏 "+escH(u.links.x):"",u.links&&u.links.tg?"Telegram":"",u.wallet?"Wallet":""].filter(Boolean);return {n:escH(u.name||"you"),since:"Nov 2026",sales:S.orders.filter(o=>o.seller===ME&&o.state==="released").length,resp:"—",ver:v,evs:[]}}const ru=S.users&&S.users[k];if(ru)return {n:ru.n,since:ru.since||"—",sales:ru.sales||0,resp:"—",ver:ru.ver||[],evs:[]};return SELLERS[k]||{n:k,since:"—",sales:0,resp:"—",ver:[],evs:[]}}
// the id after #u/ as text: a profile link whose ":" was percent-encoded on the way (#u/u%3A…) opens the same seller, a broken % escape doesn't throw
const hsub=()=>{const x=location.hash.split("/")[1]||"";try{return decodeURIComponent(x)}catch(_){return x}};
function renderProfile(k){const me=k===ME;if(me&&!S.user){$("uBody").innerHTML=emptyH("user","Sign in to see your profile","Your ratings, sales and verifications live here.",'<button class="btn" data-acct="1">Sign in</button>',1);return}
 // a profile link to someone we don't know (typo, old or edited link) → say so instead of inventing an empty profile from the URL
 if(!me&&!SELLERS[k]&&!(S.users&&S.users[k])){$("uBody").innerHTML='<a href="#market" data-back="1" class="back"><i class=i-left></i>Back</a>'+emptyH("user","Profile not available","This seller doesn't exist or was paused by Dentro moderation.",'<a class="btn sec" href="#market">Browse the market</a>',1);return}
 const p=pr(k),r=rep(k),tot=r.u+r.d,pct=tot?Math.round(r.u/tot*100):null;
 let h='<a href="#market" data-back="1" class="back"><i class=i-left></i>Back</a><div class="prof" style="margin-top:14px"><span class="av">'+p.n[0].toUpperCase()+'</span><div style="min-width:0"><h1 style="margin:0">'+p.n+'</h1><div class="small mut">Member since '+p.since+(trusted(k)?' · <span style="color:var(--ok)"><i class=i-shield></i> Trusted seller</span>':'')+'</div>'+(!me&&!p.sales&&!tot?'<div style="margin-top:6px">'+NEWSELLER+'</div>':'')+'</div></div>';
 h+='<div class="badges" style="margin-top:12px">'+(p.ver.length?p.ver.map(v=>'<span class="vb"><i class=i-check></i>'+v+'</span>').join(""):'<span class="vb">Not verified yet</span>')+'</div>';
 h+='<div class="kpis" style="margin-top:14px"><div><b><i class=i-up></i> '+r.u+'</b><span>'+(pct===null?'No ratings':pct+'% positive')+'</span></div><div><b><i class=i-down></i> '+r.d+'</b><span>Negative</span></div><div><b>'+p.sales+'</b><span>Sales</span></div><div><b>'+p.resp+'</b><span>Replies in</span></div></div>';
 if(me)h+='<div class="acts" style="margin-top:8px"><button class="btn sec" data-link="x">'+(S.user.links&&S.user.links.x?'𝕏 Connected':'Connect 𝕏')+'</button><button class="btn sec" data-link="tg">'+(S.user.links&&S.user.links.tg?'<i class=i-send></i> Connected':'Connect Telegram')+'</button></div>';
 if(p.evs.length)h+='<h2>Events</h2><div class="badges">'+p.evs.map(x=>'<span class="vb"><i class=i-ticket></i> '+x+'</span>').join("")+'</div>';
 const ls=S.listings.filter(l=>l.seller===k&&vis(l)).sort(byProf);h+='<h2>For sale · '+ls.length+'</h2>'+(ls.length?'<div class="grid">'+ls.map(l=>cardHtml(l,1)).join("")+'</div>':'<div class="small mut">Nothing listed right now</div>');
 const rt=S.orders.filter(o=>o.seller===k&&o.rated).map(o=>[o.rated,title(S.listings.find(x=>x.id===o.listing)),"just now"]);const W=["VIP","General Admission","Side event QR","Builder pass"],D=[2,5,9,14,21,30];
 if(SELLERS[k])for(let i=0;i<Math.min(6,SELLERS[k].u+SELLERS[k].d);i++)rt.push([SELLERS[k].d&&i===3?"down":"up",W[i%4]+(p.evs.length?' · '+p.evs[i%p.evs.length]:''),D[i]+' days ago']);
 h+='<h2>Ratings</h2>'+(rt.length?rt.map(x=>'<div class="rt"><span style="font-size:20px">'+(x[0]==="up"?'<i class=i-up></i>':'<i class=i-down></i>')+'</span><div style="flex:1">Bought '+x[1]+'</div><span class="small mut">'+x[2]+'</span></div>').join(""):'<div class="small mut">No ratings yet</div>');
 h+='<div class="acts" style="margin-top:16px"><button class="btn sec" data-share="1"><i class=i-share></i>Share profile</button>'+(me?'':S.reported&&S.reported[k]?'<button class="btn bad" disabled><i class=i-ok></i>Reported</button>':'<button class="btn bad" data-report="1"><i class=i-flag></i>Report</button>')+'</div>';
 $("uBody").innerHTML=h}
let ME_LL=null,ME_SIM=false,ME_L=null,ME_ACC=0;
const km=(a,b)=>{const R=6371,t=Math.PI/180,dA=(b[0]-a[0])*t,dO=(b[1]-a[1])*t,x=Math.sin(dA/2)**2+Math.cos(a[0]*t)*Math.cos(b[0]*t)*Math.sin(dO/2)**2;return 2*R*Math.asin(Math.sqrt(x))};
const near=()=>!!ME_LL&&km(ME_LL,ev(S.ev).center)<50;
const dist=(ll,sh)=>{const d=km(ME_LL,ll)*1.25;const t=(d<1?Math.round(d*100)*10+' m':d.toFixed(1)+' km');return sh?t:t+' · '+Math.max(1,Math.round(d/5*60))+' min walk'};
function locate(){if(!navigator.geolocation)return toast("Location not available");toast("<i class=i-pin></i> Finding you…");navigator.geolocation.getCurrentPosition(p=>setMe([p.coords.latitude,p.coords.longitude],p.coords.accuracy,false),()=>toast("Allow location to see where you are"),{enableHighAccuracy:true,timeout:10000,maximumAge:60000})}
function setMe(ll,acc,sim){ME_LL=ll;ME_ACC=acc;ME_SIM=sim;NOFIT=1;renderMap();NOFIT=0;if(near()&&MAP)MAP.flyTo(ME_LL,15,{duration:.6,animate:!RM})}
function drawMe(){if(!MAP||!$("mapNote"))return;if(ME_L){ME_L.remove();ME_L=null}const e=ev(S.ev);
 if(!ME_LL){$("mapNote").innerHTML="";return}
 if(!near()){$("mapNote").innerHTML='<div class="lock"><i class=i-pin></i> <span style="flex:1">You\'re '+Math.round(km(ME_LL,e.center)).toLocaleString("en-US")+' km from '+e.city+'</span><button class="btn sec useqr" data-simme="1">Preview as if I were there</button></div>';return}
 $("mapNote").innerHTML=ME_SIM?'<div class="lock rel"><i class=i-pin></i> <span style="flex:1">Preview: pretending you\'re in '+e.city+'</span><button class="btn sec useqr" data-unsim="1">Stop</button></div>':'';
 ME_L=L.layerGroup().addTo(MAP);L.circle(ME_LL,{radius:Math.min(ME_ACC||40,300),color:"#4285f4",weight:1,fillOpacity:.12,interactive:false}).addTo(ME_L);L.marker(ME_LL,{icon:L.divIcon({className:"",html:'<div class="me-dot"></div>',iconSize:[16,16],iconAnchor:[8,8]}),interactive:false,zIndexOffset:1000}).addTo(ME_L)}
const dayOf=sd=>sd.time.split(" · ")[0], hourOf=sd=>sd.time.split(" · ")[1];
// Side events can start before the main event (ETHDenver: Mar 23 vs Mar 24-25), so the map header shows their own range
function sideRange(e){const ds=[...new Set(bySide(e).map(dayOf))];if(!ds.length)return e.dates;const p=ds.map(d=>d.split(" ")),f=p[0],l=p[p.length-1],r=ds.length<2?ds[0]:f[0]===l[0]?f[0]+" "+f[1]+"\u2013"+l[1]:ds[0]+" \u2013 "+ds[ds.length-1];return 'Side events '+r+' \u00b7 main '+e.dates.replace(/, \d{4}$/,"")}
const qrFor=(e,sid)=>S.listings.filter(l=>l.ev===e&&l.kind==="qr"&&l.side===sid&&!l.sold&&!l.review);
// 9-dic (feedback 95b2a6f5 + 83e47df8) · map day bar. By default the map shows EVERY side event of the event («All days»);
// tap a day card to see only that day, «All days» to go back. «All of <month>» shows every side event of that month (any event)
// with the week's 7 days as cards to tap (‹ › change week). Day cards look like the date block of the event bar.
let mapScope="ev",mapMonth=null,mapWeek=null,mapSeenEv=null;
const MOL=["January","February","March","April","May","June","July","August","September","October","November","December"],WDS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const isoD=s=>new Date(s+"T12:00:00Z"),isoAdd=(s,n)=>{const d=isoD(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)},isoMon=s=>isoAdd(s,-((isoD(s).getUTCDay()+6)%7));
const isoSh=s=>{const d=isoD(s);return MOL[d.getUTCMonth()].slice(0,3)+" "+d.getUTCDate()},isoLong=s=>WDS[isoD(s).getUTCDay()]+", "+isoSh(s);
function sdIso(e,x){if(x.day)return x.day;const d=new Date(dayOf(x)+" "+((e.start||"").slice(0,4)||"2027")+" 12:00 UTC");return isNaN(d)?"":d.toISOString().slice(0,10)}
function evMonth(e){const ds=bySide(e).map(x=>sdIso(e,x)).filter(Boolean);return (ds[0]||e.start||"").slice(0,7)}
function mapItems(e){const it=mapScope==="mo"?EVENTS.flatMap(E=>(E.sides||[]).map(x=>({e:E,x,d:sdIso(E,x)}))).filter(i=>i.d.slice(0,7)===mapMonth):(e.sides||[]).map(x=>({e,x,d:sdIso(e,x)}));
 return it.sort((a,b)=>a.d.localeCompare(b.d)||hourOf(a.x).localeCompare(hourOf(b.x)))}
const nEv=n=>n+(n===1?" event":" events");
function mapDaysH(e,items){const cnt={};items.forEach(i=>cnt[i.d]=(cnt[i.d]||0)+1);const mo=mapScope==="mo",em=evMonth(e),ml=MOL[+((mo?mapMonth:em).slice(5,7)||1)-1],n0=(e.sides||[]).length,nm=EVENTS.flatMap(E=>(E.sides||[]).map(x=>sdIso(E,x))).filter(d=>d.slice(0,7)===(mo?mapMonth:em)).length;
 const card=(d,on,dis)=>'<button type="button" class="mday'+(on?' on':'')+'" data-day="'+d+'" aria-pressed="'+on+'"'+(dis?' disabled':'')+' aria-label="'+isoLong(d)+', '+(cnt[d]?nEv(cnt[d]):'no side events')+'"><span>'+WDS[isoD(d).getUTCDay()]+'</span><b>'+isoD(d).getUTCDate()+'</b><small>'+(cnt[d]?(mo?cnt[d]:nEv(cnt[d])):'—')+'</small></button>';
 const all='<button type="button" class="mday all'+(mapDay?'':' on')+'" data-day="all" aria-pressed="'+!mapDay+'" aria-label="'+(mo?'All of '+ml:'All days')+', '+nEv(items.length)+'"><span>'+(mo?ml.slice(0,3):'All')+'</span><b>'+items.length+'</b><small>'+(mo?'whole month':'all days')+'</small></button>';
 let h=''; // 10-dic (feedback 57f42ac4, Redox): no «This event / All of <month>» switch any more, in any case: the map shows the event's side events, then filter by day
 if(!mo){const ds=[...new Set(items.map(i=>i.d))];h+=ds.length?'<div class="mdrow" role="group" aria-label="Day">'+all+ds.map(d=>card(d,d===mapDay)).join("")+'</div>':'<div class="small mut mdnone">No side events listed for '+escH(e.name)+' yet</div>';return h}
 const f=mapMonth+"-01",l=isoAdd(isoAdd(f,32).slice(0,7)+"-01",-1),wk=[0,1,2,3,4,5,6].map(i=>isoAdd(mapWeek,i));
 h+='<div class="mdwk"><button type="button" class="mwa" data-mwk="-1" aria-label="Previous week"'+(mapWeek<=f?' disabled':'')+'><i class=i-left></i></button><b>'+isoSh(wk[0]<f?f:wk[0])+' – '+isoSh(wk[6]>l?l:wk[6])+'</b><button type="button" class="mwa" data-mwk="1" aria-label="Next week"'+(wk[6]>=l?' disabled':'')+'><i class=i-right></i></button><button type="button" class="mall'+(mapDay?'':' on')+'" data-day="all" aria-pressed="'+!mapDay+'">Whole month <span>'+items.length+'</span></button></div>';
 h+='<div class="mdgrid" role="group" aria-label="Days of the week">'+wk.map(d=>d<f||d>l?'<span class="mday out" aria-hidden="true"></span>':card(d,d===mapDay,!cnt[d])).join("")+'</div>';return h}
// 10-dic (#41): Leaflet (147 KB raw) only loads when the Map tab is first opened, not on every page load
let LEAF=null;function loadLeaflet(){if(window.L||LEAF)return;LEAF=1;const m0=$("mapLoad");if(m0)m0.innerHTML='<span><i class="i-spin"></i> Loading map…</span>';const js=()=>{const s=document.createElement("script");s.src="leaflet.js";s.onload=()=>{if((location.hash.slice(1).split("/")[0]||"market")==="map")renderMap()};s.onerror=()=>{LEAF=null;const x=$("mapLoad");if(x)x.innerHTML="<span>Map couldn't load · check your connection</span>"};document.body.appendChild(s)};
 const c=document.createElement("link");c.rel="stylesheet";c.href="leaflet.css";c.onload=c.onerror=js;document.head.insertBefore(c,document.head.querySelector("style"))} // before our <style>: our .leaflet-* overrides keep winning
function renderMap(){if(!window.L)loadLeaflet();
 const e=ev(S.ev);mapScope="ev";if(mapSeenEv!==S.ev){mapSeenEv=S.ev;mapDay=null}
 if(mapScope==="mo"&&!mapMonth)mapMonth=evMonth(e);
 const items=mapItems(e);if(mapDay&&!items.some(i=>i.d===mapDay))mapDay=null;
 if(mapScope==="mo"){const f=mapMonth+"-01";if(!mapWeek||mapWeek.slice(0,7)>mapMonth||isoAdd(mapWeek,6)<f)mapWeek=isoMon(mapDay||(items[0]&&items[0].d)||f)}
 const mo=mapScope==="mo",ml=mo?MOL[+mapMonth.slice(5,7)-1]+" "+mapMonth.slice(0,4):"",evs=[...new Set(items.map(i=>i.e.id))];
 $("mapTitle").textContent=mo?ml+" · side events":e.name+" · side events";$("mapMeta").innerHTML='<span><i class=i-cal></i>'+(mo?items.length+' side event'+(items.length===1?'':'s')+' · '+evs.map(id=>ev(id).name).join(", "):sideRange(e))+'</span><span><i class=i-info></i>Demo side events · real ones from Luma coming</span>';
 $("mapEvTabs").innerHTML=EVENTS.map(x=>'<span class="tab'+(x.id===S.ev&&!mo?' on':'')+'" data-me="'+x.id+'">'+x.name+'</span>').join("");
 const dt=$("dayTabs");dt.classList.add("mdays");const row0=dt.querySelector(".mdrow"),sl=row0?row0.scrollLeft:0;dt.innerHTML=mapDaysH(e,items);const row=dt.querySelector(".mdrow");if(row){row.scrollLeft=sl;row.addEventListener("scroll",()=>mdEdges(row),{passive:true});requestAnimationFrame(()=>mdEdges(row));const o=row.querySelector(".mday.on:not(.all)");if(o&&(o.offsetLeft<row.scrollLeft||o.offsetLeft+o.offsetWidth>row.scrollLeft+row.clientWidth))o.scrollIntoView({inline:"nearest",block:"nearest"})}
 const sel=mapDay?items.filter(i=>i.d===mapDay):items,list=sel.map(i=>i.x),one=!!mapDay||new Set(sel.map(i=>i.d)).size<2,many=evs.length>1;
 if(window.L){
  if(!MAP){MAP=L.map("evmap",{zoomControl:false,keyboard:false,attributionControl:true});L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",{attribution:"Tiles © Esri",maxZoom:18}).on("tileload",function(){this._tilesOk=1;const x=$("mapLoad");if(x)x.classList.add("gone")}).on("load",function(){const x=$("mapLoad");if(x&&!this._tilesOk)x.innerHTML="<span>Map needs a connection</span>"}).addTo(MAP);L.control.zoom({position:"bottomright"}).addTo(MAP);MAP.on("click",()=>{if($("m").classList.contains("lite"))closeM()});
   const Loc=L.Control.extend({onAdd(){const w=L.DomUtil.create("div","leaflet-bar"),b=L.DomUtil.create("a","locbtn",w);b.href="#";b.title="My location";b.setAttribute("aria-label","My location");b.setAttribute("role","button");b.innerHTML="<i class=i-locate></i>";b.setAttribute("data-loc","1");L.DomEvent.on(b,"click",x=>{L.DomEvent.stop(x);locate()});return w}});new Loc({position:"bottomright"}).addTo(MAP);
   if(navigator.permissions)navigator.permissions.query({name:"geolocation"}).then(p=>{if(p.state==="granted"&&!ME_LL)locate()}).catch(()=>{})}
  if(LAYER)LAYER.remove();LAYER=L.layerGroup().addTo(MAP);
  sel.forEach(({e:E,x,d})=>{const q=qrFor(E.id,x.id).length;const ic=L.divIcon({className:"",html:'<div class="pin'+(q?' qr':'')+'" data-pin="'+x.id+'">'+(one?'<span>'+hourOf(x).slice(0,2)+'h</span>':'<span class="two"><b>'+isoD(d).getUTCDate()+'</b>'+hourOf(x).slice(0,2)+'h</span>')+'</div>',iconSize:[34,34],iconAnchor:[17,34]});const lb=isoSh(d)+" · "+hourOf(x)+" · "+x.name+(many?" · "+E.city:"")+(q?" · "+q+" QR for sale":"");const mk=L.marker(x.ll,{icon:ic,title:lb}).addTo(LAYER).on("click",()=>openSide(E.id,x.id));const me=mk.getElement();if(me)me.setAttribute("aria-label",lb)});MAP._list=list;
  drawMe();setTimeout(()=>{MAP.invalidateSize();if(NOFIT)return;window.scrollTo(0,0);if(list.length)MAP.fitBounds(L.latLngBounds(list.map(x=>x.ll)).pad(.35),{maxZoom:15});else if(e.center)MAP.setView(e.center,12)},30); // no side events yet (BTC Prague, Devcon…): show the event's city, not the last city the map was on («BTC Prague · side events» over Dubai)
 } // no L yet: leaflet.js is still loading (its onload re-renders) or failed (#mapLoad says so) → keep #mapLoad, don't write «Map unavailable» over it
 let pd="";$("dayList").innerHTML=sel.map(({e:E,x,d})=>{const q=qrFor(E.id,x.id);const min=q.length?Math.min(...q.map(l=>l.price)):0;const hd=!one&&d!==pd?'<h2 class="mdh">'+isoLong(d)+' <span>'+nEv(sel.filter(i=>i.d===d).length)+'</span></h2>':'';pd=d;return hd+'<div class="card ev" data-side="'+x.id+'" data-sev="'+E.id+'"><span class="tm">'+hourOf(x)+'</span><div class="inf"><b>'+x.name+'</b><span class="small mut">'+x.host+' · '+x.place+(many?' · '+E.city:'')+(near()&&E.id===S.ev?' · <i class=i-pin></i> '+dist(x.ll,1):' · '+x.going+' going')+'</span></div>'+(q.length?'<span class="tag q">QR from '+usd(min)+'</span>':'')+'</div>'}).join("");
}
function mdEdges(r){const mx=r.scrollWidth-r.clientWidth;r.classList.toggle("ml",r.scrollLeft>4);r.classList.toggle("mr",r.scrollLeft<mx-4)}
function openSide(eid,sid){
 const x=side(eid,sid),q=qrFor(eid,sid);S.want=S.want||{};const w=(S.want[sid]?1:0)+Math.round(x.going/25);const iw=S.want[sid];
 let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+x.name+'</h2><div class="small mut">'+x.host+(x.url?'':'<span class="smpt">Sample</span> placeholder event, not on Luma yet')+'</div>';
 h+='<div style="margin-top:12px"><div class="row"><span>When</span><span class="m">'+x.time+'</span></div><div class="row"><span>Where</span><span>'+x.place+'</span></div><div class="row"><span>Going</span><span class="m">'+x.going+'</span></div>'+(near()?'<div class="row"><span>From you</span><span>'+dist(x.ll)+'</span></div>':'')+'<span></span><div class="row"><span>Looking for a QR</span><span class="m">'+w+'</span></div></div>';
 h+='<div class="acts"><a class="btn sec" style="text-align:center" href="'+(x.url||'https://lu.ma/discover')+'" target="_blank" rel="noopener">'+(x.url?'Open in Luma':'Browse Luma')+' <i class=i-ext></i></a>'; // sample events have no Luma page: «Open in Luma» landed on Luma's generic discover page
 h+='<a class="btn sec" style="text-align:center" href="'+(IOS?'https://maps.apple.com/?daddr='+x.ll.join(","):'https://www.google.com/maps/dir/?api=1&destination='+x.ll.join(","))+'" target="_blank" rel="noopener">Directions <i class=i-ext></i></a>';
 if(q.length)h+='<button class="btn full" data-goqr="'+sid+'">'+q.length+' QR for sale · from '+usd(Math.min(...q.map(l=>l.price)))+'</button>';
 if(iw)h+='<div class="lock rel full"><i class=i-bell></i> We\'ll notify you by '+[iw.mail?'email':'',iw.tg?'Telegram':''].filter(Boolean).join(' + ')+' when someone lists a QR</div><button class="btn sec full" data-unwant="'+sid+'">Stop notifying me</button>';
 else if(wantOpen===sid){const u=S.user||{};h+='<div class="full"><label id="ntfL">Notify me by</label><div class="seg" id="ntf" role="group" aria-labelledby="ntfL"><div data-nt="mail" tabindex="0" role="button" class="'+(NT.mail?'on':'')+'"><b><i class=i-mail></i> Email</b></div><div data-nt="tg" tabindex="0" role="button" class="'+(NT.tg?'on':'')+'"><b><i class=i-send></i> Telegram</b></div></div>'+(NT.mail?'<input id="ntMail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" enterkeyhint="send" aria-label="Email for notifications" placeholder="you@email.com" value="'+escH(NT.mv!=null?NT.mv:u.email||'')+'" style="margin-top:8px">':'')+(NT.tg?'<input id="ntTg" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" aria-label="Telegram handle for notifications" placeholder="@telegram" value="'+escH(NT.tv||'')+'" style="margin-top:8px">':'')+'<button class="btn" style="width:100%;margin-top:10px" data-wantgo="'+sid+'"'+(NT.mail||NT.tg?'':' disabled')+'>Notify me</button></div>'}
 else h+='<button class="btn '+(q.length?'sec ':'')+'full" data-want="'+sid+'"><i class=i-bell></i> I want a QR</button>';
 h+='</div>';
 showM(h,true);$("mBody").dataset.s=eid+"|"+sid;
 if(MAP&&location.hash==="#map"){document.querySelectorAll(".pin").forEach(p=>p.classList.toggle("sel",p.dataset.pin===sid));if(!openSide._same){const r=$("evmap").getBoundingClientRect();window.scrollTo(0,scrollY+r.top-8);MAP.flyTo([x.ll[0]-0.0012,x.ll[1]],16,{duration:.6,animate:!RM})}}
}
let LASTF=null;
// many actions close the sheet and then re-render the screen (Send report → profile, accept offer → market): the button focus went back to was replaced
// and focus fell to <body>, so a screen reader restarted at «Skip to content». After the re-render, find the same control again (id/data-*) or land on the screen's heading
function refocus(el){const sel=el.id?"#"+CSS.escape(el.id):[...el.attributes].filter(a=>a.name.startsWith("data-")).map(a=>"["+a.name+'="'+CSS.escape(a.value)+'"]').join("");
 setTimeout(()=>{const a=document.activeElement;if($("m").classList.contains("on")||(a&&a!==document.body&&a.getClientRects().length))return;
  const sec=document.querySelector("section.on")||document,n=sel&&[...sec.querySelectorAll(sel)].find(x=>x.getClientRects().length&&!x.disabled);
  const t=n||[...sec.querySelectorAll("h1")].find(x=>x.getClientRects().length)||$("main");if(!n&&t.tagName==="H1")t.tabIndex=-1;t.focus({preventScroll:true})},0)}
function closeM(pop){const wasOn=$("m").classList.contains("on");$("m").classList.remove("on","lite");if(wasOn&&!pop)setTimeout(()=>{if(history.state&&history.state.sheet&&!$("m").classList.contains("on"))history.back()},0);if(wasOn&&LASTF&&LASTF.focus&&document.contains(LASTF)){try{LASTF.focus({preventScroll:true})}catch(_){}refocus(LASTF)}document.querySelectorAll(".pin.sel").forEach(p=>p.classList.remove("sel"));if(location.hash==="#map"&&MAP&&MAP._list&&MAP._list.length&&$("mBody").dataset.s){MAP.flyToBounds(L.latLngBounds(MAP._list.map(x=>x.ll)).pad(.35),{maxZoom:15,duration:.5,animate:!RM})}delete $("mBody").dataset.s}
const UA=navigator.userAgent,IOS=/iPhone|iPad|iPod/.test(UA)||(/Macintosh/.test(UA)&&navigator.maxTouchPoints>1),BIO=IOS?"Face ID":"fingerprint";
function showM(h,lite){const b=$("mBody");b.innerHTML='<div class="grab"></div>'+h;delete b.dataset.o;delete b.dataset.l;delete b.dataset.s;delete b.dataset.lst;if(!$("m").classList.contains("on")){LASTF=document.activeElement;if(!(history.state&&history.state.sheet))try{history.pushState({sheet:1,k:history.state&&history.state.k},"",location.href)}catch(_){}}$("m").classList.add("on");$("m").classList.toggle("lite",!!lite);const h2=b.querySelector("h2,b");b.setAttribute("aria-label",h2?h2.textContent:"Details");if(!lite){b.setAttribute("tabindex","-1");b.focus({preventScroll:true})}}
let wantOpen=null,NT={mail:true,tg:false},TH=null,RS=null;
const short=a=>a.slice(0,4)+"…"+a.slice(-4);
function genAddr(){const c="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";let s="";for(let i=0;i<44;i++)s+=c[Math.floor(Math.random()*c.length)];return s}
function needLogin(then){if(S.user)return false;openLogin(then);return true}
let LG={step:0,then:null,via:null};
function openLogin(then,step){if(then!==undefined)LG.then=then;LG.step=step||0;
 const DM=LG.step==="demo"||LG.step==="mail"||LG.step==="code"||LG.step==="wallet";let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+(DM?"Try the demo":"Sign in to Dentro")+'</h2>';
 if(!LG.step||LG.step==="demo"){const ap='<button class="btn sso ap" data-lg="done-Apple"><i class=i-apple></i>Apple (demo)</button>',gg='<button class="btn sso gg" data-lg="done-Google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>Google (demo)</button>';h+=(DM?'<div class="small mut">A <b>sample demo</b> to look around: no real account, no login, no connection to Apple, Google or your wallet. Nothing you do here is real.</div>':'<div class="small mut">Your account comes with your own wallet. Only you control it.</div>')+(PRIVY_ON&&!DM?'<button class="btn" id="lgReal" data-lg="privy" style="width:100%;margin-top:14px"><i class=i-lock></i> Sign in or create an account</button><div class="small mut" style="margin-top:6px">With your email (we send you a code) or a Solana wallet. Your Dentro wallet is created for you, nothing to install.</div><div class="small mut" style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1);text-align:center">Just exploring?</div><button class="btn sec" data-lg="demo" style="width:100%;margin-top:8px">Look around first · no account</button>':'<div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">'+(IOS?ap+gg:gg+ap)+'<button class="btn sec" data-lg="mail"><i class=i-mail></i> Demo: email code</button><button class="btn sec" data-lg="wallet"><i class=i-wallet></i> Demo: connect wallet</button></div>')}
 if(LG.step==="pk")h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><div class="bigic" aria-hidden="true">'+(IOS?'<i class=i-face></i>':'<i class=i-finger></i>')+'</div><h2 style="margin:0;text-align:center">Demo: wallet protection</h2><div class="small mut" style="text-align:center;margin-top:8px">In the real app your wallet key stays on your phone and you confirm payments with '+BIO+'. This is a <b>sample demo</b>: no real wallet, no '+BIO+', nothing is stored or secured.</div><button class="btn" style="width:100%;margin-top:16px" data-lg="pk">Continue demo</button>';
 if(LG.step==="mail")h+='<label for="lgMail">Email</label><input id="lgMail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="254" placeholder="you@email.com" value="'+escH(LG.mail||"")+'"><button class="btn" style="width:100%;margin-top:12px" data-lg="code">Continue</button><div class="small mut" style="margin-top:6px">Demo: no email is sent and nothing is stored on a server.</div>';
 if(LG.step==="code")h+='<label for="lgCode">Type any 6 digits · demo for '+escH(LG.mail)+'</label><input id="lgCode" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" enterkeyhint="done" maxlength="6" placeholder="••••••"><button class="btn" style="width:100%;margin-top:12px" data-lg="done-mail">Sign in</button><div class="small mut" style="margin-top:6px">No email was sent: this is a demo · <button class="lnk" data-lg="mail">Change email</button></div>';
 if(LG.step==="wallet")h+='<div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">'+["Phantom","Solflare","Backpack"].map(w=>'<button class="btn sec" data-lg="done-'+w+'">'+w+'</button>').join("")+'</div><div class="small mut" style="margin-top:6px">Demo: only reads your address if the wallet is on this phone (otherwise a sample one). Nothing is signed and no funds move.</div>';
 h+='<div class="small mut" style="text-align:center;margin-top:16px">By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>. Support: <a href="mailto:cybertruki@proton.me">cybertruki@proton.me</a></div>';
 showM(h);const fi=$(LG.step==="mail"?"lgMail":LG.step==="code"?"lgCode":"");if(fi)fi.focus({preventScroll:true})}
function finishLogin(via,id){const sso=via==="Apple"||via==="Google";S.user={via,email:via==="email"?id:(sso?"you@"+(via==="Apple"?"icloud.com":"gmail.com"):""),ext:via!=="email"?id:"",name:via==="email"?id.split("@")[0]:(sso?"You":short(id)),wallet:genAddr(),bal:500};save();renderTop();openLogin(undefined,"pk")}
// a bad email/code only showed a toast: the field wasn't marked invalid and a tap left focus on the button → mark it and put the cursor back, like the other forms
function lgBad(id,t){const i=$(id);i.setAttribute("aria-invalid","true");i.focus();toast(t)}
function finishPk(){S.user.pk=1;save();const t=LG.then;LG={step:0};closeM();toast("<i class=i-ok></i> Demo wallet ready · sample balance, no real funds");if(t)t();else openAccount()}
function openAccount(){const u=S.user;let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">'+escH(u.name)+'</h2>'+(u.real?'<div class="small" id="realAcct"><i class=i-ok></i> Signed in with Privy'+(u.email?' · '+escH(u.email):'')+'</div><div class="small mut">Profile saved on Dentro'+(u.ext?' · Solana wallet '+short(u.ext)+(u.walletKind==="embedded"?' (created for you)':''):' · no Solana wallet yet')+'. Balance and payments are still demo.</div>':'<div class="small mut">Demo account · '+escH(u.via==="email"?u.email:u.via==="Apple"||u.via==="Google"?u.via+' (sample, no real login)':u.via+' · '+short(u.ext||""))+'</div>');
 h+='<label for="wAddr">Your wallet · USDC on Solana</label><div class="price">'+usd(u.bal)+'</div><div class="chatbar" style="margin-top:8px"><textarea id="wAddr" class="addr" rows="2" readonly autocomplete="off" spellcheck="false">'+escH(u.wallet||"")+'</textarea><button class="btn sec" data-cpw="1" aria-label="Copy wallet address">Copy</button></div><div class="small mut" style="margin-top:6px">'+(u.real?'Deposit here. Sales are paid here. Secured with '+BIO+' · only you can move funds.':'Demo wallet: sample address and balance, no real funds.')+'</div><div id="liveBal" style="margin-top:4px"></div><label for="vtxIn">Verify a Solana payment</label><div class="chatbar"><input id="vtxIn" placeholder="Transaction signature" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><button class="btn sec" data-vtx="1">Verify</button></div><div id="vtxOut" style="margin-top:8px"></div>';
 const r=rep(ME);h+='<div class="row" style="margin-top:10px"><span>Your reputation</span><span class="m"><i class=i-up></i> '+r.u+' · <i class=i-down></i> '+r.d+'</span></div>';
 h+='<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><button class="btn sec" data-u="you"><i class=i-user></i> My profile</button><button class="btn sec" data-wd="1"><i class=i-upright></i>Withdraw</button><button class="btn sec" data-exp="1"><i class=i-key></i>Export key</button><button class="btn bad" data-logout="1"><i class=i-out></i>Sign out</button></div>';h+='<div class="small mut" style="text-align:center;margin-top:14px"><a href="/terms" target="_blank" rel="noopener">Terms</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy</a> · Support: <a href="mailto:cybertruki@proton.me">cybertruki@proton.me</a></div>';showM(h);loadLive()}
function renderTop(){$("acctBtn").innerHTML=S.user?'<span class="acct" data-acct="1"><span class="vh">Account, </span><span class="av" aria-hidden="true">'+escH(S.user.name[0].toUpperCase())+'</span>'+usd(S.user.bal)+'</span>':'<span class="acct out" data-acct="1">Sign in</span>';
 const n=S.orders.filter(o=>o.chat&&o.chat.length&&o.unread).length;$("chatBadge").innerHTML=$("chatBadge2").innerHTML=n?'<span class="badge" aria-label="'+n+' unread">'+n+'</span>':''}

const H72=72*36e5,D30=30*864e5;
function cdTxt(ms){const r=ms-Date.now(),a=Math.abs(r),h=Math.floor(a/36e5),m=Math.floor(a%36e5/6e4),sec=Math.floor(a%6e4/1e3);const t=h+'h '+String(m).padStart(2,"0")+'m '+String(sec).padStart(2,"0")+'s';return r>=0?t+' left':'Overdue by '+t}
function tickCd(){document.querySelectorAll("[data-cd]").forEach(el=>{const ms=+el.dataset.cd;el.textContent=cdTxt(ms);el.classList.toggle("late",ms<Date.now())})}
setInterval(tickCd,1000);
const fdt=t=>new Date(t).toLocaleString("en-US",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
const RESL={buyer:"Refunded to the buyer",seller:"Paid to the seller",split:"Split"};
function dispH(o){if(!o.dispAt)return "";const r=o.res,due=o.revDue||o.dispAt+7*864e5,net=o.dispAt+D30;
 let h='<div class="card disp" aria-label="Dispute status"><b><i class=i-shield></i> Dispute</b><ul class="tl" aria-label="Dispute progress">';
 h+=tlLi("done",'Dispute opened<div class="small mut">'+fdt(o.dispAt)+(o.reason?' · '+o.reason:'')+'</div>');
 h+=tlLi(r?'done':'now','Dentro reviews · decision within 7 days'+(r?'<div class="small mut">Answered in '+((r.at-o.dispAt)<36e5?'under 1\u00a0h':Math.round((r.at-o.dispAt)/36e5)+' h')+'</div>':'<div class="cd" data-cd="'+due+'">'+cdTxt(due)+'</div><div class="small mut">Due '+fdt(due)+'</div>'));
 h+=tlLi(r?'done':'','Resolved'+(r?'<div class="small mut">'+(r.to==="split"?'Split · '+r.pct+'% to seller':RESL[r.to])+' · '+fdt(r.at)+'</div>':''))+'</ul>';
 if(!r)h+='<div class="net"><i class=i-lock></i><span>If Dentro hasn\'t resolved it within 30 days, the money goes back to the buyer automatically (by '+fdt(net)+').</span></div>';
 return h+'</div>'}
const REASONS=["QR rejected at the door","Seller isn't answering","Ticket was already used","Wrong event or ticket type","Other"];
// Chat text is typed by users: escape before it goes into innerHTML
const escH=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function renderChats(id){
 const buyer=S.role==="buyer";const cs=S.orders.filter(o=>o.chat&&o.chat.length);
 if(!id){$("chatsBody").innerHTML='<h1>Chats</h1>'+(cs.length?'<div class="lst">'+cs.map(o=>{const l=S.listings.find(x=>x.id===o.listing);const last=o.chat[o.chat.length-1];const other=buyer?rep(o.seller).n:"buyer";return '<div class="card cl" data-chat="'+o.id+'"><span class="av" style="width:36px;height:36px;font-size:14px">'+other[0].toUpperCase()+'</span><div class="inf"><b>'+other+' · '+title(l)+'</b><div class="small mut">'+escH(last[1])+'</div></div><span class="st">'+LABEL[o.state]+'</span>'+(o.unread?'<span class="badge">1</span>':'')+'</div>'}).join("")+'</div>':!S.user&&!S.real?emptyH("lock","Sign in to see your chats","Chats about your orders are kept in your account.",'<button class="btn" data-acct="1">Sign in</button>'):emptyH("chat","No chats yet","If a QR doesn\'t work at the door, a chat with the other side opens here."));return}
 const o=S.orders.find(x=>x.id===id);if(!o){location.hash="#chats";return}o.unread=0;save();renderTop();
 const l=S.listings.find(x=>x.id===o.listing);const other=buyer?rep(o.seller).n:"buyer";
 let h='<h1 class="vh">Chat with '+escH(buyer?rep(o.seller).n:"the buyer")+'</h1><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><a href="#chats" class="back icon" aria-label="Back to chats"><i class=i-left></i></a><div style="flex:1;min-width:0"><b>'+(buyer?linkU(o.seller):other)+'</b><div class="small mut">'+title(l)+' · '+usd(o.price)+' · <a href="#" data-o="'+o.id+'">order</a></div></div><span class="st">'+LABEL[o.state]+'</span></div>';
 h+='<div class="lock '+(o.state==="dispute"?'dis':o.state==="issue"?'dis':'rel')+'" style="margin-bottom:10px">'+(o.state==="issue"?'<i class=i-pause></i> Money frozen while you sort it out':o.state==="dispute"?'<i class=i-shield></i> Dentro is in the chat · money frozen':o.state==="released"?'<i class=i-ok></i> Seller paid':o.state==="refunded"?'<i class=i-undo></i> Refunded to buyer':'')+'</div>'+dispH(o);
 h+='<div class="thread" id="thread" role="log" tabindex="0" aria-label="Messages with '+escH(buyer?rep(o.seller).n:"the buyer")+'">'+o.chat.map(m=>'<div class="msg '+(m[0]==="sys"?'sys':m[0]==="x"?'them':(m[0]===(buyer?'b':'s')?'me':'them'))+'">'+(m[0]==="x"?'<b class="small" style="color:var(--acc)">Dentro</b><br>':'')+escH(m[1])+'</div>').join("")+'</div>';
 if(["issue","dispute"].includes(o.state)){
  h+='<div class="chatbar"><input id="chatIn" autocomplete="off" placeholder="Message" maxlength="1000" aria-label="Message" enterkeyhint="send"><button class="btn" data-send="'+o.id+'">Send</button></div>';
  h+='<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">';
  if(buyer)h+='<button class="btn sec" data-act2="released"><i class=i-ok></i> Solved, it works now</button>';
  if(o.state==="issue")h+='<button class="btn bad" data-askx="'+o.id+'"><i class=i-shield></i> Ask Dentro to step in</button>';
  if(o.state==="dispute")h+='<button class="btn demo" data-act2="refunded">Demo · Dentro refunds buyer</button><button class="btn demo" data-act2="released">Demo · Dentro pays seller</button>';
  h+='</div>'}
 // the open chat id lives in data-cur, not data-o: [data-o] is a click target (opens the order), so any tap in the chat — even on the message box — opened the order sheet and the whole chat was announced as one button
 // keep what you were typing (and the keyboard) when the thread re-renders: the demo reply lands 1.8 s after you send
 const ci=$("chatIn"),same=$("chatsBody").dataset.cur===o.id&&location.hash==="#chats/"+o.id,keep=same&&ci?{v:ci.value,f:document.activeElement===ci}:null,seen=same&&$("thread")?$("thread").children.length:o.chat.length;
 $("chatsBody").innerHTML=h;$("chatsBody").dataset.cur=o.id;const t=$("thread");t.scrollTop=t.scrollHeight;
 const ni=$("chatIn");if(ni&&keep){ni.value=keep.v;if(keep.f)ni.focus()}
 // opening a chat: on short screens (phone sideways) the reply box sat below the fold → bring it into view once route() has scrolled
 if(ni&&!same)requestAnimationFrame(()=>{if($("chatIn")===ni)ni.scrollIntoView({block:"nearest"})});
 // the thread is rebuilt, so a live region inside it isn't announced reliably: read new messages from the other side out loud
 const fresh=o.chat.slice(seen).filter(m=>m[0]!==(buyer?'b':'s'));if(fresh.length)chatSay(fresh.map(m=>(m[0]==="x"?"Dentro: ":m[0]==="sys"?"":other+": ")+m[1]).join(". "));
}
function chatSay(t){let x=$("chatLive");if(!x){x=document.createElement("div");x.id="chatLive";x.className="vh";x.setAttribute("role","status");x.setAttribute("aria-live","polite");document.body.appendChild(x)}x.textContent="";setTimeout(()=>{x.textContent=t},60)}
function openAskSides(oid){let h='<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Ask Dentro to step in</h2><div class="small mut">Tell us what happened. Someone from Dentro joins the chat and decides with both sides.</div><label id="rsLab">Reason</label><div class="opts" role="radiogroup" aria-labelledby="rsLab">'+REASONS.map((r,i)=>'<div data-rs="'+i+'" role="radio" aria-checked="'+(RS===i)+'" class="'+(RS===i?'on':'')+'">'+r+'</div>').join("")+'</div><label for="rsTxt">Details</label><textarea id="rsTxt" maxlength="1000" placeholder="What happened at the door?"></textarea><button class="btn" style="width:100%;margin-top:12px" data-rsgo="'+oid+'"'+(RS===null?' disabled':'')+'>Send request</button>';showM(h);$("mBody").dataset.o=oid}
// --- Arbitration panel (#admin) · internal demo, not linked from the menus
const ADM_SEED=[
 {id:"D-1044",ev:"ethdenver27",item:"Robotics Demo Day · QR",price:25,buyer:"kai.sol",seller:"newuser42",reason:"Ticket was already used",h:79,
  eb:["Photo: door screen says 'already checked in' (16:07)","Paid 10\u00a0min before the event"],es:["Says the QR was never shared","Luma approval screenshot (Mar 20)"],
  chat:[["b","They told me this QR was already used at 15:58."],["s","I never sent it to anyone else, it must be a scanner problem."],["x","Lara from Dentro: checking with the host. Payment frozen."]]},
 {id:"D-1042",ev:"ethdenver27",item:"AI Agents Night · QR",price:45,buyer:"jules.eth",seller:"ana_k",reason:"QR rejected at the door",h:60,
  eb:["Video at the door: 'not on the list'","Host checks names tonight; name differs"],es:["Luma shows the spot as approved","Offered to message the host"],
  chat:[["b","Door says my name isn't on the list."],["s","My approval is valid, I can ask the host to add you."],["x","Lara from Dentro: host contacted, waiting for a reply."]]},
 {id:"D-1046",ev:"token27",item:"General Admission",price:520,buyer:"marta_k",seller:"tomeh",reason:"Wrong event or ticket type",h:31,
  eb:["Received a 1-day pass, listing said 2 days"],es:["Listing said General Admission","Original receipt (2-day)"],
  chat:[["b","It only lets me in on day 1."],["s","It was sold to me as 2 days, sharing the receipt."]]},
 {id:"D-1047",ev:"ethdenver27",item:"Stablecoins & Payments Lunch · QR",price:35,buyer:"pablo.hl",seller:"tomeh",reason:"Seller isn't answering",h:4,
  eb:["Seller silent for 3\u00a0h after 'Did it work? → No'"],es:[],chat:[["b","QR rejected and the seller doesn't answer."]]}
];
const ADM_HIST=[
 {id:"D-1039",item:"RWA Founders Dinner · QR",price:120,to:"buyer",pct:0,by:"Lara",took:6,ago:30},
 {id:"D-1036",item:"VIP · TOKEN2049",price:1180,to:"seller",pct:100,by:"Marc",took:19,ago:52},
 {id:"D-1031",item:"Solana Builders Breakfast · QR",price:15,to:"split",pct:50,by:"Lara",took:41,ago:96}
];
function admState(){if(!S.adm){const n=Date.now();S.adm={q:ADM_SEED.map(x=>Object.assign({},x,{at:n-x.h*36e5})),hist:ADM_HIST.map(x=>Object.assign({},x,{at:n-x.ago*36e5}))};save()}
 const mine=S.orders.filter(o=>o.state==="dispute").map(o=>{const l=S.listings.find(x=>x.id===o.listing);return {id:o.id,ord:1,ev:l.ev,item:title(l)+(l.kind==="qr"?' · QR':''),price:o.price,buyer:o.buyer===ME?"you":rep(o.buyer).n,seller:o.seller===ME?"you":rep(o.seller).n,reason:o.reason||"Other",at:o.dispAt||Date.now(),
  eb:[o.det||"QR didn't work at the door"],es:[],chat:(o.chat||[]).filter(m=>m[0]!=="sys")}});
 return {q:mine.concat(S.adm.q).sort((a,b)=>a.at-b.at),hist:S.adm.hist}}
function semOf(at){const e=(Date.now()-at)/36e5;return e>=72?["r","Overdue"]:e>=48?["a","Due soon"]:["g","On track"]}
function split(p,pct){const fb=p*FEE_B,fs=p*FEE_S,s=pct/100,toS=s*p-s*fs,toT=s*(fb+fs);return {toS,toT,toB:p+fb-toS-toT}}
let ADMM={mode:null,pct:50};
const admPrevH=sp=>'<div class="row"><span>To buyer</span><span class="m">'+usd(sp.toB)+'</span></div><div class="row"><span>To seller</span><span class="m">'+usd(sp.toS)+'</span></div><div class="row"><span>Dentro fees</span><span class="m">'+usd(sp.toT)+'</span></div>';
function admMsgs(c){return c.map(m=>'<div class="msg '+(m[0]==="x"?'me':'them')+'"><span class="amsg" style="color:'+(m[0]==="b"?'#93c5fd':m[0]==="s"?'#fcd34d':'#e9d5ff')+'">'+(m[0]==="b"?'Buyer':m[0]==="s"?'Seller':'Dentro')+'</span>'+escH(m[1])+'</div>').join("")}
function renderAdmin(id){if(S.real)return; // #40: real panel lives in real.js (loads after this first route); don't let the demo queue rewrite #admin/<id>
 const A=admState();const B=$("admBody");
 if(!id){const od=A.q.filter(x=>Date.now()-x.at>=H72).length,soon=A.q.filter(x=>{const e=Date.now()-x.at;return e>=48*36e5&&e<H72}).length;const avg=A.hist.length?Math.round(A.hist.reduce((a,x)=>a+x.took,0)/A.hist.length):0;
  let h='<h1 style="margin-bottom:2px">Arbitration</h1><div class="small mut">Internal · demo data · not in the menu. Promise: answer within 72\u00a0h. Safety net: full refund to the buyer after 30 days, on-chain.</div>';
  h+='<div class="kpis kw" style="margin-top:12px"><div><b>'+A.q.length+'</b><span>Open</span></div><div><b style="color:var(--warn)">'+soon+'</b><span>Due &lt; 24\u00a0h</span></div><div><b style="color:var(--neg)">'+od+'</b><span>Over 72\u00a0h</span></div><div><b>'+avg+' h</b><span>Avg answer</span></div></div>';
  h+='<div class="legend"><span><i class="sem g"></i>&lt; 48\u00a0h</span><span><i class="sem a"></i>48–72\u00a0h</span><span><i class="sem r"></i>&gt; 72\u00a0h · overdue</span></div><h2 style="margin:6px 0 8px">Queue · oldest first</h2><div class="lst">';
  h+=A.q.length?A.q.map(x=>{const sm=semOf(x.at);const el=Math.floor((Date.now()-x.at)/36e5);return '<div class="card aq" role="button" tabindex="0" data-adm="'+x.id+'"><i class="sem '+sm[0]+'" aria-hidden="true"></i><span class="vh">'+sm[1]+': </span><div class="inf"><b>'+x.item+'</b><div class="small mut">'+x.id+' · '+usd(x.price)+' · '+x.reason+'</div><div class="cd" data-cd="'+(x.at+H72)+'">'+cdTxt(x.at+H72)+'</div></div><div class="rt">opened '+(el<1?'just now':el+' h ago')+'<br>'+ev(x.ev).name.replace(" 2027","")+'<br>refund net in '+Math.max(0,Math.ceil((x.at+D30-Date.now())/864e5))+' d</div></div>'}).join(""):emptyH("ok","No open disputes","Nothing waiting for Dentro.");
  h+='</div><h2 style="margin:18px 0 8px">History</h2><div class="lst">'+A.hist.map(x=>'<div class="card aq" style="cursor:default"><i class="sem g" aria-hidden="true"></i><div class="inf"><b>'+x.item+'</b><div class="small mut">'+x.id+' · '+usd(x.price)+' · '+(x.to==="split"?'Split '+x.pct+'% to seller':RESL[x.to])+'</div></div><div class="rt">'+x.by+' · '+x.took+' h<br>'+fdt(x.at)+'</div></div>').join("")+'</div>';
  B.innerHTML=h;tickCd();return}
 const x=A.q.find(y=>y.id===id);if(!x){location.hash="#admin";return}const sm=semOf(x.at),p=x.price;
 let h='<a href="#admin" class="back"><i class=i-left></i>Queue</a><h1 style="margin:14px 0 2px">'+x.item+'</h1><div class="small mut">'+x.id+' · '+ev(x.ev).name+' · '+usd(p)+' + fees · '+x.reason+'</div>';
 h+='<div class="lock dis" style="margin-top:12px"><i class="sem '+sm[0]+'" aria-hidden="true"></i><span><b>'+sm[1]+'</b> · opened '+fdt(x.at)+' · <span class="cd" data-cd="'+(x.at+H72)+'">'+cdTxt(x.at+H72)+'</span><br><span class="small mut">On-chain safety net: full refund to the buyer from '+fdt(x.at+D30)+'</span></span></div>';
 h+='<div class="row" style="margin-top:10px"><span>Buyer</span><span>'+x.buyer+'</span></div><div class="row"><span>Seller</span><span>'+x.seller+'</span></div><div class="row"><span>Escrowed</span><span class="m">'+usd(p*(1+FEE_B))+' USDC</span></div>';
 h+='<h2>Evidence</h2><div class="evg"><div class="card"><b style="color:#93c5fd">Buyer</b><ul>'+(x.eb.length?x.eb.map(e=>'<li>'+escH(e)+'</li>').join(""):'<li class="mut">Nothing yet</li>')+'</ul></div><div class="card"><b style="color:#fcd34d">Seller</b><ul>'+(x.es.length?x.es.map(e=>'<li>'+escH(e)+'</li>').join(""):'<li class="mut">No answer yet</li>')+'</ul></div></div>';
 h+='<h2>Chat</h2><div class="thread" style="min-height:0">'+(x.chat.length?admMsgs(x.chat):'<div class="msg sys">No messages</div>')+'</div><div class="chatbar" style="margin-top:8px"><input id="admIn" autocomplete="off" placeholder="Message both as Dentro" aria-label="Message as Dentro"><button class="btn" data-admsend="'+x.id+'">Send</button></div>';
 const m=ADMM.mode,pct=m==="buyer"?0:m==="seller"?100:ADMM.pct,sp=split(p,pct);
 h+='<h2>Decision</h2><div class="adm-res"><div class="seg3"><button class="btn sec'+(m==="buyer"?' on':'')+'" data-admm="buyer" aria-pressed="'+(m==="buyer")+'">To buyer</button><button class="btn sec'+(m==="seller"?' on':'')+'" data-admm="seller" aria-pressed="'+(m==="seller")+'">To seller</button><button class="btn sec'+(m==="split"?' on':'')+'" data-admm="split" aria-pressed="'+(m==="split")+'">Split %</button></div>';
 if(m==="split")h+='<label for="admPct">Seller share · <b id="admPctV">'+ADMM.pct+'%</b></label><input type="range" id="admPct" min="0" max="100" step="5" value="'+ADMM.pct+'">';
 if(m)h+='<div id="admPrev">'+admPrevH(sp)+'</div><button class="btn" data-admgo="'+x.id+'">Resolve · '+(m==="split"?pct+'% to seller':m==="buyer"?'refund buyer':'pay seller')+'</button>';
 else h+='<div class="small mut">Pick an outcome. Fees are charged only on the part that goes to the seller (same rule as the on-chain escrow).</div>';
 B.innerHTML=h+'</div>';tickCd()}
document.addEventListener("input",e=>{if(e.target.id!=="admPct")return;ADMM.pct=+e.target.value;const x=admState().q.find(y=>y.id===location.hash.split("/")[1]);if(!x)return;$("admPctV").textContent=ADMM.pct+"%";$("admPrev").innerHTML=admPrevH(split(x.price,ADMM.pct));const b=document.querySelector("[data-admgo]");if(b)b.textContent="Resolve · "+ADMM.pct+"% to seller"});
function admClick(d){
 if(d.adm){ADMM={mode:null,pct:50};location.hash="#admin/"+d.adm;return true}
 if(d.admm){ADMM.mode=d.admm;renderAdmin(location.hash.split("/")[1]);return true}
 if(d.admsend){const v=($("admIn").value||"").trim();if(!v)return true;const x=admState().q.find(y=>y.id===d.admsend);if(x.ord){const o=S.orders.find(y=>y.id===x.id);o.chat.push(["x",v]);o.unread=1}else{S.adm.q.find(y=>y.id===x.id).chat.push(["x",v])}save();renderAdmin(x.id);return true}
 if(d.admgo){const x=admState().q.find(y=>y.id===d.admgo);const m=ADMM.mode,pct=m==="buyer"?0:m==="seller"?100:ADMM.pct;const to=pct===0?"buyer":pct===100?"seller":"split";const now=Date.now();
  if(x.ord){const o=S.orders.find(y=>y.id===x.id);o.res={to,pct,at:now};o.state=pct===0?"refunded":"released";o.chat.push(["x","Dentro decision: "+(to==="split"?pct+"% to the seller, the rest back to the buyer.":to==="buyer"?"full refund to the buyer.":"the seller is paid.")]);o.chat.push(["sys","Dispute resolved"]);o.unread=1;if(pct>0)pay(o,pct);refund(o,pct)}
  else S.adm.q=S.adm.q.filter(y=>y.id!==x.id);
  S.adm.hist.unshift({id:x.id,item:x.item,price:x.price,to,pct,by:"You",took:Math.max(1,Math.round((now-x.at)/36e5)),at:now});save();ADMM={mode:null,pct:50};toast("<i class=i-ok></i> Resolved · "+x.id);location.hash="#admin";return true}
 return false}

// 4-dic (Vacas) · demo dispute money follows split(): seller gets (price − fee) × pct%, buyer gets back (price + Dentro fee) × (100 − pct)%;
// the network charge is never refunded (Terms §3)
function pay(o,pct=100){if(o.paid)return;o.paid=1;if(o.seller===ME&&S.user){S.user.bal=Math.round((S.user.bal+(o.price-o.feeS)*pct/100)*1e6)/1e6;renderTop()}}
function refund(o,pct){if(o.refd||pct>=100)return;o.refd=1;if(o.buyer===ME&&S.user){S.user.bal=Math.round((S.user.bal+(o.price+o.feeB)*(100-pct)/100)*1e6)/1e6;renderTop()}}
function simulateSale(l){setTimeout(()=>{if(l.sold||!S.listings.includes(l))return;l.sold=true;S.orders.unshift(newOrder(l,"mia"));save();toast("<i class=i-ok></i> Sold! Check your sales");const b=$("mBody");if($("m").classList.contains("on")&&(b.dataset.lst===l.id||b.dataset.l===l.id))openCustody(l.id);if(location.hash==="#orders")renderOrders()},4000)}
document.addEventListener("click",e=>{
 const t=e.target.closest(CLK);
 if(e.target.id==="m")return closeM();if(!t)return;const d=t.dataset;
 if(window.RealUI&&RealUI.click(d,t,e))return;
 if(d.watch){const a=($("watchIn").value||"").trim();if(!isAddr(a))return toast("Paste a valid Solana address");S.user.watch=a;save();loadLive();return}
 if(d.unwatch){delete S.user.watch;save();loadLive();return}
 if(d.vtx){verifyTx();return}
 if(admClick(d))return;
 if(d.sonote){NOTE_OPEN=!NOTE_OPEN;renderMarket();return}
 if(d.sfoc){S.focus=S.focus===d.sfoc?null:d.sfoc;save();renderMarket();return}
 if(d.onb!==undefined){onbGo(d.onb);return}
 if(d.inst!==undefined){instGo(d.inst);return}
 if(d.r){S.role=d.r;save();document.querySelectorAll("[data-r]").forEach(x=>x.classList.toggle("on",x.dataset.r===d.r));if(location.hash.startsWith("#orders/"))location.hash="#orders";else route();return}
 if(d.u){e.preventDefault();e.stopPropagation();closeM();location.hash="#u/"+d.u;return}
 if(d.lrm){const i=S.listings.findIndex(x=>x.id===d.lrm);if(i<0)return;if(S.listings[i].sold||S.orders.some(o=>o.listing===d.lrm)){toast("Already sold · it's in your sales");return openCustody(d.lrm)}if(!confirm("Remove this listing from the market?"))return;S.listings.splice(i,1);delete S.fav[d.lrm];save();closeM();route();toast("Listing removed");return}
 if(d.fav){S.fav[d.fav]=!S.fav[d.fav];save();toast(S.fav[d.fav]?"<i class=i-heartf></i> Saved":"Removed from saved");if($("m").classList.contains("on")&&$("mBody").dataset.lst)openListing(d.fav);route();return}
 if(d.offer){OFF=0;if(needLogin(()=>openOffer(d.offer)))return;openOffer(d.offer);return}
 if(d.oq){$("offIn").value=d.oq;$("offIn").removeAttribute("aria-invalid");return}
 if(d.offgo){const l=S.listings.find(x=>x.id===d.offgo);const oi=$("offIn"),bad=t=>{oi.setAttribute("aria-invalid","true");oi.focus();toast(t)};oi.removeAttribute("aria-invalid");const er=amtErr(oi);if(er)return bad(er);const a=+oi.value;if(a>=l.price)return bad("That's the full price · just tap Buy");l.offer={by:ME,amt:a,st:"pending"};save();closeM();toast("Offer sent to "+rep(l.seller).n);route();setTimeout(()=>answerOffer(l.id,l.offer),2500);return}
 if(d.ctr){const l=S.listings.find(x=>x.id===d.ctr);if(!l||!l.offer||l.offer.st!=="countered")return;l.offer.amt=l.offer.ctr;l.offer.st="accepted";save();if($("m").classList.contains("on"))closeM();route();toast("Counter accepted · buy at "+usd(l.offer.amt));return}
 if(d.qr){e.stopPropagation();openQR(d.qr);return}
 if(d.pass){toast("Prototype: pass added to your wallet app");return}
 if(d.simme){const c=ev(S.ev).center;setMe([c[0]-0.004,c[1]+0.004],30,true);return}
 if(d.unsim){ME_LL=null;ME_SIM=false;renderMap();return}
 if(d.fx){S.f[d.fx]=!S.f[d.fx];save();renderMarket();return}
 if(d.mv){S.f.view=d.mv;save();renderMarket();return}
 if(d.fclear){Object.assign(S.f,{q:"",tier:"all",day:"all",min:"",max:"any",trusted:false,saved:false,coll:false});S.kind="all";S.focus=null;save();renderMarket();return}
 if(d.alert){if(needLogin(()=>openAlert()))return;openAlert();return}
 if(d.an){AN[d.an]=!AN[d.an];document.querySelectorAll("[data-an]").forEach(x=>x.classList.toggle("on",!!AN[x.dataset.an]));if($("alTgW"))$("alTgW").hidden=!AN.tg;return}
 if(d.algo){const bad=(i,t)=>{if(i.tagName==="INPUT")i.setAttribute("aria-invalid","true");i.focus();toast(t)};["alP","alTg"].forEach(x=>$(x).removeAttribute("aria-invalid"));if(!AN.mail&&!AN.tg)return bad(document.querySelector("[data-an]"),"Pick email or Telegram");const er=amtErr($("alP"));if(er)return bad($("alP"),er);const tgh=AN.tg?($("alTg").value||"").trim():"";if(AN.tg&&!/^@?\w{4,}$/.test(tgh))return bad($("alTg"),"Enter your Telegram @");const na={ev:S.ev,w:$("alW").value,p:+$("alP").value||0,mail:AN.mail,tg:AN.tg,tgh:tgh?(tgh[0]==="@"?tgh:"@"+tgh):""},ix=S.alerts.findIndex(a=>a.ev===na.ev&&a.w===na.w);if(ix>=0)S.alerts[ix]=na;else S.alerts.push(na);save();closeM();renderMarket(); // same ticket again updates the alert instead of stacking a copy
  const n=S.listings.filter(l=>l.ev===na.ev&&vis(l)&&l.seller!==ME&&ep(l)<na.p&&(na.w==="Any ticket"||(na.w==="Any side event QR"?l.kind==="qr":l.kind==="transfer"&&l.tier===na.w))).length;
  toast("<i class=i-bell></i> Alert "+(ix>=0?"updated":"set")+(n?" · "+n+" already listed under "+usd(na.p):""));return}
 if(d.aldel!==undefined){S.alerts.splice(+d.aldel,1);save();renderMarket();openAlert();toast("Alert removed");return}
 if(d.link){S.user.links=S.user.links||{};S.user.links[d.link]=S.user.links[d.link]?"":(d.link==="x"?"@"+S.user.name:"1");save();renderProfile(ME);toast(S.user.links[d.link]?"Connected":"Disconnected");return}
 if(d.lshare){shareListing(d.lshare);return}
 if(d.eshare){shareEvent();return}
 if(d.share){shareProfile();return}
 if(d.report){openReportU(hsub());return}
 if(d.repgo){const t=$("repTxt"),why=(t.value||"").trim();if(why.length<3){t.setAttribute("aria-invalid","true");t.focus();return toast("Tell us a bit more (3+ characters)")}S.reported=S.reported||{};S.reported[d.repgo]=why;save();closeM();renderProfile(d.repgo);toast("<i class=i-ok></i> Thanks · Dentro will review it");return}
 if(d.lst){if(e.target.closest("#m"))return;openListing(d.lst);return}
 if(d.qrrep){e.stopPropagation();$("qrFile").click();return}
 if(d.qrdel){e.stopPropagation();qrData=null;$("qrFile").value="";renderQrBox();return}
 if(d.th){TH=d.th;document.querySelectorAll("#thumbs div").forEach(x=>x.classList.toggle("on",x.dataset.th===TH));$("rateGo").disabled=false;return}
 if(d.rate){const o=S.orders.find(x=>x.id===CURO);if(!TH)return;o.rated=TH;S.rep=S.rep||{};S.rep[o.seller]=S.rep[o.seller]||{u:0,d:0};S.rep[o.seller][TH==="up"?"u":"d"]++;TH=null;save();openOrder(o.id);toast("Thanks for rating");return}
 if(d.acct){S.user?openAccount():openLogin(null);return}
 if(d.lg){if(d.lg==="privy")return realLogin();if(d.lg==="mail"||d.lg==="wallet"||d.lg==="demo")return openLogin(undefined,d.lg);if(d.lg==="code"){const m=$("lgMail").value.trim();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m))return lgBad("lgMail","Enter a valid email");LG.mail=m;return openLogin(undefined,"code")}
  if(d.lg==="pk")return finishPk();if(d.lg==="done-mail"){if(!/^\d{6}$/.test($("lgCode").value.trim()))return lgBad("lgCode","Enter the 6-digit code");return finishLogin("email",LG.mail)}
  const v=d.lg.slice(5);if(v!=="Apple"&&v!=="Google"){connectExt(v).then(a=>{if(!a)toast(v+" not found on this device · using a demo address");finishLogin(v,a||genAddr());if(a){S.user.watch=a;save()}});return}return finishLogin(v,v==="Apple"?"Apple ID":"Google")}
 if(d.exp){toast("<i class=i-lock></i> Confirm with "+BIO+" to reveal your key (prototype)");return}
 if(d.logout){if(S.user&&S.user.real)privyOut();S.user=null;save();closeM();route();toast("Signed out");return}
 if(d.cpw){const f=$(d.cpw==="1"?"wAddr":d.cpw),w=f.id==="custMail"?["Email","email"]:f.id==="shUrl"?["Link","link"]:["Address","address"],no=()=>{f.focus();f.select();toast("Couldn't copy · "+w[1]+" selected, copy it by hand")};try{navigator.clipboard.writeText(f.value).then(()=>toast("<i class=i-ok></i> "+w[0]+" copied"),no)}catch(_){no()}return}
 if(d.wd){toast("Prototype: withdrawal sent");return}
 if(d.topup){S.user.bal+=500;save();renderTop();openBuy(d.topup,1);return}
 if(d.nt){const im=$("ntMail"),it=$("ntTg");if(im)NT.mv=im.value;if(it)NT.tv=it.value;NT[d.nt]=!NT[d.nt];const [e1,s1]=$("mBody").dataset.s.split("|");openSide._same=1;openSide(e1,s1);openSide._same=0;const nb=document.querySelector('#ntf [data-nt="'+d.nt+'"]');if(nb)nb.focus();return}
 if(d.wantgo){const m=NT.mail?($("ntMail").value||"").trim():"",tg=NT.tg?($("ntTg").value||"").trim():"";const bad=(i,t)=>{i.setAttribute("aria-invalid","true");i.focus();toast(t)};if(NT.mail&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m))return bad($("ntMail"),"Enter a valid email");if(NT.tg&&!/^@?\w{4,}$/.test(tg))return bad($("ntTg"),"Enter your Telegram @");S.want[d.wantgo]={mail:m,tg};wantOpen=null;NT.mv=NT.tv=null;save();const [e1,s1]=$("mBody").dataset.s.split("|");openSide._same=1;openSide(e1,s1);openSide._same=0;toast("<i class=i-bell></i> You're on the list");return}
 if(d.unwant){delete S.want[d.unwant];save();const [e1,s1]=$("mBody").dataset.s.split("|");openSide._same=1;openSide(e1,s1);openSide._same=0;const wb=document.querySelector('#mBody [data-want]');if(wb)wb.focus();toast("<i class=i-bell></i> Notifications off for this event");return}
 if(d.gochat){closeM();location.hash="#chats/"+d.gochat;return}
 if(d.chat){location.hash="#chats/"+d.chat;return}
 if(d.askx){RS=null;openAskSides(d.askx);return}
 if(d.rs!==undefined){RS=+d.rs;document.querySelectorAll(".opts [data-rs]").forEach(x=>{x.classList.toggle("on",+x.dataset.rs===RS);x.setAttribute("aria-checked",+x.dataset.rs===RS)});document.querySelector("[data-rsgo]").disabled=false;return}
 if(d.rsgo){const o=S.orders.find(x=>x.id===d.rsgo);const det=$("rsTxt").value.trim();o.state="dispute";o.dispAt=Date.now();o.det=det;o.reason=REASONS[RS];o.chat.push(["sys",(S.role==="buyer"?"Buyer":"Seller")+" asked Dentro to step in · "+REASONS[RS]+(det?" — "+det:"")]);o.chat.push(["x","Hi both, I'm Lara from Dentro. I've frozen the payment and I'm checking the ticket now. You'll have an answer within 72\u00a0h."]);save();closeM();renderChats(o.id);toast("Dentro joined the chat");return}
 if(d.act2){const o=S.orders.find(x=>x.id===$("chatsBody").dataset.cur);if(o.dispAt&&!o.res)o.res={to:d.act2==="refunded"?"buyer":"seller",pct:d.act2==="refunded"?0:100,at:Date.now()};o.state=d.act2;o.chat.push(["sys",{released:"Marked as solved · seller paid",refunded:"Dentro refunded the buyer"}[d.act2]]);if(d.act2==="released")pay(o);else refund(o,0);save();renderChats(o.id);toast(LABEL[d.act2]);return}
 if(t.closest("#sKind")&&d.k){if(d.k==="transfer"&&ev($("sEvent").value).sideOnly){toast("ETHDenver admission is free · sell side event QRs");return}if(d.k==="qr"&&!(ev($("sEvent").value).sides||[]).length){toast("No side events listed for "+ev($("sEvent").value).name+" yet · sell a main ticket");return}sKind=d.k;document.querySelectorAll("#sKind div").forEach(x=>x.classList.toggle("on",x.dataset.k===sKind));$("sSideWrap").style.display=sKind==="qr"?"":"none";$("sQrWrap").style.display=sKind==="qr"?"":"none";$("sTierWrap").style.display=sKind==="qr"?"none":"";return}
 if(d.me){const sw=S.ev!==d.me;S.ev=d.me;sellEv=null;mapDay=null;mapScope="ev";if(sw&&ME_SIM){ME_LL=null;ME_SIM=false}save();renderMap()}else if(d.day){mapDay=d.day==="all"?null:d.day;renderMap()}else if(d.msc){if(t.disabled)return;mapScope=d.msc;mapDay=null;mapMonth=d.msc==="mo"?evMonth(ev(S.ev)):null;mapWeek=null;renderMap()}else if(d.mwk){if(t.disabled)return;mapWeek=isoAdd(mapWeek,7*+d.mwk);mapDay=null;renderMap()}else if(d.side)openSide(d.sev||S.ev,d.side);
 else if(d.goqr){closeM();S.kind="qr";S.focus=d.goqr;save();location.hash="#market"}
 else if(d.want){const [e1,s1]=$("mBody").dataset.s.split("|");if(needLogin(()=>{wantOpen=s1;openSide(e1,s1)}))return;wantOpen=d.want;openSide._same=1;openSide(e1,s1);openSide._same=0}
 else if(d.unfocus){S.focus=null;save();renderMarket()}
 else if(d.e){S.ev=d.e;sellEv=null;S.focus=null;S.kind=ev(d.e).sideOnly?"qr":"all";S.f.tier="all";S.f.day="all";save();renderMarket()}else if(d.k){S.kind=d.k;S.focus=null;save();renderMarket()}
 else if(d.buy){if(needLogin(()=>openBuy(d.buy)))return;openBuy(d.buy)}
 else if(d.close!==undefined)closeM();
 else if(d.pay)openBuy(d.pay,1);
 else if(d.confirm)createOrder(d.confirm);
 else if(d.o){e.preventDefault();openOrder(d.o)}
 else if(d.lc)openCustody(d.lc);
 else if(d.cust){const l=S.listings.find(x=>x.id===$("mBody").dataset.l);l.custody=d.cust;save();openCustody(l.id);renderOrders();if(d.cust==="held"){toast("Live on the market");simulateSale(l)}}
 else if(d.act){const o=S.orders.find(x=>x.id===CURO);o.state=d.act;if(d.act==="released")pay(o);
  if(d.act==="issue"){o.chat=[["sys","Chat opened · QR didn't work · money frozen"]];o.unread=1;save();closeM();location.hash="#chats/"+o.id;toast("Chat with the seller opened");return}
  save();openOrder(o.id);renderOrders();toast(LABEL[d.act])}
 else if(d.send){const o=S.orders.find(x=>x.id===d.send);const v=$("chatIn").value.trim();if(!v){$("chatIn").focus();return}const me=S.role==="buyer"?"b":"s";o.chat.push([me,v]);save();$("chatIn").value="";renderChats(o.id);$("chatIn").focus();
  if(!o.replied){o.replied=1;setTimeout(()=>{o.chat.push([me==="b"?"s":"b",me==="b"?"Sorry! Can you try again? I just checked and it should be valid.":"Ok, trying again now."]);save();if(location.hash==="#chats/"+o.id)renderChats(o.id)},1800)}}
});
document.addEventListener("change",e=>{const f=e.target.dataset&&e.target.dataset.f;if(!f)return;S.f[f]=e.target.value;save();renderMarket()});
$("mQ").oninput=e=>{clearTimeout($("mQ")._t);$("mQ")._t=setTimeout(()=>{S.f.q=e.target.value;save();renderMarket()},150)};
$("sEvent").onchange=()=>{fillSides();sellGuard()};$("sPrice").oninput=netCalc;
// Runs after every input listener on the field (incl. the currency picker in pay.js), so the check always has the last word.
// 10-dic: money fields are type=text inputmode=decimal — type=number dropped the comma of a European keypad ("12,5" → 125, listed at 10×) or emptied the field.
// Runs before the field handlers (window, capture): a decimal comma becomes a point; with both, the last one is the decimal ("1.234,50" / "1,234.50" → 1234.50); spaces go.
// A comma followed by exactly 3 digits groups thousands ("1,200" on a US keypad → 1200, not $1.20): typed key by key the comma turns into a point first and data-cm keeps where, so its 3rd digit drops it again.
window.addEventListener("input",e=>{const t=e.target;if(!t||t.tagName!=="INPUT"||t.inputMode!=="decimal")return;const v=t.value,c=v.lastIndexOf(","),d=v.lastIndexOf("."),fl=t.dataset.cm?+t.dataset.cm:-1;
 if(!/[,\s]/.test(v)&&!(fl>=0&&d===fl&&/^\d*\.\d{3}$/.test(v))){if(fl>=0&&d!==fl)delete t.dataset.cm;return}
 let dot=-1,cm=false;if(c<0)dot=fl>=0&&d===fl&&/^[\d\s]*\.\d{3}$/.test(v)?-1:-2;else if(d>c)dot=d;else if(d>=0)dot=c;else if(!/^\d{3}$/.test(v.slice(c+1))){dot=c;cm=true}
 const k=(ch,i)=>/\s/.test(ch)||(dot===-2?false:(ch===","||ch===".")&&i!==dot); // dot -2: only spaces go
 const pos=t.selectionStart==null?v.length:t.selectionStart;let out="",at=0;for(let i=0;i<v.length;i++){if(i===pos)at=out.length;if(!k(v[i],i))out+=v[i]===","?".":v[i]}if(pos>=v.length)at=out.length;
 if(cm)t.dataset.cm=out.indexOf(".");else if(dot!==-2)delete t.dataset.cm;
 if(out!==v){t.value=out;try{t.setSelectionRange(at,at)}catch(_){}}},true);
document.addEventListener("input",e=>{if(e.target.id==="sPrice")priceCheck();if(e.target.id==="repTxt"||e.target.id==="offIn"||e.target.id==="lgMail"||e.target.id==="lgCode")e.target.removeAttribute("aria-invalid")});document.addEventListener("change",e=>{if(e.target.id!=="alW")return;const a=alMatch(e.target.value),b=document.querySelector("[data-algo]");if(a){$("alP").value=a.p;AN={mail:!!a.mail,tg:!!a.tg};document.querySelectorAll("[data-an]").forEach(x=>x.classList.toggle("on",!!AN[x.dataset.an]));$("alTgW").hidden=!AN.tg;if(a.tgh)$("alTg").value=a.tgh}if(b)b.textContent=a?"Update alert":"Set alert"});document.addEventListener("change",e=>{if(e.target.id==="sCur")priceCheck()});
$("qrBox").onclick=e=>{if(e.target.id!=="qrFile"&&!qrData)$("qrFile").click()};
$("qrFile").onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{qrData=r.result;renderQrBox()};r.readAsDataURL(f)};
$("sGo").onclick=()=>{if(S.real&&window.RealUI)return RealUI.publish();if(needLogin(()=>{closeM();renderSell()}))return;if(!priceCheck())return;const p=+$("sPrice").value;if(!p)return sellBad("price","Enter a price");if(sKind==="qr"&&!qrData)return sellBad("qr","Upload your QR screenshot");
 const l={id:"L"+Date.now(),ev:$("sEvent").value,kind:sKind,price:p,seller:ME,wallet:S.user.wallet,ts:Date.now()};
 const cur=$("sCur")&&$("sCur").value;if(cur&&window.PayAny){const u=PayAny.toUsdc(p,cur);if(u===null&&cur!=="USD")return toast("Can't load the live "+cur+" rate right now (offline?). Switch to USD or try again when you're online");if(u!==null){l.cur=cur;l.fiat=p;l.price=u}} // demo: same local-currency pricing as real mode; no rate (offline / CoinGecko down) → USD sells 1:1 in USDC instead of getting stuck
 if(sKind==="qr"){l.side=$("sSide").value;l.qr=qrData}else{l.tier=$("sTier").value;l.custody="send"}
 S.listings.unshift(l);if(S.user.real)syncListing(l);S.role="seller";save();document.querySelectorAll("[data-r]").forEach(x=>x.classList.toggle("on",x.dataset.r==="seller"));
 if(sKind==="transfer"){location.hash="#orders";openCustody(l.id)}else{toast("Published");simulateSale(l);S.ev=l.ev;S.kind="all";location.hash="#market"}};
document.querySelectorAll("[data-r]").forEach(x=>x.classList.toggle("on",x.dataset.r===S.role));

// ---- v9: real accounts (Privy login -> /api/me -> Supabase). Demo mode stays when signed out. ----
const PRIVY_ON=!!window.SIDES_PRIVY_APP_ID;let PRV=null;
function loadPrivy(){if(PRV)return PRV;PRV=new Promise((res,rej)=>{const sc=document.createElement("script");sc.type="module";sc.src="privy/main.js?v=20";sc.onload=()=>{if(window.SidesPrivy)res(window.SidesPrivy);else{PRV=null;rej(new Error("privy_unavailable"))}};sc.onerror=()=>{PRV=null;rej(new Error("privy_unavailable"))};document.head.appendChild(sc)});return PRV}
async function sapi(path,opt){const P=await loadPrivy();const t=await P.getAccessToken();if(!t)throw new Error("no_session");opt=opt||{};const r=await fetch(path,Object.assign({},opt,{headers:Object.assign({authorization:"Bearer "+t,"content-type":"application/json"},opt.headers||{})}));const j=await r.json().catch(()=>({}));if(!r.ok||j.ok===false)throw new Error(j.error||"http_"+r.status);return j}
function applyProfile(p,wk,adm){if(window.RealUI)return RealUI.enter(p,wk,adm);const a=p.solana_address||"",old=S.user||{};S.user={via:"privy",real:1,did:p.privy_did,pid:p.id,email:p.email||"",ext:a,name:p.display_name||"you",wallet:a||old.wallet||genAddr(),walletKind:wk||old.walletKind||"",watch:a||old.watch,bal:old.real?old.bal:500,pk:1};save();renderTop()}
async function pullMine(){try{const j=await sapi("/api/listings?mine=1");let n=0;for(const r of j.listings||[]){const cid=r.client_id||r.id;if(!ev(r.event_id)||S.listings.some(x=>x.id===cid))continue;const l={id:cid,ev:r.event_id,kind:r.kind,price:+r.price_usdc,seller:ME,wallet:r.payout_wallet||S.user.wallet,ts:Date.parse(r.created_at)||Date.now(),remote:r.id};if(r.kind==="qr"){if(!side(r.event_id,r.side_id))continue;l.side=r.side_id}else{l.tier=escH(r.tier);l.custody=r.custody||"send"}S.listings.unshift(l);n++}if(n){save();route()}}catch(_){}}
async function syncListing(l){try{const j=await sapi("/api/listings",{method:"POST",body:JSON.stringify({client_id:l.id,event_id:l.ev,kind:l.kind,side_id:l.side,tier:l.tier,price:l.price,custody:l.custody})});l.remote=j.listing&&j.listing.id;save()}catch(e){toast("Saved here only · "+e.message)}}
function privyOut(){if(window.SidesPrivy)window.SidesPrivy.logout().catch(()=>{})}
async function realLogin(){const then=LG.then;closeM();toast("Opening secure sign-in…");try{const P=await loadPrivy();const {token}=await P.login();const r=await fetch("/api/me",{method:"POST",headers:{authorization:"Bearer "+token}});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw new Error(j.error||"http_"+r.status);applyProfile(j.profile,j.wallet_kind,j.admin);LG={step:0};toast("<i class=i-ok></i> Signed in · "+escH(S.user.email||short(S.user.wallet)));if(then)then();else openAccount()}catch(e){const m=String(e&&e.message||e);if(!/exited|closed/i.test(m))toast("Sign-in failed · "+m)}}
if(PRIVY_ON&&S.real&&S.user&&S.user.real)loadPrivy().then(P=>P.ready).then(async P=>{if(!P.state().authenticated){if(window.RealUI)return RealUI.leave("Session ended · sign in again");S.user=null;save();renderTop();route();return}const j=await sapi("/api/me");applyProfile(j.profile,j.wallet_kind,j.admin)}).catch(()=>{});
// declared before the first route(): opening a #orders/<id> link runs checkTx() right away, and a later const would throw (stuck on "Checking…")
const API=location.protocol.startsWith("http")?"/api":null;
const TXC={};
window.onhashchange=route;route();
// "Skip to content" jumps to the open screen's heading, not to #main: that hash made route() show Market and the user lost the screen (Sell form, ticket, chat)
document.querySelector(".skiplink").addEventListener("click",e=>{e.preventDefault();const s=document.querySelector("section.on"),t=s&&[...s.querySelectorAll("h1")].find(x=>x.getClientRects().length)||$("main");if(t.tagName==="H1")t.tabIndex=-1;t.focus();t.scrollIntoView({block:"nearest"})});
// offline (venue wifi, metro): the app kept showing the listings saved on the phone as if they were live and only said so after a failed tap
// → a bar under the top nav says so while offline, and «Back online» for 3 s when the connection returns (visitor.js/tickets.js already reload on "online")
function netBar(on){const b=$("netBar");if(!b)return;clearTimeout(netBar.t);if(!on){document.documentElement.classList.add("off");b.className="netbar";b.innerHTML='<i class=i-info></i>You\'re offline · showing what\'s saved on this phone. Buying, selling and chat need a connection.'}else if(b.textContent){b.className="netbar ok";b.textContent="Back online";netBar.t=setTimeout(()=>{b.textContent="";b.className="netbar";document.documentElement.classList.remove("off")},3000)}}
addEventListener("offline",()=>netBar(false));addEventListener("online",()=>netBar(true));if(!navigator.onLine)netBar(false);
// back gesture/button with the sheet open closes the sheet (showM pushes a history entry); a leftover entry from closeM()+navigate is skipped
addEventListener("popstate",e=>{if(window.fbPop&&window.fbPop(e))return;if($("m").classList.contains("on"))closeM(true);else if(e.state&&e.state.sheet)history.back()});
// Share a listing: ?l=<id> opens its sheet (#38). Real listings load async, so retry for a few seconds.
function listingUrl(id){return location.origin+location.pathname+"?l="+encodeURIComponent(id)}
// Share a profile: your own is #u/you locally, so share your public id (#u/u:<id>) or the receiver just sees their own profile; native sheet first, toast only when the copy really worked
// demo: Report asks what happened (as Real mode does) instead of thanking you on a single tap; reported profiles say so
function openReportU(k){if(!k||k===ME)return;
 showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Report '+escH(rep(k).n)+'</h2><div class="small mut">Dentro reviews every report. Fake QRs, scams, harassment or spam.</div><label for="repTxt">What happened?</label><textarea id="repTxt" maxlength="500" placeholder="A few words help us act faster"></textarea><button class="btn bad" style="width:100%;margin-top:12px" data-repgo="'+escH(k)+'">Send report</button>');setTimeout(()=>{const t=$("repTxt");if(t)t.focus()},50)}
// no share sheet and no clipboard (http, old WebView, permission denied): the link went into a 2.2 s toast nobody could copy → a sheet with the link selected and a Copy button
function copyLink(url,ok){const no=()=>{showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Copy this link</h2><label for="shUrl">Couldn\'t copy it automatically. Press and hold the link to copy it.</label><div class="chatbar" style="margin-top:0"><textarea id="shUrl" class="addr" rows="3" readonly autocomplete="off" spellcheck="false">'+escH(url)+'</textarea><button class="btn sec" data-cpw="shUrl" aria-label="Copy link">Copy</button></div>');setTimeout(()=>{const f=$("shUrl");if(f){f.focus();f.select()}},50)};
 try{navigator.clipboard.writeText(url).then(()=>toast("<i class=i-ok></i> "+ok),no)}catch(_){no()}}
function shareProfile(){const k=hsub()||ME,own=k===ME;
 if(own&&!(S.real&&S.user&&S.user.pid))return toast("Demo profiles live on this phone only · sign in to share yours");
 const url=location.origin+location.pathname+"#u/"+(own?"u:"+S.user.pid:encodeURIComponent(k).replace(/%3A/gi,":")),t=(own?S.user.rawName||S.user.name||"My":rep(k).n)+" · seller profile on Dentro";
 if(navigator.share)return navigator.share({title:t,text:t,url}).catch(()=>{});
 copyLink(url,"Profile link copied")}
function shareEvent(){const e=ev(S.ev),url=location.origin+location.pathname+"?e="+encodeURIComponent(e.id),t=e.name+" · "+(e.sideOnly?"side event QRs":"tickets")+" on Dentro";
 if(navigator.share)return navigator.share({title:t,text:t,url}).catch(()=>{});
 copyLink(url,"Link copied")}
function shareListing(id){const l=S.listings.find(x=>x.id===id);if(!l)return;
 if(l.seller===ME&&!l.real&&!l.remote)return toast("Demo listings live on this phone only · sign in to share yours"); // a local id: the receiver would wait 8 s for "isn't available anymore"
 const url=listingUrl(id),t=title(l)+" · "+ev(l.ev).name+" · "+usd(ep(l))+" on Dentro";
 if(navigator.share)return navigator.share({title:t,text:t,url}).catch(()=>{});
 copyLink(url,"Link copied")}
;(()=>{const id=new URLSearchParams(location.search).get("l");if(!id)return;let n=0;
 const clear=()=>{try{history.replaceState(null,"",location.pathname+location.hash)}catch(_){}};
 // the sheet's own history entry keeps ?l= (the entry under it is clean): a reload, or the phone reloading the tab, reopens the listing and the address bar can be shared again; closing the sheet (Back) lands on the clean URL. Leaving to another screen drops it
 const keep=()=>{if(!(history.state&&history.state.sheet))return;try{history.replaceState(history.state,"",listingUrl(id)+location.hash)}catch(_){}
  const drop=()=>{if(new URLSearchParams(location.search).get("l")===id&&!$("m").classList.contains("on"))try{history.replaceState(history.state,"",location.pathname+location.hash)}catch(_){}};addEventListener("hashchange",drop);addEventListener("popstate",()=>setTimeout(drop,0))};
 const t=setInterval(()=>{const l=S.listings.find(x=>x.id===id);
  if(l&&!l.sold){clearInterval(t);clear();if(S.ev!==l.ev){S.ev=l.ev;save();if((location.hash||"#market")==="#market")renderMarket()}openListing(id);keep();return}
  if(++n>=16||(l&&l.sold)||(DONE&&!l)){clearInterval(t);clear();toast("This listing isn't available anymore")}},500);
 // real.js / visitor.js fire "sides:listings" once the server list is in: a gone listing is told at once, not after 8 s (local demo: no server, 1 s)
 let DONE=false;if(!window.SIDES_PRIVY_APP_ID)n=14;addEventListener("sides:listings",()=>{DONE=true},{once:true})})();
;(()=>{let y0=null;const b=document.getElementById("mBody");b.addEventListener("touchstart",e=>{y0=b.scrollTop<=0?e.touches[0].clientY:null},{passive:true});b.addEventListener("touchmove",e=>{if(y0===null)return;const dy=e.touches[0].clientY-y0;if(dy>0)b.style.transform="translateY("+dy+"px)"},{passive:true});b.addEventListener("touchend",e=>{if(y0===null)return;const dy=e.changedTouches[0].clientY-y0;b.style.transform="";y0=null;if(dy>90)closeM()})})();

// ---------- live Solana data via /api (Helius; the key stays on the server) ----------
const B58A="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes){let n=0n;for(const b of bytes)n=n*256n+BigInt(b);let o="";while(n>0n){o=B58A[Number(n%58n)]+o;n/=58n}for(const b of bytes){if(b)break;o="1"+o}return o}
function genSig(){const a=new Uint8Array(64);crypto.getRandomValues(a);return b58(a)}
const isAddr=a=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a||"");
async function api(path){if(!API)throw new Error("offline");const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),9000);try{const r=await fetch(API+path,{signal:ctl.signal});const j=await r.json();if(!j.ok)throw new Error(j.error||"error");return j}finally{clearTimeout(tm)}}
const fmt=(n,d)=>Number(n).toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:Math.min(2,d)});
const liveHead=a=>'<label>Live on Solana · <span class="m">'+short(a)+'</span></label>';
async function loadLive(){const el=$("liveBal");if(!el||!S.user)return;const a=S.user.watch;
 if(!a){el.innerHTML='<label for="watchIn">Live balance on Solana</label><div class="chatbar"><input id="watchIn" placeholder="Paste a Solana address" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><button class="btn sec" data-watch="1">Check</button></div><div class="small mut" style="margin-top:6px">Prototype: the Dentro wallet above holds demo money. Connect Phantom or Solflare, or paste any address, to read its real USDC and SOL.</div>';return}
 el.innerHTML=liveHead(a)+'<div class="kpis k2" aria-busy="true"><div><b class="skel">0</b><span>USDC</span></div><div><b class="skel">0</b><span>SOL</span></div></div>';
 try{const j=await api("/balance?address="+encodeURIComponent(a));if(!$("liveBal"))return;
  $("liveBal").innerHTML=liveHead(a)+'<div class="kpis k2"><div><b>'+fmt(j.usdc,2)+'</b><span>USDC</span></div><div><b>'+fmt(j.sol,4)+'</b><span>SOL</span></div></div><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="live"><i class=i-dot></i>Live · Solana</span><a class="small" href="https://solscan.io/account/'+a+'" target="_blank" rel="noopener">Solscan <i class=i-ext></i></a></div><button class="btn demo" style="width:100%;margin-top:8px" data-unwatch="1">Use another address</button>'}
 catch(_){if(!$("liveBal"))return;$("liveBal").innerHTML=liveHead(a)+'<div class="lock dis"><i class=i-alert></i><span>Couldn\'t reach Solana right now. Showing the demo balance.</span></div><button class="btn demo" style="width:100%;margin-top:8px" data-unwatch="1">Use another address</button>'}}
async function checkTx(o){if(!$("txSt")||!o.tx)return;const sig=o.tx;
 const show=r=>{const x=$("txSt");if(!x)return;x.className="txst "+r[0];x.innerHTML=r[1]};
 if(TXC[sig])return show(TXC[sig]);
 const demo=["demo",'<i class=i-info></i>Demo payment · not on chain'];
 if(!API)return show(demo);
 try{const j=await api("/tx?sig="+encodeURIComponent(sig));const r=!j.found?demo:j.success?["ok",'<i class=i-ok></i><a href="'+j.explorer+'" target="_blank" rel="noopener">Confirmed'+(j.confirmation?' · '+j.confirmation:'')+'</a>']:["bad",'<i class=i-alert></i>Failed on Solana'];TXC[sig]=r;show(r)}
 catch(_){show(["demo",'<i class=i-info></i>Couldn\'t check right now'])}}
async function verifyTx(){const v=($("vtxIn").value||"").trim();const out=$("vtxOut");if(!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v))return toast("Paste a valid transaction signature");
 out.innerHTML='<div class="txst demo"><i class="i-spin"></i>Checking on Solana…</div>';
 try{const j=await api("/tx?sig="+encodeURIComponent(v));if(!j.found){out.innerHTML='<div class="txst demo"><i class=i-info></i>Not found on Solana</div>';return}
  out.innerHTML='<div class="txst '+(j.success?'ok':'bad')+'">'+(j.success?'<i class=i-ok></i>Confirmed':'<i class=i-alert></i>Failed')+(j.confirmation?' · '+j.confirmation:'')+'</div>'+(j.blockTime?'<div class="row"><span>Time</span><span>'+new Date(j.blockTime*1000).toLocaleString("en-US",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})+'</span></div>':'')+(j.usdcTransfers||[]).slice(0,4).map(x=>'<div class="row"><span class="m">'+short(x.owner)+'</span><span class="m" style="color:'+(x.delta>0?'var(--ok)':'var(--tx)')+'">'+(x.delta>0?'+':'')+fmt(x.delta,2)+' USDC</span></div>').join("")+'<a class="small" href="'+j.explorer+'" target="_blank" rel="noopener">Open in Solscan <i class=i-ext></i></a>'}
 catch(_){out.innerHTML='<div class="txst bad"><i class=i-alert></i>Couldn\'t reach Solana right now</div>'}}
async function connectExt(v){try{const p=v==="Phantom"?((window.phantom&&window.phantom.solana)||(window.solana&&window.solana.isPhantom&&window.solana)):v==="Solflare"?window.solflare:v==="Backpack"?((window.backpack&&window.backpack.solana)||window.backpack):null;if(!p||!p.connect)return null;const r=await p.connect();const pk=(r&&r.publicKey)||p.publicKey;return pk?pk.toString():null}catch(_){return null}}

// ---------- first-visit onboarding (3 steps) ----------
const ONB=[["ticket","Tickets for crypto weeks, from real people","Buy the side-event spot or the ticket you missed. Sell the one you can\'t use. ETHDenver, TOKEN2049 and more, with a map of what\'s on today."],["shield","Can\'t go? Pass your QR spot to someone who can","Share your side-event QR access safely through Dentro, instead of letting it go to waste."],[IOS?"face":"finger","Seller paid only when it works at the door",NET.test?"Your money waits safely until the event. This is the test app: you pay with free test money, nothing real is charged.":NET.escrow?"Beta: payments in real USDC on Solana. Your money waits in escrow and the seller is paid only after the event.":"Beta: payments open soon. You can already browse, list your QR and chat."]];
let OB=0;
function showOnb(){document.body.classList.add("onbon");const x=ONB[OB],last=OB===ONB.length-1;$("onbRoot").innerHTML='<div class="onb" id="onb" role="dialog" aria-modal="true" aria-label="Welcome to Dentro"><div class="onbtop"><span class="logo" aria-hidden="true"><img class="lgw" src="icons/dentro-logo-bar.png" width="106" height="32" alt=""></span><button class="skip" data-onb="done">Skip</button></div><div class="sl"><div class="art" aria-hidden="true"><i class=i-'+x[0]+'></i></div><h2>'+x[1]+'</h2><p>'+x[2]+'</p></div><div class="dots" aria-hidden="true">'+ONB.map((_,i)=>'<span class="'+(i===OB?'on':'')+'"></span>').join("")+'</div><button class="btn" data-onb="'+(last?'done':'next')+'">'+(last?'Get started':'Continue')+'</button><div class="small mut" style="text-align:center;margin-top:12px">Step '+(OB+1)+' of '+ONB.length+'</div></div>';
 const o=$("onb");let x0=null;o.addEventListener("touchstart",e=>{x0=e.touches[0].clientX},{passive:true});o.addEventListener("touchend",e=>{if(x0===null)return;const dx=e.changedTouches[0].clientX-x0;x0=null;if(dx<-60&&OB<ONB.length-1){OB++;showOnb()}else if(dx>60&&OB>0){OB--;showOnb()}},{passive:true});
 o.setAttribute("tabindex","-1");o.focus({preventScroll:true})}
function onbGo(v){if(v==="next"){OB++;showOnb();return}$("onbRoot").innerHTML="";document.body.classList.remove("onbon");requestAnimationFrame(()=>{evBarCenter(true);evBarEdges()});localStorage.setItem("sides_onb","1");setTimeout(maybeInstall,1500);setTimeout(evBarHint,400)}

// ---------- installable app (PWA) ----------
let DIP=null;const STANDALONE=matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
addEventListener("beforeinstallprompt",e=>{e.preventDefault();DIP=e;maybeInstall()});
addEventListener("appinstalled",()=>{localStorage.setItem("sides_inst","yes");$("instRoot").innerHTML=""});
const VISITS=+(localStorage.getItem("sides_visits")||0)+1;localStorage.setItem("sides_visits",VISITS);
// 9-dic (QA humana M10): only on the market, never over the map, an order or a sheet (it covered «Report a problem» and the map zoom)
addEventListener("hashchange",()=>{if(/^#market|^$/.test(location.hash||"")){maybeInstall()}else if($("instRoot").innerHTML){$("instRoot").innerHTML=""}});
function maybeInstall(){const st=localStorage.getItem("sides_inst")||"";if(VISITS<2)return;if(!/^#market|^$/.test(location.hash||""))return;if(STANDALONE||st==="yes"||(st.startsWith("no:")&&Date.now()-(+st.slice(3))<14*864e5)||!localStorage.getItem("sides_onb")||$("instRoot").innerHTML)return;
 const iosSafari=IOS&&/Safari/.test(UA)&&!/CriOS|FxiOS|EdgiOS/.test(UA);if(!DIP&&!iosSafari)return;
 $("instRoot").innerHTML='<div class="inst" role="region" aria-label="Install the app"><img src="icons/icon-192.png" alt=""><div class="t"><b>Get the Dentro app</b>'+(DIP?'Add it to your home screen. Opens like an app.':'Tap <i class=i-share></i> then “Add to Home Screen”.')+'</div>'+(DIP?'<button class="btn" data-inst="go">Install</button>':'')+'<button class="x" style="margin:0;float:none" data-inst="no" aria-label="Not now"><i class=i-x></i></button></div>'
 // the banner is fixed over the bottom of the page: pad the footer by its real height so the devnet/no-real-money line stays readable
 document.documentElement.style.setProperty("--insth",$("instRoot").firstChild.offsetHeight+"px")}
async function instGo(v){if(v==="go"&&DIP){DIP.prompt();try{const c=await DIP.userChoice;localStorage.setItem("sides_inst",c.outcome==="accepted"?"yes":"no:"+Date.now())}catch(_){}DIP=null}else localStorage.setItem("sides_inst","no:"+Date.now());$("instRoot").innerHTML=""}
if("serviceWorker" in navigator&&(location.protocol==="https:"||/^(localhost|127\.0\.0\.1)$/.test(location.hostname)))addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));

// ---------- accessibility: keyboard for tappable divs, Escape closes ----------
// #41: listing cards (<article>) hold their own buttons, so they get tabindex + Enter but no role=button (not allowed on article)
function A11Y(){document.querySelectorAll(CLK).forEach(el=>{if(/^(BUTTON|A|INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName)||el.hasAttribute("tabindex"))return;el.setAttribute("tabindex","0");if(!el.hasAttribute("role")&&el.tagName!=="ARTICLE")el.setAttribute("role","button")});
 // tabs, chips and segments show the picked one with .on only: tell screen readers too (aria-selected for role=tab, aria-pressed for the rest)
 // role=radio (dispute reasons) uses aria-checked, not aria-pressed (axe aria-allowed-attr), with one tab stop per group: the picked one, else the first
 document.querySelectorAll(TOG).forEach(el=>{const t=el.getAttribute("role")==="tab",r=el.getAttribute("role")==="radio",a=t?"aria-selected":r?"aria-checked":"aria-pressed",v=el.classList.contains("on")?"true":"false";if(el.getAttribute(a)!==v)el.setAttribute(a,v);
  if(r){el.removeAttribute("aria-pressed");const g=[...el.parentElement.querySelectorAll(":scope>[role=radio]")],pk=g.find(x=>x.classList.contains("on"))||g[0],ti=el===pk?"0":"-1";if(el.getAttribute("tabindex")!==ti)el.setAttribute("tabindex",ti)}
  if(t&&el.parentElement&&!el.parentElement.hasAttribute("role"))el.parentElement.setAttribute("role","tablist");
  // tabs: one tab stop per tablist (the selected tab, else the first); arrows move between them (keydown below)
  if(t){const g=[...el.parentElement.querySelectorAll(":scope>[role=tab]")],pk=g.find(x=>x.classList.contains("on"))||g[0],ti=el===pk?"0":"-1";if(el.getAttribute("tabindex")!==ti)el.setAttribute("tabindex",ti)}});
 // ratings are only 👍/👎 mask icons (no text): name them so a screen reader hears positive vs negative (profile, seller line, "You rated", reputation); icons inside an already-labelled control stay silent
 document.querySelectorAll("i.i-up:not([role]),i.i-down:not([role])").forEach(i=>{const c=i.parentElement.closest("button,a,[role=button],[data-th]");if(c&&c.hasAttribute("aria-label")){i.setAttribute("aria-hidden","true");i.setAttribute("role","presentation");return}i.setAttribute("role","img");i.setAttribute("aria-label",i.classList.contains("i-up")?"Thumbs up":"Thumbs down")})}
// picking a tab re-renders its tablist: put the cursor back on the new copy of the picked tab (else focus fell to <body>)
function tabGo(n){const k=Object.keys(n.dataset)[0],v=k&&n.dataset[k],sel=k&&'[role=tab][data-'+k.replace(/[A-Z]/g,c=>"-"+c.toLowerCase())+'="'+CSS.escape(v)+'"]';const id=tabGo.id=(tabGo.id||0)+1;n.focus();n.click();const f=()=>{if(id!==tabGo.id)return;const x=sel&&document.querySelector(sel);const a=document.activeElement;if(x&&a!==x&&(!a||a===document.body||a===n||!a.isConnected)){x.focus();x.scrollIntoView({block:"nearest",inline:"nearest"})}};f();requestAnimationFrame(f);setTimeout(f,400)}
const TOG=".tab,[role=tab],.role>[data-r],.seg>[data-k],.chip[data-fx],#thumbs>[data-th],#ntf>[data-nt],.opts>[data-rs],[data-an]";
document.querySelectorAll("link[data-font]").forEach(l=>l.media="all");
new MutationObserver(ms=>{if(ms.some(m=>m.type==="childList"||m.target.matches(TOG))){clearTimeout(A11Y._t);A11Y._t=setTimeout(A11Y,40)}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});A11Y();
document.addEventListener("keydown",e=>{if(e.key==="Escape"){if($("onbRoot").innerHTML)return onbGo("done");if($("m").classList.contains("on"))return closeM()}
 const trap=$("onb")||($("m").classList.contains("on")&&!$("m").classList.contains("lite")&&$("mBody"));
 if(e.key==="Tab"&&trap){const f=[...trap.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x=>x.offsetParent!==null);if(!f.length){e.preventDefault();return}const a=document.activeElement,i=f.indexOf(a);if(e.shiftKey&&(i<=0)){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&(i===-1||i===f.length-1)){e.preventDefault();f[0].focus()}return}
 const t=e.target;if((e.key==="Enter"||e.key===" ")&&t&&t.getAttribute&&/^(button|tab|radio)$/.test(t.getAttribute("role"))&&!/^(BUTTON|A)$/.test(t.tagName)){e.preventDefault();if(t.getAttribute("role")==="tab")tabGo(t);else t.click()}
 // tablist (event picker, My tickets/Sales, admin): Left/Right/Home/End move to a tab and pick it, like native tabs
 else if(/^(Arrow(Left|Right)|Home|End)$/.test(e.key)&&t&&t.getAttribute&&t.getAttribute("role")==="tab"){const g=[...t.parentElement.querySelectorAll(":scope>[role=tab]")],i=g.indexOf(t),n=g[e.key==="Home"?0:e.key==="End"?g.length-1:(i+(e.key==="ArrowRight"?1:g.length-1))%g.length];e.preventDefault();tabGo(n)}
 // radio group (dispute reasons): arrows move to the next/previous reason and pick it, like native radios
 else if(/^Arrow(Up|Down|Left|Right)$/.test(e.key)&&t&&t.getAttribute&&t.getAttribute("role")==="radio"){const g=[...t.parentElement.querySelectorAll(":scope>[role=radio]")],i=g.indexOf(t),n=g[(i+(/Down|Right/.test(e.key)?1:g.length-1))%g.length];e.preventDefault();n.click();n.focus()}
 else if(e.key==="Enter"&&t&&t.tagName==="ARTICLE"&&t.matches(CLK)){e.preventDefault();t.click()}
 else if(e.key==="Enter"&&!e.isComposing&&t&&(t.id==="chatIn"||t.id==="admIn"||t.id==="lgMail"||t.id==="lgCode"||t.id==="ntMail"||t.id==="ntTg"||t.id==="alP"||t.id==="alTg"||t.id==="offIn"||t.id==="watchIn"||t.id==="vtxIn")){e.preventDefault();const b=document.querySelector(t.id==="watchIn"?"[data-watch]":t.id==="vtxIn"?"[data-vtx]":t.id==="chatIn"?"[data-send]":t.id==="admIn"?"[data-admsend]":t.id==="lgMail"?'[data-lg="code"]':t.id==="lgCode"?'[data-lg="done-mail"]':t.id==="offIn"?"[data-offgo]":t.id[0]==="a"?"[data-algo]":"[data-wantgo]");if(b)b.click()}
 else if(e.key==="Enter"&&!e.isComposing&&t&&t.id==="mQ"){e.preventDefault();clearTimeout(t._t);S.f.q=t.value;save();renderMarket();t.blur()}}); // search key: apply now and drop the keyboard so the results show
// a pending demo offer whose answer timer died with a reload would wait for the seller forever: answer it now
if(!S.real)S.listings.forEach(l=>{if(l.offer&&l.offer.by===ME&&l.offer.st==="pending")setTimeout(()=>answerOffer(l.id,l.offer),1500)});
// a shared link (a listing ?l=, a profile #u/…, an event ?e=) is what the newcomer came to see: the 3-step welcome covered that sheet or profile. Skip it this time, it shows on a later plain visit
const DEEP=new URLSearchParams(location.search).has("l")||(new URLSearchParams(location.search).has("t")&&!!(window.SIDES_NET||{}).guide)||/^#u\//.test(location.hash)||EVLINK;
if(!localStorage.getItem("sides_onb")){if(!DEEP)showOnb()}else setTimeout(maybeInstall,4000);
