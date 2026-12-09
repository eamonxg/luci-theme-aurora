import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const projectRoot = resolve(import.meta.dirname, "../..");
const source = (path) => readFileSync(resolve(projectRoot, path), "utf8");

test("navigation transitions avoid blanket and full-page layout animation", () => {
  const nav = source(".dev/src/media/components/_nav.css");
  const layout = source(".dev/src/media/_layout.css");

  assert.doesNotMatch(nav, /\btransition-all\b/);
  assert.doesNotMatch(layout, /transition-\[grid-template-columns\]/);
});

test("login effects do not reserve compositor layers permanently", () => {
  const login = source(".dev/src/media/login.css");
  assert.doesNotMatch(login, /\[will-change:opacity\]/);
});

test("login template reuses server data when including the header", () => {
  const sysauth = source("ucode/template/themes/aurora/sysauth.ut");
  const header = source("ucode/template/themes/aurora/header.ut");

  assert.match(
    sysauth,
    /include\('header',\s*\{[^}]*prefetched_boardinfo:\s*boardinfo[^}]*prefetched_tokens:\s*themeTokens[^}]*\}\)/s,
  );
  assert.match(header, /prefetched_boardinfo\s*\?\?/);
  assert.match(header, /prefetched_tokens\s*\?\?/);
});

test("header loads cbi.js unconditionally for LuCI bootstrap while gating translations on !blank_page", () => {
  const header = source("ucode/template/themes/aurora/header.ut");
  const headMatch = header.match(/<head>([\s\S]*?)<\/head>/);
  assert.ok(headMatch, "header.ut must contain a <head>...</head> block");

  const head = headMatch[1];
  const pattern =
    /\{%\s*if\s*\(!blank_page\):\s*%\}\s*<script\s+src="\{\{\s*dispatcher\.build_url\('admin\/translations',\s*dispatcher\.lang\)\s*\}\}"><\/script>\s*\{%\s*endif\s*%\}\s*<script\s+src="\{\{\s*resource\s*\}\}\/cbi\.js"><\/script>/;
  assert.match(head, pattern);
});
