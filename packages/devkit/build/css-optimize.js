/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Shared LightningCSS optimizer, private custom-property AST mangler,
 * dead custom-property pruner, SVG Data-URI compactor, and zero-Tailwind /
 * zero-unresolved-var() integrity verifier.
 */
import browserslist from "browserslist";
import { browserslistToTargets, Features, transform } from "lightningcss";

export const BROWSER_FLOOR =
  "chrome >= 120, edge >= 120, firefox >= 128, safari >= 17.2, ios_saf >= 17.2";

export const LIGHTNINGCSS_TARGETS = browserslistToTargets(
  browserslist(BROWSER_FLOOR),
);

const PRIVATE_VAR_RE = /^--_(?:au|sh)-[a-z0-9-]+$/;
const SHORT_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function shortVarName(index) {
  let n = index;
  let out = "";
  do {
    out = SHORT_ALPHABET[n % SHORT_ALPHABET.length] + out;
    n = Math.floor(n / SHORT_ALPHABET.length) - 1;
  } while (n >= 0);
  return `--_${out}`;
}

/**
 * Compact inline data:image/svg+xml URLs (run AFTER LightningCSS so `%20`
 * and redundant Lucide/Tabler SVG attributes stay stripped) and hoist any
 * repeated SVG data-URI (`count >= 2`) into a short `:root` custom property.
 */
export function compactSvgDataUris(
  css,
  { hoistDuplicates = true, varPrefix = "--_i" } = {},
) {
  const uriCounts = new Map();
  let compacted = css.replace(
    /url\("data:image\/svg\+xml,([^"]+)"\)|url\('data:image\/svg\+xml,([^']+)'\)/gi,
    (_full, dqBody, sqBody) => {
      const quote = dqBody !== undefined ? '"' : "'";
      const body = dqBody ?? sqBody;
      let cleaned = body
        .replace(/%20/g, " ")
        .replace(/%27/g, "'")
        .replace(/%2f/gi, "/")
        .replace(/%3a/gi, ":")
        .replace(/%2c/gi, ",")
        .replace(/%3d/gi, "=")
        .replace(/\s*class='[^']*'/gi, "")
        .replace(/(?:\s+(?:width|height)='[\d.]+')+(?=\s+viewBox=|\s*%(?:3e|3E))/gi, "")
        .replace(/\s{2,}/g, " ")
        .replace(/%3e\s+%3c/gi, "%3e%3c")
        .replace(/\s+%3e/gi, "%3e")
        .replace(/\s+\/%3e/gi, "/%3e")
        .trim();
      if (quote === "'") cleaned = cleaned.replace(/'/g, "%27");
      const out = `url(${quote}data:image/svg+xml,${cleaned}${quote})`;
      uriCounts.set(out, (uriCounts.get(out) ?? 0) + 1);
      return out;
    },
  );

  if (!hoistDuplicates) return compacted;

  const hoisted = [];
  let idx = 0;
  for (const [uri, count] of uriCounts.entries()) {
    // Hoisting pays off once `count * len > len + count * 11 + 12`
    if (count >= 2 && uri.length > 40) {
      const varName = `${varPrefix}${idx++}`;
      hoisted.push(`${varName}:${uri}`);
      compacted = compacted.split(uri).join(`var(${varName})`);
    }
  }
  if (hoisted.length > 0) {
    const rootIdx = compacted.indexOf(":root{");
    if (rootIdx !== -1) {
      const insertAt = rootIdx + ":root{".length;
      compacted =
        compacted.slice(0, insertAt) +
        hoisted.join(";") +
        ";" +
        compacted.slice(insertAt);
    } else {
      compacted = `:root{${hoisted.join(";")}}` + compacted;
    }
  }
  return compacted;
}

/**
 * Replace CSS block comments outside quoted string literals with equal-length
 * spaces so character offsets align 1-to-1 with the original stylesheet while
 * comments after `{` / `;` never hide declarations or `var(--*)` references.
 */
function maskCssComments(css) {
  return css.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\//g,
    (tok) => (tok.startsWith("/*") ? " ".repeat(tok.length) : tok),
  );
}

/** Extract all `var(--name)` references in a CSS string (ignoring comments). */
export function extractVarReferences(css) {
  const refs = new Set();
  for (const m of maskCssComments(css).matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) {
    refs.add(m[1]);
  }
  return refs;
}

/**
 * Prune unreachable CSS custom-property declarations (`--foo: ...`) and
 * `@property --foo { ... }` blocks, following `--a: var(--b)` transitive chains
 * from normal property roots + `keepVars`.
 */
