#!/usr/bin/env node
// Single-pass builder for `luci-app-aurora-config`.
//
// 1. On default package builds, synchronises vendored design-token artifacts
//    (`tokens.global.js`, `color-tokens.conf`, `root/usr/share/aurora/*.template`,
//    and the offline store projection `aurora/presets.json`) directly from
//    `@eamonxg/luci-theme-tokens/dist/aurora/*` without mutating tracked JS
//    source files.
// 2. Resolves `__ASSET_HASH(<path>)__` compile-time content hashes, bundles ES
//    module imports via `@eamonxg/luci-theme-devkit`'s `inlineResourceImports`,
//    and minifies JS/JSON into `htdocs/luci-static/resources/` and `luci.aurora`
//    into `root/usr/libexec/rpcd/luci.aurora`.
import { readdir, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { minify } from "terser";
import { inlineResourceImports } from "@eamonxg/luci-theme-devkit/build/js-bundle.js";
import { stripShellScript } from "@eamonxg/luci-theme-devkit/build/shell-strip.js";
import {
  LAYOUT_KEYS,
  SWATCH_KEYS,
  parseFontPresetStacks,
} from "@eamonxg/luci-theme-tokens/aurora/schema";

const here = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(here, "../..");
const DEFAULT_SRC = resolve(here, "../src/resource");
const DEFAULT_OUT = resolve(PKG_ROOT, "htdocs/luci-static/resources");
const RPCD_SRC = resolve(here, "../src/rpcd/luci.aurora");
const RPCD_OUT = resolve(PKG_ROOT, "root/usr/libexec/rpcd/luci.aurora");
const PRESET_DIR = resolve(PKG_ROOT, "root/usr/share/aurora");
const TOKENS_DIST = resolve(PKG_ROOT, "../../packages/tokens/dist/aurora");

const flag = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : fallback;
};
const SRC = flag("--src", DEFAULT_SRC);
const OUT = flag("--out", DEFAULT_OUT);
const isDefaultBuild = SRC === DEFAULT_SRC && OUT === DEFAULT_OUT;
const check = process.argv.includes("--check");

const TEMPLATE_TYPOGRAPHY_KEYS = ["struct_font_sans", "struct_font_mono"];

const TERSER = {
  parse: { bare_returns: true },
  compress: { directives: false, passes: 2 },
  mangle: true,
  format: { comments: false, beautify: false },
};

const readOption = (source, key) => {
  const match = new RegExp(`^\\s*option\\s+${key}\\s+'([^']*)'`, "m").exec(source);
  return match ? match[1] : null;
};

const isColorOptionLine = (line) => /^\toption (light|dark)_/.test(line);

