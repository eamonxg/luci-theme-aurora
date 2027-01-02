/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * State-machine comment & indentation stripper for OpenWrt POSIX ash/sh scripts
 * (e.g. .dev/src/rpcd/luci.aurora -> root/usr/libexec/rpcd/luci.aurora).
 *
 * Safely skips:
 * - Line 1 shebang (#!/bin/sh) and top Copyright/License header comments
 * - Heredoc bodies (<<EOF, <<-EOF, <<'EOF', <<"EOF", <<\EOF) verbatim
 * - Multiline single-quoted ('...', including embedded awk/sed programs) and
 *   double-quoted ("...") strings
 * - Backslash-continued lines
 * Validates output syntax with `sh -n`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Scan a single shell line from `initialState` (`null | "'" | '"'`):
 * returns `{ endState, heredocDelimiter, continued }`.
 */
function scanShellLine(line, initialState) {
  let quote = initialState;
  let heredocDelimiter = null;
  let i = 0;
  const len = line.length;

  while (i < len) {
    const ch = line[i];

    if (quote === "'") {
      if (ch === "'") quote = null;
      i++;
      continue;
    }

    if (quote === '"') {
      if (ch === "\\" && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === '"') quote = null;
      i++;
      continue;
    }

    // Unquoted context
    if (ch === "\\" && i + 1 < len) {
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i++;
      continue;
    }
    // Unquoted `#` starts a shell comment to end-of-line (only at start or after whitespace/operator)
    if (ch === "#" && (i === 0 || /[ \t;&|()]/.test(line[i - 1]))) {
      return { endState: null, heredocDelimiter, continued: false };
    }
    // Detect heredoc operator << or <<- (but not <<<)
    if (ch === "<" && line[i + 1] === "<" && line[i + 2] !== "<") {
      let j = i + 2;
      const stripTabs = line[j] === "-";
      if (stripTabs) j++;
      while (j < len && (line[j] === " " || line[j] === "\t")) j++;
      let delim = "";
      while (j < len && !/[ \t;&|<>()#]/.test(line[j])) {
        if (line[j] === "'" || line[j] === '"' || line[j] === "\\") {
          j++;
          continue;
        }
        delim += line[j];
        j++;
      }
      if (delim) {
        heredocDelimiter = { delim, stripTabs };
      }
      i = j;
      continue;
    }
    i++;
  }

  // Trailing unescaped backslash continues the line
  let backslashes = 0;
  for (let k = len - 1; k >= 0 && line[k] === "\\"; k--) backslashes++;
  const continued = quote === null && backslashes % 2 === 1;

  return { endState: quote, heredocDelimiter, continued };
}

export function stripShellScript(source, { validate = true } = {}) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out = [];

  let idx = 0;
  // Preserve shebang + initial license/copyright comment block
  if (lines[0]?.startsWith("#!")) {
    out.push(lines[0]);
    idx = 1;
    let keptHeader = false;
    while (idx < lines.length) {
      const l = lines[idx];
      if (l.trim() === "" && !keptHeader) {
        idx++;
        continue;
      }
      if (/^\s*#\s*(?:Copyright|Licensed|SPDX-License-Identifier)/i.test(l)) {
        out.push(l.trim());
        keptHeader = true;
        idx++;
        continue;
      }
      if (keptHeader && /^\s*#/.test(l) && /Apache|License|eamonxg/i.test(l)) {
        out.push(l.trim());
        idx++;
        continue;
      }
      break;
    }
  }

  let quoteState = null;
  let heredoc = null;
  let prevContinued = false;

  for (; idx < lines.length; idx++) {
    const rawLine = lines[idx];

    // Inside a heredoc body: emit 100% verbatim until exact closing delimiter
    if (heredoc) {
      out.push(rawLine);
      const candidate = heredoc.stripTabs ? rawLine.replace(/^\t+/, "") : rawLine;
      if (candidate === heredoc.delim) {
        heredoc = null;
      }
      continue;
    }

    // Inside multiline quote or line continuation: preserve line verbatim!
    if (quoteState !== null || prevContinued) {
      out.push(rawLine);
      const scan = scanShellLine(rawLine, quoteState);
      quoteState = scan.endState;
      if (scan.heredocDelimiter) heredoc = scan.heredocDelimiter;
      prevContinued = scan.continued;
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const scan = scanShellLine(rawLine, null);
    out.push(rawLine);
    quoteState = scan.endState;
    if (scan.heredocDelimiter) heredoc = scan.heredocDelimiter;
    prevContinued = scan.continued;
  }

  const result = out.join("\n") + "\n";

  if (validate) {
    const dir = mkdtempSync(join(tmpdir(), "shell-strip-"));
    const tmpFile = join(dir, "script.sh");
    try {
      writeFileSync(tmpFile, result, "utf8");
      execFileSync("/bin/sh", ["-n", tmpFile], { stdio: "pipe" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  return result;
}
