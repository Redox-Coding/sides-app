// Chat anti-spam rules for POST /api/chat (15-dic, Redox feedback; same rules as the Seeker app's client pre-check). Not an endpoint.
// check(body) is pure: links/URLs (also «dot», «(dot)», «[.]», «punto»), wallet-drainer bait and basic insults -> error code.
// Rate (per minute) and repeats need the database and live in api/chat.js.
const MAX_LEN = 500;
const PER_MIN = 8;
const REPEAT_MS = 10 * 60e3;
const TLD = "com|net|org|io|xyz|me|ly|gg|co|app|link|site|online|finance|fi|to|cc|ru|top|live|dev|ai|club|info|biz|vip|pro|sh|tv|es|us|uk|eth|sol|website|click|claims?";
const DOT = "(?:\\.|\\s*[([]\\s*(?:\\.|dot|punto)\\s*[)\\]]\\s*|\\s+(?:dot|punto)\\s+)";
const LINK = new RegExp([
  "\\b(?:https?|ftp)\\s*:\\s*\\/\\/\\S*",
  "\\bwww\\s*" + DOT + "\\s*\\S+",
  "\\b(?:[a-z0-9-]+" + DOT + ")+(?:" + TLD + ")\\b(?:\\/\\S*)?",
].join("|"), "i");
const BAIT = [
  /\bseeds?\b/, /\bseed\s*phrase/, /\b(?:private|secret)\s*key/, /\brecovery\s*phrase/, /\bmnemonic/, /\b12\s*(?:or\s*24\s*)?words\b/,
  /\bclaim\b.{0,20}\bairdrop|\bairdrop\b.{0,20}\bclaim/, /\b(?:dm|pm|inbox|message)\s*me\b/, /\bvalidate\s*(?:your\s*)?wallet/, /\bconnect\s*your\s*wallet/,
  /\bfrase\s*semilla|\bsemillas?\b|\bclave\s*privada|\bpalabras\s*secretas/, /\b(?:escribeme|hablame|md)\s*(?:al|por)?\s*privado|\bmandame\s*(?:un\s*)?(?:md|privado)/, /\breclama\b.{0,20}\bairdrop/,
];
// Basic insults and slurs, EN + ES, whole words only (normalized: lowercase, no accents).
const BAD = new RegExp("\\b(?:" + [
  "fuck\\w*", "motherfucker\\w*", "shit", "bullshit", "bitch\\w*", "cunt\\w*", "asshole\\w*", "dickhead\\w*", "whore\\w*", "slut\\w*",
  "nigg\\w*", "fag\\w*", "retard\\w*", "puta\\w*", "puto\\w*", "hijo\\s*de\\s*puta", "hdp", "mierda\\w*", "cabron\\w*", "gilipollas",
  "maricon\\w*", "pendej\\w*", "zorra\\w*", "imbecil\\w*", "subnormal\\w*", "malparid\\w*", "culero\\w*", "verga\\w*", "concha\\s*tu\\s*madre",
].join("|") + ")\\b");
const normalize = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const hasLink = s => LINK.test(normalize(s));
/** Pure. null when `body` can go out, else the error code. */
function check(body) {
  const s = String(body || "");
  if (s.length > MAX_LEN) return "chat_too_long";
  const t = normalize(s);
  if (LINK.test(t)) return "chat_link";
  if (BAD.test(t) || BAIT.some(r => r.test(t))) return "chat_offensive";
  return null;
}
/** Pure. true when `body` repeats one of `recent` ({body, created_at}) sent less than REPEAT_MS before `now`. */
function isRepeat(body, recent, now) {
  const t = normalize(body);
  return (recent || []).some(m => now - Date.parse(m.created_at) < REPEAT_MS && normalize(m.body) === t);
}
module.exports = { check, isRepeat, hasLink, normalize, MAX_LEN, PER_MIN, REPEAT_MS };