async function computeTokenSyncOutputs() {
  const [tokensGlobal, colorTokensConf, presetsRaw, fontPresetsRaw] =
    await Promise.all([
      readFile(join(TOKENS_DIST, "tokens.global.js"), "utf8"),
      readFile(join(TOKENS_DIST, "color-tokens.conf"), "utf8"),
      readFile(join(TOKENS_DIST, "presets.json"), "utf8"),
      readFile(join(PRESET_DIR, "font-presets.conf"), "utf8"),
    ]);

  const { presets } = JSON.parse(presetsRaw);
  const fontIds = parseFontPresetStacks(fontPresetsRaw);

  const colorLines = (preset) => {
    const lines = [];
    for (const mode of ["light", "dark"]) {
      for (const [key, hex] of Object.entries(presets[preset][mode])) {
        lines.push(`\toption ${mode}_${key} '${hex}'`);
      }
    }
    return lines;
  };

  const flatColors = (preset) => {
    const out = {};
    for (const mode of ["light", "dark"]) {
      for (const key of SWATCH_KEYS) {
        const hex = presets[preset][mode][key];
        if (hex === undefined) {
          throw new Error(`${preset}: ${mode} is missing swatch key ${key}`);
        }
        out[`${mode}_${key}`] = hex;
      }
    }
    return out;
  };

  const structureOf = (preset, source) => {
    const pick = (keys) =>
      keys.reduce((acc, key) => {
        const value = readOption(source, key);
        if (value === null) {
          throw new Error(`${preset}: template is missing option ${key}`);
        }
        acc[key] = value;
        return acc;
      }, {});

    const typography = pick(TEMPLATE_TYPOGRAPHY_KEYS);
    for (const slot of ["sans", "mono"]) {
      const stack = typography[`struct_font_${slot}`];
      const id = fontIds[slot].get(stack);
      if (!id) {
        throw new Error(
          `${preset}: struct_font_${slot} matches no ${slot} entry in font-presets.conf`,
        );
      }
      typography[`font_${slot}`] = id;
    }

    return { layout: pick(LAYOUT_KEYS), typography };
  };

  const toolbarOf = (preset, source) => {
    const items = [];
    let current = null;
    for (const raw of source.split("\n")) {
      const line = raw.trim();
      if (/^config\s+toolbar_item\s*$/.test(line)) {
        if (current) items.push(current);
        current = { title: "", url: "", icon: "", enabled: "" };
        continue;
      }
      if (/^config\s/.test(line)) {
        if (current) items.push(current);
        current = null;
        continue;
      }
      if (!current) continue;
      const m = line.match(/^option\s+(title|url|icon|enabled)\s+(.*)$/);
      if (!m) continue;
      current[m[1]] = m[2].replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");
    }
    if (current) items.push(current);

    for (const item of items) {
      if (!item.title || !item.url || !/^[01]$/.test(item.enabled)) {
        throw new Error(`${preset}: toolbar_item missing title/url/enabled`);
      }
    }
    return items.map(({ title, url, icon, enabled }) =>
      icon ? { title, url, icon, enabled } : { title, url, enabled },
    );
  };

  const outputs = new Map();
  outputs.set(join(DEFAULT_SRC, "utils/tokens.global.js"), tokensGlobal);
  outputs.set(join(PRESET_DIR, "color-tokens.conf"), colorTokensConf);

  const browserPresets = {};
  for (const preset of Object.keys(presets)) {
    const templatePath = join(PRESET_DIR, `${preset}.template`);
    const lines = (await readFile(templatePath, "utf8")).split("\n");
    const out = [];
    let injected = false;
    for (const line of lines) {
      if (isColorOptionLine(line)) {
        if (!injected) {
          out.push(...colorLines(preset));
          injected = true;
        }
        continue;
      }
      out.push(line);
    }
    if (!injected) {
      throw new Error(`${preset}: no colour block found in ${templatePath}`);
    }
    const updatedTemplate = out.join("\n");
    outputs.set(templatePath, updatedTemplate);

    const { layout, typography } = structureOf(preset, updatedTemplate);
    browserPresets[preset] = {
      colors: flatColors(preset),
      layout,
      typography,
      toolbar: toolbarOf(preset, updatedTemplate),
    };
  }

  outputs.set(
    join(DEFAULT_SRC, "aurora/presets.json"),
    JSON.stringify({ presets: browserPresets }, null, 2) + "\n",
  );

  return outputs;
}

const syncStale = [];
if (isDefaultBuild) {
  if (!existsSync(TOKENS_DIST)) {
    console.error(
      `build-js: missing upstream tokens dist at ${TOKENS_DIST} -- run \`pnpm --filter @eamonxg/luci-theme-tokens build\` first`,
    );
    process.exit(1);
  }
  const synced = await computeTokenSyncOutputs();
  for (const [absPath, expected] of synced) {
    let current = null;
    try {
      current = await readFile(absPath, "utf8");
    } catch {}
    if (current === expected) continue;
    if (check) {
      syncStale.push(relative(PKG_ROOT, absPath));
    } else {
      await mkdir(dirname(absPath), { recursive: true });
      await writeFile(absPath, expected, "utf8");
    }
  }
}

async function walk(dir, base = dir) {
  const found = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(full, base)));
    else found.push(relative(base, full).split("\\").join("/"));
  }
  return found.sort();
}

async function banner(rel) {
  try {
    const text = await readFile(join(SRC, `${rel}.license`), "utf8");
    return `/*!\n${text.trimEnd()}\n*/\n`;
  } catch {
    return "";
  }
}

const ASSET_HASH = /__ASSET_HASH\(([^)]+)\)__/g;

const sources = (await walk(SRC)).filter((rel) => !rel.endsWith(".license"));
if (sources.length === 0) {
  console.error(`build-js: no sources under ${SRC}`);
  process.exit(1);
}
const sourceSet = new Set(sources);
const built = new Map();
const building = new Set();

