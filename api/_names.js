// 15-dic (Vacas, Redox feedback on v0.6.6): a profile name can be changed only ONCE.
// Not its own function: PATCH /api/me {display_name} and GET /api/me (name_changes_left).
//   - A new profile gets an automatic name ("user-xxxxx"): replacing it with your first real name is free.
//   - After that, one change. Then 409 name_locked.
// No migration: the change is stored as an "info" notification with ref "name_change" (schema_v20_inbox.sql, the bell),
// which also tells the user the name is now final. Test app only (SIDES_INBOX=1); with the bell off it is not enforced.
const A = require("./_auth");
const AUTO = /^user-[a-z0-9]{1,12}$/i; // the automatic name of api/_auth.js upsertProfile
const REF = "name_change";
const on = () => require("./_net").net().inbox;
const isAuto = n => !n || AUTO.test(String(n).trim());

/** Pure. cur = current name, next = wanted name, changed = a change is already stored. */
function rule(cur, next, changed) {
  if (isAuto(next)) return { ok: false, status: 400, error: "bad_display_name" }; // "user-…" would reset the free first pick
  if (String(cur || "") === next) return { ok: true, same: true, record: false };
  if (changed) return { ok: false, status: 409, error: "name_locked" };
  return { ok: true, record: !isAuto(cur) };
}
async function changed(profileId) {
  if (!on() || !A.UUID.test(String(profileId || ""))) return false;
  try {
    const r = await A.sb("notifications?profile_id=eq." + profileId + "&kind=eq.info&ref=eq." + REF + "&select=id&limit=1");
    return !!(r && r.length);
  } catch (_) { return false; }
}
async function left(profile) { return profile && (await changed(profile.id)) ? 0 : 1; }
async function record(profileId, name) {
  return require("./_inbox").notify(profileId, "info", "Name changed", "It is now " + name + ". It can't be changed again.", "#profile", REF);
}
module.exports = { rule, changed, left, record, isAuto, REF };
