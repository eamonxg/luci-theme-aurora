import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the shared page-bg partial exists and both entries import it", () => {
  const partial = read("../src/media/_page-bg.css");
  assert.match(partial, /\.page-bg\s*\{/);
  assert.match(read("../src/media/main.css"), /@import "\.\/_page-bg\.css"/);
  assert.match(read("../src/media/login.css"), /@import "\.\/_page-bg\.css"/);
});

test("login.css no longer carries its own .login-bg rules, only the token mapping", () => {
  const login = read("../src/media/login.css");
  assert.doesNotMatch(login, /\.login-bg/);
  assert.match(login, /--page-bg:\s*var\(--login-bg\)/);
  assert.match(login, /--page-bg-lqip:\s*var\(--login-bg-lqip\)/);
});

test("the partial is pure mechanism: it consumes only the --page-bg pair", () => {
  const partial = read("../src/media/_page-bg.css");
  assert.doesNotMatch(partial, /var\(--main-bg/);
  assert.doesNotMatch(partial, /var\(--login-bg/);
  assert.match(
    partial,
    /background-image:\s*var\(--page-bg-lqip,\s*var\(--page-bg\)\)/,
  );
  assert.match(partial, /&\.full-loaded::after/);
});

test("sysauth.ut renders the shared layer and its loader reads --page-bg generically", () => {
  const ut = readFileSync(
    new URL("../../ucode/template/themes/aurora/sysauth.ut", import.meta.url),
    "utf8",
  );
  assert.match(ut, /class="page-bg"/);
  assert.doesNotMatch(ut, /login-bg/);
  assert.match(ut, /getComputedStyle\([^)]+\)\.getPropertyValue\(["']--page-bg["']\)/);
});

test("header.ut gates every main-bg artifact on struct_main_bg", () => {
  const ut = readFileSync(
    new URL("../../ucode/template/themes/aurora/header.ut", import.meta.url),
    "utf8",
  );
  assert.match(ut, /function bg_preload_url/);
  assert.match(ut, /bg_preload_url\(tokens\.struct_login_bg\)/);
  assert.match(ut, /bg_preload_url\(tokens\.struct_main_bg\)/);
  assert.match(
    ut,
    /blank_page \? tokens\.struct_login_bg : tokens\.struct_main_bg[^\n]*data-bg/,
  );
  assert.match(ut, /class="page-bg"/);
  assert.match(ut, /getComputedStyle\([^)]+\)\.getPropertyValue\(["']--page-bg["']\)/);
});

test("scheme D: frost is confined to the two chrome surfaces", () => {
  const mode = read("../src/media/_page-bg-mode.css");
  assert.match(mode, /body\[data-bg\]/);
  assert.equal(mode.match(/backdrop-filter/g)?.length, 1);
  assert.match(
    mode,
    /\.cbi-section[\s\S]*?color-mix\(\s*in srgb,\s*var\(--surface\)/,
  );
  assert.match(mode, /page-bg::before/);
  assert.match(mode, /z-index:\s*1/);
  assert.match(mode, /--page-bg:\s*var\(--main-bg\)/);
  assert.match(mode, /--page-bg-lqip:\s*var\(--main-bg-lqip\)/);
});

test("scheme D: the three tunables default only in var() fallbacks", () => {
  const mode = read("../src/media/_page-bg-mode.css");
  assert.match(mode, /var\(--main-bg-alpha,\s*67%\)/);
  assert.match(mode, /var\(--main-bg-blur,\s*20px\)/);
  assert.match(mode, /var\(--main-bg-scrim,\s*20%\)/);
  assert.doesNotMatch(mode, /--main-bg-alpha:\s*67%/);
  assert.match(
    read("../src/media/main.css"),
    /@import "\.\/_page-bg-mode\.css"/,
  );
  assert.doesNotMatch(read("../src/media/login.css"), /_page-bg-mode/);
});

test("reduced transparency restores opaque surfaces under a custom background", () => {
  const rt = read("../src/media/_reduced-transparency.css");
  assert.match(rt, /body\[data-bg\][^}]*--main-bg-alpha:\s*100%/s);
});

test("admin content is lifted above the fixed background layer", () => {
  const mode = read("../src/media/_page-bg-mode.css");
  assert.match(mode, /& #maincontent\s*\{[^}]*position:\s*relative/);
});

test("the content canvas floors readability for arbitrary plugin DOM", () => {
  const mode = read("../src/media/_page-bg-mode.css");
  assert.match(
    mode,
    /& #maincontent\s*\{[^}]*color-mix\(in srgb,\s*var\(--bg\)\s*55%,\s*transparent\)/,
  );
});

test("login tunables default to today's exact look", () => {
  const login = read("../src/media/login.css");
  assert.match(login, /var\(--login-bg-alpha,\s*100%\)/);
  assert.match(login, /var\(--login-bg-blur,\s*0px\)/);
  assert.match(login, /var\(--login-bg-scrim,\s*0%\)/);
  assert.match(login, /body\[data-bg\] \.login-card/);
  assert.match(
    login,
    /prefers-reduced-transparency[\s\S]*?--login-bg-alpha:\s*100%/,
  );
  const ut = readFileSync(
    new URL("../../ucode/template/themes/aurora/header.ut", import.meta.url),
    "utf8",
  );
  assert.match(
    ut,
    /blank_page \? tokens\.struct_login_bg : tokens\.struct_main_bg[^\n]*data-bg/,
  );
});

test("the studio background component's layout is the app's, not this theme's", () => {
  const src = new URL(
    "../src/media/patches/admin-system-aurora.css",
    import.meta.url,
  );
  const built = new URL(
    "../../htdocs/luci-static/aurora/patches/admin-system-aurora.css",
    import.meta.url,
  );
  assert.ok(!existsSync(src), "the retired patch source must stay deleted");
  assert.ok(!existsSync(built), "and so must its build artifact");
});

function extractFunc(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} missing in compiled header.ut`);
  let depth = 0;
  let i = source.indexOf("{", start);
  for (; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) break;
  }
  return source.slice(start, i + 1);
}

function loadHeaderAssetHelpers(existingFiles) {
  const ut = readFileSync(
    new URL("../../ucode/template/themes/aurora/header.ut", import.meta.url),
    "utf8",
  );
  // Translate POSIX character classes used in ucode's POSIX ERE engine to JS RegExp
  // equivalents so we execute the exact compiled helper logic against a stat() stub.
  const jsBody = (extractFunc(ut, "bg_preload_url") + "\n" + extractFunc(ut, "safe_asset_name"))
    .replace(/\[:space:\]/g, "\\s")
    .replace(/\[:cntrl:\]/g, "\\x00-\\x1f\\x7f");

  const files = new Set(existingFiles);
  return new Function(
    "media",
    "stat",
    `
    const match = (s, re) => String(s).match(re);
    const index = (s, sub) => String(s).indexOf(sub);
    const type = (v) => (v === null ? "null" : typeof v);
    const length = (v) => String(v).length;
    ${jsBody}
    return { bg_preload_url, safe_asset_name };
    `,
  )("/luci-static/aurora", (p) => (files.has(p) ? { type: "file" } : null));
}

test("header.ut verifies local existence via stat() for brand/PWA/toolbar icons and rejects missing or external background URLs", () => {
  const ut = readFileSync(
    new URL("../../ucode/template/themes/aurora/header.ut", import.meta.url),
    "utf8",
  );
  // Dangling struct_login_bg / struct_main_bg are cleared (with LQIP & tunables) before CSS generation.
  const clearLoginIdx = ut.indexOf("if (tokens.struct_login_bg && !bg_preload_url(tokens.struct_login_bg))");
  const clearMainIdx = ut.indexOf("if (tokens.struct_main_bg && !bg_preload_url(tokens.struct_main_bg))");
  const cssLoopIdx = ut.indexOf("let token_css_light = ''");
  assert.ok(clearLoginIdx > 0 && clearMainIdx > 0 && cssLoopIdx > clearMainIdx);

  // Every brand, favicon, PWA, and toolbar shortcut icon goes through safe_asset_name (which stats /www${media}/images/).
  for (const call of [
    "safe_asset_name(tokens.logo_svg, 'logo.svg')",
    "safe_asset_name(tokens.favicon_png, '')",
    "safe_asset_name(tokens.favicon_ico, 'favicon.ico')",
    "safe_asset_name(tokens.pwa_apple_touch, 'apple-touch-icon.png')",
    "safe_asset_name(tokens.pwa_icon_192, 'app-icon-192x192.png')",
    "safe_asset_name(tokens.pwa_icon_512, 'app-icon-512x512.png')",
    "safe_asset_name(section.icon, 'overview.svg')",
  ]) {
    assert.ok(ut.includes(call), `missing stat-guarded asset lookup: ${call}`);
  }

  const { bg_preload_url, safe_asset_name } = loadHeaderAssetHelpers([
    "/www/luci-static/aurora/images/custom-logo.svg",
    "/www/luci-static/aurora/images/wall.webp",
    "/www/luci-static/aurora/images/tb-nas.png",
  ]);

  // Present custom assets resolve; missing/sysupgrade-wiped assets fall back cleanly.
  assert.equal(safe_asset_name("custom-logo.svg", "logo.svg"), "custom-logo.svg");
  assert.equal(safe_asset_name("tb-nas.png", "overview.svg"), "tb-nas.png");
  assert.equal(safe_asset_name("wiped-after-sysupgrade.svg", "logo.svg"), "logo.svg");
  assert.equal(safe_asset_name("wiped-favicon.png", ""), "");
  assert.equal(safe_asset_name("wiped-tb.png", "overview.svg"), "overview.svg");
  assert.equal(safe_asset_name("../etc/passwd", "logo.svg"), "logo.svg");

  // Local backgrounds that exist on disk pass; missing files and external/scheme URLs are rejected.
  assert.equal(
    bg_preload_url("url('/luci-static/aurora/images/wall.webp')"),
    "/luci-static/aurora/images/wall.webp",
  );
  assert.equal(
    bg_preload_url('url("images/wall.webp")'),
    "/luci-static/aurora/images/wall.webp",
  );
  assert.equal(bg_preload_url("url('/luci-static/aurora/images/missing.webp')"), null);
  assert.equal(bg_preload_url("url('https://evil.example/track.png')"), null);
  assert.equal(bg_preload_url("url('http://192.168.1.2/bg.png')"), null);
  assert.equal(bg_preload_url("url('//evil.example/bg.png')"), null);
  assert.equal(bg_preload_url("url('data:image/png;base64,AAAA')"), null);
  assert.equal(bg_preload_url("url('/luci-static/aurora/images/../../etc/shadow')"), null);
});
