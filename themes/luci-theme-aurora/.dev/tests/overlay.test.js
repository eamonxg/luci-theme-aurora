import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";

const overlayCss = await readFile(
  new URL("../src/media/components/_overlay.css", import.meta.url),
  "utf8",
);
const layoutCss = await readFile(
  new URL("../src/media/_layout.css", import.meta.url),
  "utf8",
);

test("mobile and mega navigation share the menu background token", () => {
  const overlayRule = overlayCss.match(
    /\.mobile-menu-overlay\s*\{([\s\S]*?)\n\s*\.mobile-nav\s*\{/,
  )?.[1];

  assert.match(overlayRule ?? "", /background-color:\s*var\(--mega-menu-bg\)/);
  assert.doesNotMatch(overlayRule ?? "", /var\(--scrim\)/);
  assert.match(layoutCss, /background-color:\s*var\(--mega-menu-bg\)/);
});
