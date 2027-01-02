import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const projectRoot = resolve(import.meta.dirname, "../..");
const output = resolve(projectRoot, "htdocs/luci-static");

const asset = (path) => resolve(output, path);
const bytes = (path) => statSync(asset(path)).size;

function totalDirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let sum = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    sum += entry.isDirectory() ? totalDirBytes(p) : statSync(p).size;
  }
  return sum;
}

test("production assets stay within tightened v2.0 raw-transfer budgets", () => {
  const main = bytes("aurora/main.css");
  const login = bytes("aurora/login.css");
  const menu = bytes("resources/menu-aurora.js");
  const palette = bytes("resources/palette-aurora.js");
  const router = bytes("resources/router-aurora.js");
  const logo = bytes("aurora/images/logo.svg");
  const totalInstalled =
    totalDirBytes(resolve(projectRoot, "htdocs")) +
    totalDirBytes(resolve(projectRoot, "ucode")) +
    totalDirBytes(resolve(projectRoot, "root"));

  // Baseline before v2.0 native-CSS refactor:
  // main 185,363 B -> ~89 KB (-52%), login 12,318 B -> ~8.4 KB (-32%, incl. silky aurora curtain),
  // menu 22,663 B -> ~17.1 KB (-24.5%, palette lazy-loaded),
  // admin cold-load 255,151 B -> ~129 KB (-49%), login cold-load 41,637 B -> ~13.7 KB (-67%),
  // total installed 375,705 B -> ~200 KB (-46.8%).
  assert.ok(main <= 91_000, `main.css ${main} B exceeds 91 KB budget`);
  assert.ok(login <= 8_800, `login.css ${login} B exceeds 8.8 KB budget`);
  assert.ok(menu <= 17_500, `menu-aurora.js ${menu} B exceeds 17.5 KB budget`);
  assert.ok(palette <= 8_200, `palette-aurora.js ${palette} B exceeds 8.2 KB budget`);
  assert.ok(router <= 18_432, `router-aurora.js ${router} B exceeds 18 KiB budget`);
  assert.ok(logo <= 6_000, `logo.svg ${logo} B exceeds 6 KB budget`);
  assert.ok(
    main + menu + router + logo <= 132_000,
    `admin cold-load assets ${main + menu + router + logo} B exceed 132 KB budget`,
  );
  assert.ok(login + logo <= 14_500, `login assets ${login + logo} B exceed 14.5 KB budget`);
  assert.ok(
    totalInstalled <= 204_000,
    `total installed ${totalInstalled} B exceeds 204 KB budget`,
  );
});

