import assert from "node:assert/strict";
import test from "node:test";
import { compactSvgDataUris, optimizeCss, verifyCssOutput } from "../build/css-optimize.js";
import { minifyLuciJs } from "../build/js-bundle.js";
import { stripShellScript } from "../build/shell-strip.js";
import { compileUtTemplate } from "../build/ut-compile.js";
import { parseDmesgLine, parseSyslogLine, evaluate, PARSE_GATE } from "../runtime/log-parser.js";
import { fuzzyMatch, getThemeModeLabels, matchPaletteEntry, parsePaletteQuery, splitHighlightRanges } from "../runtime/palette-core.js";

test("optimizeCss expands @custom-media, mangles private --_au-* vars, and preserves public tokens", () => {
  const input = `
    @custom-media --max-md (width < 48rem);
    :root {
      --brand: oklch(60% 0.18 250);
      --_au-btn-pad: 0.75rem;
      --unused-token: red;
    }
    @media (--max-md) {
      .btn {
        background: var(--brand);
        padding: var(--_au-btn-pad);
      }
    }
  `;
  const out = optimizeCss(input, {
    filename: "test.css",
    pruneVars: true,
    keepVars: new Set(["--brand"]),
    protectedVars: new Set(["--brand"]),
  });
  assert.ok(!out.includes("--max-md"), "@custom-media must be expanded");
  assert.ok(out.includes("--brand"), "public token --brand must survive");
  assert.ok(!out.includes("--unused-token"), "dead variable must be pruned");
  assert.ok(!out.includes("--_au-btn-pad"), "private --_au-* variable must be mangled");
  assert.match(out, /--_[a-zA-Z]+/, "short mangled private variable emitted");
});

test("verifyCssOutput rejects Tailwind residue and unresolved var() typos", () => {
  assert.throws(
    () => verifyCssOutput(".x { --tw-ring-color: red; }", { filename: "bad.css" }),
    /forbidden --tw-\*/,
  );
  assert.throws(
    () => verifyCssOutput(".x { color: var(--bradn-typo); }", { filename: "typo.css" }),
    /unresolved var\(\) without fallback: --bradn-typo/,
  );
});

test("compactSvgDataUris namespaces hoisted SVG variables per stylesheet prefix", () => {
  const svg = `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3e%3cpath d='M0 0h24v24H0z'/%3e%3c/svg%3e")`;
  const mainOut = compactSvgDataUris(`.a{background:${svg}}.b{background:${svg}}`, {
    varPrefix: "--_i",
  });
  const patchOut = compactSvgDataUris(`.c{background:${svg}}.d{background:${svg}}`, {
    varPrefix: "--_p0i",
  });
  assert.ok(mainOut.includes("--_i0:"));
  assert.ok(patchOut.includes("--_p0i0:"));
  assert.ok(!patchOut.includes("--_i0"));
});

test("optimizeCss shares main.css private variable renameMap with patches while catching undeclared private typos", () => {
  let mainMap = new Map();
  const mainCss = optimizeCss(
    `:root { --brand: #0af; --_au-card-gap: 1rem; } .card { gap: var(--_au-card-gap); color: var(--brand); }`,
    {
      filename: "main.css",
      pruneVars: true,
      keepVars: new Set(["--brand", "--_au-card-gap"]),
      protectedVars: new Set(["--brand"]),
      onRenameMap: (m) => {
        mainMap = m;
      },
    },
  );
  const mangledGap = mainMap.get("--_au-card-gap");
  assert.ok(mangledGap && mainCss.includes(`${mangledGap}:1rem`));

  const patchCss = optimizeCss(
    `.patch-box { gap: var(--_au-card-gap); --_au-patch-pad: 4px; padding: var(--_au-patch-pad); }`,
    {
      filename: "patches/pkg.css",
      protectedVars: new Set(["--brand"]),
      externalRenameMap: mainMap,
    },
  );
  assert.ok(patchCss.includes(`gap:var(${mangledGap})`));
  assert.ok(!patchCss.includes("--_au-patch-pad"));

  assert.throws(
    () =>
      optimizeCss(`.patch-bad { gap: var(--_au-missing-typo); }`, {
        filename: "patches/bad.css",
        protectedVars: new Set(["--brand"]),
        externalRenameMap: mainMap,
      }),
    /unresolved var\(\) without fallback/,
  );
});

