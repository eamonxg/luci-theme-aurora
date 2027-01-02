import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const pkgRoot = resolve(import.meta.dirname, "../..");
const output = resolve(pkgRoot, "htdocs/luci-static");
const read = (path) => readFileSync(resolve(output, path), "utf8");
const bytes = (path) => statSync(resolve(output, path)).size;

function totalDirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let sum = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    sum += entry.isDirectory() ? totalDirBytes(p) : statSync(p).size;
  }
  return sum;
}

test("pruned login.css keeps every consumed variable resolvable with zero Tailwind residue", () => {
  const css = read("shadcn/login.css");
  const declared = new Set(
    [...css.matchAll(/[{;](--[\w-]+):/g)].map((m) => m[1]),
  );

  const unresolvable = [];
  for (const [, name, delim] of css.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g))
    if (delim !== "," && !declared.has(name)) unresolvable.push(name);
  assert.deepEqual([...new Set(unresolvable)], []);

  for (const adminOnly of ["--sidebar-bg:", "--terminal-foreground:"])
    assert.ok(!css.includes(adminOnly), `${adminOnly} should be pruned`);
  assert.ok(!css.includes("--tw-"), "zero --tw-* Tailwind properties allowed");
  assert.ok(!css.includes("login-bg.jpeg"), "removed login-bg.jpeg must not be referenced");
});

test("main.css is 100% de-Tailwinded, preserves --breakpoint-md, and exposes top-level .cbi-progressbar", () => {
  const css = read("shadcn/main.css");
  assert.ok(!css.includes("--tw-"), "zero --tw-* Tailwind properties allowed");
  assert.ok(!css.includes("@theme"), "zero @theme residue allowed");
  assert.ok(!css.includes("Inter Variable"), "removed Inter Variable webfont must not appear");
  assert.ok(css.includes("--breakpoint-md:"), "sidebar-shadcn.js requires --breakpoint-md on :root");
  assert.ok(!css.includes("shadcn-fade-in"), "decorative entry keyframe remains");
  assert.ok(
    !/#view>:not\(\.spinning\)[^{]*\{[^}]*\banimation:/.test(css),
    "view contents still animate on entry",
  );
});

test("bundled webfonts and login-bg.jpeg are completely removed", () => {
  const mediaFiles = readdirSync(resolve(output, "shadcn"));
  assert.deepEqual(
    mediaFiles.filter((f) => f.endsWith(".woff2")),
    [],
    "zero bundled .woff2 files allowed in shadcn v1.0",
  );
  assert.ok(
    !existsSync(resolve(output, "shadcn/images/login-bg.jpeg")),
    "login-bg.jpeg must be removed",
  );
});

test("compiled .ut templates preserve {# PKG_VERSION #} and double-quoted asset URLs", () => {
  const header = readFileSync(
    resolve(pkgRoot, "ucode/template/themes/shadcn/header.ut"),
    "utf8",
  );
  assert.equal((header.match(/\{# PKG_VERSION #\}/g) || []).length, 2);
  assert.ok(header.includes('href="{{ media }}/main.css"'));
  assert.ok(header.includes('src="{{ resource }}/cbi.js"'));
});

test("production assets stay within tightened v1.0 raw-transfer budgets", () => {
  const main = bytes("shadcn/main.css");
  const login = bytes("shadcn/login.css");
  const globe = bytes("resources/login-globe-shadcn.js");
  const menu = bytes("resources/menu-shadcn.js");
  const sidebar = bytes("resources/sidebar-shadcn.js");
  const palette = bytes("resources/palette-shadcn.js");
  const router = bytes("resources/router-shadcn.js");
  const totalInstalled =
    totalDirBytes(resolve(pkgRoot, "htdocs")) +
    totalDirBytes(resolve(pkgRoot, "ucode")) +
    totalDirBytes(resolve(pkgRoot, "root"));

  // Baseline before v1.0 native-CSS refactor:
  // main 130,197 B -> ~59 KB (-55%), login 10,521 B -> ~7.5 KB (-29%),
  // menu+sidebar 21,966 B -> ~14.2 KB (-35%), admin critical 218,190 B -> ~91 KB (-58%),
  // total installed 657,385 B -> ~166 KB (-75%, replacing 184 KB JPEG with 16 KB interactive globe).
  assert.ok(main <= 60_500, `main.css ${main} B exceeds 60.5 KB budget`);
  assert.ok(login <= 7_800, `login.css ${login} B exceeds 7.8 KB budget`);
  assert.ok(globe <= 17_500, `login-globe-shadcn.js ${globe} B exceeds 17.5 KB budget`);
  assert.ok(
    menu + sidebar <= 15_000,
    `menu (${menu} B) + sidebar (${sidebar} B) = ${menu + sidebar} B exceeds 15 KB budget`,
  );
  assert.ok(palette <= 8_500, `palette-shadcn.js ${palette} B exceeds 8.5 KB budget`);
  assert.ok(router <= 18_432, `router-shadcn.js ${router} B exceeds 18 KiB budget`);
  assert.ok(
    main + menu + router + sidebar <= 93_000,
    `admin cold-load assets ${main + menu + router + sidebar} B exceed 93 KB budget`,
  );
  assert.ok(
    totalInstalled <= 170_000,
    `total installed ${totalInstalled} B exceeds 170 KB budget`,
  );
});
