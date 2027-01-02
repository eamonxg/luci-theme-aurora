import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../aurora/defaults.js";
import { DERIVATIONS } from "../aurora/spec.js";
import { PRESETS } from "../aurora/presets.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const dist = (f) => readFileSync(resolve(root, "dist/aurora", f), "utf8");
const shadcnDist = (f) => readFileSync(resolve(root, "dist/shadcn", f), "utf8");

execFileSync(process.execPath, [resolve(root, "build.mjs")], { stdio: "inherit" });

const INPUTS = Object.keys(DEFAULTS.light);
const DERIVED = Object.keys(DERIVATIONS.light);

test("aurora tokens.css carries every token in :root & dark override with zero Tailwind @theme", () => {
  const css = dist("tokens.css");
  assert.ok(!css.includes("@theme"), "Tailwind @theme must not appear in native tokens.css");
  assert.ok(!css.includes("--color-"), "duplicate --color-* aliases must not appear");
  assert.ok(!css.includes("--spacing: var(--spacing)"), "cyclic --spacing variable forbidden");
  for (const key of INPUTS.concat(DERIVED)) {
    const cssVar = `--${key.replace(/_/g, "-")}`;
    assert.ok(css.includes(`${cssVar}:`), `missing ${cssVar}`);
  }
  assert.ok(css.includes("--radius-sm: calc(var(--radius-base) * 0.25);"), "missing --radius-sm");
  assert.ok(css.includes("--shadow-sm: var(--app-shadow-sm);"), "missing --shadow-sm");
  assert.ok(css.indexOf(":root {") < css.indexOf('[data-darkmode="true"] {'), "dark block must follow :root");
});

test("aurora & shadcn public-tokens.json list all public CSS custom properties", () => {
  const auroraList = JSON.parse(dist("public-tokens.json"));
  const shadcnList = JSON.parse(shadcnDist("public-tokens.json"));
  assert.equal(auroraList.length, 53, `expected 53 canonical aurora public tokens, got ${auroraList.length}`);
  assert.ok(auroraList.includes("--brand") && auroraList.includes("--radius-base"));
  assert.ok(shadcnList.includes("--primary") && shadcnList.includes("--breakpoint-md"));
  const shadcnCss = shadcnDist("tokens.css");
  assert.ok(!shadcnCss.includes("@theme"), "shadcn tokens.css must not contain @theme");
  assert.ok(shadcnCss.includes("--breakpoint-md: 48rem;"), "shadcn tokens.css must preserve --breakpoint-md");
});

test("color-tokens.conf lists inputs then derived, in order", () => {
  const keys = dist("color-tokens.conf").split("\n").filter((l) => l && !l.startsWith("#"));
  assert.deepEqual(keys, INPUTS.concat(DERIVED));
});

test("presets.json resolves every preset to full hex maps in key order", () => {
  const { version, presets } = JSON.parse(dist("presets.json"));
  assert.equal(version, JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version);
  assert.deepEqual(Object.keys(presets), Object.keys(PRESETS));
  for (const p of Object.values(presets))
    for (const mode of ["light", "dark"]) {
      assert.deepEqual(Object.keys(p[mode]), INPUTS.concat(DERIVED));
      for (const v of Object.values(p[mode]))
        assert.match(v, /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    }
});

test("tokens.global.js is self-contained without external Color dependency", () => {
  const js = dist("tokens.global.js");
  assert.match(js, /@eamonxg\/[a-z-]+ v\d+\.\d+\.\d+/);
  assert.ok(js.includes("AuroraTokens"));
  assert.ok(!js.includes("globalThis.Color"), "must not depend on external globalThis.Color");
});
