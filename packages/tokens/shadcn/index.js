/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

// The Shadcn theme model (`@eamonxg/luci-theme-tokens/shadcn`).
import { alpha, toOklch } from "../operators.js";
import { createResolver } from "../resolve.js";
import { DERIVATIONS, ALPHAS } from "./spec.js";
import { DEFAULTS } from "./defaults.js";

export { DERIVATIONS, ALPHAS } from "./spec.js";
export { DEFAULTS } from "./defaults.js";
export { STRUCTURE, DERIVED_STRUCTURE } from "./structure.js";

export const resolveTokens = createResolver(DERIVATIONS);
export const resolveMode = (mode) => resolveTokens(mode, { ...DEFAULTS[mode] });

const snake = (s) => s.replace(/-/g, "_");

export function resolveAlphaTokens(resolved) {
  const out = {};
  for (const [base, list] of Object.entries(ALPHAS)) {
    const val = resolved[snake(base)];
    if (val === undefined) throw new Error(`ALPHAS base not resolved: ${base}`);
    for (const pct of list) {
      out[`${base}-a${pct}`] = toOklch(alpha(val, pct / 100));
    }
  }
  return out;
}
