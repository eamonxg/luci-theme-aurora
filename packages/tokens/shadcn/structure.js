/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

/**
 * Shadcn structural & scale tokens. Kept intentionally independent of Aurora's
 * scale (`radius-sm` in Shadcn is `0.5 * --radius-base` = 4px vs Aurora's 2px,
 * and `sidebar-shadcn.js` reads `--breakpoint-md` from `:root` via CSSOM).
 */
export const STRUCTURE = {
  font_sans:
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif',
  font_mono: 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace',
  spacing: "0.25rem",
  radius_base: "0.5rem",
  breakpoint_md: "48rem",
  ease_out: "cubic-bezier(0, 0, 0.2, 1)",
  shadow_sm:
    "0 1px 3px 0 oklch(0% 0 0 / 0.1), 0 1px 2px -1px oklch(0% 0 0 / 0.1)",
  shadow_lg:
    "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  shadow_xl:
    "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
  shadow_2xl: "0 25px 50px -12px rgb(0 0 0 / 0.25)",
};

export const DERIVED_STRUCTURE = {
  "sidebar-fg": "var(--sidebar-foreground)",
  "terminal-fg": "var(--terminal-foreground)",
  "radius-sm": "calc(var(--radius-base) * 0.5)",
  radius: "calc(var(--radius-base) * 0.5)",
  "radius-md": "calc(var(--radius-base) * 0.75)",
  "radius-lg": "var(--radius-base)",
  "radius-xl": "calc(var(--radius-base) * 1.5)",
};
