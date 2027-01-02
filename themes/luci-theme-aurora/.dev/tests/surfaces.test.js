import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MicroColor } from "@eamonxg/luci-theme-tokens/color";
import { resolveMode } from "@eamonxg/luci-theme-tokens/aurora";

const lch = (s) => {
  const c = new MicroColor(s).to("oklch");
  return { L: c.coords[0], C: c.coords[1], H: c.coords[2] || 0, a: c.alpha };
};
const nearHue = (s, h, tol = 8) => {
  const H = lch(s).H;
  const d = Math.abs(((H - h + 540) % 360) - 180);
  return d <= tol;
};
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("light low-emphasis surfaces carry the Gray tint (chroma > 0)", () => {
  const l = resolveMode("light");
  assert.ok(lch(l.surface_sunken).C > 0.001, `sunken flat: ${l.surface_sunken}`);
  assert.ok(lch(l.surface_overlay).C > 0.001, `overlay flat: ${l.surface_overlay}`);
});

test("light bg, sunken and overlay share one hue family (~235)", () => {
  const l = resolveMode("light");
  for (const k of ["bg", "surface_sunken", "surface_overlay"]) {
    assert.ok(nearHue(l[k], 235), `${k} hue off: ${l[k]}`);
  }
});

test("light sunken is darker than bg, overlay is lighter (toward white)", () => {
  const l = resolveMode("light");
  assert.ok(lch(l.surface_sunken).L < lch(l.bg).L, "sunken not below bg");
  assert.ok(lch(l.surface_overlay).L > lch(l.bg).L, "overlay not above bg");
});

test("dark surfaces are the Gray family (~264), not zinc (286)", () => {
  const d = resolveMode("dark");
  for (const k of ["bg", "surface", "surface_sunken", "text_muted"]) {
    assert.ok(nearHue(d[k], 264, 10), `${k} hue off: ${d[k]}`);
  }
});

test("dark layering: page < card, sunken between page and card", () => {
  const d = resolveMode("dark");
  const bg = lch(d.bg).L,
    surf = lch(d.surface).L,
    sunk = lch(d.surface_sunken).L;
  assert.ok(bg < surf, "page not darker than card");
  assert.ok(
    sunk >= bg && sunk < surf,
    `sunken not between page and card: ${d.surface_sunken}`,
  );
});

test("mega-menu reveal is compositor-only and opaque overlays do not blur", () => {
  const layout = read("../src/media/_layout.css");
  const overlay = read("../src/media/components/_overlay.css");

  const sheet =
    layout.match(/& \.desktop-menu-sheet\s*\{([\s\S]*?)&::after/)?.[1] ?? "";
  assert.doesNotMatch(sheet, /backdrop-filter/);
  assert.match(sheet, /transition:\s*translate var\(--mega-menu-duration,\s*300ms\)/);
  assert.match(sheet, /top:\s*0/);
  assert.match(sheet, /calc\(var\(--mega-menu-height,\s*0px\)\s*\+\s*3\.5rem\)/);
  assert.match(sheet, /translate:\s*0 -100%/);

  const canvas =
    layout.match(/& \.desktop-menu-canvas\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  assert.match(canvas, /transition:\s*translate var\(--mega-menu-duration,\s*300ms\)/);
  assert.match(canvas, /translate:\s*0 100%/);

  assert.doesNotMatch(overlay, /backdrop-filter/);
  assert.match(
    overlay,
    /\.desktop-menu-overlay[\s\S]*?opacity 220ms[\s\S]*?visibility 0s 220ms/,
  );
});

test("maincontent cards use a hairline border and light shadow", () => {
  const card = read("../src/media/components/_card.css");
  const rule = card.match(/#maincontent &\s*\{([\s\S]*?)\}/)?.[1] ?? "";
  assert.match(rule, /border:\s*1px solid var\(--hairline\)/);
  assert.match(rule, /box-shadow:\s*var\(--shadow-sm\)/);
});

test("main view does not create an animation stacking context", () => {
  const layout = read("../src/media/_layout.css");
  const viewHead = layout.slice(
    layout.indexOf("#view {"),
    layout.indexOf("&:empty"),
  );
  assert.doesNotMatch(viewHead, /animation:/);
});

test("content dropdowns stay above the closed header and below the open mega-menu", () => {
  const layout = read("../src/media/_layout.css");
  const dropdown = read("../src/media/components/_dropdown.css");
  const message = read("../src/media/components/_message.css");
  const overlay = read("../src/media/components/_overlay.css");

  const alertHead = message.slice(
    message.indexOf(".alert-message {"),
    message.indexOf("@media"),
  );
  assert.doesNotMatch(alertHead, /position:\s*(?:sticky|fixed)|z-index:/);
  assert.match(layout, /header\s*\{[\s\S]*?z-index:\s*40/);
  assert.match(dropdown, /&\.dropdown\s*\{[\s\S]*?z-index:\s*50/);
  assert.match(overlay, /\.desktop-menu-overlay\s*\{[\s\S]*?z-index:\s*60/);
  assert.match(
    layout,
    /desktop-menu-container:is\(\.active, \.closing\)\)[\s\S]*?z-index:\s*70/,
  );
});

test("tables get a hairline frame + sunken header, body stays unclipped", () => {
  const t = read("../src/media/components/_table.css");
  const tableHead = t.slice(0, t.indexOf("@media"));
  assert.match(tableHead, /border:\s*1px solid var\(--hairline\)/);
  assert.match(tableHead, /border-radius:\s*var\(--radius-2xl\)/);
  assert.match(tableHead, /overflow:\s*visible/);
  assert.match(t, /& th,\s*& \.th\s*\{[\s\S]*?background-color:\s*var\(--surface-sunken\)/);
  assert.match(t, /border-top-left-radius:\s*var\(--radius-2xl\)/);
  assert.match(t, /border-top-right-radius:\s*var\(--radius-2xl\)/);
});

test("tooltips keep scale 0.95 to hover containers and uncap rich table bubbles", () => {
  const tip = read("../src/media/components/_tooltip.css");
  const baseHead = tip.slice(0, tip.indexOf("&:has(.table"));
  assert.match(baseHead, /max-width:\s*20rem/);
  assert.doesNotMatch(baseHead, /scale:\s*0\.95/);

  const tableBranch = tip.slice(
    tip.indexOf("&:has(.table, table)"),
    tip.indexOf("&.error"),
  );
  assert.match(tableBranch, /max-width:\s*calc\(100vw - 2rem\)/);
  assert.match(tableBranch, /overflow-x:\s*auto/);
  assert.match(tableBranch, /box-shadow:\s*var\(--shadow-xl\)/);
});
