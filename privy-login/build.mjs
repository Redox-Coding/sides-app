import { build } from "esbuild";
import { rmSync } from "fs";
rmSync("../web/privy", { recursive: true, force: true }); rmSync("../web/privy.js", { force: true });
await build({ entryPoints: { main: "src/main.jsx" }, bundle: true, minify: true, format: "esm", splitting: true, target: ["es2020"],
  outdir: "../web/privy", entryNames: "[name]", chunkNames: "c-[hash]", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" }, legalComments: "none", logLevel: "warning" });
