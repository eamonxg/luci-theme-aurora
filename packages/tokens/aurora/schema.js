/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */

// Canonical single source of truth (SSOT) for the Aurora v1 theme payload,
// asset size budgets, structural bounds, font roster, and shipped brand icons.
// Consumed by `@eamonxg/luci-theme-tokens`, `cloud/hub`, and
// `applications/luci-app-aurora-config` so router and cloud contracts cannot
// drift apart.

import { DEFAULTS } from "./defaults.js";
import { DERIVATIONS } from "./spec.js";
import { STRUCTURE } from "./structure.js";

export const SCHEMA_VERSION = 1;

export const COLOR_TOKENS = /* @__PURE__ */ Object.freeze([
  ...Object.keys(DEFAULTS.light),
  ...Object.keys(DERIVATIONS.light),
]);

export const COLOR_KEYS = /* @__PURE__ */ Object.freeze(
  COLOR_TOKENS.flatMap((token) => [`light_${token}`, `dark_${token}`]),
);

export const SWATCH_KEYS = /* @__PURE__ */ Object.freeze(["bg", "surface", "text", "brand"]);

export const PREVIEW_COLOR_KEYS = /* @__PURE__ */ Object.freeze([
  ...SWATCH_KEYS.map((key) => `light_${key}`),
  ...SWATCH_KEYS.map((key) => `dark_${key}`),
]);

export const TOOLBAR_MAX_ITEMS = 12;

export const TOOLBAR_ICON_KINDS = /* @__PURE__ */ Object.freeze(
  Array.from({ length: TOOLBAR_MAX_ITEMS }, (_, i) => `toolbar_icon_${i}`),
);

const TOOLBAR_ICON_KIND_SET = /* @__PURE__ */ new Set(TOOLBAR_ICON_KINDS);

export function isToolbarIconKind(kind) {
  return TOOLBAR_ICON_KIND_SET.has(kind);
}

export const BASE_ASSET_KINDS = /* @__PURE__ */ Object.freeze([
  "logo_svg",
  "favicon_png",
  "favicon_ico",
  "pwa_icon_192",
  "pwa_icon_512",
  "login_bg",
  "main_bg",
  "font_sans",
  "font_mono",
]);

export const ASSET_KINDS = /* @__PURE__ */ Object.freeze([
  ...BASE_ASSET_KINDS,
  ...TOOLBAR_ICON_KINDS,
]);

// 8 MiB for fonts and full-size images/wallpapers (matching Studio's picker cap),
// 256 KiB per 20px toolbar shortcut icon.
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8388608
export const FONT_ASSET_LIMIT = MAX_UPLOAD_BYTES;
export const OTHER_ASSET_LIMIT = MAX_UPLOAD_BYTES;
export const MAX_SHARED_IMAGE = OTHER_ASSET_LIMIT;
export const TOOLBAR_ICON_ASSET_LIMIT = 256 * 1024; // 262144
export const MAX_SHARED_TOOLBAR_ICON = TOOLBAR_ICON_ASSET_LIMIT;

export function assetSizeLimit(kind) {
  if (kind === "font_sans" || kind === "font_mono") return FONT_ASSET_LIMIT;
  if (isToolbarIconKind(kind)) return TOOLBAR_ICON_ASSET_LIMIT;
  return OTHER_ASSET_LIMIT;
}

export const ASSET_SIZE_LIMITS = /* @__PURE__ */ Object.freeze(
  Object.fromEntries(ASSET_KINDS.map((kind) => [kind, assetSizeLimit(kind)])),
);

export const MAX_PAYLOAD_JSON_LENGTH = 256 * 1024; // 262144

export const LAYOUT_KEYS = /* @__PURE__ */ Object.freeze([
  "nav_type",
  "struct_spacing",
  "struct_radius_base",
  "struct_content_width_centered",
  "toolbar_enabled",
]);

export const NAV_TYPES = /* @__PURE__ */ Object.freeze(["mega-menu", "dropdown", "sidebar"]);
export const BOOL01 = /* @__PURE__ */ Object.freeze(["0", "1"]);