test("compileUtTemplate preserves {# PKG_VERSION #} and double-quoted asset URLs while minifying static scripts", async () => {
  const src = `{# Header license comment -#}
{%
  // ucode line comment
  const x = 'a//b'; /* block comment */
  const re = /^url\\(['"]?([^'")]+)['"]?\\)$/;
-%}
<!DOCTYPE html>
<html>
  <head>
    <link rel="stylesheet" href="{{ media }}/main.css" data-luci-shell>
    <script>
      const setTheme = (mode) => {
        const unusedLocal = 123;
        document.documentElement.dataset.darkmode = String(mode === 'dark' && Boolean(unusedLocal));
      };
      setTheme('dark');
    </script>
  </head>
  <body data-asset-version="{# PKG_VERSION #}" data-stamp="{{ x }}:{# PKG_VERSION #}">
    <pre>  keep   indent  </pre>
  </body>
</html>`;
  const compiled = await compileUtTemplate(src, { filename: "header.ut" });
  assert.ok(!compiled.includes("Header license comment"), "non-PKG_VERSION ucode comment stripped");
  assert.ok(!compiled.includes("ucode line comment"), "ucode // comment stripped");
  assert.ok(compiled.includes("'a//b'"), "string literal containing // preserved");
  assert.ok(compiled.includes('href="{{ media }}/main.css"'), "double-quoted media URL preserved");
  assert.equal((compiled.match(/\{# PKG_VERSION #\}/g) || []).length, 2, "{# PKG_VERSION #} preserved verbatim");
  assert.ok(compiled.includes("setTheme"), "toplevel script function name preserved");
  assert.ok(!compiled.includes("unusedLocal"), "local variable inside static script mangled");
  assert.ok(compiled.includes("<pre>  keep   indent  </pre>"), "<pre> whitespace preserved");
});

test("stripShellScript strips comments while preserving shebang, license, heredocs, multiline quotes, and awk", () => {
  const sh = `#!/bin/sh
# Copyright (C) 2026 eamonxg <eamonxiong@gmail.com>
# Licensed under the Apache License, Version 2.0.

# Internal section comment that should be stripped
foo() {
  # Indented comment
  local msg="hello # not a comment"
  cat <<'EOF'
  # Inside heredoc — MUST NOT strip!
    indented heredoc line
EOF
  awk '
    # awk comment inside single quotes stays valid
    /^option/ { print $2, $3 }
  ' /dev/null
}
foo
`;
  const stripped = stripShellScript(sh, { validate: true });
  assert.ok(stripped.startsWith("#!/bin/sh\n# Copyright"), "shebang + copyright preserved");
  assert.ok(!stripped.includes("Internal section comment"), "top-level comment stripped");
  assert.ok(!stripped.includes("Indented comment"), "indented comment stripped");
  assert.ok(stripped.includes("hello # not a comment"), "# inside double quotes preserved");
  assert.ok(stripped.includes("  # Inside heredoc — MUST NOT strip!"), "heredoc body preserved verbatim");
  assert.ok(stripped.includes("    indented heredoc line"), "heredoc indentation preserved");
});

test("minifyLuciJs inlines ESM helper imports while keeping LuCI require directives and top-level return", async () => {
  const src = `"use strict";
"require baseclass";
"require ui";
import { parsePaletteQuery } from "../runtime/palette-core.js";

return baseclass.extend({
  query(v) {
    return parsePaletteQuery(v);
  },
});
`;
  const built = await minifyLuciJs(src, {
    resolveDir: import.meta.dirname,
    mangleToplevel: false,
  });
  assert.ok(built.startsWith('"use strict";"require baseclass";"require ui";'));
  assert.match(built, /return baseclass\.extend\(/);
  const mod = new Function("baseclass", `${built}`)(
    { extend: (obj) => obj },
  );
  assert.deepEqual(mod.query("> dark"), { q: "dark", cmdOnly: true });
});

test("palette-core fuzzyMatch, matchPaletteEntry, and splitHighlightRanges handle CJK/surrogates and parent queries", () => {
  const hit = matchPaletteEntry("status over", {
    title: "Overview",
    parent: "Status",
    name: "admin/status/overview",
  });
  assert.ok(hit && hit.score > 15);
  const segs = splitHighlightRanges("Overview", fuzzyMatch("over", "Overview").ranges);
  assert.deepEqual(segs, [
    { text: "Over", mark: true },
    { text: "view", mark: false },
  ]);
  assert.deepEqual(getThemeModeLabels("zh-cn"), { light: "浅色", dark: "深色" });
  assert.deepEqual(getThemeModeLabels("zh_Hans"), { light: "浅色", dark: "深色" });
  assert.deepEqual(getThemeModeLabels("zh-tw"), { light: "淺色", dark: "深色" });
  assert.deepEqual(getThemeModeLabels("zh_Hant"), { light: "淺色", dark: "深色" });
  assert.deepEqual(getThemeModeLabels("ja"), { light: "ライト", dark: "ダーク" });
  assert.deepEqual(getThemeModeLabels("de-DE"), { light: "Hell", dark: "Dunkel" });
  assert.deepEqual(getThemeModeLabels("pt_BR"), { light: "Claro", dark: "Escuro" });
  assert.deepEqual(getThemeModeLabels("en"), { light: "Light", dark: "Dark" });
  assert.deepEqual(getThemeModeLabels(""), { light: "Light", dark: "Dark" });
});

test("pruneVars preserves custom properties referenced immediately after CSS block comments (#28)", () => {
  const withoutComment = optimizeCss(
    ".x{--_au-accent:red;color:var(--_au-accent,blue)}",
    { filename: "example.css", pruneVars: true },
  );
  const withComment = optimizeCss(
    ".x{--_au-accent:red;/* swatch */color:var(--_au-accent,blue)}",
    { filename: "example.css", pruneVars: true },
  );
  assert.equal(withComment, withoutComment);
  assert.match(withComment, /--_a:red/);
});

test("minifyLuciJs rejects unsupported default/namespace/bare ESM import and export syntax (#28)", async () => {
  await assert.rejects(
    () =>
      minifyLuciJs('import foo from "./x.js";\nconsole.log(foo);', {
        resolveDir: import.meta.dirname,
      }),
    /Unsupported ESM import syntax/,
  );
  await assert.rejects(
    () =>
      minifyLuciJs("export const x = 1;", {
        resolveDir: import.meta.dirname,
      }),
    /Unsupported ESM export syntax/,
  );
});

test("compileUtTemplate enforces double-quoted {{ media }} and {{ resource }} asset URLs (#28)", async () => {
  await assert.rejects(
    () =>
      compileUtTemplate("<link rel='stylesheet' href='{{ media }}/main.css'>", {
        filename: "bad.ut",
      }),
    /lost double quotes/,
  );
});

test("log-parser parses classic logread, bracketed RPC syslog, and dmesg lines accurately", () => {
  const rpc = parseSyslogLine("[Sat Jan  2 10:00:00 2027] daemon.info: netifd[123]: Interface 'lan' is up");
  assert.equal(rpc.fac, "daemon");
  assert.equal(rpc.sev, "info");
  assert.equal(rpc.tag, "netifd[123]");
  const dmesg = parseDmesgLine("[    1.234567] br-lan: port 1(eth0) entered blocking state");
  assert.equal(dmesg.time, "[    1.234567]");
  const ev = evaluate("[1.0] ok\n[2.0] ok", parseDmesgLine);
  assert.ok(ev.ratio >= PARSE_GATE);
});
