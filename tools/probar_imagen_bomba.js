// Offline test (10-dic-2026, security audit): an uploaded PNG/JPEG whose header declares a huge size must be refused BEFORE
// it is decoded. A ~150 KB PNG of 12000x12000 zero pixels inflates to ~576 MB of RGBA (a decompression bomb): without the
// header check the serverless function decodes it fully and only then sees it is over MAX_PIXELS.
// No network, no secrets. Usage: node tools/probar_imagen_bomba.js
const zlib = require("zlib");
const Q = require("../api/_qr");

const crc = b => { const x = Buffer.alloc(4); x.writeUInt32BE(zlib.crc32(b)); return x; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([l, td, crc(td)]); };
async function bombPng(w, h) { // greyscale 8-bit, every row "filter 0 + zeros", deflated as a stream (never all in memory)
  const z = zlib.createDeflate({ level: 9 }), parts = []; z.on("data", c => parts.push(c));
  const done = new Promise(r => z.on("end", r)), row = Buffer.alloc(w + 1);
  for (let y = 0; y < h; y++) if (!z.write(row)) await new Promise(r => z.once("drain", r));
  z.end(); await done;
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ih), chunk("IDAT", Buffer.concat(parts)), chunk("IEND", Buffer.alloc(0))]);
}
function jpegHeader(w, h) { // SOI + a baseline SOF0 claiming w x h (no image data: must be refused from the header alone)
  const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}

let fails = 0;
const T = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) fails++; };
(async () => {
  const png = await bombPng(12000, 12000);
  console.log("bomb PNG: " + (png.length / 1024).toFixed(0) + " KB on disk, " + (12000 * 12000 * 4 / 1e6).toFixed(0) + " MB once decoded");
  global.gc && global.gc();
  const rss0 = process.memoryUsage().rss, t0 = Date.now();
  const r = Q.decode({ mime: "image/png", buf: png });
  const ms = Date.now() - t0, grow = (process.memoryUsage().rss - rss0) / 1e6;
  T("PNG bomb refused (" + JSON.stringify(r) + ")", !!r.error && !r.text);
  T("PNG bomb refused from its header: " + ms + " ms (< 200)", ms < 200);
  T("PNG bomb did not allocate the image: +" + grow.toFixed(0) + " MB RSS (< 100)", grow < 100);
  const t1 = Date.now(), j = Q.decode({ mime: "image/jpeg", buf: jpegHeader(8000, 8000) });
  T("JPEG declaring 64 MP refused from its header (" + JSON.stringify(j) + ", " + (Date.now() - t1) + " ms)", !!j.error && Date.now() - t1 < 200);
  const small = Buffer.from(Q.regenPng("https://luma.com/check-in/evt-AbCdEf1234567890?pk=g-ABCDEFGH12345678", 8));
  const s = Q.decode({ mime: "image/png", buf: small });
  T("a normal QR PNG still decodes", s.text === "https://luma.com/check-in/evt-AbCdEf1234567890?pk=g-ABCDEFGH12345678");
  console.log((5 - fails) + "/5" + (fails ? "" : " all passed"));
  process.exit(fails ? 1 : 0);
})();