export const STRUCT_BOUNDS = /* @__PURE__ */ Object.freeze({
  struct_spacing: Object.freeze({
    min: 0.05,
    max: 1,
    default: 0.25,
    step: 0.05,
    uiMax: 0.5,
    unit: "rem",
  }),
  struct_radius_base: Object.freeze({
    min: 0,
    max: 2,
    default: 0.5,
    step: 0.125,
    uiMax: 1.5,
    unit: "rem",
  }),
  struct_content_width_centered: Object.freeze({
    min: 40,
    max: 160,
    default: 80,
    step: 1,
    uiMin: 72,
    unit: "rem",
  }),
});

export const OPTIONAL_LAYOUT_KEYS = /* @__PURE__ */ Object.freeze([
  "struct_main_bg_alpha",
  "struct_main_bg_blur",
  "struct_main_bg_scrim",
  "struct_login_bg_alpha",
  "struct_login_bg_blur",
  "struct_login_bg_scrim",
]);

export const BG_TUNABLE_BOUNDS = /* @__PURE__ */ Object.freeze({
  struct_main_bg_alpha: Object.freeze({
    pattern: /^(\d{1,3})%$/,
    min: 50,
    max: 100,
    default: 67,
    unit: "%",
  }),
  struct_main_bg_blur: Object.freeze({
    pattern: /^(\d{1,3})px$/,
    min: 0,
    max: 40,
    default: 20,
    unit: "px",
  }),
  struct_main_bg_scrim: Object.freeze({
    pattern: /^(\d{1,3})%$/,
    min: 0,
    max: 70,
    default: 20,
    unit: "%",
  }),
  struct_login_bg_alpha: Object.freeze({
    pattern: /^(\d{1,3})%$/,
    min: 50,
    max: 100,
    default: 100,
    unit: "%",
  }),
  struct_login_bg_blur: Object.freeze({
    pattern: /^(\d{1,3})px$/,
    min: 0,
    max: 40,
    default: 0,
    unit: "px",
  }),
  struct_login_bg_scrim: Object.freeze({
    pattern: /^(\d{1,3})%$/,
    min: 0,
    max: 70,
    default: 0,
    unit: "%",
  }),
});

export const TYPOGRAPHY_KEYS = /* @__PURE__ */ Object.freeze([
  "font_sans",
  "font_mono",
  "struct_font_sans",
  "struct_font_mono",
]);

export const SANS_TAIL = STRUCTURE.font_sans;
export const MONO_TAIL = STRUCTURE.font_mono;

export const FONT_ROSTER = /* @__PURE__ */ Object.freeze([
  Object.freeze({
    slot: "sans",
    id: "default",
    label: "System UI",
    source: "Built-in",
    family: "",
    stack: SANS_TAIL,
  }),
  Object.freeze({
    slot: "sans",
    id: "system",
    label: "System Sans",
    source: "System",
    family: "",
    stack:
      'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
  }),
  Object.freeze({
    slot: "sans",
    id: "geist-sans",
    label: "Geist Sans",
    source: "Fontsource",
    family: "Geist Sans",
    stack: `"Geist Sans", ${SANS_TAIL}`,
    pkg: "geist-sans",
    version: "5.2.5",
    weights: Object.freeze([400, 500, 600, 700]),
  }),
  Object.freeze({
    slot: "sans",
    id: "nunito",
    label: "Nunito",
    source: "Fontsource",
    family: "Nunito",
    stack: `"Nunito", ${SANS_TAIL}`,
    pkg: "nunito",
    version: "5.2.7",
    weights: Object.freeze([400, 500, 600, 700]),
  }),
  Object.freeze({
    slot: "sans",
    id: "space-grotesk",
    label: "Space Grotesk",
    source: "Fontsource",
    family: "Space Grotesk",
    stack: `"Space Grotesk", ${SANS_TAIL}`,
    pkg: "space-grotesk",
    version: "5.2.10",
    weights: Object.freeze([400, 500, 600, 700]),
  }),
  Object.freeze({
    slot: "mono",
    id: "default",
    label: "System Mono",
    source: "Built-in",
    family: "",
    stack: MONO_TAIL,
  }),
  Object.freeze({
    slot: "mono",
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    source: "Fontsource",
    family: "JetBrains Mono",
    stack: `"JetBrains Mono", ${MONO_TAIL}`,
    pkg: "jetbrains-mono",
    version: "5.2.8",
    weights: Object.freeze([400, 700]),
  }),
  Object.freeze({
    slot: "mono",
    id: "maple-mono",
    label: "Maple Mono",
    source: "Fontsource",
    family: "Maple Mono",
    stack: `"Maple Mono", ${MONO_TAIL}`,
    pkg: "maple-mono",
    version: "5.2.6",
    weights: Object.freeze([400, 700]),
  }),
  Object.freeze({
    slot: "mono",
    id: "fira-code",
    label: "Fira Code",
    source: "Fontsource",
    family: "Fira Code",
    stack: `"Fira Code", ${MONO_TAIL}`,
    pkg: "fira-code",
    version: "5.2.7",
    weights: Object.freeze([400, 700]),
  }),
  Object.freeze({
    slot: "mono",
    id: "cascadia-code",
    label: "Cascadia Code",
    source: "Fontsource",
    family: "Cascadia Code",
    stack: `"Cascadia Code", ${MONO_TAIL}`,
    pkg: "cascadia-code",
    version: "5.2.3",
    weights: Object.freeze([400, 700]),
  }),
]);

