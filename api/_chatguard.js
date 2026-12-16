// Chat anti-spam rules for POST /api/chat (15-dic, Redox feedback; same rules as the Seeker app's client pre-check). Not an endpoint.
// check(body, room) is pure: links/URLs (also «dot», «(dot)», «[.]», «punto»), wallet-drainer bait and basic insults -> error code.
// Rate (per minute) and repeats need the database and live in api/chat.js.
// 16-dic (cross review of #690): normal sentences must go through. «Ese punto es importante», «Thanks.Me too», «ok.to be honest»
// were refused as links: spaced «dot/punto» now needs a clear TLD (com, io…, not es/me/to/co…), and a bare «.» before a short TLD
// that is also a word (me, to, es, co…) counts only with a path, at the end of the text or as t.me. In order and 1:1 chats
// buyer and seller may say «DM me when you arrive» or «seed round»; seed phrase / private key / claim airdrop stay blocked.
const MAX_LEN = 500;
const PER_MIN = 8;
const REPEAT_MS = 10 * 60e3;
const REPEAT_MIN = 16; // order/dm chats: «ok», «yes» twice is fine; repeats count from 16 chars (always in ev:/side:)
const TLD = "com|net|org|io|xyz|ly|app|link|site|online|finance|ru|top|club|info|biz|vip|website|click|claims?|eth|sol";
const TLD_SPACED = "com|net|org|io|xyz|ly|app|link|site|online|finance|ru|club|info|biz|vip|website|click|claims?|eth"; // «… punto top/sol» is Spanish
const TLD_WORD = "me|to|es|co|us|uk|fi|sh|tv|cc|ai|gg|dev|pro|live"; // also words: only with a path, at the end, or t.me
const OBF = "\\s*[([]\\s*(?:\\.|dot|punto)\\s*[)\\]]\\s*";             // «(dot)» «[.]» «( punto )»: hiding a link, any TLD
const DOT = "(?:\\.|" + OBF + ")";
const SPACED = "\\s+(?:dot|punto)\\s+";                                  // «tickets dot com», «entradas punto com»
const LINK = new RegExp([
  "\\b(?:https?|ftp)\\s*:\\s*\\/\\/\\S*",
  "\\bwww\\s*(?:" + DOT + "|" + SPACED + ")\\s*\\S+",
  "\\b(?:[a-z0-9-]+" + DOT + ")+(?:" + TLD + "|(?:" + TLD_WORD + ")(?=\\/|\\s*[.!?]*$))\\b(?:\\/\\S*)?",
  "\\b[a-z0-9-]+" + OBF + "(?:" + TLD_WORD + ")\\b",
  "\\b(?:[a-z0-9-]+" + SPACED + ")+(?:" + TLD_SPACED + ")\\b",
  "\\bt\\s*" + DOT + "\\s*me\\b",
].join("|"), "i");
const BAIT = [
  /\bseed\s*phrase/, /\b(?:private|secret)\s*key/, /\brecovery\s*phrase/, /\bmnemonic/, /\b12\s*(?:or\s*24\s*)?words\b/,
  /\bclaim\b.{0,20}\bairdrop|\bairdrop\b.{0,20}\bclaim/, /\bvalidate\s*(?:your\s*)?wallet/, /\bconnect\s*your\s*wallet/,
  /\bfrase\s*semilla|\bclave\s*privada|\bpalabras\s*secretas/, /\breclama\b.{0,20}\bairdrop/,
];
// Public rooms only (ev:, side:): «seed» alone and «DM me» are how scammers pull people out of the event chat. Between buyer
// and seller (order:, dm:) they are normal coordination.
const BAIT_PUBLIC = [
  /\bseeds?\b/, /\b(?:dm|pm|inbox|message)\s*me\b/, /\bsemillas?\b/,
  /\b(?:escribeme|hablame|md)\s*(?:al|por)?\s*privado|\bmandame\s*(?:un\s*)?(?:md|privado)/,
];
const isPrivate = room => /^(?:order|dm):/.test(String(room || ""));
// Basic insults and slurs, EN + ES, whole words only (normalized: lowercase, no accents).
const BAD = new RegExp("\\b(?:" + [
  "fuck\\w*", "motherfucker\\w*", "shit", "bullshit", "bitch\\w*", "cunt\\w*", "asshole\\w*", "dickhead\\w*", "whore\\w*", "slut\\w*",
  "nigg\\w*", "fag\\w*", "retard\\w*", "puta\\w*", "puto\\w*", "hijo\\s*de\\s*puta", "hdp", "mierda\\w*", "cabron\\w*", "gilipollas",
  "maricon\\w*", "pendej\\w*", "zorra\\w*", "imbecil\\w*", "subnormal\\w*", "malparid\\w*", "culero\\w*", "verga\\w*", "concha\\s*tu\\s*madre",
].join("|") + ")\\b");
const normalize = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const hasLink = s => LINK.test(normalize(s));
/** Pure. null when `body` can go out in `room` (ev:…, side:…, order:…, dm:…; missing = public rules), else the error code. */
function check(body, room) {
  const s = String(body || "");
  if (s.length > MAX_LEN) return "chat_too_long";
  const t = normalize(s);
  if (LINK.test(t)) return "chat_link";
  if (BAD.test(t) || BAIT.some(r => r.test(t)) || (!isPrivate(room) && BAIT_PUBLIC.some(r => r.test(t)))) return "chat_offensive";
  return null;
}
/** Pure. true when `body` repeats one of `recent` ({body, created_at}) sent less than REPEAT_MS before `now`.
    In order/dm rooms short replies («ok», «yes», «llego ya») may repeat. */
function isRepeat(body, recent, now, room) {
  const t = normalize(body);
  if (isPrivate(room) && t.length < REPEAT_MIN) return false;
  return (recent || []).some(m => now - Date.parse(m.created_at) < REPEAT_MS && normalize(m.body) === t);
}
module.exports = { check, isRepeat, hasLink, normalize, isPrivate, MAX_LEN, PER_MIN, REPEAT_MS, REPEAT_MIN };
