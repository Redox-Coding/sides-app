// Seeker port status page (web/seeker.html): reads the checklist from Vacas-Coded/dentro-seeker issue #4 (public,
// unauthenticated GitHub API, 60 req/h per IP), caches it 60 s in sessionStorage and renders it with textContent only.
(function () {
  "use strict";
  const API = "https://api.github.com/repos/Vacas-Coded/dentro-seeker/issues/4";
  const KEY = "sides_seeker_issue4", TTL = 60 * 1000;
  const DEADLINE = Date.parse("2026-12-15T23:59:59Z");
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Countdown
  function tick() {
    const left = Math.max(0, DEADLINE - Date.now());
    const parts = [Math.floor(left / 864e5), Math.floor(left / 36e5) % 24, Math.floor(left / 6e4) % 60, Math.floor(left / 1e3) % 60];
    $("cd").querySelectorAll("b").forEach((b, i) => { b.textContent = String(parts[i]).padStart(i ? 2 : 1, "0"); });
  }
  tick(); setInterval(tick, 1000);

  // Markdown task list -> [{title, items:[{text, done, doing, humans}]}]
  function parse(md) {
    const sections = []; let cur = null;
    for (const raw of String(md || "").split(/\r?\n/)) {
      const h = /^##\s+(.+?)\s*$/.exec(raw);
      if (h) { cur = { title: h[1], items: [] }; sections.push(cur); continue; }
      const m = /^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(raw);
      if (!m) continue;
      if (!cur) { cur = { title: "General", items: [] }; sections.push(cur); }
      const text = m[2].replace(/\*\*|__|`/g, "").trim(), done = m[1] !== " ";
      cur.items.push({ text, done, doing: !done && /\(in progress\)|EN CURSO/i.test(text), humans: !done && /\bHUMANS?\b/.test(text) });
    }
    return sections.filter(s => s.items.length);
  }

  // Text with https links turned into <a> (built with DOM nodes, never innerHTML)
  function textWithLinks(parent, text) {
    const re = /https:\/\/[^\s)<>"']+/g; let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      const a = el("a", null, m[0]); a.href = m[0]; a.rel = "noopener"; a.target = "_blank"; parent.appendChild(a);
      last = m.index + m[0].length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function item(it) {
    const li = el("li", it.done ? "done" : "");
    const [cls, label] = it.done ? ["c-done", "Hecho"] : it.doing ? ["c-doing", "En curso"] : ["c-todo", "Pendiente"];
    li.appendChild(el("span", "chip " + cls, label));
    const t = el("span", "t"); textWithLinks(t, it.text); li.appendChild(t);
    return li;
  }

  function render(data, stale) {
    const sections = parse(data.body);
    const all = sections.flatMap(s => s.items);
    const done = all.filter(i => i.done).length, doing = all.filter(i => i.doing).length;
    const pct = all.length ? Math.round(done * 100 / all.length) : 0;
    $("pct").textContent = pct + "%";
    $("barfill").style.width = pct + "%";
    $("counts").textContent = `${done} hechas · ${doing} en curso · ${all.length - done - doing} pendientes · ${all.length} en total`;
    const upd = data.updated_at ? new Date(data.updated_at) : null;
    $("upd").textContent = (upd && !isNaN(upd) ? "Última edición: " + upd.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) + "." : "") + (stale ? " (copia guardada, GitHub no responde)" : "");

    const mine = all.filter(i => i.humans);
    const yl = $("youlist"); yl.replaceChildren(...mine.map(item));
    $("you").hidden = !mine.length;

    const box = $("sections"); box.replaceChildren();
    for (const s of sections) {
      const sd = s.items.filter(i => i.done).length;
      box.appendChild(el("h2", null, `${s.title} · ${sd}/${s.items.length}`));
      const card = el("section", "card"), ul = el("ul");
      s.items.forEach(i => ul.appendChild(item(i)));
      card.appendChild(ul); box.appendChild(card);
    }
    if (!all.length) showError("La issue no tiene ninguna lista de tareas que leer.");
  }

  function showError(msg) {
    const e = $("err"); e.replaceChildren(el("span", null, msg + " "));
    const a = el("a", null, "Abrir la issue en GitHub"); a.href = "https://github.com/Vacas-Coded/dentro-seeker/issues/4"; a.rel = "noopener";
    e.appendChild(a); e.hidden = false;
  }

  function readCache() { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (_) { return null; } }

  async function load(force) {
    $("err").hidden = true;
    const c = readCache();
    if (!force && c && Date.now() - c.t < TTL) return render(c.data);
    try {
      const r = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
      if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? "GitHub ha limitado las consultas (máx. 60 por hora). Prueba en un rato." : "GitHub respondió " + r.status + ".");
      const j = await r.json();
      const data = { body: String(j.body || ""), updated_at: j.updated_at || null };
      try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), data })); } catch (_) {}
      render(data);
    } catch (e) {
      if (c) render(c.data, true);
      showError("No se ha podido leer la checklist. " + (e && /GitHub/.test(e.message) ? e.message : "Revisa la conexión."));
    }
  }

  $("reload").addEventListener("click", () => load(true));
  load(false);
})();
