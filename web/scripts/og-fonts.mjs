// Rebuilds src/lib/og-fonts.ts from the WOFF files in assets/fonts, for the
// link-preview cards (src/lib/og.tsx). Run from web/: node scripts/og-fonts.mjs
import { readFileSync, writeFileSync } from "node:fs";

const fonts = [
  ["DISPLAY_WOFF", "big-shoulders-latin-900-normal.woff"],
  ["MONO_WOFF", "jetbrains-mono-latin-500-normal.woff"],
];
const out = [
  "// Generated from assets/fonts by `node scripts/og-fonts.mjs`; don't edit by hand.",
  "// The link-preview cards need these fonts as bytes. Keeping them in the bundle means",
  "// they ship with the route on every host, unlike files read from disk at run time.",
  "",
];
for (const [name, file] of fonts) {
  const b64 = readFileSync(`assets/fonts/${file}`).toString("base64");
  out.push(`/** ${file} */`, `export const ${name} =\n  "${b64}";`, "");
}
writeFileSync("src/lib/og-fonts.ts", out.join("\n"));
