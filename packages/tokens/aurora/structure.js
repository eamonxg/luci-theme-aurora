/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

/**
 * Structural (non-colour) design tokens: typography, spacing, content widths
 * and the corner-radius base.
 *
 * Colours are derived (spec.js walks DERIVATIONS over defaults.js); these are
 * flat literals a consuming theme emits alongside them. They live here rather
 * than inside a theme's generator so there is one definition to change.
 *
 * Deliberately NOT re-exported from global.js: the browser bundle vendored by
 * luci-app-aurora-config only needs the colour engine, so adding these would
 * grow dist/ for no consumer.
 */
export const STRUCTURE = {
  font_sans: '"Lato", ui-sans-serif, system-ui, sans-serif',
  font_mono: 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace',
  spacing: "0.25rem",

  /**
   * Cap for centred layouts: the content column stops growing here and the
   * remainder becomes symmetric gutters.
   *
   * Named for the shell it governs because it deliberately does NOT apply to
   * every shell. A sidebar layout is already asymmetric — its first column
   * acts as the margin — so honouring this there would shrink content twice
   * (viewport minus the sidebar, then clamped again and re-centred in what is
   * left) and leave the page visibly right-of-centre on a wide display. Those
   * shells run full-width instead and read no cap at all.
   */
  content_width_centered: "80rem",

  radius_base: "0.5rem",
};

/**
 * Tailwind `@theme inline` entries derived from the structural tokens above.
 * Keys are emitted as `--<key>`; values reference the flat tokens, so a
 * runtime override of `--radius-base` re-scales the whole radius ramp.
 *
 * Content widths are absent by design — consumers read those variables
 * directly (`max-w-(--content-width-centered)`) instead of going through a
 * generated utility.
 */
export const THEME_STRUCTURE = {
  "font-sans": "var(--font-sans)",
  "font-mono": "var(--font-mono)",
  spacing: "var(--spacing)",

  "radius-sm": "calc(var(--radius-base) * 0.25)",
  radius: "calc(var(--radius-base) * 0.5)",
  "radius-md": "calc(var(--radius-base) * 0.75)",
  "radius-lg": "var(--radius-base)",
  "radius-xl": "calc(var(--radius-base) * 1.5)",
  "radius-2xl": "calc(var(--radius-base) * 2)",
  "radius-3xl": "calc(var(--radius-base) * 3)",
  "radius-4xl": "calc(var(--radius-base) * 4)",
};
