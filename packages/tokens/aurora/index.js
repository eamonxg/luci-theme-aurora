/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

// The Aurora theme model (`@eamonxg/luci-theme-tokens/aurora`): spec, defaults
// and structure, with the resolver pre-bound to Aurora's DERIVATIONS.
import { createResolver } from "../resolve.js";
import { DERIVATIONS } from "./spec.js";
import { DEFAULTS } from "./defaults.js";

export { DERIVATIONS, FIXED } from "./spec.js";
export { DEFAULTS } from "./defaults.js";
export { STRUCTURE, DERIVED_STRUCTURE, THEME_STRUCTURE } from "./structure.js";
export { PRESETS } from "./presets.js";
export * from "./schema.js";

export const resolveTokens = createResolver(DERIVATIONS);
export const resolveMode = (mode) => resolveTokens(mode, { ...DEFAULTS[mode] });
