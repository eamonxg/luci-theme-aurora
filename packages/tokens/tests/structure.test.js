import { test } from "node:test";
import assert from "node:assert/strict";
import { STRUCTURE, THEME_STRUCTURE } from "../aurora/index.js";
import { DERIVATIONS } from "../aurora/spec.js";

test("structural tokens use snake_case keys and non-empty literal values", () => {
  for (const [k, v] of Object.entries(STRUCTURE)) {
    assert.match(k, /^[a-z][a-z0-9_]*$/, `key not snake_case: ${k}`);
    assert.equal(typeof v, "string");
    assert.ok(v.trim().length > 0, `empty value: ${k}`);
    assert.ok(!v.includes("var("), `structural values stay flat: ${k} = ${v}`);
  }
});

test("structural keys never collide with colour tokens", () => {
  // Both sets are emitted into the same :root block, so a shared key would
  // silently shadow one of them.
  const colours = new Set(Object.keys(DERIVATIONS.light));
  for (const k of Object.keys(STRUCTURE)) {
    assert.ok(!colours.has(k), `structural key collides with a colour: ${k}`);
  }
});

test("the centred cap is a plain length", () => {
  assert.equal(STRUCTURE.content_width_centered, "80rem");
});

test("the content cap is scoped to centred shells by name", () => {
  // Asymmetric shells (sidebar layouts) run full-width and read no cap, so the
  // token must not be named as if it were global — a bare `content_width`
  // invites exactly the double-shrink the sidebar shell has to avoid.
  const caps = Object.keys(STRUCTURE).filter((k) => k.includes("content_width"));
  assert.deepEqual(caps, ["content_width_centered"]);
});

test("theme mappings reference flat tokens, not literals", () => {
  for (const [k, v] of Object.entries(THEME_STRUCTURE)) {
    assert.match(k, /^[a-z][a-z0-9-]*$/, `key not kebab-case: ${k}`);
    assert.ok(v.includes("var(--"), `mapping should indirect: ${k} = ${v}`);
  }
});

test("the radius ramp scales off a single base token", () => {
  const ramp = Object.entries(THEME_STRUCTURE).filter(([k]) =>
    /^radius(-|$)/.test(k),
  );
  assert.ok(ramp.length >= 8, "expected a full radius ramp");
  for (const [k, v] of ramp) {
    assert.ok(
      v.includes("var(--radius-base)"),
      `${k} must derive from --radius-base, got ${v}`,
    );
  }
});

test("content widths are not exposed as Tailwind utilities", () => {
  // Consumers read the variables directly, e.g. max-w-(--content-width-centered).
  for (const k of Object.keys(THEME_STRUCTURE)) {
    assert.ok(!k.includes("content-width"), `unexpected utility mapping: ${k}`);
  }
});
