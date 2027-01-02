import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const readStylesheet = (path) =>
  readFile(new URL(`../src/media/${path}`, import.meta.url), "utf8");

const [navigationStyles, layoutStyles, overlayStyles] = await Promise.all([
  readStylesheet("components/_nav.css"),
  readStylesheet("_layout.css"),
  readStylesheet("components/_overlay.css"),
]);

const getBlock = (source, selector) => {
  const selectorIndex = source.indexOf(selector);
  assert.notEqual(selectorIndex, -1, `Missing selector: ${selector}`);
  const blockStart = source.indexOf("{", selectorIndex);
  assert.notEqual(blockStart, -1, `Missing block for selector: ${selector}`);

  let depth = 1;
  for (let index = blockStart + 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(blockStart + 1, index);
  }
  assert.fail(`Unclosed block for selector: ${selector}`);
};

test("shared navigation styles define active and expanded states in native CSS", () => {
  const direct = getBlock(navigationStyles, ".navigation-direct");
  const directActive = getBlock(
    navigationStyles,
    ".navigation-direct.is-active-page",
  );
  const expandedToggle = getBlock(
    navigationStyles,
    ".navigation-group.is-expanded > .navigation-group-toggle",
  );
  const activeGroupToggle = getBlock(
    navigationStyles,
    ".navigation-group.is-active-group > .navigation-group-toggle",
  );
  const activeSublink = getBlock(
    navigationStyles,
    ".navigation-sublink.is-active-page",
  );
  const sublink = getBlock(navigationStyles, ".navigation-sublink");

  assert.match(direct, /color:\s*var\(--text\)/);
  assert.match(directActive, /color:\s*var\(--brand\)/);
  assert.match(directActive, /background-color:\s*var\(--brand-subtle\)/);
  assert.doesNotMatch(directActive, /font-weight:/);

  assert.match(expandedToggle, /color:\s*var\(--brand\)/);
  assert.match(getBlock(expandedToggle, "&::after"), /rotate:\s*90deg/);

  assert.match(activeGroupToggle, /color:\s*var\(--brand\)/);
  assert.doesNotMatch(activeGroupToggle, /rotate:\s*90deg/);

  assert.match(sublink, /font-weight:\s*500/);
  assert.match(sublink, /background-color:\s*var\(--hover-faint\)/);
  assert.match(sublink, /border-radius:\s*var\(--radius-xl\)/);
  assert.match(activeSublink, /color:\s*var\(--brand\)/);
  assert.match(activeSublink, /font-weight:\s*600/);
  assert.match(activeSublink, /background-color:\s*var\(--brand-subtle\)/);
  assert.doesNotMatch(activeSublink, /before/);
});

