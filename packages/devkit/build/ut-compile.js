/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Build-time ucode template (.ut) compiler for OpenWrt LuCI themes.
 *
 * Safety invariants (OpenWrt luci.mk SubstituteVersion & ucode parser):
 * 1. Preserves `{# PKG_VERSION #}` / `{# *PKG_VERSION *#}` verbatim.
 * 2. Never removes double quotes around `"{{ media }}/..."` or `"{{ resource }}/..."`.
 * 3. Respects `{%-` / `-%}` and `{#-` / `-#}` whitespace trim markers.
 * 4. Skips `<pre>` and `<textarea>` blocks completely.
 * 5. Runs Terser (`mangle.toplevel = false`) ONLY on pure static inline `<script>`
 *    blocks that contain zero ucode tags (`{%`, `{{`, `{#`).
 */
import { minify as terserMinify } from "terser";

const PKG_VER_COMMENT_RE = /^\{#-?\s*(?:\S+\s+)?PKG_VERSION\s*-?#\}$/;

/**
 * Strip JS-style comments (`// ...` and `/* ... *\/`) inside a ucode `{% ... %}`
 * code body using a character state machine that skips single quotes, double
 * quotes, template strings, and regex literals, then trims per-line indentation.
 */
export function compactUcodeCode(code) {
  let out = "";
  let i = 0;
  const len = code.length;
  let lastNonSpace = "";

  const regexAllowed = () =>
    !lastNonSpace || "=(,[!:?&|;{}~+-*/%^<>".includes(lastNonSpace);

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Strings: '...', "...", `...`
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = code[i];
        out += c;
        i++;
        if (c === "\\" && i < len) {
          out += code[i];
          i++;
          continue;
        }
        if (c === quote) break;
      }
      lastNonSpace = quote;
      continue;
    }

    // Line comment: // ...
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i++;
      continue;
    }

    // Block comment: /* ... */
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }

    // Regex literal: /.../flags
    if (ch === "/" && next !== "=" && regexAllowed()) {
      out += ch;
      i++;
      let inClass = false;
      while (i < len) {
        const c = code[i];
        out += c;
        i++;
        if (c === "\\" && i < len) {
          out += code[i];
          i++;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
      }
      lastNonSpace = "/";
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) lastNonSpace = ch;
    i++;
  }

  return out
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * Strip non-PKG_VERSION `{# ... #}` comments while honoring `{#-` and `-#}`.
 */
export function stripUcodeComments(source) {
  let result = "";
  let pos = 0;
  while (pos < source.length) {
    const start = source.indexOf("{#", pos);
    if (start < 0) {
      result += source.slice(pos);
      break;
    }
    const end = source.indexOf("#}", start + 2);
    if (end < 0) {
      result += source.slice(pos);
      break;
    }
    const rawComment = source.slice(start, end + 2);
    let before = source.slice(pos, start);
    if (PKG_VER_COMMENT_RE.test(rawComment)) {
      result += before + rawComment;
      pos = end + 2;
      continue;
    }
    const trimLeft = rawComment.startsWith("{#-");
    const trimRight = rawComment.endsWith("-#}");
    if (trimLeft) before = before.replace(/[ \t\r\n]+$/, "");
    result += before;
    pos = end + 2;
    if (trimRight) {
      while (pos < source.length && /[ \t\r\n]/.test(source[pos])) pos++;
    }
  }
  return result;
}

/**
 * Compile a single `.ut` template string into a compact production `.ut`.
 */
export async function compileUtTemplate(source, { filename = "template.ut" } = {}) {
  // 1. Strip ucode {# ... #} comments (preserving {# PKG_VERSION #})
  let text = stripUcodeComments(source);

  // 2. Strip HTML <!-- ... --> comments (preserving IE/conditional if any)
  text = text.replace(/<!--(?!\[if)[\s\S]*?-->/g, "");

  // 3. Compact {% ... %} ucode code blocks
  text = text.replace(/(\{%-?)([\s\S]*?)(-?%\})/g, (_full, open, body, close) => {
    const compacted = compactUcodeCode(body);
    if (!compacted) return "";
    const sep = compacted.includes("\n") ? "\n" : " ";
    return `${open}${sep}${compacted}${sep}${close}`;
  });

  // 4. Process inline <script>...</script> blocks
  const scriptRe = /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi;
  const parts = [];
  let lastIdx = 0;
  for (const m of text.matchAll(scriptRe)) {
    parts.push({ type: "html", value: text.slice(lastIdx, m.index) });
    parts.push({
      type: "script",
      open: m[1],
      body: m[2],
      close: m[3],
    });
    lastIdx = m.index + m[0].length;
  }
  parts.push({ type: "html", value: text.slice(lastIdx) });

  const compiledParts = [];
  for (const part of parts) {
    if (part.type === "script") {
      const hasUcode =
        part.body.includes("{%") ||
        part.body.includes("{{") ||
        part.body.includes("{#");
      if (!hasUcode && part.body.trim()) {
        const minified = await terserMinify(part.body, {
          compress: { passes: 2, toplevel: false },
          mangle: { toplevel: false },
          format: { comments: false, beautify: false },
        });
        compiledParts.push(`${part.open}${minified.code || part.body.trim()}${part.close}`);
      } else {
        const lines = part.body
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .join("\n");
        compiledParts.push(`${part.open}${lines}${part.close}`);
      }
      continue;
    }

    // HTML / template chunk: protect <pre> and <textarea> blocks verbatim
    const protectedRe = /(<(?:pre|textarea)\b[\s\S]*?<\/(?:pre|textarea)>)/gi;
    const subChunks = part.value.split(protectedRe);
    const cleanedHtml = subChunks
      .map((chunk, idx) => {
        if (idx % 2 === 1) return chunk; // Inside <pre> or <textarea>
        return chunk
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .join("\n");
      })
      .filter(Boolean)
      .join("\n");
    if (cleanedHtml) compiledParts.push(cleanedHtml);
  }

  const out = compiledParts.join("\n").trim() + "\n";

  // Verify SubstituteVersion contract survived if present in source
  if (source.includes("PKG_VERSION") && !/\{#\s*(?:\S+\s+)?PKG_VERSION\s*#\}/.test(out)) {
    throw new Error(`compileUtTemplate(${filename}): {# PKG_VERSION #} marker was corrupted`);
  }

  // Verify double-quoted "{{ media }}/..." and "{{ resource }}/..." asset URLs
  // required by OpenWrt luci.mk SubstituteVersion sed rule.
  const nonCodeHtml = out.replace(/\{#[\s\S]*?#\}|\{%[\s\S]*?%\}/g, "");
  if (
    /(?:href|src|content)\s*=\s*(?:'\{\{\s*(?:media|resource)\s*\}\}\/|\{\{\s*(?:media|resource)\s*\}\}\/)/.test(
      nonCodeHtml,
    )
  ) {
    throw new Error(
      `compileUtTemplate(${filename}): {{ media }} / {{ resource }} asset URL lost double quotes`,
    );
  }
  return out;
}