async function resolveAssetHashes(code, ownerRel) {
  const matches = [...code.matchAll(ASSET_HASH)];
  let out = code;
  for (const [token, rawTarget] of matches) {
    const target = rawTarget.trim();
    if (!sourceSet.has(target)) {
      throw new Error(
        `__ASSET_HASH(${target}) in ${ownerRel} does not name a known build target`,
      );
    }
    const targetBuilt = await ensureBuilt(target);
    const hash = createHash("sha256")
      .update(targetBuilt, "utf8")
      .digest("hex")
      .slice(0, 8);
    out = out.split(token).join(hash);
  }
  return out;
}

async function build(rel) {
  const filePath = join(SRC, rel);
  let source = await readFile(filePath, "utf8");
  if (rel.endsWith(".js")) {
    source = inlineResourceImports(source, dirname(filePath));
    source = await resolveAssetHashes(source, rel);
    const result = await minify(source, TERSER);
    if (typeof result.code !== "string" || result.code.length === 0) {
      throw new Error(`${rel}: terser produced no output`);
    }
    const finalJs = (await banner(rel)) + result.code;
    if (ASSET_HASH.test(finalJs)) {
      ASSET_HASH.lastIndex = 0;
      throw new Error(`${rel}: unresolved __ASSET_HASH macro in built output`);
    }
    return finalJs;
  }
  source = await resolveAssetHashes(source, rel);
  const finalOut = rel.endsWith(".json")
    ? JSON.stringify(JSON.parse(source))
    : source;
  if (ASSET_HASH.test(finalOut)) {
    ASSET_HASH.lastIndex = 0;
    throw new Error(`${rel}: unresolved __ASSET_HASH macro in built output`);
  }
  return finalOut;
}

async function ensureBuilt(rel) {
  if (built.has(rel)) return built.get(rel);
  if (building.has(rel)) {
    throw new Error(`Circular __ASSET_HASH dependency involving ${rel}`);
  }
  building.add(rel);
  try {
    const content = await build(rel);
    built.set(rel, content);
    return content;
  } finally {
    building.delete(rel);
  }
}

for (const rel of sources) {
  try {
    await ensureBuilt(rel);
  } catch (error) {
    console.error(`build-js: ${rel}: ${error.message}`);
    process.exit(1);
  }
}

if (check) {
  const stale = [...syncStale];
  for (const [rel, content] of built) {
    let current = null;
    try {
      current = await readFile(join(OUT, rel), "utf8");
    } catch {}
    if (current !== content) stale.push(rel);
  }
  for (const rel of await walk(OUT)) {
    if (!built.has(rel)) stale.push(`${rel} (orphan: no source)`);
  }
  if (isDefaultBuild && existsSync(RPCD_SRC)) {
    const expectedRpcd = stripShellScript(await readFile(RPCD_SRC, "utf8"), {
      validate: true,
    });
    let currentRpcd = null;
    try {
      currentRpcd = await readFile(RPCD_OUT, "utf8");
    } catch {}
    if (currentRpcd !== expectedRpcd) {
      stale.push("root/usr/libexec/rpcd/luci.aurora");
    }
  }
  if (stale.length) {
    console.error(
      "build-js: artifacts are stale -- run `pnpm build` and commit:",
    );
    for (const rel of stale) console.error(`  ${rel}`);
    process.exit(1);
  }
  console.log(`build-js: ${built.size} artifacts up to date`);
} else {
  await rm(OUT, { recursive: true, force: true });
  let before = 0;
  let after = 0;
  for (const [rel, content] of built) {
    const target = join(OUT, rel);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    before += (await readFile(join(SRC, rel), "utf8")).length;
    after += content.length;
  }
  if (isDefaultBuild && existsSync(RPCD_SRC)) {
    const rawRpcd = await readFile(RPCD_SRC, "utf8");
    const strippedRpcd = stripShellScript(rawRpcd, { validate: true });
    await mkdir(dirname(RPCD_OUT), { recursive: true });
    await writeFile(RPCD_OUT, strippedRpcd, { encoding: "utf8", mode: 0o755 });
    console.log(
      `build-rpcd: luci.aurora ${rawRpcd.length} -> ${strippedRpcd.length} chars ` +
        `(${Math.round((strippedRpcd.length / rawRpcd.length) * 100)}%)`,
    );
  }
  console.log(
    `build-js: ${built.size} files, ${before} -> ${after} chars ` +
      `(${Math.round((after / before) * 100)}%)`,
  );
}
