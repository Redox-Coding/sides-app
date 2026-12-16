/* Dentro test app · Test guide (#guide). 6-dic (Redox): a checklist inside the app. 10-dic (Redox, encargo B): every point
   says what to try, what should happen and with which account, and has a "Go" button that opens EXACTLY that screen or
   sheet (listing open, order with Report a problem, offer sheet, Change price…), preparing what is missing first (test
   USDC, your own test listing). Each point also has a shareable link (https://<test app>/?t=<point>, works from Telegram),
   a ✓ saved on this device and "Report a problem here" (the feedback sheet, already tied to that point).
   Test app only (window.SIDES_NET.guide, false on the main app): nothing here exists in the main app.
   HOW TO ADD A POINT when you ship a feature: direccion/GUIA-DE-PRUEBAS.md (one line in P below). */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.guide) return;
const KEY = "sides_guide_v2", ACT = "sides_guide_active";
const FIXED_NOTE = /fixed data for reviews/i;          // direccion/DATOS-DE-PRUEBA.md (a): Morlito's fixed listing
const MY_NOTE = "Dentro test guide · my test listing";  // the listing "Go" creates for whoever is testing
// who: any · signed (signed in) · visitor (signed out / private tab) · admin (Redox's account)
// need: what must exist first; "Go" prepares it (or explains how): signin, bal:<usdc>, mylisting, nocoll, mycoll, order, dispute, myoffer, admin, visitor, rated, dentroorder, unpaid
// go: steps in order: {h} hash · {open} listing (fixed|cheap|coll|mine|myoffer) · {order} (report|any|dispute|released|dentro|unpaid) · {chat} · {side} free side event (Map)
//     {evlink} open a shared event link ?e= like a fresh visit (empty: an event with 0 listings · gone: an id that isn't on Dentro)
//     {ordlink} open a link to an order (#orders/<id>) before your orders are in, like from a notification on another phone (any: your latest ticket · miss: an id that isn't yours)
//     {click} selector (waits until visible; soft = optional) · {fill} selector + v (types it) · {check} ticks a checkbox · {hl} highlight selector · {acct} account sheet · {fb} feedback · {login}
const P = [
  // ---------- before you start ----------
  { id: "signin", g: "start", t: "Sign in", who: "any", what: "Sign in with your email and the 6-digit code.", ok: "You're in without reloading; the top bar shows your initial, your balance and TEST.", go: [{ login: 1 }] },
  { id: "faucet", g: "start", t: "Get test USDC", who: "signed", need: ["signin"], what: "Account › Get 100 test USDC (3 times a day).", ok: "A few seconds later your balance goes up by 100. It's test money on Solana devnet.", go: [{ acct: 1 }, { hl: '[data-faucet="acct"]' }] },
  { id: "name", g: "start", t: "Set your name (it changes only once)", who: "signed", need: ["signin"], what: "Account › Display name. Read the line under the box, type a new name, tap Save and, while it says Saving…, tap ✕, outside the sheet, Escape or Android Back. Then open Account again and try to change it a second time.", ok: "Before saving it says «You can change your name only once · choose carefully». While it says Saving… the sheet stays open and the field and Save are greyed out; it ends in the same sheet with «Name saved» under the field (or the reason under the field if it fails). Your name shows on your listings and in chats, and the bell has «Name changed · It is now <name>. It can't be changed again.» Opened again, the box is locked with «Name is final · it can only be changed once» and Save is greyed: a second change is not saved. If your account still had the automatic name (user-…), that first real name is free: no bell, the line stays and you get the lock on the next change. A wrong name explains why (n/32).", go: [{ acct: 1 }, { hl: "#rName" }] },
  // ---------- buy ----------
  { id: "buy-open", g: "buy", t: "Open a listing", who: "any", what: "This opens the fixed test listing.", ok: "Event, date, price and seller with ratings. Buy and Make offer side by side, same size. No \"You pay\" breakdown here.", go: [{ open: "fixed" }] },
  { id: "buy-checkout", g: "buy", t: "Checkout", who: "signed", need: ["signin", "bal:10"], what: "This opens the cheapest listing and taps Buy.", ok: "The breakdown: price + 2.5 % fee + $0.05 network charge, and one Pay button. Close it if you don't want to buy.", go: [{ open: "cheap" }, { click: "#mBody [data-buy]" }] },
  { id: "buy-pay", g: "buy", t: "Buy a side-event QR", who: "signed", need: ["signin", "bal:10"], what: "Same checkout: tap Pay and approve.", ok: "One approval. The money is locked in the escrow and the QR appears in My tickets.", go: [{ open: "cheap" }, { click: "#mBody [data-buy]" }] },
  { id: "buy-token", g: "buy", t: "Pay with another token", who: "signed", need: ["signin", "bal:10"], what: "In the checkout, open \"Pay with another token\".", ok: "A preview of paying with another token; tapping inside never opens another listing. Under the amount, SOL, Bonk and any token with a price (not USDC) show \"+x.x% 24 h\" in green if it went up or \"−x.x% 24 h\" in red if it went down; USDC and tokens with no price show nothing.", go: [{ open: "cheap" }, { click: "#mBody [data-buy]" }, { hl: "#mBody .anyd, #mBody #anyBox" }] },
  { id: "buy-coll", g: "buy", t: "A listing with collateral 🛡️", who: "any", what: "This opens a listing whose seller locked collateral.", ok: "The 🛡️ line under Verified says how much is locked; if you win a complaint you get half.", go: [{ open: "coll" }] },
  { id: "buy-visitor", g: "buy", t: "Buy without an account", who: "visitor", need: ["visitor"], what: "Signed out, open a listing and tap Buy.", ok: "It asks you to sign in first (\"Sign in to …\"); nothing breaks.", go: [{ open: "fixed" }, { click: "#mBody [data-buy]" }] },
  { id: "buy-two-buyers", g: "buy", t: "Two buyers at once: the first payment wins", who: "signed", need: ["signin", "bal:10"], what: "Two accounts (two phones, or a normal and a private tab), each signed in with its own email. Both open the SAME listing (Go opens the cheapest QR: check you both see the same seller and price), tap Buy, and the second one taps Pay while the first is still paying (or right after it was sold).", ok: "Only one of you gets the ticket. The other sees \"Someone is paying for this one right now · try again in a minute\" (the first is still paying) or \"Sold to someone else · you were not charged\" (it already sold), and their test USDC doesn't change. If a second payment still lands (sent outside Dentro), that order shows ↩︎ Refund due in My tickets with Get my money back (see Refund due in Orders).", go: [{ open: "cheap" }, { click: "#mBody [data-buy]" }] },
  // ---------- sell ----------
  { id: "sell-luma-first", g: "sell", t: "Sell a Luma ticket: ticket first", who: "signed", need: ["signin"], what: "Sell › Digital Asset Summit NYC 2027 (Luma transfer on) › Main ticket › type + your Luma email › Get my Dentro address › I've sent it (sample) › price › Publish.", ok: "Step 1 gives YOUR own address (only for this ticket); step 2 turns green when Dentro has the ticket; only then the price and Publish appear; the listing goes live. Leave halfway and My listings shows it as a draft with no price.", go: [{ h: "#sell" }, { hl: "#sEvent" }] },
  { id: "sell-no-custody", g: "sell", t: "No custody, no listing", who: "signed", need: ["signin"], what: "Sell › Digital Asset Summit NYC 2027 (Luma transfer on) › Main ticket › pick a type and your Luma email › Get my Dentro address, and stop there (don't tap I've sent it). Then look for it in Market › that event and in Activity, and open My tickets › Sales. Best with a 2nd account signed out (private tab) looking too.", ok: "It isn't in Market nor in Activity for anybody (you included): nobody can see or buy it. In Sales › For sale it shows \"no price yet · Send your ticket\" (an older listing whose ticket Dentro doesn't hold shows Pending custody), never For sale. It reaches the Market only once Dentro holds the ticket (step 2 green) and you Publish.", go: [{ h: "#sell" }, { hl: "#sEvent" }] },
  { id: "sell-first-lock", g: "sell", t: "Sell: Publish locks price, currency and note while it sends", who: "signed", need: ["signin"], what: "This opens Sell on your Luma ticket that Dentro already holds (step 2 green, e.g. Digital Asset Summit NYC 2027 › Main ticket) with Publish in view. If you have none yet, it says so: do Sell a Luma ticket: ticket first until step 2 is green. Type a price and a note, tap Publish and, while it says Publishing…, type in the price and the note and try to change the currency.", ok: "Nothing changes while it says Publishing… (the boxes are locked), the button doesn't go back to Publish until it ends, even after the page refreshes itself every 2 s, and only one listing is created with the price you had. If it fails, everything is editable again with what you had typed.", go: [{ h: "#sell" }, { held: 1 }, { hl: "#sGo" }] },
  { id: "sell-first-leave", g: "sell", t: "Sell a Luma ticket: leave while it publishes", who: "signed", need: ["signin"], what: "Do Sell a Luma ticket: ticket first until step 2 is green. Type a price, tap Publish and, while it says Publishing…, tap Chats (or Android Back). Then do it again and stay on Sell.", ok: "If you left, you stay on Chats (or wherever Back took you): the toast \"Published · your ticket is live on the market\" shows and it doesn't take you back to Market. If you stay on Sell, it takes you to Market, as before.", go: [{ h: "#sell" }, { hl: "#sGo" }] },
  { id: "sell-luma-email-done", g: "sell", t: "Sell › Your email on that site: Done on the keyboard", who: "signed", need: ["signin"], what: "This opens Sell › Digital Asset Summit NYC 2027 (Luma transfer on) › Main ticket › In my account, with «Your email on that site» in view. Clear the box and tap Done on the keyboard (Enter on a computer); then type ana@gmail and tap Done; then type ana@gmail.com and tap Done.", ok: "Empty: «Add your email on Luma» shows right under the box and the cursor stays in it. ana@gmail: «That email doesn't look right» in red under the box and the cursor stays. ana@gmail.com: the red line goes away, the keyboard closes and nothing is published (you're still on Sell).", go: [{ h: "#sell" }, { fill: "#sEvent", v: "dasnyc27" }, { click: '#sKind [data-k="transfer"]', soft: 1 }, { click: '[data-fl="platform"]', soft: 1 }, { hl: "#sRetMail" }] },
  { id: "sell-first-address-lock", g: "sell", t: "Sell: Get my Dentro address locks event, type and email", who: "signed", need: ["signin"], what: "Sell › Digital Asset Summit NYC 2027 (Luma transfer on) › Main ticket › pick a type and type your Luma email › Get my Dentro address. While it says Getting your address…, try to change the event, the ticket type or the email, and tap Side event QR.", ok: "While it says Getting your address… nothing changes: the event, the type and the email are locked and Main ticket / Side event QR don't switch. Then step 1 shows your address for the type and email you had, and the 3-step panel stays. If it fails, everything is editable again with what you had.", go: [{ h: "#sell" }, { hl: "#sKind" }] },
  { id: "sell-qr", g: "sell", t: "Sell a side-event QR", who: "signed", need: ["signin"], what: "Sell › side event › Use a sample QR (test app) › price › Publish.", ok: "While it fetches, the button says \"Getting a sample QR…\" and can't be tapped again; then the QR fills in (if it fails, the label comes back). Tap Publish and, while it says Publishing…, type 9 in the price, change the side event and tap the QR's Remove or Replace: nothing changes (the form is locked) and the button stays on Publishing… until it ends. After Publish your listing appears in the Market in 1–2 s with the price you had; if it fails, everything is editable again.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { hl: "#qrSample" }] },
  { id: "sell-publish-leave", g: "sell", t: "Sell: leave while it publishes", who: "signed", need: ["signin"], what: "Sell › side event › Use a sample QR (test app) › price › Publish and, while it says Publishing…, tap Chats (or Android Back). Then do it again and stay on Sell.", ok: "If you left, you stay on Chats (or wherever Back took you): the toast \"Published · Luma QR verified…\" (or \"Sent for review…\") shows and it doesn't take you to Market or Orders. If you stay on Sell, it takes you to Market (Orders if it was sent for review), as before. A Main ticket with Luma transfer still opens Orders on purpose, to hand the ticket over.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { hl: "#qrSample" }] },
  { id: "sell-draft", g: "sell", t: "Draft is kept", who: "signed", need: ["signin"], what: "Start a listing (price, note, Add collateral with an amount), reload the page and come back to Sell. Then tap Publish without a QR (or with a QR that can't be read, or offline), go to Market and come back to Sell. Last, publish it for real and come back to Sell.", ok: "After the reload: \"Draft restored · Clear\" with your price, note and collateral (never the QR). After a Publish that didn't go through: the draft is still there (price, note and collateral, never the QR). Only after it really publishes is Sell empty again.", go: [{ h: "#sell" }, { hl: "#sPrice" }] },
  { id: "sell-wrongqr", g: "sell", t: "A wrong QR is refused", who: "signed", need: ["signin"], what: "Sell a side event with a screenshot of any QR that isn't Luma's.", ok: "Refused with a clear reason; nothing goes on sale.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }] },
  { id: "sell-luma-check-lock", g: "sell", t: "Sell › Luma link › Check: locked while it checks", who: "signed", need: ["signin"], what: "This opens Sell › ETHDenver 2027 › Side event QR › RWA Founders Dinner with the Luma link (optional) box in view. Paste any Luma page (lu.ma/…), tap Check and, while it says Checking…, try to type in the box and tap Check again.", ok: "While it says Checking… the box is read-only and the button greyed out: what you type doesn't change and a 2nd tap or Enter checks nothing. Then the event shows as linked, or the error appears under the box and the box is editable again.", go: [{ h: "#sell" }, { fill: "#sEvent", v: "ethdenver27" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { fill: "#sSide", v: "s3" }, { hl: "#sLumaUrl" }] },
  { id: "sell-file-errors", g: "sell", t: "Sell a ticket as a file: no file or a bad file", who: "signed", need: ["signin"], what: "This opens Sell › ETHPrague 2027 › Main ticket with price 50 and the upload box in view. Tap Publish with no file; then pick a .txt; then a PDF over 1.5 MB; then a PNG of your ticket (any picture works).", ok: "No file, the .txt and the big PDF: a red line right under the upload box says why, the cursor goes to the box and nothing is published. The PNG shows its name in the box and the red line goes away (don't tap Publish again if you don't want to list it).", go: [{ h: "#sell" }, { fill: "#sEvent", v: "ethprague27" }, { click: '#sKind [data-k="transfer"]', soft: 1 }, { fill: "#sPrice", v: "50" }, { hl: "#sTkBox" }] },
  { id: "sell-coll", g: "sell", t: "Sell with collateral", who: "signed", need: ["signin", "bal:10"], what: "This opens Sell with price 30 and Add collateral › Other ready. Type 3, 40, 10.555 and then leave it empty, tapping Publish each time. Then type 12 and straight away tap Note and type Row 5, and tap Price. Then 10 (or 12,5) and Publish.", ok: "3, 40, 10.555 and empty: Publish doesn't publish, a red line under the amount says what's wrong and the cursor goes there. Typing 12 and tapping Note at once: the note says Row 5, the cursor stays where you tap (Note, then Price) and the amount stays 12. 10 or 12,5: it publishes, your listing shows 🛡️ and your balance goes down by that collateral.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { fill: "#sPrice", v: "30" }, { check: "#sCollOn" }, { click: '#sColl [data-collpct="0"]' }, { hl: "#sCollAmt" }] },
  { id: "sell-coll-lock", g: "sell", t: "Sell with collateral: locked while it publishes", who: "signed", need: ["signin", "bal:20"], what: "This opens Sell with price 30 and Add collateral at 50 % ready. Use a sample QR, tap Publish and, while it says Publishing…, tap 100 %, Other, untick Add collateral and type in the amount.", ok: "While it says Publishing… the collateral box is greyed out and nothing changes: the tick, 25/50/100 %, Other and the amount stay as they were, even if the page refreshes itself. Then 🛡️ Collateral $15.00 USDC is locked (50 % of 30, the amount you had when you tapped Publish), not another one. If publishing fails, everything is editable again.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { fill: "#sPrice", v: "30" }, { check: "#sCollOn" }, { click: '#sColl [data-collpct="50"]' }, { hl: "#qrSample" }] },
  { id: "sell-coll-rate", g: "sell", t: "Sell with collateral: live rate in EUR, GBP or AED", who: "signed", need: ["signin"], what: "This opens Sell with price 30, the currency set to EUR and Add collateral ticked. Watch the collateral box for 20 seconds without tapping anything; try it again with GBP and AED. To see the slow case, turn on airplane mode (or slow network) before Go.", ok: "Straight away: \"Loading the live EUR rate…\". If the rate takes more than 20 s: \"Couldn't load the live EUR rate yet · Dentro keeps trying…\", the cursor stays where it was and nothing jumps. When the rate arrives (back online), the 25 %, 50 % and 100 % buttons show up with their USDC amounts on their own, never «Loading…» forever. Same with GBP and AED.", go: [{ h: "#sell" }, { click: '#sKind [data-k="qr"]', soft: 1 }, { fill: "#sPrice", v: "30" }, { fill: "#sCur", v: "EUR" }, { check: "#sCollOn" }, { hl: "#sColl" }] },
  { id: "coll-add", g: "sell", t: "Add collateral from Sales", who: "signed", need: ["signin", "bal:20", "nocoll"], what: "This opens My tickets › Sales on your $30 listing without collateral and taps Add collateral. Type 3, then abc, then 10.555, then leave it empty, tapping OK each time; then 12,5 and OK. Try once more with 3 and Cancel.", ok: "3, abc, 10.555 and empty: it asks again with ⚠️, what you typed and why (\"3\" · Between 5 and 30…, Type a number, Use at most 2 decimals, Enter an amount). 12,5 locks 12.5 and the listing shows 🛡️ 12.50. Cancel locks nothing.", go: [{ h: "#orders" }, { click: '[data-r="seller"]', soft: 1 }, { lc: "nocoll" }, { click: "#mBody [data-colladd]", once: 1 }] },
  { id: "coll-back", g: "sell", t: "Take collateral back", who: "signed", need: ["signin", "mycoll"], what: "This opens My tickets › Sales on your listing with 🛡️ collateral and points at Take it back. Tap it; Cancel the question first, then tap it again and OK.", ok: "Cancel: nothing changes. OK: the button says \"Returning…\" and nothing in the sheet can be tapped or closed until it's done; then \"Collateral back in your wallet\" (or \"Returning your collateral · confirming\") and the listing stays for sale without 🛡️. If it fails, the label comes back with the reason under it.", go: [{ h: "#orders" }, { click: '[data-r="seller"]', soft: 1 }, { lc: "mycoll" }, { hl: "#mBody [data-collback]" }] },
  { id: "sell-remove", g: "sell", t: "Remove my listing", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing: Remove my listing.", ok: "It asks first; then it leaves the Market (and pending offers on it are refunded).", go: [{ open: "mine" }, { hl: "#mBody [data-rcancel]" }] },
  // ---------- change price ----------
  { id: "price-change", g: "price", t: "Change price", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing and taps Change price. Type 1.500 and tap Save price; after the red message, clear it and type 25 without tapping Save; then 25.5555 and save; then 30 and save.", ok: "1.500: \"Did you mean 1,500?\" in red and nothing is saved. As you type 25 the red text and red border go and the grey note \"Now $<the current price>…\" comes back. 25.5555: \"Use at most 2 decimals\" and nothing is saved. 30: \"Price changed to $30\", the new price shows at once in the sheet and the Market, and stays after a refresh.", go: [{ open: "mine" }, { click: "#mBody [data-lpopen]" }] },
  { id: "price-change-lock", g: "price", t: "Change price: locked while it saves", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing and taps Change price. Type a new price and tap Save price; while it says Saving…, try to type another number and tap Cancel, Remove my listing, ✕, outside the sheet, Escape or Android Back.", ok: "While it says Saving… the number doesn't change (the box is locked), Cancel and Remove my listing are greyed out and do nothing, and the sheet stays open. Then \"Price changed to $<the price you sent>\" shows and the sheet closes. If it fails, Save price comes back, the reason shows in red under the box and you can type again.", go: [{ open: "mine" }, { click: "#mBody [data-lpopen]" }, { hl: "#lpIn" }] },
  { id: "listing-remove-lock", g: "price", t: "Remove listing: locked while it runs", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing. Tap Remove my listing and confirm; while it says Removing…, tap Change price (and, if its box is open, type in it or tap Save price), ✕, outside the sheet, Escape or Android Back.", ok: "While it says Removing… Change price, Save price and Cancel are greyed out, the price box doesn't change and the sheet stays open: no price change is sent. Then \"Listing removed\" shows (never next to \"Price changed\") and it leaves the Market. If it fails, Remove my listing and Change price come back and you can try again.", go: [{ open: "mine" }, { hl: "#mBody [data-rrml]" }] },
  { id: "price-change-gone", g: "price", t: "Change price: the listing is gone", who: "signed", need: ["signin", "mylisting"], what: "This opens your test listing and taps Change price. Leave it open; on another phone or tab remove that listing (Remove my listing) and wait about 30 s for this page to refresh itself. Then type 30 and tap Save price.", ok: "\"This listing isn't on sale any more\" in red under the box, Save price is greyed out and the price box can't be edited. Nothing is sent: no \"Price changed\" and the app doesn't freeze.", go: [{ open: "mine" }, { click: "#mBody [data-lpopen]" }, { hl: "#lpIn" }] },
  { id: "price-rule", g: "price", t: "Price under an offer is refused", who: "signed", need: ["signin", "mylisting"], what: "With an offer pending on your listing, try a price at or below the offer.", ok: "Refused with the reason (accept the offer instead).", go: [{ open: "mine" }, { click: "#mBody [data-lpopen]" }] },
  // ---------- offers ----------
  { id: "offer-make", g: "offers", t: "Make an offer", who: "signed", need: ["signin", "bal:10"], what: "This opens a listing and taps Make offer.", ok: "\"Offer between $X and $Y\" before you type; Lock and send offer locks offer + 2.5 % (no network charge unless accepted).", go: [{ open: "cheap" }, { click: "#mBody [data-ofr]" }] },
  { id: "offer-make-lock", g: "offers", t: "Make an offer: locked while it sends", who: "signed", need: ["signin", "bal:10"], what: "This opens a listing and taps Make offer. Type an offer, tap Lock and send offer and, while it says Preparing… / Approve in your Dentro wallet… / Locking $X in the escrow…, type in the amount and tap ✕, outside the sheet, Escape or Android Back.", ok: "The sheet stays open and the amount doesn't change; a 2nd tap sends nothing. Then \"Offer sent\" and it closes. If it fails, the reason shows in red under the box with your amount kept and Lock and send offer comes back.", go: [{ open: "cheap" }, { click: "#mBody [data-ofr]" }, { hl: "#ofrAmt" }] },
  { id: "offer-mail", g: "offers", t: "Offer: a wrong ticket email", who: "signed", need: ["signin", "bal:10"], what: "This opens an entry delivered by Dentro (Luma transfer) and taps Make offer. Tap Lock and send offer; when it asks for the email, type ana@gmail and tap again; then fix it to ana@gmail.com.", ok: "Empty: \"Add the email where you want the ticket\". ana@gmail: \"That email doesn't look right\" next to the button and nothing is sent. As you type the fix, the red line goes away.", go: [{ open: "dentro" }, { click: "#mBody [data-ofr]" }] },
  { id: "buy-mail", g: "buy", t: "Buy: a wrong ticket email", who: "signed", need: ["signin", "bal:10"], what: "This opens an entry delivered by Dentro (Luma transfer) and taps Buy. Empty the email and tap the button; type ana@gmail and tap again; then fix it to ana@gmail.com and press Enter.", ok: "Empty: \"Add the email where you want the ticket\". ana@gmail: \"That email doesn't look right\" in red under the field, the cursor stays there and nothing moves on. As you type the fix the red line goes away; with ana@gmail.com + Enter it goes on to pay (close it if you don't want to buy).", go: [{ open: "dentro" }, { click: "#mBody [data-buy]" }, { hl: "#flMail" }] },
  { id: "ticket-change-mail", g: "buy", t: "My tickets: change the ticket email", who: "signed", need: ["signin", "dentroorder"], what: "This opens your entry delivered by Dentro in My tickets and the email box (Send it here, or Wrong email? › Change email). Type ana@gmail and tap the button; then bob@mail.com and press Enter.", ok: "ana@gmail: \"That email doesn't look right\" in red under the field and nothing is sent. bob@mail.com + Enter: while it sends the button says \"Saving…\" and can't be tapped again, and the email box is dimmed and locked (typing does nothing), even if the page refreshes itself meanwhile; if it fails, the reason shows in red under the field and you can edit again. It's sent once and the card at once says Dentro is transferring it to bob@mail.com (it doesn't ask for the email again). While you type, the page refreshing every 20 s keeps your text, the cursor and Wrong email? open.", go: [{ order: "dentro" }, { click: "#ordList details:not([open]) > summary", soft: 1 }, { hl: "#flSet" }] },
  { id: "offer-withdraw", g: "offers", t: "Withdraw my offer", who: "signed", need: ["signin", "myoffer"], what: "This opens the listing where your offer is waiting.", ok: "\"Offer $X · Withdraw\" next to Buy; it asks first and the whole amount comes back. While it says Giving your money back… every Withdraw of that offer is locked (see the next point).", go: [{ open: "myoffer" }, { hl: "#mBody .ofrb" }] },
  { id: "offer-withdraw-lock", g: "offers", t: "Withdraw: locked while it runs", who: "signed", need: ["signin", "myoffer"], what: "This opens the listing where your offer is waiting. Tap Withdraw (next to Buy or in the box \"Withdraw offer · get $X back\"), confirm, and while it says Giving your money back… tap the other Withdraw. Also try ✕, tapping outside the sheet, Escape or Android Back while it runs. Then try the same from 🔔 › Your offers.", ok: "While it says Giving your money back… every Withdraw of that offer (next to Buy, in the box and in 🔔 › Your offers) is greyed out and does nothing, and ✕, tapping outside, Escape and Android Back don't close the sheet: only one withdraw is sent and the whole amount comes back once. If it fails, the buttons come back with their text and you can try again.", go: [{ open: "myoffer" }, { hl: "#mBody [data-ofrx]" }] },
  { id: "offer-withdraw-bell-lock", g: "offers", t: "Withdraw from the bell: locked while it runs", who: "signed", need: ["signin", "myoffer"], what: "Tap 🔔 › Your offers › Withdraw · get $X back, confirm, and tap it again while it says Giving your money back….", ok: "The button says Giving your money back… and is greyed out (even when the bell refreshes itself), so only one withdraw is sent. Then the offer leaves Your offers and the whole amount is back in your balance. If it fails, the button comes back with its text.", go: [{ click: "#bellBtn" }, { hl: "#ibxList [data-ofrx]" }] },
  { id: "offer-receive", g: "offers", t: "Accept or decline an offer", who: "signed", need: ["signin", "mylisting"], what: "Keep your listing live; a simulated buyer sends offers now and then. Open 🔔.", ok: "One line per offer; Accept asks \"Sell for $X?\" (sold at once), Decline gives them their money back.", go: [{ click: "#bellBtn" }] },
  { id: "offer-decide-lock", g: "offers", t: "Accept or decline: locked while it sends", who: "signed", need: ["signin", "mylisting"], what: "Keep your listing live until a simulated offer arrives. Open 🔔, tap Accept, then Yes, sell and, while it says Selling…, tap ✕, outside the sheet, Escape or Android Back. Do the same with Decline › Yes, decline while it says Declining….", ok: "While it says Selling… / Declining… the sheet stays open and both buttons are greyed out, so only one answer is sent. When it finishes, ✕, tapping outside, Escape and Back close it again. If it fails, a message says why and the offer is back in the list with Accept and Decline.", go: [{ click: "#bellBtn" }] },
  { id: "offer-bell", g: "offers", t: "The bell 🔔", who: "signed", need: ["signin"], what: "Tap 🔔 at the top. Then turn the network off (airplane mode) and reload, or open the bell when it can't load, and tap 🔔 again. Turn the network back on and tap Try again. Last, with notifications already showing, turn the network off again and wait for the bell to check.", ok: "With network: offers, sales and messages, one short line each; tapping one opens it. When it can't load: \"Notifications didn't load\", \"Check your connection and try again.\" and a Try again button, never \"Nothing yet\". Try again with network brings your real notifications. If you already had notifications, a later failed check keeps them (they're not replaced by \"Nothing yet\").", go: [{ click: "#bellBtn" }] },
  // ---------- orders and complaints ----------
  { id: "order-list", g: "orders", t: "My tickets", who: "signed", need: ["signin"], what: "My tickets: what you bought, the active ones on top.", ok: "Each card says \"Paid $X · from <seller> · <date>\".", go: [{ h: "#orders" }, { click: '[data-r="buyer"]', soft: 1 }] },
  { id: "order-refund-due", g: "orders", t: "Refund due: someone else paid first", who: "signed", need: ["signin", "refunddue"], what: "This opens My tickets and highlights Get my money back on your ticket marked ↩︎ Refund due (your payment landed after someone else's, see Two buyers at once in Buy). Tap it and approve.", ok: "The card says ↩︎ Refund due, has no QR and Get my money back sits under the text (full width, nothing squeezed); opening the ticket says \"Someone else paid first · no ticket for you\". Get my money back asks for one signature (free) and says \"Refund on its way\"; then the order shows Refunded and the price + fee are back in your test USDC. If Dentro has to do it, it says \"Frozen for you · Dentro refunds it\" and there is no button.", go: [{ h: "#orders" }, { click: '[data-r="buyer"]', soft: 1 }, { hl: "#ordList [data-prefund]" }] },
  { id: "order-link-cold", g: "orders", t: "A link to your ticket opened cold", who: "signed", need: ["signin", "order"], what: "This opens the link to your latest ticket (#orders/<id>) as if your tickets hadn't loaded yet, like a notification or email opened on another phone. For the real thing: copy that address, open it in a private tab, sign in.", ok: "For a moment the list (or \"Loading…\"); as soon as your tickets are in, that ticket opens by itself, not the list. Leaving My tickets before signing in drops the link: you're never pulled back to it later.", go: [{ ordlink: "any" }] },
  { id: "order-link-other", g: "orders", t: "A link to a ticket that isn't yours", who: "signed", need: ["signin"], what: "This opens a link to an order that isn't in your account.", ok: "My tickets opens with \"This order isn't in your account · showing your tickets\"; no blank page, no silent jump.", go: [{ ordlink: "miss" }] },
  { id: "order-cancel-lock", g: "orders", t: "Purchases: Cancel an unpaid order locks Pay now", who: "signed", need: ["signin", "unpaid"], what: "This opens your unpaid order (Payment not finished). Tap Cancel and, while it says Cancelling…, tap Pay now and Cancel again.", ok: "While it says Cancelling… Pay now and Cancel are greyed out and do nothing: the payment doesn't open and no second error shows, even if the page refreshes itself. Then \"Cancelled · nothing was charged\" and you're back in the Market. If it fails, both buttons come back.", go: [{ order: "unpaid" }, { hl: "#ordList [data-rcancel]" }] },
  { id: "order-qr", g: "orders", t: "QR full screen", who: "signed", need: ["signin", "order"], what: "This opens your latest ticket and its QR full screen. Then open your ticket with no network (or when it fails to load) before its QR is saved on the phone; turn the network back on and tap Try again.", ok: "A big, sharp QR; it also works offline (airplane mode). If the load fails and the QR isn't on the phone yet: \"Couldn't load your ticket\", the reason and Try again, never \"Loading your QR…\" spinning forever (a refunded ticket doesn't stay on it either). Try again brings the QR, or \"Held by Dentro for you\" on a ticket Dentro keeps for you.", go: [{ order: "any" }, { click: "#ordList [data-qr]" }] },
  { id: "order-orig", g: "orders", t: "Show original QR", who: "signed", need: ["signin", "order"], what: "On your ticket, tap Show original QR.", ok: "The crop of the seller's original QR (same content as the clean one).", go: [{ order: "any" }, { hl: "[data-tkorig]" }] },
  { id: "order-report", g: "orders", t: "Report a problem", who: "signed", need: ["signin", "order"], what: "This opens your ticket and taps ⚠️ Report a problem. You can close it without sending.", ok: "Reasons as buttons, a text box and a photo; sending freezes the payment while Dentro checks. While it says \"Freezing the payment…\", ✕, a tap outside, Escape and Back don't close the sheet, the reasons, the text and the photo can't change and a 2nd tap sends nothing. If it fails, the sheet stays with your reason and text and the error shows in red under Freeze payment and report (it goes away when you send again).", go: [{ order: "report" }, { click: "[data-tkrep]" }] },
  { id: "evidence-empty", g: "orders", t: "Add evidence: empty", who: "signed", need: ["signin", "dispute"], what: "This opens your reported ticket and its evidence sheet (Add evidence, or Your side of the story if you sold it). Tap Send to Dentro with the box empty; then type only spaces and tap again; then write a few words (or add a photo).", ok: "Empty or only spaces: \"Write what happened or add a photo\" in red under the box, the box is marked, the cursor stays in it and nothing is sent. As soon as you type or add a photo the red line goes away. With words, tap Send to Dentro: while it sends the button says \"Sending…\" and can't be tapped again, the sheet doesn't close (✕, a tap outside, Escape, Back) and the text and photo can't be changed. If it fails, your text is still there with the error in red under the box.", go: [{ order: "evid" }, { click: "#ordList [data-tkev]" }, { hl: "#tkEv" }] },
  { id: "dispute-steps-in", g: "orders", t: "Ask Dentro to step in: locked while it sends", who: "signed", need: ["signin", "issue"], what: "This opens the chat of your ticket with the payment frozen and taps Ask Dentro to step in. Tap Details, the text at the top and the word Reason: the sheet stays. Pick a reason, write something in Details and tap Send request; while it says Sending…, tap another reason, tap Details and type, then try ✕, tapping outside the sheet, Escape or Android Back.", ok: "Tapping Details, the text or Reason never closes the sheet or opens the ticket. The reason you picked stays marked, Details doesn't let you type, ✕, tapping outside, Escape and Back don't close the sheet and the button stays grey with \"Sending…\"; then Dentro joins the chat. If it fails, Send request comes back with the reason under the button and everything unlocks.", go: [{ chat: "issue" }, { click: "#chatsBody [data-askx]" }] },
  { id: "order-gotin", g: "orders", t: "Take back a complaint", who: "signed", need: ["signin", "dispute"], what: "On a ticket you reported: I got in · pay the seller.", ok: "A second step \"Pay the seller? … can't be undone\"; then the order closes.", go: [{ order: "dispute" }, { hl: "[data-relask]" }] },
  { id: "order-rate", g: "orders", t: "Rate the seller", who: "signed", need: ["signin", "rated"], what: "On a finished ticket, 👍 or 👎 and Send rating.", ok: "The rating shows on the seller's profile.", go: [{ order: "released" }, { hl: "#thumbs" }] },
  { id: "order-sales", g: "orders", t: "My sales", who: "signed", need: ["signin"], what: "My tickets › Sales.", ok: "\"For sale · N\" on top, then In progress, then Completed; each sale says when you get paid.", go: [{ h: "#orders" }, { click: '[data-r="seller"]', soft: 1 }] },
  // ---------- chat ----------
  { id: "chat-order", g: "chat", t: "Order chat", who: "signed", need: ["signin", "order"], what: "This opens the chat of your latest ticket. Say hi.", ok: "Tap Send: your text and the keyboard stay, Send says «Sending…», and the box empties once it's sent. One message per send (no doubles). If it fails, a notice shows and your text is still there to retry. A simulated seller answers in a few minutes and 🔔 tells you.", go: [{ chat: "order" }] },
  { id: "chat-list", g: "chat", t: "Chats", who: "signed", need: ["signin"], what: "Open Chats.", ok: "Order chats and event chats, newest first.", go: [{ h: "#chats" }] },
  // ---------- balance ----------
  { id: "wallet-tokens", g: "balance", t: "Your tokens: 24 h price change", who: "signed", need: ["signin"], what: "Account › Your tokens (below your test balance): look under the amount of each token.", ok: "SOL, Bonk and any token with a price (not USDC) show \"+x.x% 24 h\" in green if it went up or \"−x.x% 24 h\" in red if it went down; USDC and tokens with no price show nothing.", go: [{ acct: 1 }, { hl: "#wView" }] },
  { id: "bal-locked", g: "balance", t: "Locked money 🔒", who: "signed", need: ["signin", "myoffer"], what: "With an offer waiting, look at the balance at the top and in Account.", ok: "Balance = what's in your wallet now, plus \"🔒 $X\" locked in offers (fee included).", go: [{ acct: 1 }] },
  // ---------- map ----------
  { id: "map-all", g: "map", t: "Map: everything first", who: "any", what: "Open Map.", ok: "All side events of the event (\"All · N\"); day cards filter; All goes back.", go: [{ h: "#map" }] },
  { id: "side-notify", g: "map", t: "Side event: Notify me", who: "signed", need: ["signin"], what: "This opens a side event on the Map and taps I want a QR with Email on (nothing is sent yet). Look at the email box and try to type in it; then tap Notify me (or close it).", ok: "The email box shows your account email, you can't type in it and it says \"We write to your account email\"; Notify me puts you on the list once. With Telegram on, type your @ and tap Notify me: while it says Saving… the Email/Telegram chips, the @ box and the button don't respond (only one sign-up is sent) and your @ stays in the box; if it fails, the reason shows and everything comes back with your @ still typed. With no email on your account it says \"Your account has no email · pick Telegram instead\" and, with only Email on, Notify me doesn't put you on the list.", go: [{ h: "#map" }, { side: "free" }, { click: "#mBody [data-want]" }, { click: '#ntf [data-nt="mail"]:not(.on)', soft: 1 }, { hl: "#ntMail" }] },
  { id: "side-leave", g: "map", t: "Side event: Leave the list", who: "signed", need: ["signin"], what: "This opens a side event on the Map whose list you're on (if you aren't on any, do Side event: Notify me first). Tap Leave the list and, while it says Leaving…, try ✕, tapping outside, Escape and Android Back.", ok: "There is only one button to leave, full width under \"You're on the list for a QR\" (no \"Stop notifying me\"). While it says Leaving… the sheet doesn't close and doesn't reopen by itself; then \"Removed from the list\" and the sheet shows I want a QR again. If it fails, the button says Leave the list again and the reason shows.", go: [{ h: "#map" }, { side: "on" }, { hl: "#mBody [data-runwant]" }] },
  { id: "map-month", g: "map", t: "Map: the whole month", who: "any", what: "Map › All of <month>.", ok: "Side events of every event that month, week cards with ‹ › and Whole month.", go: [{ h: "#map" }] },
  // ---------- market: filters and Activity ----------
  { id: "mk-filters", g: "market", t: "Filters", who: "any", what: "This opens the Filters sheet.", ok: "Filters by price, type, seller and collateral; active filters show as pills with Clear all.", go: [{ h: "#market" }, { click: "#fBtn" }] },
  { id: "price-alert-errors", g: "market", t: "Price alert: a wrong price or Telegram @", who: "signed", need: ["signin"], what: "This opens the Market and taps Price alert (signed out it says \"Sign in to get alerts\"). Type abc and tap Set alert; then 0, 1.234 and leave it empty. Then 50, turn on Telegram, type ab and Set alert; turn off Email and Telegram and Set alert. Last: Email on, 50 and Set alert.", ok: "abc, 0, 1.234 and empty: a red message under the price says why and nothing is saved; it goes as soon as you type. Telegram ab: \"Use your Telegram @: 4+ letters, numbers or _\" under the @. No channel: \"Pick email or Telegram\" under Email/Telegram. 50 with Email (or @abcd): the alert is saved, the sheet closes and the chip says Price alert · 1.", go: [{ h: "#market" }, { click: "#mFilters [data-alert]" }] },
  { id: "mk-activity", g: "market", t: "Activity", who: "any", what: "Market › Activity.", ok: "Recent sales, accepted offers and new listings, like OpenSea's Activity; \"Sales · 30d\" adds up.", go: [{ h: "#market" }, { click: '[data-mv="act"]' }] },
  { id: "mk-events", g: "market", t: "Event bar", who: "any", what: "Drag the event cards at the top (or use the arrows on a computer).", ok: "It moves with inertia; the chosen event slides to the middle; each event has its own background.", go: [{ h: "#market" }, { hl: "#evTabs" }] },
  { id: "mk-pixel", g: "market", t: "Pixel-art banners", who: "any", what: "Market › tap each main event in the bar (ETHDenver, TOKEN2049, DAS NYC, Breakpoint…) and look at the banner.", ok: "Each event has its own pixel-art scene (Metric Edge style): sharp pixels, dithered sky and sea, twinkling stars, the pixel ticket; nothing covers the title or the dates, on the phone too.", go: [{ h: "#market" }, { hl: "#evHero" }] },
  { id: "mk-share", g: "market", t: "Share a listing", who: "any", what: "Listing › Share › open the link on another phone.", ok: "The link opens that same listing.", go: [{ open: "fixed" }, { hl: "#mBody [data-share]" }] },
  { id: "report-listing", g: "market", t: "Report a listing: too short", who: "signed", need: ["signin"], what: "This opens someone else's listing and taps Report this listing. Leave the box empty and tap Send report; then type ab and tap again; then type Fake QR and send (or close it).", ok: "Empty or ab: \"Tell us a bit more (3+ characters)\" in red under the box, the box is marked, the cursor stays in it and nothing is sent. As you type the red line goes away; Fake QR sends it once and says thanks. While it says \"Sending…\" the box is locked (typing does nothing) and ✕, a tap outside, Escape or Android Back don't close the sheet; if it fails, the reason shows in red under the box with your text kept.", go: [{ open: "cheap" }, { click: '#mBody [data-rrep^="listing:"]' }, { hl: "#rRepTxt" }] },
  { id: "mk-evshare", g: "market", t: "Share an event with no listings", who: "any", what: "Market › hero › Share on an event with no listings › open the link on another phone. Go opens that link here.", ok: "It opens that same event, also with 0 listings (its card in the bar is the chosen one, in Market and Map), and never jumps to another event.", go: [{ evlink: "empty" }] },
  { id: "mk-evgone", g: "market", t: "Link to an event that's gone", who: "any", what: "Open a shared event link whose event isn't on Dentro anymore. Go opens one.", ok: "\"This event isn't on Dentro anymore · showing the market\" and the Market opens normally; nothing breaks.", go: [{ evlink: "gone" }] },
  // ---------- profiles ----------
  { id: "prof-seller", g: "profile", t: "Seller profile", who: "any", what: "This opens the fixed listing; tap the seller's name.", ok: "Picture, 👍/👎, sales, recent ratings and Report user.", go: [{ open: "fixed" }, { hl: "#mBody [data-u]" }] },
  { id: "prof-seller-retry", g: "profile", t: "Seller profile when listings don't load", who: "visitor", need: ["visitor"], what: "Signed out and with no network (or when the listings fail to load), open a seller's profile; it says \"Couldn't load listings right now\". Turn the network back on and tap Try again. Go opens the fixed listing; tap the seller's name.", ok: "Try again shows that seller's listing cards straight away (\"For sale · N\" with the cards), never \"Sign in to see this seller's tickets\" and no 30 s wait; with nothing listed, \"Nothing listed right now\".", go: [{ open: "fixed" }, { hl: "#mBody [data-u]" }] },
  { id: "prof-me", g: "profile", t: "My profile", who: "signed", need: ["signin"], what: "Your own profile.", ok: "Your name, ratings, sales and live listings.", go: [{ h: "#u" }] },
  // ---------- admin ----------
  { id: "admin-disputes", g: "admin", t: "Admin › Disputes", who: "admin", need: ["signin", "admin"], what: "Open the fixed case \"[fixture Dirección]\" and resolve it.", ok: "The button never stays on \"Sending…\"; both sides see the same final state.", go: [{ h: "#admin" }] },
  { id: "admin-dispute-retry", g: "admin", t: "Admin › dispute case: evidence that fails to load", who: "admin", need: ["signin", "admin"], what: "Go to Admin and open a dispute case. Turn on airplane mode (or slow network) before it loads, then turn the network back on and tap Try again.", ok: "If the evidence fails to load: \"Couldn't load the evidence\" with the reason and a Try again button, never «Loading…» forever. Try again draws Deadlines, Evidence and the QR once (not twice) in the same case.", go: [{ h: "#admin" }] },
  { id: "admin-lock", g: "admin", t: "Admin › QR review, Reports, Transfers: one decision per item", who: "admin", need: ["signin", "admin"], what: "This opens Admin › QR review. 1) On one QR tap Reject only: a box asks why; tap Cancel. 2) On that QR tap Approve and right away Reject. Then the same on Reports (Done and right away Dismiss) and Transfers (Couldn't only and Cancel, then Done and right away Couldn't).", ok: "1) Reject (and Couldn't) ask for a reason first: OK sends it, Cancel sends nothing and the item stays as it was. 2) Only one request goes out: the button you tapped says \"Working…\" (\"Saving…\" in Transfers) and the others of that item turn grey and do nothing until it's done, so no reason box appears. If it fails, all of them come back. An empty tab (\"No QRs waiting\") is fine: try the next one.", go: [{ h: "#admin" }, { click: '[data-radtab="qr_review"]' }] },
  { id: "admin-feedback", g: "admin", t: "Admin › Feedback", who: "admin", need: ["signin", "admin"], what: "Admin › Feedback.", ok: "Every feedback with its screenshot; Done takes it off New.", go: [{ h: "#admin" }, { click: "[data-fbtab]" }] },
  // ---------- feedback ----------
  { id: "fb-send", g: "feedback", t: "Send feedback", who: "any", what: "The golden speech bubble at the top, on any screen.", ok: "A picture of what you see; zoom, mark it and write; \"Thanks!\" after Send.", go: [{ fb: 1 }] },
  { id: "fb-send-lock", g: "feedback", t: "Send feedback: locked while it sends", who: "any", what: "Open the golden speech bubble, write something and tap Send; while it says Sending…, tap Cancel, press Esc or Back, tap outside, tap Include screenshots, draw on the screenshot or zoom.", ok: "The sheet stays open with \"Sending…\", your text can't change, Include screenshots keeps its tick and the screenshot gets no new marks or zoom. If it fails (or there's no answer in 40 seconds) you see \"Couldn't send it. Try again.\" with your text, screenshots and voice note still there.", go: [{ fb: 1 }] },
  { id: "fb-shapes", g: "feedback", t: "Arrow, box, circle, text", who: "any", what: "In the feedback sheet: pick ➚ ▭ ◯ or T and a colour, drag on the screenshot (finger or mouse).", ok: "Each mark appears where you dragged; ↶ Undo / ↷ Redo work; ⌫ then tap a mark deletes it.", go: [{ fb: 1 }] },
  { id: "fb-blur", g: "feedback", t: "Blur private data", who: "any", what: "Pick ▦ and drag over an email, wallet or name.", ok: "That area turns into big blocks in the picture that is sent.", go: [{ fb: 1 }] },
  { id: "fb-more", g: "feedback", t: "More screenshots · point at it", who: "any", what: "＋ Screenshot: go to another screen and 📸 Take it. 👆 Point at it: tap a button or text on the page.", ok: "Up to 4 screenshots as thumbnails; with Point at it the element comes out boxed on a new screenshot.", go: [{ fb: 1 }] },
  { id: "fb-voice", g: "feedback", t: "Voice note", who: "any", what: "🎙 Voice note, allow the microphone, talk, ■ Stop (max 60 s), ▶ play it back, Send.", ok: "You hear your note before sending (or 🗑 delete it); it reaches the team with the feedback and shows as 🎙 voice note in My feedback.", go: [{ fb: 1 }] },
  { id: "fb-mine", g: "feedback", t: "My feedback and its status", who: "any", what: "Open the list of what you sent. Then turn on airplane mode (or slow network), open it again, turn the network back on and tap ↻ Try again.", ok: "Each one with ⏳ Pending, ✅ Applied (PR #…) or 🙋 Question, and Try it ▸ when it came from this guide. If the load fails: \"Couldn't load it\", the reason and ↻ Try again, never a dead end or «Loading…» forever. Try again keeps the same sheet open and loads the list again.", go: [{ fbmine: 1 }] },
];
const GROUPS = [["start", "Before you start", "Each of you on your own phone and email. Everything is test money on Solana devnet. Maya, Lucas, Sofía, Tom, Aisha, Kenji, Priya, Marco, Hannah, Diego and Emma are simulated people."],
  ["buy", "Buy", ""], ["sell", "Sell", ""], ["price", "Change price", "Works on your own listing: Go creates a $5 test listing for you if you have none."], ["offers", "Offers", "Offering locks the money in the escrow; accepting sells at once; declining, withdrawing or 24 h gives it back."],
  ["orders", "Orders and complaints", "Needs a ticket you bought: Go tells you how to get one if you have none."], ["chat", "Chat", ""], ["balance", "Balance and test USDC", ""], ["map", "Map", ""],
  ["market", "Filters and Activity", ""], ["profile", "Profiles", ""], ["admin", "Admin (Redox's account)", "Only the admin account sees Admin."], ["feedback", "Feedback", ""]];
const WHO = { any: "Any account or none", signed: "Signed in", visitor: "Signed out (private tab)", admin: "Admin: Redox's account" };
const NEEDTXT = { "bal:10": "test USDC (Go adds 100 if you have less than 10)", "bal:20": "test USDC (Go adds 100 if you have less than 20)", mylisting: "your own listing (Go creates a $5 test one)", nocoll: "your own listing of $30 without collateral (Go creates one)", mycoll: "your own listing with collateral locked (Add collateral from Sales first)", order: "a ticket you bought", dispute: "a ticket you reported", issue: "a ticket with the payment frozen, before Dentro is in", myoffer: "an offer of yours waiting", rated: "a finished ticket", dentroorder: "an entry delivered by Dentro you bought", unpaid: "an order of yours not paid yet (Payment not finished)", refunddue: "a ticket of yours marked Refund due (you paid after someone else)" };

const extra = []; // other files can add points: window.SidesGuide.add({...})
const all = () => P.concat(extra);
let ST = {}; try { ST = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { ST = {}; }
const put = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch (_) {} };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const say = t => { try { toast(t); } catch (_) {} };
const pt = id => all().find(p => p.id === id) || null;
const done = () => all().filter(p => ST[p.id]).length;
const link = id => location.origin + "/?t=" + encodeURIComponent(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const signed = () => { try { return !!(S.user && S.user.real); } catch (_) { return false; } };
const isAdmin = () => { try { return !!(S.user && S.user.admin); } catch (_) { return false; } };
const vis = el => !!(el && el.isConnected && (el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden");
async function until(fn, ms) { const end = Date.now() + (ms || 8000); for (;;) { let v; try { v = fn(); } catch (_) { v = null; } if (v) return v; if (Date.now() > end) return null; await sleep(150); } }
const find = sel => { for (const el of document.querySelectorAll(sel)) if (vis(el)) return el; return null; };
const closeSheet = () => { try { if (document.getElementById("m").classList.contains("on")) closeM(); } catch (_) {} };

const css = document.createElement("style");
css.textContent = ".gd h2{margin:24px 0 4px}.gd .gp{padding:12px 0;border-bottom:1px solid var(--bd)}.gd .gp.on{background:rgba(242,193,78,.08);border-radius:12px;padding:12px 10px}"
  + ".gd .gh{display:flex;gap:12px;align-items:flex-start}.gd .gh input{width:26px;height:26px;flex:none;margin:1px 0 0;accent-color:var(--ok,#22c55e)}.gd .gp.ok .gt{text-decoration:line-through;opacity:.7}"
  + ".gd .gt{font-weight:700}.gd .gw{display:inline-block;font-size:12px;border:1px solid var(--bd2,#333);border-radius:99px;padding:1px 8px;margin:4px 0 0;color:var(--mut,#999);white-space:normal}"
  + ".gd .gb{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.gd .gb button{min-height:44px;min-width:44px;border-radius:12px;border:1px solid var(--bd2,#333);background:var(--bg3,#222);color:var(--tx,#eee);font:inherit;font-size:14px;padding:0 12px;cursor:pointer;white-space:nowrap}"
  + ".gd .gb .ggo{background:var(--acc,#a78bfa);color:#111;border:0;font-weight:700}.gd .bar{height:10px;border-radius:99px;background:var(--bg2);overflow:hidden;margin:8px 0}.gd .bar i{display:block;height:100%;background:var(--grad)}"
  + ".gd textarea{width:100%;min-height:96px}.gd .gtoc{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.gd .gtoc a{font-size:13px;border:1px solid var(--bd2,#333);border-radius:99px;padding:10px 12px;text-decoration:none;color:inherit}"
  + "#gPill{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom));z-index:900;display:flex;gap:6px;align-items:center;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;background:#1d1a10;border:1px solid #f2c14e;color:#f6e7bf;border-radius:16px;padding:6px 6px 6px 10px;box-shadow:0 8px 30px rgba(0,0,0,.5);font-size:13px}"
  + "#gPill b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1 1 auto}#gPill button{min-height:44px;min-width:44px;border-radius:12px;border:1px solid rgba(242,193,78,.5);background:transparent;color:#f6e7bf;font:inherit;cursor:pointer;padding:0 8px;flex:none}"
  + "#gPill .gpok{background:#f2c14e;color:#1a1408;border:0;font-weight:700}#gPill .gpr{display:contents}#gPill .gpexp{border:0;padding:0 2px;min-width:32px}@media(min-width:820px){#gPill{bottom:20px}}"
  // a sheet is open: the pill folds into a small 🧪 on the right edge so it never covers the sheet's buttons (Buy / Make offer); tap to unfold
  + "body:has(.modal.on) #gPill{z-index:1002}body:has(.modal.on) #gPill:not(.open){left:auto;right:4px;bottom:auto;top:38%;transform:none;padding:0;border-radius:999px;width:auto}body:has(.modal.on) #gPill:not(.open) .gpr{display:none}body:has(.modal.on) #gPill:not(.open) .gpexp{min-width:44px;min-height:44px;font-size:20px}"
  + ".ghl{outline:3px solid #f2c14e!important;outline-offset:3px;border-radius:10px;animation:ghl 1s ease-in-out 3}@keyframes ghl{50%{outline-color:transparent}}@media(prefers-reduced-motion:reduce){.ghl{animation:none}}";
document.head.appendChild(css);

// ---------- finders (what each point needs, from the data the app already has) ----------
const live = l => l && !l.sold && !l.gone;
const L = () => { try { return S.listings || []; } catch (_) { return []; } };
const O = () => { try { return (S.orders || []).filter(o => o.real); } catch (_) { return []; } };
const ME_ = () => { try { return ME; } catch (_) { return "you"; } };
const buyable = l => live(l) && l.real && l.seller !== ME_() && (l.kind === "qr" || l.kind === "transfer");
const F = {
  fixedOnly: () => L().find(l => live(l) && FIXED_NOTE.test(l.note || "")),
  fixed: () => F.fixedOnly() || L().find(buyable),
  cheap: () => L().filter(l => buyable(l) && l.kind === "qr" && !FIXED_NOTE.test(l.note || "")).sort((a, b) => a.price - b.price)[0] || F.fixed(),
  coll: () => L().find(l => buyable(l) && (l.coll || l.collateral || l.bond)),
  dentro: () => L().filter(l => buyable(l) && l.kind === "transfer" && l.flow === "platform").sort((a, b) => a.price - b.price)[0],
  // your own $30+ listing still for sale with no collateral on it (or taken back), so «Add collateral» shows in Sales
  nocoll: () => L().filter(l => live(l) && l.real && l.seller === ME_() && !l.review && +l.price >= 30 && !(l.kind === "transfer" && l.luma && l.luma.transfer) && (!l.coll || ["returned", "gone"].includes(l.coll.state))).sort((a, b) => (b.note === MY_NOTE) - (a.note === MY_NOTE))[0],
  // your own listing still for sale with collateral locked on it, so «Take it back» shows in Sales
  mycoll: () => L().find(l => live(l) && l.real && l.seller === ME_() && !l.sold && l.coll && (!l.coll.state || l.coll.state === "locked")),
  mine: () => L().filter(l => live(l) && l.real && l.seller === ME_()).sort((a, b) => (b.note === MY_NOTE) - (a.note === MY_NOTE))[0],
  myoffer: () => { const m = window.DentroOffers && DentroOffers.mine ? DentroOffers.mine() : []; const o = m.find(x => x.listing && L().some(l => l.id === x.listing)); return o ? L().find(l => l.id === o.listing) : null; },
};
const ORD = {
  report: () => O().filter(o => o.buyer === ME_() && !/^(pending|offer|released|refunded|expired|dispute|issue)$/.test(o.state || "") && (!o.rel || o.rel > Date.now())).sort((a, b) => b.at - a.at)[0],
  any: () => O().filter(o => o.buyer === ME_() && !/^(pending|offer)$/.test(o.state || "")).sort((a, b) => b.at - a.at)[0],
  issue: () => O().filter(o => o.buyer === ME_() && o.state === "issue").sort((a, b) => b.at - a.at)[0],
  dispute: () => O().filter(o => o.buyer === ME_() && /^(dispute|issue)$/.test(o.state || "")).sort((a, b) => b.at - a.at)[0],
  dentro: () => O().filter(o => o.buyer === ME_() && /^(unlocked|issue|dispute)$/.test(o.state || "") && (L().find(l => l.id === o.listing) || {}).flow === "platform").sort((a, b) => b.at - a.at)[0],
  evid: () => O().filter(o => (o.buyer === ME_() || o.seller === ME_()) && o.state === "dispute" && !(o.evDue && o.evDue < Date.now())).sort((a, b) => b.at - a.at)[0],
  unpaid: () => O().filter(o => o.buyer === ME_() && o.state === "pending" && !o.confirming).sort((a, b) => b.at - a.at)[0],
  refund: () => O().filter(o => o.buyer === ME_() && o.state === "refund_due").sort((a, b) => b.at - a.at)[0], // 15-dic #665: paid after someone else
  released: () => O().filter(o => o.buyer === ME_() && o.state === "released" && !o.rated).sort((a, b) => b.at - a.at)[0],
};

// ---------- preparing what a point needs ----------
function explain(p, title, body, btn) {
  if (typeof showM !== "function") return say(title);
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + esc(title) + '</h2><div class="small" style="white-space:normal">' + body + "</div>"
    + (btn ? '<button class="btn" style="width:100%;margin-top:14px" data-gpgo="' + esc(btn[0]) + '">' + esc(btn[1]) + "</button>" : "")
    + '<div class="small mut" style="margin-top:10px">🧪 Test guide · ' + esc(p.t) + "</div>");
}
async function faucet(min) {
  const bal = () => { try { return +S.user.bal || 0; } catch (_) { return 0; } };
  if (bal() >= min) return true;
  say("Adding 100 test USDC first…");
  if (typeof openAccount === "function") openAccount();
  const b = await until(() => find('[data-faucet="acct"]'), 6000); if (!b) return false;
  const was = bal(); b.click();
  const ok = await until(() => bal() > was, 25000);
  closeSheet();
  return !!ok;
}
async function makeMyListing(price, pick) {
  price = price || 5; pick = pick || F.mine;
  say("Creating your $" + price + " test listing…");
  closeSheet(); location.hash = "#sell"; await sleep(500);
  const k = await until(() => find('#sKind [data-k="qr"]'), 6000); if (!k) return null; k.click(); await sleep(400);
  const smp = await until(() => find("#qrSample"), 6000); if (!smp) return null; smp.click();
  await until(() => { const v = document.getElementById("sGo"); const box = document.querySelector("#qrBox"); return v && box && box.querySelector("img"); }, 15000);
  await sleep(800);
  const pr = document.getElementById("sPrice"); if (pr) { pr.value = String(price); pr.dispatchEvent(new Event("input", { bubbles: true })); pr.dispatchEvent(new Event("change", { bubbles: true })); }
  const nt = document.getElementById("sNote"); if (nt) { nt.value = MY_NOTE; nt.dispatchEvent(new Event("input", { bubbles: true })); }
  const go = find("#sGo"); if (!go) return null; go.click();
  return await until(() => pick(), 25000);
}
async function prepare(p) {
  for (const n of p.need || []) {
    if (n === "signin" && !signed()) { say("Sign in first · then this test opens by itself"); if (typeof openLogin === "function") openLogin(() => setTimeout(() => run(p.id), 800)); return false; }
    if (n === "visitor" && signed()) { explain(p, "Open this signed out", 'This test is for someone without an account. Open this link in a private / incognito tab:<div style="margin-top:8px;overflow-wrap:anywhere"><b>' + esc(link(p.id)) + "</b></div>", ["copy:" + p.id, "Copy link"]); return false; }
    if (n === "admin" && !isAdmin()) { explain(p, "Admin only", "Only the admin account (Redox's) sees Admin. Sign in with it to try this."); return false; }
    if (/^bal:/.test(n) && N.faucet && !(await faucet(+n.slice(4)))) say("Couldn't add test USDC · Account › Get 100 test USDC");
    if (n === "mylisting" && !F.mine()) { const l = await makeMyListing(); if (!l) { explain(p, "Couldn't create your test listing", "Sell › a side event › Use a sample QR › price 5 › Publish, then try again.", ["go:sell-qr", "Open Sell"]); return false; } }
    if (n === "nocoll" && !F.nocoll()) { const l = await makeMyListing(30, F.nocoll); if (!l) { explain(p, "Couldn't create your test listing", "Sell › a side event › Use a sample QR › price 30 › Publish (no collateral), then try again.", ["go:sell-qr", "Open Sell"]); return false; } }
    if (n === "mycoll" && !F.mycoll()) { explain(p, "Lock collateral first", "This needs a listing of yours with 🛡️ collateral. Add collateral to one in My tickets › Sales (test USDC), then come back.", ["go:coll-add", "Add collateral"]); return false; }
    if (n === "order" && !ORD.any()) { explain(p, "You need a ticket first", "Buy the cheapest test QR (a few dollars of test money). Then come back to this test.", ["go:buy-pay", "Buy a test QR"]); return false; }
    if (n === "dispute" && !ORD.dispute()) { explain(p, "Report a ticket first", "This needs a ticket you reported. Report a problem on one of your tickets first.", ["go:order-report", "Report a problem"]); return false; }
    if (n === "issue" && !ORD.issue()) { explain(p, "No ticket waiting for Dentro", "This sheet opens on a ticket of yours whose payment is frozen while you talk to the seller (its chat says \"Payment frozen on-chain while you sort it out\"), before Dentro is in. Report a problem now goes straight to Dentro, so new tickets don't get here: if you have none, skip this test."); return false; }
    if (n === "myoffer" && !F.myoffer()) { explain(p, "Make an offer first", "This needs an offer of yours that is still waiting.", ["go:offer-make", "Make an offer"]); return false; }
    if (n === "dentroorder" && !ORD.dentro()) { explain(p, "You need an entry delivered by Dentro", "Buy the cheapest entry that Dentro sends to your Luma email (test money). Then come back to this test.", ["go:buy-mail", "Buy one"]); return false; }
    if (n === "unpaid" && !ORD.unpaid()) { explain(p, "You need an unpaid order", "Open the cheapest listing, tap Buy and then Pay, and close the wallet without approving. The order waits as Payment not finished for a couple of minutes: come back to this test then.", ["go:buy-checkout", "Open checkout"]); return false; }
    if (n === "refunddue" && !ORD.refund()) { explain(p, "No Refund due ticket", "This needs a payment of yours that landed after someone else's for the same listing. It's rare: Dentro stops the second payment before it is sent (Someone is paying… / Sold to someone else · you were not charged). If you have none, skip this test.", ["go:buy-two-buyers", "Two buyers at once"]); return false; }
    if (n === "rated" && !ORD.released()) { explain(p, "You need a finished ticket", "Buy a test QR and confirm it worked (I got in · pay the seller).", ["go:buy-pay", "Buy a test QR"]); return false; }
  }
  if (p.id === "evidence-empty" && !ORD.evid()) { explain(p, "No ticket waiting for evidence", "Evidence opens on a ticket in dispute, for 72 h after it was reported. Report a problem on one of your tickets first.", ["go:order-report", "Report a problem"]); return false; }
  if (p.id === "order-report" && !ORD.report()) { explain(p, "No ticket you can report", "Your tickets are finished or already reported. Buy a cheap test QR to try this.", ["go:buy-pay", "Buy a test QR"]); return false; }
  return true;
}
// ---------- running a point ----------
function hl(el) { if (!el) return; el.classList.add("ghl"); try { el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } catch (_) {} setTimeout(() => el.classList.remove("ghl"), 4200); }
async function step(s, p) {
  if (s.login) { if (signed()) { if (typeof openAccount === "function") openAccount(); } else if (typeof openLogin === "function") openLogin(null); return true; }
  if (s.h) { closeSheet(); if (location.hash !== s.h) location.hash = s.h; else if (typeof route === "function") route(); await sleep(500); return true; }
  if (s.open) {
    // the fixed test listing arrives with the first full sync: wait for it before falling back to any listing
    const l = (s.open === "fixed" && await until(() => F.fixedOnly(), 9000)) || await until(() => F[s.open] && F[s.open](), 8000);
    if (!l) { explain(p, "Nothing to open yet", s.open === "coll" ? "No listing with collateral is live right now. Sell one with collateral (Sell › Add collateral) or try later." : "The listings are still loading or there's none of this kind. Try again in a moment."); return false; }
    closeSheet(); if ((location.hash || "#market").split("/")[0] !== "#market") { location.hash = "#market"; await sleep(400); }
    try { if (S.ev !== l.ev) { S.ev = l.ev; save(); if (typeof renderMarket === "function") renderMarket(); } } catch (_) {}
    openListing(l.id); await until(() => document.getElementById("m").classList.contains("on"), 4000); await sleep(300); return true;
  }
  if (s.evlink) {
    // a real page load with ?e=, like opening the shared link on another phone (app.js reads ?e= once, at start)
    let id = "gone-event-test";
    if (s.evlink === "empty") {
      await until(() => F.fixedOnly(), 9000); // the first full sync: before it every event looks empty
      const e = EVENTS.find(x => !L().some(l => live(l) && l.ev === x.id));
      if (!e) { explain(p, "No empty event right now", "Every event has listings at the moment. Try the link of any event: it must open that same event."); return false; }
      id = e.id;
    }
    closeSheet(); location.assign(location.pathname + "?e=" + encodeURIComponent(id) + "#market"); return false;
  }
  if (s.ordlink) {
    // like opening the link before /api/orders answered: forget the orders, follow the link, then the first sync
    const o = s.ordlink === "miss" ? { id: "00000000-0000-4000-8000-" + String(Date.now()).slice(-12).padStart(12, "0") } : ORD.any(); if (!o) return false;
    closeSheet(); if (s.ordlink !== "miss") { S.orders = []; S.synced = 0; } location.hash = "#orders/" + o.id;
    if (s.ordlink !== "miss" && window.RealUI && RealUI.sync) { await sleep(1200); await RealUI.sync(); }
    await until(() => location.hash === (s.ordlink === "miss" ? "#orders" : "#orders/" + o.id), 8000); await sleep(400); return true;
  }
  if (s.order) { const o = ORD[s.order] && ORD[s.order](); if (!o) return false; closeSheet(); openOrder(o.id); await until(() => location.hash === "#orders/" + o.id, 3000); await until(() => document.querySelector("#ordList h1"), 6000); await sleep(500); return true; }
  // {held: 1} puts Sell on your newest Luma draft whose step 2 is green (Dentro holds the ticket, so Publish is next) as Main ticket;
  // with none it leaves Sell on Digital Asset Summit › Main ticket (the 3 steps) and says so, instead of pointing at a QR's Publish
  if (s.held) {
    const sf = window.DentroSellFirst, d = sf && sf.drafts ? await until(() => sf.drafts().find(l => l.custody === "held"), 6000) : null;
    const sel = document.getElementById("sEvent");
    if (sel && sel.value !== (d ? d.ev : "dasnyc27")) { sel.value = d ? d.ev : "dasnyc27"; sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); await sleep(500); }
    const tr = find('#sKind [data-k="transfer"]'); if (tr && !tr.classList.contains("on")) { tr.click(); await sleep(500); }
    if (!d) { explain(p, "No ticket with step 2 green yet", "This test needs a Luma ticket that Dentro already holds. Sell is now on Digital Asset Summit NYC 2027 › Main ticket: do steps 1 and 2 (point «Sell a Luma ticket: ticket first») until step 2 is green, then tap Go again."); return false; }
    return true;
  }
  // {side: "free"} opens a side event from the Map list that you aren't on the list of yet (so I want a QR is there)
  if (s.side) {
    // {side: "on"} the opposite: one whose list you're on (so Leave the list is there)
    const on = s.side === "on";
    const c = await until(() => [...document.querySelectorAll("#dayList [data-side]")].find(c => vis(c) && !!(S.want || {})[c.dataset.side] === on), 8000);
    if (!c) { if (on) explain(p, "You aren't on any list", "Do Side event: Notify me first (open a side event, I want a QR, Notify me), then come back to this point."); else explain(p, "No side event to open", "You're already on the list of every side event shown on the Map. Open one, Leave the list, and try again."); return false; }
    try { c.scrollIntoView({ block: "center" }); } catch (_) {} c.click(); await until(() => document.getElementById("m").classList.contains("on"), 4000); await sleep(300); return true;
  }
  // {lc: "nocoll"} taps that listing's card in My tickets › Sales (it opens the same sheet the seller sees there)
  if (s.lc) {
    const l = F[s.lc] && F[s.lc](); if (!l) return false;
    const c = await until(() => [...document.querySelectorAll("#ordList [data-lc]")].find(c => c.dataset.lc === l.id), 8000);
    if (!c) { explain(p, "Your listing isn't in Sales yet", "Pull to refresh or open My tickets › Sales and tap your $" + l.price + " listing."); return false; }
    try { c.scrollIntoView({ block: "center" }); } catch (_) {} c.click(); await until(() => document.getElementById("m").classList.contains("on"), 4000); await sleep(300); return true;
  }
  if (s.chat) { const o = (ORD[s.chat] || ORD.any)(); if (!o) return false; closeSheet(); location.hash = "#chats/" + o.id; await sleep(600); return true; }
  if (s.acct) { if (typeof openAccount === "function") openAccount(); await sleep(400); return true; }
  if (s.fb) { if (window.DentroFeedback) DentroFeedback.open({ point: p.id, title: p.t }); return true; }
  if (s.fbmine) { if (window.DentroFeedback && DentroFeedback.mine) DentroFeedback.mine(); return true; }
  if (s.click) {
    const el = await until(() => find(s.click), s.soft ? 2500 : 8000); if (!el) return !!s.soft; try { el.scrollIntoView({ block: "center" }); } catch (_) {} el.click();
    // a sync right after opening can repaint the sheet and undo the tap (e.g. Change price closed again): tap the new one once more
    // ({once}: the tap opens a dialog the tester answers, e.g. Add collateral; never tap it again behind their back)
    if (s.once) return true;
    await sleep(1500); if (!el.isConnected) { const again = find(s.click); if (again) { try { again.scrollIntoView({ block: "center" }); } catch (_) {} again.click(); await sleep(450); } }
    return true;
  }
  // {fill} types a value like a person (input + change), {check} ticks a checkbox only if it isn't ticked yet
  if (s.fill) { const el = await until(() => find(s.fill), 8000); if (!el) return false; el.value = s.v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); await sleep(500); return true; }
  if (s.check) { const el = await until(() => find(s.check), 8000); if (!el) return false; if (!el.checked) el.click(); await sleep(500); return true; }
  if (s.hl) { hl(await until(() => find(s.hl), 5000)); return true; }
  return true;
}
let RUN = 0;
async function run(id, opt) {
  const p = pt(id); if (!p) return false;
  const my = ++RUN; setActive(id);
  if (!(await prepare(p))) return false;
  for (const s of p.go || []) { if (my !== RUN) return false; if (!(await step(s, p))) return false; }
  if (opt && opt.report && window.DentroFeedback) { await sleep(600); DentroFeedback.open({ point: p.id, title: p.t }); }
  return true;
}
// ---------- the pill while you test a point: tick it or report it from the real screen ----------
function setActive(id) { try { sessionStorage.setItem(ACT, id); } catch (_) {} pill(); }
function active() { try { return sessionStorage.getItem(ACT); } catch (_) { return null; } }
function pill() {
  let el = document.getElementById("gPill"); const id = active(), p = id && pt(id);
  if (!p || (location.hash || "").split("/")[0] === "#guide") { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "gPill"; el.setAttribute("role", "region"); el.setAttribute("aria-label", "Test guide"); document.body.appendChild(el); }
  el.innerHTML = '<button type="button" class="gpexp" data-gpexp="1" aria-label="Test guide: ' + esc(p.t) + '" aria-expanded="' + el.classList.contains("open") + '">🧪</button><span class="gpr"><b title="' + esc(p.ok) + '">' + esc(p.t) + '</b><button type="button" class="gpok" data-gpok="' + esc(p.id) + '" aria-pressed="' + !!ST[p.id] + '">' + (ST[p.id] ? "✓ Works" : "Works?") + '</button><button type="button" data-gprep="' + esc(p.id) + '" aria-label="Report a problem here">⚠️</button><button type="button" data-gpguide="1" aria-label="Back to the test guide">📋</button><button type="button" data-gpx="1" aria-label="Stop testing this">✕</button></span>';
}
// ---------- the guide page ----------
function ensureSection() {
  if (document.getElementById("s-guide")) return;
  const s = document.createElement("section"); s.id = "s-guide"; s.innerHTML = '<div id="guideBody" class="gd"></div>';
  const ref = document.getElementById("s-u"); ref.parentNode.insertBefore(s, ref);
}
function pointH(p) {
  const need = (p.need || []).map(n => NEEDTXT[n]).filter(Boolean);
  return '<div class="gp' + (ST[p.id] ? " ok" : "") + '" id="gp-' + esc(p.id) + '"><div class="gh"><input type="checkbox" data-gck="' + esc(p.id) + '" aria-label="Works: ' + esc(p.t) + '"' + (ST[p.id] ? " checked" : "") + '><div style="min-width:0">'
    + '<div class="gt">' + esc(p.t) + '</div><div class="small" style="white-space:normal">' + esc(p.what) + '</div><div class="small mut" style="white-space:normal">Should happen: ' + esc(p.ok) + "</div>"
    + '<span class="gw">' + esc(WHO[p.who] || WHO.any) + (need.length ? " · needs " + esc(need.join(", ")) : "") + "</span></div></div>"
    + '<div class="gb"><button type="button" class="ggo" data-gpgo="go:' + esc(p.id) + '">Go ▸</button><button type="button" data-gprep="' + esc(p.id) + '">⚠️ Report a problem here</button><button type="button" data-gpgo="copy:' + esc(p.id) + '" aria-label="Copy the link to this test" title="Copy the link to this test">🔗</button></div></div>';
}
function render() {
  const b = document.getElementById("guideBody"); if (!b) return;
  const n = done(), A = all().length, who = signed() ? (S.user.rawName || S.user.name || "you") : "not signed in";
  let h = '<a href="#market" class="back"><i class=i-left></i>Back</a><h1 style="margin:14px 0 0">🧪 Test guide</h1><div class="small mut" style="white-space:normal">Test app only · free test money (Solana devnet). <b>Go ▸</b> opens the exact screen and prepares what is missing. Tick ✓ when it works; ⚠️ sends feedback tied to that test. Ticks stay on this phone. You: <b>' + esc(who) + "</b>.</div>"
    + '<div class="bar" role="progressbar" aria-label="Tests done" aria-valuemin="0" aria-valuemax="' + A + '" aria-valuenow="' + n + '" aria-valuetext="' + n + " of " + A + ' done"><i style="width:' + Math.round(n / Math.max(1, A) * 100) + '%"></i></div><div class="small"><b>' + n + " of " + A + "</b> done</div>"
    + '<nav class="gtoc" aria-label="Sections">' + GROUPS.filter(g => all().some(p => p.g === g[0])).map(g => '<a href="#guide/' + g[0] + '">' + esc(g[1]) + "</a>").join("") + "</nav>";
  for (const [g, t, d] of GROUPS) {
    const ps = all().filter(p => p.g === g); if (!ps.length) continue;
    h += '<h2 id="gg-' + g + '">' + esc(t) + "</h2>" + (d ? '<div class="small mut" style="white-space:normal">' + esc(d) + "</div>" : "") + ps.map(pointH).join("");
  }
  h += '<label for="gNotes" style="display:block;margin-top:20px">Notes (what failed, what was confusing)</label><textarea id="gNotes" maxlength="2000">' + esc(ST._notes || "") + "</textarea>"
    + '<div class="acts" style="margin-top:12px"><button class="btn" data-gcopy="1">Copy summary</button><button class="btn sec" data-greset="1">Start again</button></div>';
  b.innerHTML = h;
  let sub = location.hash.split("/")[1] || ""; try { sub = decodeURIComponent(sub); } catch (_) {}
  const tgt = sub && (document.getElementById("gp-" + sub) || document.getElementById("gg-" + sub));
  if (tgt) { if (pt(sub)) tgt.classList.add("on"); setTimeout(() => { try { tgt.scrollIntoView({ block: "start" }); } catch (_) {} }, 30); }
}
function summary() {
  const who = signed() ? (S.user.rawName || S.user.name) : "visitor";
  let t = "Dentro test guide · " + who + " · " + done() + "/" + all().length + "\n";
  for (const [g, tt] of GROUPS) { const ps = all().filter(p => p.g === g); if (ps.length) t += tt + ": " + ps.map(p => (ST[p.id] ? "✅" : "⬜") + " " + p.t).join(" · ") + "\n"; }
  if (ST._notes) t += "Notes: " + ST._notes + "\n";
  return t;
}
function show() {
  ensureSection(); pill();
  if ((location.hash || "").split("/")[0] !== "#guide") return;
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === "s-guide"));
  document.title = "Test guide · Dentro"; render();
}
function copy(txt, okMsg) {
  (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => say(okMsg))
    .catch(() => { if (typeof showM === "function") showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Copy this</h2><textarea readonly style="width:100%;min-height:120px">' + esc(txt) + "</textarea>"); });
}
document.addEventListener("change", e => { const c = e.target.closest && e.target.closest("[data-gck]"); if (!c) return; if (c.checked) ST[c.dataset.gck] = Date.now(); else delete ST[c.dataset.gck]; put(); render(); pill(); });
document.addEventListener("input", e => { if (e.target.id === "gNotes") { ST._notes = e.target.value; put(); } });
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-gcopy],[data-greset],[data-guide],[data-gpgo],[data-gprep],[data-gpok],[data-gpguide],[data-gpx],[data-gpexp]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const d = t.dataset;
  if (d.guide || d.gpguide) { const a = active(); closeSheet(); location.hash = "#guide" + (d.gpguide && a ? "/" + a : ""); return; }
  if (d.gpexp) { const el = document.getElementById("gPill"); if (el) { el.classList.toggle("open"); t.setAttribute("aria-expanded", el.classList.contains("open")); } return; }
  if (d.gpx) { try { sessionStorage.removeItem(ACT); } catch (_) {} pill(); return; }
  if (d.gpok) { if (ST[d.gpok]) delete ST[d.gpok]; else ST[d.gpok] = Date.now(); put(); pill(); say(ST[d.gpok] ? "✓ Marked as working" : "Unmarked"); return; }
  if (d.gprep) { const p = pt(d.gprep); if (!p) return; if ((location.hash || "").split("/")[0] === "#guide") run(p.id, { report: true }); else if (window.DentroFeedback) DentroFeedback.open({ point: p.id, title: p.t }); return; }
  if (d.gpgo) { const i = d.gpgo.indexOf(":"), k = d.gpgo.slice(0, i), id = d.gpgo.slice(i + 1); if (k === "copy") return copy(link(id), "🔗 Link copied · it opens this test directly"); closeSheet(); run(id); return; }
  if (d.greset) { if (confirm("Clear all ticks and notes on this phone?")) { ST = {}; put(); render(); pill(); } return; }
  copy(summary(), "<i class=i-ok></i> Summary copied · paste it in the group");
}, true);
// entry points: footer link (everyone), Account sheet and your own Profile
const foot = document.querySelector("footer nav.legal"); if (foot && !foot.querySelector("[data-guide]")) { const a = document.createElement("a"); a.href = "#guide"; a.dataset.guide = "1"; a.textContent = "🧪 Test guide"; foot.insertBefore(a, foot.firstChild); }
const btnH = () => '<button class="btn sec" data-guide="1" style="width:100%;margin-top:8px">🧪 Test guide · ' + done() + "/" + all().length + "</button>";
const _oa = window.openAccount;
window.openAccount = function () { const r = _oa.apply(this, arguments); const m = document.getElementById("mBody"); if (m && !m.querySelector("[data-guide]")) m.insertAdjacentHTML("beforeend", btnH()); return r; };
const _rp = window.renderProfile;
window.renderProfile = function (k) { const r = _rp.apply(this, arguments); const u = document.getElementById("uBody"); if (u && k === ME && !u.querySelector("[data-guide]")) u.insertAdjacentHTML("beforeend", btnH()); return r; };
addEventListener("hashchange", show);
// fold the pill again whenever a sheet opens
new MutationObserver(() => { const el = document.getElementById("gPill"); if (el && el.classList.contains("open") && document.getElementById("m").classList.contains("on")) el.classList.remove("open"); }).observe(document.getElementById("m"), { attributes: true, attributeFilter: ["class"] });
ensureSection(); show();
// ---------- deep link: https://<test app>/?t=<point> (shareable, e.g. from Telegram) ----------
(async () => {
  const q = new URLSearchParams(location.search), id = q.get("t"); if (id === null) return;
  q.delete("t"); try { history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } catch (_) {}
  // points added by other files (SidesGuide.add, e.g. fbstatus.js loads after this one) exist a moment later
  if (!(await until(() => pt(id), 4000))) { location.hash = "#guide"; if (id) toast("This test isn't in the guide anymore · showing the full list"); return; }
  const hasTok = (() => { try { return !!localStorage.getItem("privy:token"); } catch (_) { return false; } })();
  await until(() => L().some(l => l.real), 15000);
  if (hasTok) await until(() => signed() && S.user.wallet, 10000);
  await sleep(700);
  await run(id);
  // the first sync after opening can repaint the page and close a sheet that was just opened: open it again once
  const p = pt(id), first = p && p.go && p.go[0];
  await sleep(2500);
  if (first && (first.open || first.order) && !document.getElementById("m").classList.contains("on") && !document.getElementById("fbRoot") && active() === id) run(id);
})();
window.SidesGuide = { P, all, run, link, summary, add: p => { if (p && p.id && !pt(p.id)) { extra.push(p); if ((location.hash || "").split("/")[0] === "#guide") render(); } }, finders: F, orders: ORD };
})();
