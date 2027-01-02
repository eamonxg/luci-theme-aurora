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

execFileSync(process.execPath, [resolve(root, "build.mjs")], { stdio: "inherit" });

const INPUTS = Object.keys(DEFAULTS.light);
const DERIVED = Object.keys(DERIVATIONS.light);

test("tokens.css carries every token in :root, dark override and @theme", () => {
  const css = dist("tokens.css");
  for (const key of INPUTS.concat(DERIVED)) {
    const cssVar = `--${key.replace(/_/g, "-")}`;
    assert.ok(css.includes(`${cssVar}:`), `missing ${cssVar}`);
    assert.ok(css.includes(`--color-${key.replace(/_/g, "-")}:`), `missing @theme map for ${key}`);
  }
  assert.ok(css.indexOf(":root {") < css.indexOf('[data-darkmode="true"] {'), "dark block must follow :root");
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
      // colorjs.io's hex serializer collapses to 3/4-digit shorthand when every
      // channel byte is a multiple of 17 (e.g. #ffffff -> #fff) -- matches the
      // legacy gen-presets.mjs output format, so accept 3/4/6/8-digit hex.
      for (const v of Object.values(p[mode]))
        assert.match(v, /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    }
});

test("tokens.global.js keeps the AuroraTokens global and version banner", () => {
  const js = dist("tokens.global.js");
  assert.match(js, /@eamonxg\/[a-z-]+ v\d+\.\d+\.\d+/);
  assert.ok(js.includes("AuroraTokens"));
});