export function pruneUnusedCustomProperties(css, keepVars = new Set()) {
  const masked = maskCssComments(css);
  const VALUE = `(?:"[^"]*"|'[^']*'|[^;{}"'])*`;
  const declRe = new RegExp(
    `(?<=[{;])[ \\t\\r\\n]*(--[\\w-]+|[a-zA-Z-]+)\\s*:(${VALUE})`,
    "g",
  );
  const roots = new Set(keepVars);
  const edges = new Map();

  for (const [, name, value] of masked.matchAll(declRe)) {
    const refs = [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
    if (!name.startsWith("--")) {
      for (const r of refs) roots.add(r);
    } else {
      const set = edges.get(name) ?? new Set();
      for (const r of refs) set.add(r);
      edges.set(name, set);
    }
  }

  const alive = new Set(roots);
  const stack = [...roots];
  while (stack.length) {
    const cur = stack.pop();
    for (const dep of edges.get(cur) ?? []) {
      if (!alive.has(dep)) {
        alive.add(dep);
        stack.push(dep);
      }
    }
  }

  const deadSpans = [];
  const customDeclRe = new RegExp(
    `(?<=[{;])[ \\t\\r\\n]*(--[\\w-]+)\\s*:${VALUE};?`,
    "g",
  );
  for (const m of masked.matchAll(customDeclRe)) {
    if (!alive.has(m[1])) {
      deadSpans.push([m.index, m.index + m[0].length]);
    }
  }
  let pruned = css;
  if (deadSpans.length > 0) {
    const parts = [];
    let cursor = 0;
    for (const [start, end] of deadSpans) {
      if (start > cursor) parts.push(css.slice(cursor, start));
      cursor = end;
    }
    if (cursor < css.length) parts.push(css.slice(cursor));
    pruned = parts.join("");
  }

  return pruned.replace(/@property\s+(--[\w-]+)\s*\{[^{}]*\}/g, (rule, name) =>
    alive.has(name) ? rule : "",
  );
}

/**
 * Optimize a built CSS stylesheet with LightningCSS:
 * 1. Optional dead-variable pruning (`pruneVars: true`)
 * 2. Closed private `--_au-*` / `--_sh-*` AST mangling (protected against `protectedVars`)
 * 3. SVG Data-URI whitespace compaction
 * 4. Final LightningCSS minification + integrity gate
 */
export function optimizeCss(
  cssInput,
  {
    filename = "style.css",
    pruneVars = false,
    keepVars = new Set(),
    protectedVars = new Set(),
    allowedExternalVars = new Set(),
    externalRenameMap = null,
    onRenameMap = null,
    svgVarPrefix = "--_i",
    manglePrivateVars = true,
    verifyIntegrity = true,
  } = {},
) {
  let css = typeof cssInput === "string" ? cssInput : cssInput.toString("utf8");

  // Expand @custom-media only if still present (avoids double-prefixing when Vite already transformed)
  if (css.includes("@custom-media")) {
    const pre = transform({
      filename,
      code: Buffer.from(css),
      minify: true,
      drafts: { customMedia: true },
    });
    css = Buffer.from(pre.code).toString("utf8");
  }

  if (pruneVars) {
    css = pruneUnusedCustomProperties(css, keepVars);
  }

  // Collect private custom properties (--_au-* / --_sh-*) sorted by frequency,
  // reusing `externalRenameMap` entries (e.g. from main.css) when compiling patches.
  let renameMap = null;
  if (manglePrivateVars) {
    const counts = new Map();
    for (const m of css.matchAll(/--_(?:au|sh)-[a-z0-9-]+/g)) {
      const id = m[0];
      if (protectedVars.has(id)) {
        throw new Error(
          `optimizeCss(${filename}): protected variable "${id}" matches private prefix`,
        );
      }
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if (counts.size > 0 || (externalRenameMap && externalRenameMap.size > 0)) {
      renameMap = externalRenameMap ? new Map(externalRenameMap) : new Map();
      const usedShortNames = new Set(renameMap.values());
      const sorted = [...counts.entries()]
        .filter(([k]) => !renameMap.has(k))
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([k]) => k);
      let nextIdx = 0;
      for (const orig of sorted) {
        let candidate = shortVarName(nextIdx++);
        while (usedShortNames.has(candidate)) {
          candidate = shortVarName(nextIdx++);
        }
        renameMap.set(orig, candidate);
        usedShortNames.add(candidate);
      }
    }
  }
  if (typeof onRenameMap === "function") {
    onRenameMap(renameMap ?? new Map());
  }

  const result = transform({
    filename,
    code: Buffer.from(css),
    minify: true,
    targets: LIGHTNINGCSS_TARGETS,
    exclude: Features.LightDark,
    drafts: { customMedia: true },
    visitor: renameMap
      ? {
          DashedIdent(ident) {
            return renameMap.get(ident);
          },
        }
      : undefined,
  });

  const out = compactSvgDataUris(
    Buffer.from(result.code)
      .toString("utf8")
      .replace(/(-webkit-[a-z-]+:[^;{}]+;)\1+/g, "$1"),
    { varPrefix: svgVarPrefix },
  );
  if (verifyIntegrity) {
    const nonPrivateKeep = [...keepVars].filter((v) => !PRIVATE_VAR_RE.test(v));
    verifyCssOutput(out, {
      filename,
      allowedExternalVars: new Set([
        ...nonPrivateKeep,
        ...protectedVars,
        ...allowedExternalVars,
        ...(externalRenameMap ? externalRenameMap.values() : []),
      ]),
    });
  }
  return out;
}

/**
 * Verify zero Tailwind residue and zero unreferenced/typo `var(--foo)` without fallback.
 */
export function verifyCssOutput(
  css,
  { filename = "style.css", allowedExternalVars = new Set() } = {},
) {
  const forbidden = [
    ["@apply", /@apply\b/],
    ["@theme", /@theme\b/],
    ["@tailwind", /@tailwind\b/],
    ["--tw-*", /--tw-[a-z0-9-]+/i],
  ];
  for (const [label, re] of forbidden) {
    if (re.test(css)) {
      throw new Error(`CSS integrity failure in ${filename}: forbidden ${label} residue`);
    }
  }

  // Collect all declared custom properties in this file
  const declared = new Set();
  for (const m of css.matchAll(/(?<=[{;\s])(--[A-Za-z0-9_-]+)\s*:/g)) {
    declared.add(m[1]);
  }

  // Check bare var(--foo) calls without fallback comma
  const unresolved = [];
  for (const m of css.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*([,)])/g)) {
    const [, name, sep] = m;
    if (sep === ")" && !declared.has(name) && !allowedExternalVars.has(name)) {
      unresolved.push(name);
    }
  }
  if (unresolved.length > 0) {
    const uniq = [...new Set(unresolved)];
    throw new Error(
      `CSS integrity failure in ${filename}: unresolved var() without fallback: ${uniq.join(", ")}`,
    );
  }
}
