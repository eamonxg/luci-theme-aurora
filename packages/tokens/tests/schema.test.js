import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SCHEMA_VERSION,
  COLOR_TOKENS,
  COLOR_KEYS,
  SWATCH_KEYS,
  PREVIEW_COLOR_KEYS,
  TOOLBAR_MAX_ITEMS,
  TOOLBAR_ICON_KINDS,
  ASSET_KINDS,
  ASSET_SIZE_LIMITS,
  MAX_UPLOAD_BYTES,
  MAX_SHARED_IMAGE,
  TOOLBAR_ICON_ASSET_LIMIT,
  FONT_ROSTER,
  FONT_SANS_TOKENS,
  FONT_MONO_TOKENS,
  SANS_TAIL,
  MONO_TAIL,
  THEME_SHIPPED_NAMES,
} from "../aurora/schema.js";
import { STRUCTURE } from "../aurora/structure.js";

test("aurora SSOT schema exposes unified color, asset, and typography bounds", () => {
  assert.equal(SCHEMA_VERSION, 1);
  assert.equal(COLOR_TOKENS.length, 31);
  assert.equal(COLOR_KEYS.length, 62);
  assert.deepEqual(SWATCH_KEYS, ["bg", "surface", "text", "brand"]);
  assert.equal(PREVIEW_COLOR_KEYS.length, 8);

  assert.equal(TOOLBAR_MAX_ITEMS, 12);
  assert.equal(TOOLBAR_ICON_KINDS.length, 12);
  assert.equal(ASSET_KINDS.length, 21);

  assert.equal(MAX_UPLOAD_BYTES, 8388608);
  assert.equal(MAX_SHARED_IMAGE, 8388608);
  assert.equal(TOOLBAR_ICON_ASSET_LIMIT, 262144);
  assert.equal(ASSET_SIZE_LIMITS.login_bg, 8388608);
  assert.equal(ASSET_SIZE_LIMITS.main_bg, 8388608);
  assert.equal(ASSET_SIZE_LIMITS.font_sans, 8388608);
  assert.equal(ASSET_SIZE_LIMITS.toolbar_icon_0, 262144);

  assert.equal(SANS_TAIL, STRUCTURE.font_sans);
  assert.equal(MONO_TAIL, STRUCTURE.font_mono);
  assert.ok(!SANS_TAIL.includes("Lato"));
  for (const entry of FONT_ROSTER) {
    assert.ok(!entry.stack.includes("Lato"), `${entry.id} stack must not reference removed Lato font`);
  }
  assert.deepEqual(FONT_SANS_TOKENS, [
    "default",
    "system",
    "geist-sans",
    "nunito",
    "space-grotesk",
  ]);
  assert.deepEqual(FONT_MONO_TOKENS, [
    "default",
    "jetbrains-mono",
    "maple-mono",
    "fira-code",
    "cascadia-code",
  ]);
  assert.equal(THEME_SHIPPED_NAMES.length, 9);
});
