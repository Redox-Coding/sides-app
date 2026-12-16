/* Dentro web · runs before every other script (16-dic-2026).
   If the browser blocks site storage (e.g. Chrome or Firefox set to «Block all cookies»), just reading
   window.localStorage throws a SecurityError. app.js and inbox.js read it while loading, so Dentro stayed blank:
   no tickets, 17 JS errors. Here each blocked store is swapped for an in-memory one that lasts while the tab is open:
   Dentro loads and works; choices are simply not kept after closing it. Browsers with storage on are untouched. */
(() => {
"use strict";
const mem = () => {
  const m = new Map();
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { k = String(k); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); }
  };
};
for (const n of ["localStorage", "sessionStorage"]) {
  try { window[n].getItem("dentro_probe"); } catch (_) {
    try { Object.defineProperty(window, n, { value: mem(), configurable: true }); window.DENTRO_NO_STORAGE = true; } catch (_) {}
  }
}
})();
