// Regenerates root/usr/share/aurora/font-presets.conf from the curated
// manifest below. Downloads every woff2 from jsDelivr to compute its sha256,
// so the router can verify integrity offline. Run: npm run gen-font-presets
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FONT_ROSTER } from "@eamonxg/luci-theme-tokens/aurora/schema";

const OUT = fileURLToPath(
  new URL("../../root/usr/share/aurora/font-presets.conf", import.meta.url),
);

const jsdelivr = (id, ver, w) =>
  `https://cdn.jsdelivr.net/npm/@fontsource/${id}@${ver}/files/${id}-latin-${w}-normal.woff2`;
const npmmirror = (id, ver, w) =>
  `https://registry.npmmirror.com/@fontsource/${id}/${ver}/files/files/${id}-latin-${w}-normal.woff2`;

const lines = ["v2|generated-by-gen-font-presets|do-not-edit"];
let total = 0;

for (const { slot, id: name, label, source, family, stack, pkg: id, version: ver, weights } of FONT_ROSTER) {
  lines.push(`font|${slot}|${name}|${label}|${source}|${family}|${stack}`);
  if (!id) continue;
  if (weights.length > 4)
    throw new Error(`${slot}/${name} exceeds 4-file budget: ${weights.length} weights`);
  let presetBytes = 0;
  for (const w of weights) {
    const url = jsdelivr(id, ver, w);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    presetBytes += buf.length;
    const sha256 = createHash("sha256").update(buf).digest("hex");
    lines.push(`file|${slot}|${name}|${w}|${sha256}|${url}|${npmmirror(id, ver, w)}`);
    total += 1;
  }
  if (presetBytes > 200 * 1024)
    throw new Error(`${slot}/${name} exceeds 200KB budget: ${presetBytes} bytes`);
  console.log(`${slot}/${name}: ${weights.length} files, ${(presetBytes / 1024).toFixed(1)}KB`);
}

writeFileSync(OUT, lines.join("\n") + "\n");
console.log(`Wrote ${OUT} (${total} file entries)`);
