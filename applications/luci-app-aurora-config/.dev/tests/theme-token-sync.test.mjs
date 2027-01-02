import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import vm from "node:vm";
import { repo, srcPath } from "./paths.mjs";

const RES = srcPath("utils");

// Load the vendored browser engine (color.global.js -> tokens.global.js) the
// config UI runs at runtime. Returns { AuroraTokens, Color }.
async function loadConfigEngine() {
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(await readFile(resolve(RES, "tokens.global.js"), "utf8"), sandbox);
  return { AuroraTokens: sandbox.AuroraTokens, Color: sandbox.AuroraTokens.Color };
}

const hexOf = (Color, value) =>
  new Color(value).to("srgb").toString({ format: "hex" }).toLowerCase();

// Parse `option <mode>_<key> '<value>'` lines into { light: {...}, dark: {...} }.
function parseTemplate(source) {
  const out = { light: {}, dark: {} };
  for (const line of source.split("\n")) {
    const m = line.match(/^\s*option\s+(light|dark)_([a-z_]+)\s+'([^']+)'/);
    if (m) out[m[1]][m[2]] = m[3];
  }
  return out;
}

// Guards the bug fixed in gen-presets.mjs: the config UI loads the 10 inputs as
// hex and recomputes derived tokens from them to decide "automatic vs override"
// (syncDerivedInitialState in view/aurora/studio.js). If a template seeds a
// derived value that disagrees with that recompute by even one 8-bit step, a
// clean preset misreads it as a manual override and shows a value in the box.
// Every stored derived value MUST equal the engine's recompute from the same
// hex inputs.
test("preset templates seed derived tokens consistent with the engine recompute", async () => {
  const { AuroraTokens, Color } = await loadConfigEngine();
  const presetDir = repo("root/usr/share/aurora");
  const files = (await readdir(presetDir)).filter((name) =>
    name.endsWith(".template"),
  );
  assert.ok(files.length > 0, "preset templates exist");

  for (const file of files) {
    const stored = parseTemplate(await readFile(resolve(presetDir, file), "utf8"));
    for (const mode of ["light", "dark"]) {
      const inputs = {};
      for (const key of AuroraTokens.INPUTS) {
        assert.ok(
          stored[mode][key],
          `${file}: missing input ${mode}_${key}`,
        );
        inputs[key] = stored[mode][key];
      }
      const resolved = AuroraTokens.resolve(mode, inputs);
      for (const key of AuroraTokens.DERIVED_KEYS) {
        assert.equal(
          hexOf(Color, stored[mode][key]),
          hexOf(Color, resolved[key]),
          `${file}: ${mode}_${key} seed must match recompute from hex inputs`,
        );
      }
    }
  }
});

// The rpcd script validates presets/imports against the key list shipped in
// color-tokens.conf. That file is generated from the same registry the browser
// engine embeds, but nothing at runtime rechecks it -- this does. Runs in
// standalone CI (no sibling repo needed).
test("color-tokens.conf lists exactly the engine's tokens, inputs first", async () => {
  const { AuroraTokens } = await loadConfigEngine();
  const conf = await readFile(
    repo("root/usr/share/aurora/color-tokens.conf"),
    "utf8",
  );
  const keys = conf
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));

  assert.deepEqual(
    keys,
    Array.from(AuroraTokens.INPUTS).concat(
      Array.from(AuroraTokens.DERIVED_KEYS),
    ),
  );
});

// studio.js loads tokens.global.js with ?v=__ASSET_HASH(utils/tokens.global.js)__
// so browsers refetch the engine whenever its contents change, without sync
// scripts rewriting studio.js source in place.
test("theme.js cache-busts the token engine with its compile-time content hash", async () => {
  const { createHash } = await import("node:crypto");
  const [theme, builtTheme, engine] = await Promise.all([
    readFile(srcPath("view/aurora/studio.js"), "utf8"),
    readFile(repo("htdocs/luci-static/resources/view/aurora/studio.js"), "utf8"),
    readFile(repo("htdocs/luci-static/resources/utils/tokens.global.js"), "utf8"),
  ]);
  const stamped = theme.match(/const TOKENS_ENGINE_VERSION = "([^"]+)";/)?.[1];
  assert.equal(
    stamped,
    "__ASSET_HASH(utils/tokens.global.js)__",
    "studio.js must use compile-time __ASSET_HASH for tokens.global.js",
  );
  const expectedHash = createHash("sha256").update(engine).digest("hex").slice(0, 8);
  assert.ok(
    builtTheme.includes(`"${expectedHash}"`),
    `built studio.js is missing current tokens.global.js hash ${expectedHash}`,
  );
});

// Single-pass build-js.mjs --check verifies that tokens.global.js,
// color-tokens.conf, *.template, aurora/presets.json, htdocs/, and luci.aurora
// are all in sync with workspace packages/tokens.
test("vendored token artifacts are in sync with workspace packages/tokens", async () => {
  await promisify(execFile)(process.execPath, [
    repo(".dev/scripts/build-js.mjs"),
    "--check",
  ]);
});
