import { test } from "node:test";
import assert from "node:assert/strict";
import Color from "colorjs.io";
import { MicroColor, toHex, toPickerHex } from "../color-core.js";
import { DEFAULTS } from "../aurora/defaults.js";
import { PRESETS } from "../aurora/presets.js";
import { resolveTokens } from "../aurora/index.js";
import { resolveMode as resolveShadcnMode, resolveAlphaTokens } from "../shadcn/index.js";

const COLOR_CORPUS = [
  // In-gamut & out-of-gamut OKLCH (P1-1 regression corpus)
  "oklch(0.985 0.004 275)",
  "oklch(1 0 0)",
  "oklch(0 0 0)",
  "oklch(0.7 0.4 30)",
  "oklch(0.85 0.35 145)",
  "oklch(0.62 0.32 328)",
  "oklch(0.45 0.31 264)",
  "oklch(0.92 0.25 95)",
  "oklch(0.5 0.3 265 / 0.5)",
  "oklch(72% 0.18 210 / 35%)",
  "oklch(0.5 0.0005 180)",
  "oklch(0.5 0 none)",
  // OKLab
  "oklab(0.6 0.1 -0.15)",
  "oklab(75% -25% 40% / 0.6)",
  // Display-P3 & color() spaces
  "color(display-p3 1 0 0)",
  "color(display-p3 0 1 0)",
  "color(display-p3 0 0 1)",
  "color(display-p3 1 0.8 0 / 0.75)",
  "color(srgb 0.2 0.4 0.8)",
  "color(srgb-linear 0.1 0.5 0.9)",
  "color(xyz-d65 0.4 0.3 0.2)",
  "color(xyz-d50 0.4 0.3 0.2)",
  // CIE Lab & LCH (D50 -> Bradford D65)
  "lab(60% 50 40)",
  "lab(15 -30 20 / 50%)",
  "lab(95 10 -5)",
  "lch(65% 70 135)",
  "lch(80 110 35)",
  "lch(50 40 0.5turn)",
  // HSL / HSLA / HWB
  "hsl(210 80% 50% / 25%)",
  "hsla(120, 60%, 40%, 0.75)",
  "hsl(0.25turn 100% 50%)",
  "hsl(3.141592653589793rad 50% 50%)",
  "hwb(190 15% 20% / 0.9)",
  "hwb(30 55% 55%)",
  // RGB / RGBA / Hex / Keywords
  "rgb(255, 128, 0)",
  "rgba(10, 20, 30, 0.5)",
  "rgb(100% 0% 50% / 40%)",
  "#ffffff",
  "#000",
  "#ff0088cc",
  "#1234",
  "#3b82f6",
  "transparent",
  "rebeccapurple",
  "darkslategray",
  "papayawhip",
  "cornflowerblue",
];

test("MicroColor matches colorjs.io 1:1 on CSS Color 4 parsing, OKLCH, and gamut-mapped hex", () => {
  for (const sample of COLOR_CORPUS) {
    const ref = new Color(sample);
    const cur = new MicroColor(sample);

    assert.equal(
      cur.to("oklch").toString({ precision: 4, format: "oklch" }),
      ref.to("oklch").toString({ precision: 4, format: "oklch" }),
      `OKLCH mismatch on "${sample}"`,
    );
    assert.equal(
      toHex(sample),
      ref.to("srgb").toString({ format: "hex" }).toLowerCase(),
      `gamut-mapped hex mismatch on "${sample}"`,
    );
  }
});

test("all 5 Aurora presets + default resolve identically to colorjs.io across all 62 tokens", () => {
  const refHex = (v) => new Color(v).to("srgb").toString({ format: "hex" }).toLowerCase();
  const palettes = { default: DEFAULTS, ...PRESETS };
  for (const [presetName, modes] of Object.entries(palettes)) {
    for (const mode of ["light", "dark"]) {
      const hexInputs = Object.fromEntries(
        Object.entries(modes[mode]).map(([k, v]) => [k, toHex(v)]),
      );
      const refInputs = Object.fromEntries(
        Object.entries(modes[mode]).map(([k, v]) => [k, refHex(v)]),
      );
      assert.deepEqual(hexInputs, refInputs, `${presetName}/${mode} input hex parity`);

      const resolved = resolveTokens(mode, hexInputs);
      for (const [token, oklchVal] of Object.entries(resolved)) {
        assert.equal(
          toHex(oklchVal),
          refHex(oklchVal),
          `${presetName}/${mode}.${token} (${oklchVal}) hex parity`,
        );
      }
    }
  }
});

test("Shadcn token & alpha resolution matches colorjs.io 1:1", () => {
  for (const mode of ["light", "dark"]) {
    const resolved = resolveShadcnMode(mode);
    const alphas = resolveAlphaTokens(resolved);
    for (const [k, v] of Object.entries({ ...resolved, ...alphas })) {
      const refHex = new Color(v).to("srgb").toString({ format: "hex" }).toLowerCase();
      assert.equal(toHex(v), refHex, `shadcn/${mode}.${k} (${v}) parity`);
    }
  }
});

test("toPickerHex always emits 6-digit lowercase #rrggbb required by HTML <input type=color>", () => {
  assert.equal(toPickerHex("#fff"), "#ffffff");
  assert.equal(toPickerHex("#0000"), "#000000");
  assert.equal(toPickerHex("oklch(0.7 0.4 30 / 0.3)"), "#ff5843");
});