test("bundled webfonts are completely removed and compiled templates preserve contracts", () => {
  assert.ok(
    !existsSync(asset("aurora/fonts")),
    "aurora/fonts must not ship bundled .woff2 or factory aurora-font.css",
  );
  const header = readFileSync(
    resolve(projectRoot, "ucode/template/themes/aurora/header.ut"),
    "utf8",
  );
  assert.equal((header.match(/\{# PKG_VERSION #\}/g) || []).length, 2);
  assert.ok(header.includes('href="{{ media }}/main.css"'));
  assert.ok(header.includes('src="{{ resource }}/cbi.js"'));
  assert.ok(!header.includes("lato-v24"), "header.ut must not reference legacy Lato fallback");
});

test("compressed LuCI JS preserves its loader directives", () => {
  for (const modName of ["menu-aurora.js", "palette-aurora.js"]) {
    const js = readFileSync(asset(`resources/${modName}`), "utf8");
    assert.match(js, /["']require baseclass["'];["']require ui["'];/);
  }
  const js = readFileSync(asset("resources/menu-aurora.js"), "utf8");
  const module = new Function("baseclass", "ui", js)(
    { extend: (value) => value },
    {},
  );
  assert.equal(typeof module.__init__, "function");
});

test("compiled CSS is 100% de-Tailwinded and does not duplicate SVG payloads", () => {
  const css = readFileSync(asset("aurora/main.css"), "utf8");
  assert.ok(!css.includes("--tw-"), "zero --tw-* Tailwind properties allowed");
  assert.ok(!css.includes("@theme"), "zero @theme residue allowed");

  const dataUrls = css.match(/data:image\/svg\+xml,[^"]+/g) ?? [];
  const encodedBytes = dataUrls.reduce((sum, value) => sum + value.length, 0);

  assert.equal(
    dataUrls.length,
    new Set(dataUrls).size,
    "duplicate SVG data URL",
  );
  assert.ok(encodedBytes <= 13_000, `SVG data URLs occupy ${encodedBytes} B`);
});

test("pruned login.css keeps every consumed variable resolvable", () => {
  const css = readFileSync(asset("aurora/login.css"), "utf8");
  const declared = new Set(
    [...css.matchAll(/[{;](--[\w-]+):/g)].map((m) => m[1]),
  );
  const registered = new Set(
    [...css.matchAll(/@property\s+(--[\w-]+)/g)].map((m) => m[1]),
  );
  const injected = new Set(["--login-bg", "--login-bg-lqip"]);

  const unresolvable = [];
  for (const [, name, delim] of css.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)) {
    const hasFallback = delim === ",";
    if (
      !declared.has(name) &&
      !registered.has(name) &&
      !injected.has(name) &&
      !hasFallback
    ) {
      unresolvable.push(name);
    }
  }
  assert.deepEqual(unresolvable, []);

  for (const adminOnly of ["--mega-menu-bg", "--sidebar", "data:image/svg+xml"]) {
    assert.ok(!css.includes(adminOnly), `${adminOnly} should be pruned`);
  }
  for (const kept of ["--surface:", "--brand:", "--control-bg:"]) {
    const count = css.split(kept).length - 1;
    assert.ok(count >= 2, `${kept} should be declared for both modes`);
  }
});

test("package roots contain no macOS metadata", () => {
  const offenders = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.name === ".DS_Store") offenders.push(path);
      else if (entry.isDirectory()) visit(path);
    }
  };

  visit(resolve(projectRoot, "htdocs"));
  visit(resolve(projectRoot, "ucode"));
  assert.deepEqual(offenders, []);
});

test("the web manifest's icons exist in the package", () => {
  const manifest = JSON.parse(
    readFileSync(asset("aurora/images/app.webmanifest"), "utf8"),
  );
  assert.ok(manifest.icons.length > 0);
  for (const { src } of manifest.icons) {
    assert.match(src, /^\/luci-static\//);
    assert.ok(statSync(asset(src.replace(/^\/luci-static\//, ""))).isFile(), src);
  }
});

test("no rule repeats a declaration, vendor-prefixed ones aside", () => {
  for (const sheet of ["aurora/main.css", "aurora/login.css"]) {
    const css = readFileSync(asset(sheet), "utf8");
    const repeated = [];
    const blocks = [[]];
    let quote = "";
    let parens = 0;
    let start = 0;
    const close = (end) => {
      const declaration = css.slice(start, end).trim();
      const seen = blocks.at(-1);
      if (declaration && !declaration.startsWith("-webkit-")) {
        if (seen.includes(declaration)) repeated.push(declaration);
        seen.push(declaration);
      }
      start = end + 1;
    };
    for (let i = 0; i < css.length; i++) {
      const char = css[i];
      if (quote) {
        if (char === "\\") i++;
        else if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === "(") parens++;
      else if (char === ")") parens--;
      else if (parens) continue;
      else if (char === ";") close(i);
      else if (char === "{") {
        blocks.push([]);
        start = i + 1;
      } else if (char === "}") {
        close(i);
        blocks.pop();
      }
    }
    assert.deepEqual(repeated, [], sheet);
  }
});

test("compiled ucode templates use only POSIX ERE regexes (musl regcomp compatible)", () => {
  const utDir = resolve(projectRoot, "ucode/template/themes/aurora");
  const pcreOnly = [
    { re: /\(\?/, label: "PCRE group/lookaround (?..." },
    { re: /\\x[0-9a-fA-F]{2}/, label: "PCRE hex escape \\xHH (use [[:cntrl:]])" },
    { re: /\\[sSdDwW]/, label: "PCRE shorthand class (use POSIX [:space:]/[:digit:]/[:alnum:])" },
    { re: /[*+?}]\?/, label: "PCRE non-greedy quantifier" },
  ];

  for (const name of readdirSync(utDir).filter((f) => f.endsWith(".ut"))) {
    const src = readFileSync(join(utDir, name), "utf8");
    const blocks = [...src.matchAll(/\{%-?([\s\S]*?)-?%\}|\{\{-?([\s\S]*?)-?\}\}/g)]
      .map((m) => m[1] ?? m[2]);
    for (const block of blocks) {
      for (const [, pattern] of block.matchAll(/\b(?:match|replace|split|regexp)\s*\([^,]+,\s*\/((?:\\.|[^/\\\n])+)\/[a-z]*/g)) {
        for (const { re, label } of pcreOnly) {
          assert.ok(
            !re.test(pattern),
            `${name}: regex /${pattern}/ uses ${label}, which fails or misbehaves in ucode POSIX ERE`,
          );
        }
      }
    }
  }
});
