/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Inlines static named ESM imports (`import { a, b as c } from "..."`) inside
 * LuCI classic scripts and `L.require` function-body modules while preserving
 * leading `"use strict"; "require ...";` directive prologues and top-level
 * `return baseclass.extend(...)` statements, then minifies with Terser.
 */
import { buildSync } from "esbuild";
import { minify as terserMinify } from "terser";

const IMPORT_RE =
  /^[ \t]*import\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'][ \t]*;?[ \t]*$/gm;
const DIRECTIVE_BLOCK_RE = /^(?:\s*(?:"[^"\n]*"|'[^'\n]*')\s*;?[ \t]*\r?\n)+/;

function assertNoResidualEsm(code, contextLabel) {
  const scrubbed = code.replace(
    /`(?:\\[\s\S]|\$\{[^}]*\}|[^`\\])*`|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    " ",
  );
  const residual = /^[ \t]*(import|export)\b[^\r\n]*/m.exec(scrubbed);
  if (residual) {
    throw new Error(
      `Unsupported ESM ${residual[1]} syntax in LuCI script (${contextLabel || "inlineResourceImports"}): only static named 'import { ... } from "..."' is supported`,
    );
  }
}

export function inlineResourceImports(sourceCode, resolveDir) {
  const imports = [...sourceCode.matchAll(IMPORT_RE)];
  if (imports.length === 0) {
    assertNoResidualEsm(sourceCode, resolveDir);
    return sourceCode;
  }

  const exportLines = [];
  const exportedKeys = [];
  const localNames = [];
  let aliasCounter = 0;

  for (const [, rawSpecifiers, modulePath] of imports) {
    const specs = rawSpecifiers
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const reExportParts = [];
    for (const spec of specs) {
      const m = /^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/.exec(spec);
      if (!m) {
        throw new Error(`Unsupported import specifier "${spec}" in ${resolveDir}`);
      }
      const imported = m[1];
      const local = m[2] || m[1];
      const key = `__k${aliasCounter++}`;
      reExportParts.push(`${imported} as ${key}`);
      exportedKeys.push(key);
      localNames.push(local);
    }
    exportLines.push(
      `export { ${reExportParts.join(", ")} } from ${JSON.stringify(modulePath)};`,
    );
  }

  const bundled = buildSync({
    stdin: {
      contents: exportLines.join("\n"),
      resolveDir,
      loader: "js",
    },
    bundle: true,
    charset: "utf8",
    format: "esm",
    target: "es2022",
    write: false,
  });
  const esmCode = bundled.outputFiles[0].text.trim();
  const exportMatch = /\bexport\s*\{([^}]*)\}\s*;?\s*$/.exec(esmCode);
  if (!exportMatch) {
    throw new Error(`Expected trailing ESM export block in ${resolveDir}`);
  }
  const keyToInternal = new Map();
  for (const entry of exportMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
    const parts = entry.split(/\s+as\s+/);
    const internal = parts[0].trim();
    const exported = (parts[1] || parts[0]).trim();
    keyToInternal.set(exported, internal);
  }
  const returnItems = exportedKeys.map((k) => keyToInternal.get(k));
  const body = esmCode.slice(0, exportMatch.index).trim();

  const stripped = sourceCode.replace(IMPORT_RE, "");
  assertNoResidualEsm(stripped, resolveDir);
  const dirMatch = DIRECTIVE_BLOCK_RE.exec(stripped);
  const prologue = dirMatch ? dirMatch[0] : "";
  const rest = dirMatch ? stripped.slice(prologue.length) : stripped;

  const injected = `const [${localNames.join(", ")}] = (() => {\n${body}\nreturn [${returnItems.join(", ")}];\n})();\n`;
  return `${prologue}${injected}${rest}`;
}

export async function minifyLuciJs(
  sourceCode,
  { resolveDir, mangleToplevel = false } = {},
) {
  const inlined = resolveDir
    ? inlineResourceImports(sourceCode, resolveDir)
    : sourceCode;
  const result = await terserMinify(inlined, {
    parse: { bare_returns: true },
    compress: { directives: false, passes: 2, toplevel: mangleToplevel },
    mangle: { toplevel: mangleToplevel },
    format: { comments: false, beautify: false },
  });
  return result.code || inlined;
}
