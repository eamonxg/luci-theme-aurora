/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

/**
 * Structural (non-colour) design tokens: typography, spacing, content widths
 * and the corner-radius base.
 */
export const STRUCTURE = {
  font_sans:
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif',
  font_mono: 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace',
  spacing: "0.25rem",

  /**
   * Cap for centred layouts: the content column stops growing here and the
   * remainder becomes symmetric gutters. Asymmetric shells (sidebar layouts)
   * run full-width and read no cap.
   */
  content_width_centered: "80rem",

  radius_base: "0.5rem",
};

/**
 * Derived `:root` scale variables computed from the flat structural & shadow
 * tokens above. Runtime overrides of `--radius-base` rescale the full radius
 * ramp automatically. Self-referential keys (`--spacing: var(--spacing)`) are
 * strictly excluded to prevent cyclic CSS custom properties on `:root`.
 */
export const DERIVED_STRUCTURE = {
  "radius-sm": "calc(var(--radius-base) * 0.25)",
  radius: "calc(var(--radius-base) * 0.5)",
  "radius-md": "calc(var(--radius-base) * 0.75)",
  "radius-lg": "var(--radius-base)",
  "radius-xl": "calc(var(--radius-base) * 1.5)",
  "radius-2xl": "calc(var(--radius-base) * 2)",
  "radius-3xl": "calc(var(--radius-base) * 3)",
  "radius-4xl": "calc(var(--radius-base) * 4)",
  "shadow-sm": "var(--app-shadow-sm)",
  "shadow-md": "var(--app-shadow-md)",
  "shadow-lg": "var(--app-shadow-md)",
  "shadow-xl": "var(--app-shadow-lg)",
  "shadow-2xl": "var(--app-shadow-lg)",
};

// Retained alias for downstream callers inspecting the derived scale map.
export const THEME_STRUCTURE = DERIVED_STRUCTURE;
