import { test } from "node:test";
import assert from "node:assert/strict";
import { STRUCTURE, DERIVED_STRUCTURE } from "../aurora/index.js";
import { DERIVATIONS } from "../aurora/spec.js";

test("structural tokens use snake_case keys and non-empty literal values", () => {
  for (const [k, v] of Object.entries(STRUCTURE)) {
    assert.match(k, /^[a-z][a-z0-9_]*$/, `key not snake_case: ${k}`);
    assert.equal(typeof v, "string");
    assert.ok(v.trim().length > 0, `empty value: ${k}`);
    assert.ok(!v.includes("var("), `structural values stay flat: ${k} = ${v}`);
  }
});

test("default font_sans uses system-ui stack without bundled Lato", () => {
  assert.ok(!STRUCTURE.font_sans.includes("Lato"), "Lato must not be in factory font_sans");
  assert.ok(STRUCTURE.font_sans.startsWith("system-ui"), "font_sans must start with system-ui");
});

test("structural keys never collide with colour tokens", () => {
  const colours = new Set(Object.keys(DERIVATIONS.light));
  for (const k of Object.keys(STRUCTURE)) {
    assert.ok(!colours.has(k), `structural key collides with a colour: ${k}`);
  }
});

test("the centred cap is scoped to centred shells by name", () => {
  assert.equal(STRUCTURE.content_width_centered, "80rem");
  const caps = Object.keys(STRUCTURE).filter((k) => k.includes("content_width"));
  assert.deepEqual(caps, ["content_width_centered"]);
});

test("derived structure mappings reference flat tokens and never self-cycle", () => {
  for (const [k, v] of Object.entries(DERIVED_STRUCTURE)) {
    assert.match(k, /^[a-z][a-z0-9-]*$/, `key not kebab-case: ${k}`);
    assert.ok(v.includes("var(--"), `mapping should indirect: ${k} = ${v}`);
    assert.notEqual(v.trim(), `var(--${k})`, `cyclic custom property forbidden: --${k}: ${v}`);
  }
});

test("the radius ramp scales off a single base token", () => {
  const ramp = Object.entries(DERIVED_STRUCTURE).filter(([k]) => /^radius(-|$)/.test(k));
  assert.ok(ramp.length >= 8, "expected a full radius ramp");
  for (const [k, v] of ramp) {
    assert.ok(v.includes("var(--radius-base)"), `${k} must derive from --radius-base, got ${v}`);
  }
});
