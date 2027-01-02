import { test } from "node:test";
import assert from "node:assert/strict";
import { kebab, block, themeColors } from "../emit.js";

test("kebab converts snake_case token names", () => {
  assert.equal(kebab("surface_sunken"), "surface-sunken");
  assert.equal(kebab("bg"), "bg");
});

test("block emits an UNCLOSED selector block over multiple maps", () => {
  const out = block(":root", { a_b: "1px" }, { c: "red" });
  assert.equal(out, ":root {\n  --a-b: 1px;\n  --c: red;\n");
});

test("themeColors maps token keys to @theme color vars", () => {
  assert.equal(
    themeColors(["brand_hover", "bg"]),
    "  --color-brand-hover: var(--brand-hover);\n  --color-bg: var(--bg);",
  );
});
