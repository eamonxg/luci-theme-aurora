// Entry for dist/aurora/tokens.global.js -- the self-contained browser-global
// build vendored by luci-app-aurora-config. Includes the CSS Color 4 OKLCH
// gamut-mapped micro-engine so no external color.global.js is required.
// Exposed as the global `AuroraTokens`.
import { MicroColor, toHex, toPickerHex } from "./color-core.js";
import { DERIVATIONS } from "./aurora/spec.js";
import { DEFAULTS } from "./aurora/defaults.js";
import { STRUCTURE } from "./aurora/structure.js";
import { resolveTokens } from "./aurora/index.js";

export const INPUTS = Object.keys(DEFAULTS.light);
export const DERIVED_KEYS = Object.keys(DERIVATIONS.light);
export { DERIVATIONS, DEFAULTS, STRUCTURE, toHex, toPickerHex };
export const Color = MicroColor;
export const resolve = resolveTokens;
