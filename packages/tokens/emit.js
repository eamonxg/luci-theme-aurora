/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

// CSS emission building blocks (`@eamonxg/luci-theme-tokens/emit`) shared by
// theme token generators. `block` deliberately returns an UNCLOSED block --
// callers append structural extras before closing with "}".
export const kebab = (s) => s.replace(/_/g, "-");

export function block(selector, ...maps) {
  const lines = [];
  for (const m of maps)
    for (const [k, v] of Object.entries(m)) lines.push(`  --${kebab(k)}: ${v};`);
  return `${selector} {\n${lines.join("\n")}\n`;
}

export const themeColors = (keys) =>
  keys.map((k) => `  --color-${kebab(k)}: var(--${kebab(k)});`).join("\n");
