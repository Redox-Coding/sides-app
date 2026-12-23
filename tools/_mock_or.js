// PostgREST or=( … ) for the in-memory databases of the offline tests: orMatch(row, "(a.is.null,b.lt.2026-…,c.in.(x,y))")
const split = s => { const out = []; let d = 0, c = ""; for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && !d) { out.push(c); c = ""; } else c += ch; } if (c) out.push(c); return out; };
const num = x => isNaN(Date.parse(x)) ? x : Date.parse(x);
function one(r, c) {
  const m = /^([a-z_]+)\.(eq|neq|lt|gt|is|in)\.([\s\S]*)$/.exec(c); if (!m) throw new Error("or not supported in this mock: " + c);
  const x = r[m[1]] === undefined || r[m[1]] === null ? null : String(r[m[1]]), v = m[3].replace(/^"|"$/g, "");
  return { eq: () => x === v, neq: () => x !== null && x !== v, is: () => v === "null" ? x === null : x === v, lt: () => x !== null && num(x) < num(v), gt: () => x !== null && num(x) > num(v), in: () => x !== null && v.replace(/^\(|\)$/g, "").split(",").includes(x) }[m[2]]();
}
module.exports.orMatch = (r, v) => split(v.replace(/^\(|\)$/g, "")).some(c => one(r, c));