export const FONT_SANS_TOKENS = /* @__PURE__ */ Object.freeze(
  FONT_ROSTER.filter((f) => f.slot === "sans").map((f) => f.id),
);

export const FONT_MONO_TOKENS = /* @__PURE__ */ Object.freeze(
  FONT_ROSTER.filter((f) => f.slot === "mono").map((f) => f.id),
);

export const FONT_STACK_MAX_LENGTH = 200;
export const FONT_STACK_PATTERN = /^[A-Za-z0-9 ,"'-]+$/;

const UTF8_ENCODER = /* @__PURE__ */ new TextEncoder();

export function utf8ByteLength(value) {
  return UTF8_ENCODER.encode(String(value ?? "")).byteLength;
}

// Canonical UTF-8 byte limits shared across browser inputs, Hub Worker
// validation, and BusyBox ash (`LC_ALL=C` `${#var}`) on OpenWrt routers.
export const NAME_MAX_BYTES = 60;
export const DESCRIPTION_MAX_BYTES = 500;
export const NICKNAME_MAX_BYTES = 40;
export const TOOLBAR_TITLE_MAX_BYTES = 30;
export const TOOLBAR_URL_MAX_BYTES = 200;
export const TOOLBAR_TITLE_MAX_LENGTH = TOOLBAR_TITLE_MAX_BYTES;
export const TOOLBAR_URL_MAX_LENGTH = TOOLBAR_URL_MAX_BYTES;
export const TOOLBAR_ICON_MAX_LENGTH = 64;
export const MAX_DRAFT_TOTAL_BYTES = 24 * 1024 * 1024; // 25165824

export const BUILTIN_PRESETS = /* @__PURE__ */ Object.freeze([
  Object.freeze({ id: "default", name: "Default", zh: "默认" }),
  Object.freeze({ id: "monochrome", name: "Monochrome", zh: "单色" }),
  Object.freeze({ id: "sage-green", name: "Sage Green", zh: "鼠尾草绿" }),
  Object.freeze({ id: "amber-sand", name: "Amber Sand", zh: "琥珀沙" }),
  Object.freeze({ id: "sky-blue", name: "Sky Blue", zh: "天蓝" }),
]);

export function parseFontPresetStacks(fontPresetsSource) {
  const table = { sans: new Map(), mono: new Map() };
  for (const line of String(fontPresetsSource ?? "").split("\n")) {
    const parts = line.split("|");
    if (parts[0] !== "font") continue;
    const [, slot, id, , , , stack] = parts;
    if (table[slot] && !table[slot].has(stack)) table[slot].set(stack, id);
  }
  return table;
}

export const HEX_COLOR_PATTERN =
  /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export const REM_PATTERN = /^(\d+(\.\d+)?)rem$/;
export const URL_PATTERN = /^(https?:\/\/|\/(?!\/))/;
export const ICON_PATTERN = /^[A-Za-z0-9._-]+$/;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export const THEME_SHIPPED_NAMES = /* @__PURE__ */ Object.freeze([
  "logo.svg",
  "favicon.ico",
  "app-icon-192x192.png",
  "app-icon-512x512.png",
  "apple-touch-icon.png",
  "network.svg",
  "overview.svg",
  "software.svg",
  "system.svg",
]);
