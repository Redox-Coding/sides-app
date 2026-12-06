// Regression guard (Redox, reintroduced by accident once already): the test app must never show a Test/Real switch
// anywhere (chip, "Payment mode" sheet, "Turn on Real mode" dialog, "REAL MODE"/"mainnet" copy). Two separate apps, no
// switch inside either one (decision 3-dic/4-dic/6-dic). Static check, no network, no browser: node tools/probar_sin_selector.js
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const FILES = ["web/app.js", "web/pay.js", "web/real.js", "web/index.html"];
// code/markup that only existed for the switch: if any of these come back, the switch came back with them.
const FORBIDDEN_CODE = [
  "modeSheet(", "function setMode(", "data-pmode=", "data-pmodeset", "#modeChip", ".mchip", ".mopt",
  "MKEY = \"sides_paymode\"", "mRealGo", "id=\"mAgree\"", "realbar", ".realn",
];
// visible copy that told people they were in "Real mode" / mainnet swaps, or offered to switch.
const FORBIDDEN_COPY = [
  "real mode", "switch to real mode", "turn on real mode", "payment mode</h2>", "stay in test mode",
];
let fails = [];
for (const rel of FILES) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { fails.push(rel + ": missing file"); continue; }
  const raw = fs.readFileSync(p, "utf8");
  // strip // line comments (best effort: good enough for these files, which don't use // inside strings here)
  const noComments = raw.split("\n").map(l => l.replace(/\/\/.*$/, "")).join("\n");
  for (const needle of FORBIDDEN_CODE) if (raw.includes(needle)) fails.push(rel + ": forbidden code reappeared -> " + JSON.stringify(needle));
  const low = noComments.toLowerCase();
  for (const needle of FORBIDDEN_COPY) if (low.includes(needle)) fails.push(rel + ": forbidden visible copy reappeared -> " + JSON.stringify(needle));
}
if (fails.length) {
  console.error("FAIL · the Test/Real selector (or its copy) is back:");
  for (const f of fails) console.error("  - " + f);
  process.exit(1);
}
console.log("OK · no Test/Real selector, no Real-mode/mainnet copy in " + FILES.join(", "));