test("one first-level row recipe serves both kinds on both surfaces", () => {
  const row = getBlock(navigationStyles, ".nav-row");

  assert.match(row, /display:\s*flex/);
  assert.match(row, /width:\s*100%/);
  assert.match(row, /align-items:\s*center/);
  assert.match(row, /appearance:\s*none/);
  assert.match(row, /border:\s*0/);
  assert.match(row, /background-color:\s*transparent/);

  assert.match(layoutStyles, /& \.sidebar-list \.nav-row \{/);
  assert.match(overlayStyles, /& \.nav-row \{/);
  assert.doesNotMatch(overlayStyles, /mobile-nav-link/);
  assert.doesNotMatch(navigationStyles, /nav-category \{/);

  const sidebarResting = getBlock(navigationStyles, ":where(.sidebar-list)");
  assert.match(
    getBlock(sidebarResting, "& .nav-row"),
    /color:\s*var\(--text-muted\)/,
  );
  assert.match(
    sidebarResting,
    /\.navigation-direct:hover[\s\S]*background-color:\s*var\(--hover-faint\)/,
  );
});

test("the drawer collapses a group to nothing so the row rhythm is declared", () => {
  const drawer = getBlock(overlayStyles, ".mobile-menu-overlay");
  const list = getBlock(drawer, "& .mobile-nav-list");
  const submenu = getBlock(drawer, "& .mobile-nav-submenu-list");

  assert.match(list, /row-gap:\s*var\(--_au-s4\)/);
  assert.match(getBlock(drawer, "& .nav-row"), /background-color:\s*transparent/);
  assert.match(submenu, /margin:\s*0/);
  assert.match(submenu, /padding:\s*0 0 0 var\(--_au-s6\)/);
});

test("shared navigation styles own accordion animation without a guide rail", () => {
  const toggle = getBlock(navigationStyles, ".navigation-group-toggle");
  const region = getBlock(navigationStyles, ".navigation-group-region");
  const expandedRegion = getBlock(
    navigationStyles,
    ".navigation-group.is-expanded > .navigation-group-region",
  );
  const submenu = getBlock(navigationStyles, ".navigation-submenu-list");

  assert.match(getBlock(toggle, "&::after"), /250ms/);
  assert.match(toggle, /var\(--_au-ico-arrow-right\)/);
  assert.match(region, /grid-template-rows:\s*0fr/);
  assert.match(region, /opacity:\s*0/);
  assert.match(expandedRegion, /grid-template-rows:\s*1fr/);
  assert.match(expandedRegion, /opacity:\s*1/);
  assert.doesNotMatch(submenu, /before/);
});

test("desktop sidebar styles only provide desktop navigation density", () => {
  const sidebar = getBlock(layoutStyles, 'body[data-nav-type="sidebar"]');
  const row = getBlock(sidebar, "& .sidebar-list .nav-row");
  const icon = getBlock(sidebar, "& .sidebar-list .nav-icon");
  const submenu = getBlock(sidebar, "& .sidebar-submenu");
  const sublink = getBlock(sidebar, "& .sidebar-submenu .navigation-sublink");

  assert.match(row, /gap:\s*var\(--_au-s2\)/);
  assert.match(row, /font-size:\s*1\.125rem/);
  assert.match(row, /font-weight:\s*600/);
  assert.doesNotMatch(row, /display:\s*flex|width:\s*100%|color:/);
  assert.match(icon, /calc\(var\(--spacing\)\s*\*\s*4\.5\)/);
  assert.match(submenu, /calc\(var\(--spacing\)\s*\*\s*6\.5\)/);
  assert.match(sublink, /font-size:\s*0\.875rem/);
  assert.doesNotMatch(sidebar, /--brand-subtle/);
});

test("desktop sidebar toggles move the column and the panel as one", () => {
  const sidebar = getBlock(layoutStyles, 'body[data-nav-type="sidebar"]');

  assert.match(
    sidebar,
    /transition:\s*grid-template-columns 250ms var\(--_au-ease-io\)/,
  );
  assert.match(
    getBlock(sidebar, "& .sidebar-panel-inner {"),
    /transition:\s*translate 250ms var\(--_au-ease-io\)/,
  );
  const collapsed = getBlock(sidebar, "&.sidebar-collapsed .sidebar-panel {");
  assert.match(collapsed, /visibility:\s*hidden/);
  assert.match(collapsed, /transition:\s*visibility 0s 250ms/);
});

test("mobile drawer styles only provide mobile navigation density", () => {
  const drawer = getBlock(overlayStyles, ".mobile-menu-overlay");
  const icon = getBlock(drawer, "& .nav-icon");
  const submenu = getBlock(drawer, "& .mobile-nav-submenu-list");
  const sublink = getBlock(drawer, "& .mobile-nav-subitem .mobile-nav-sublink");

  assert.match(icon, /width:\s*var\(--_au-s6\)/);
  assert.match(submenu, /var\(--_au-s6\)/);
  assert.match(sublink, /min-height:\s*var\(--_au-s10\)/);
  assert.match(sublink, /font-size:\s*1rem/);
  assert.doesNotMatch(sublink, /font-weight:/);
});

test("mega-menu panels scroll within the viewport and share the page-top origin", () => {
  const megaMenu = getBlock(layoutStyles, '[data-nav-type="mega-menu"] &');
  const headerContent = getBlock(layoutStyles, "& .header-content");
  const container = getBlock(megaMenu, "& .desktop-menu-container");
  const sheet = getBlock(container, "& .desktop-menu-sheet");
  const canvas = getBlock(container, "& .desktop-menu-canvas");
  const panel = getBlock(megaMenu, "& .desktop-nav");

  assert.match(panel, /max-height:\s*calc\(100dvh - 3\.5rem\)/);
  assert.match(panel, /overflow-y:\s*auto/);
  assert.match(panel, /overscroll-behavior:\s*contain/);
  assert.match(headerContent, /z-index:\s*10/);
  assert.match(container, /top:\s*0/);
  assert.match(container, /z-index:\s*0/);
  assert.match(sheet, /top:\s*0/);
  assert.match(sheet, /translate:\s*0 -100%/);
  assert.match(sheet, /calc\(var\(--mega-menu-height,\s*0px\)\s*\+\s*3\.5rem\)/);
  assert.match(canvas, /translate:\s*0 100%/);
  assert.match(panel, /top:\s*var\(--_au-s14\)/);
  assert.match(
    layoutStyles,
    /desktop-menu-container:is\(\.active, \.closing\)\)[\s\S]*?z-index:\s*70/,
  );
});

test("theme flips repaint the bar in the same frame as the page", () => {
  const headerTop = layoutStyles.slice(
    layoutStyles.indexOf("header {"),
    layoutStyles.indexOf("& .header-content"),
  );
  assert.match(headerTop, /background-color:\s*var\(--bg\)/);
  assert.match(headerTop, /position:\s*sticky/);
  assert.doesNotMatch(headerTop, /\btransition/);
});

test("mega-menu category masks resolve via var(--_au-menu-ico) fallback only", () => {
  const title = getBlock(layoutStyles, "& .desktop-nav-title");
  const icon = getBlock(title, "&::before");
  assert.match(icon, /mask:\s*var\(--_au-menu-ico,\s*var\(--_au-ico-category\)\)/);
  assert.doesNotMatch(title, /--_au-menu-ico:/);
});
