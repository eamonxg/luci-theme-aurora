import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { DERIVATIONS } from "../aurora/spec.js";
import { DEFAULTS } from "../aurora/defaults.js";
import { resolveTokens } from "../aurora/index.js";

test("dist/aurora/tokens.global.js runs standalone without Color global and matches ESM engine", async () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    await readFile(new URL("../dist/aurora/tokens.global.js", import.meta.url), "utf8"),
    sandbox,
  );
  const global = sandbox.AuroraTokens;
  assert.ok(global, "dist exposes the AuroraTokens global");

  assert.deepEqual(Array.from(global.INPUTS), Object.keys(DEFAULTS.light));
  assert.deepEqual(
    Array.from(global.DERIVED_KEYS),
    Object.keys(DERIVATIONS.light),
  );
  assert.equal(global.toHex("oklch(0.7 0.4 30)"), "#ff5843");
  assert.equal(global.toPickerHex("#fff"), "#ffffff");

  for (const mode of ["light", "dark"]) {
    const fromDist = global.resolve(mode, { ...DEFAULTS[mode] });
    const fromEsm = resolveTokens(mode, { ...DEFAULTS[mode] });
    assert.deepEqual({ ...fromDist }, fromEsm, `${mode} output parity`);
  }
});
