// GET /api/config -> tiny script that tells the web app which network THIS deployment runs on (window.SIDES_NET).
// Loaded by index.html right after config.js. Public data only (see api/_net.js publicNet). Two apps, two projects:
// the test app answers {network:"devnet"}, the main app {network:"mainnet"}; nothing is switchable from the browser.
const { publicNet } = require("./_net");
module.exports = (req, res) => {
  let body;
  try { body = "window.SIDES_NET=Object.freeze(" + JSON.stringify(publicNet()) + ");"; }
  catch (_) { body = "window.SIDES_NET=null;"; }
  res.statusCode = 200;
  res.setHeader("content-type", "text/javascript; charset=utf-8");
  res.setHeader("cache-control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  res.end(body);
};
