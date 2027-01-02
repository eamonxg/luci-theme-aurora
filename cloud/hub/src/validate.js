import { HttpError } from "./auth.js";
import {
  ASSET_KINDS,
  ASSET_SIZE_LIMITS,
  BG_TUNABLE_BOUNDS as MAIN_BG_BOUNDS,
  BOOL01,
  COLOR_KEYS,
  COLOR_TOKENS,
  DESCRIPTION_MAX_BYTES,
  FONT_MONO_TOKENS,
  FONT_SANS_TOKENS,
  FONT_STACK_MAX_LENGTH,
  FONT_STACK_PATTERN,
  HEX_COLOR_PATTERN,
  ICON_PATTERN,
  LAYOUT_KEYS,
  MAX_PAYLOAD_JSON_LENGTH,
  NAME_MAX_BYTES,
  NAV_TYPES,
  NICKNAME_MAX_BYTES,
  OPTIONAL_LAYOUT_KEYS,
  REM_PATTERN,
  SCHEMA_VERSION,
  SHA256_PATTERN,
  STRUCT_BOUNDS,
  TOOLBAR_ICON_MAX_LENGTH,
  TOOLBAR_MAX_ITEMS,
  TOOLBAR_TITLE_MAX_BYTES,
  TOOLBAR_URL_MAX_BYTES,
  TYPOGRAPHY_KEYS,
  URL_PATTERN,
  utf8ByteLength,
} from "@eamonxg/luci-theme-tokens/aurora/schema";

export {
  ASSET_KINDS,
  ASSET_SIZE_LIMITS,
  COLOR_TOKENS,
  DESCRIPTION_MAX_BYTES,
  NAME_MAX_BYTES,
  NICKNAME_MAX_BYTES,
  SCHEMA_VERSION,
  TOOLBAR_TITLE_MAX_BYTES,
  TOOLBAR_URL_MAX_BYTES,
  utf8ByteLength,
};

const TOOLBAR_ITEM_KEYS = new Set(["title", "url", "icon", "enabled"]);
const TOOLBAR_REQUIRED_KEYS = ["title", "url", "enabled"];

const ASSETS_MAX_ITEMS = ASSET_KINDS.length;
const ASSET_ITEM_KEYS = new Set(["kind", "sha256", "size"]);
const ASSET_REQUIRED_KEYS = ["kind", "sha256", "size"];

const TOP_LEVEL_KEYS = new Set([
  "schema", "theme", "colors", "layout", "typography", "toolbar", "assets",
]);

// Global constraint: strip U+0000-U+001F and U+007F before use.
const CONTROL_CHARS_PATTERN = new RegExp("[\u0000-\u001F\u007F]", "g");
// Markdown is line-based: tab and line feed stay, which is also what the
// client renderer keeps.
const MARKDOWN_CONTROL_CHARS_PATTERN = new RegExp("[\u0000-\u0008\u000B-\u001F\u007F]", "g");

// ---------------------------------------------------------------------------
// Error helpers
// ---------------------------------------------------------------------------

function badSchema(message = "Payload violates the v1 schema.") {
  return new HttpError(400, "bad_schema", message);
}
function unknownField(message = "Unknown field in payload.") {
  return new HttpError(400, "unknown_field", message);
}
function unknownTheme(message = "Unknown theme.") {
  return new HttpError(400, "unknown_theme", message);
}
function badColors(message = "Invalid colors.") {
  return new HttpError(400, "bad_colors", message);
}
function badLayout(message = "Invalid layout.") {
  return new HttpError(400, "bad_layout", message);
}
function badTypography(message = "Invalid typography.") {
  return new HttpError(400, "bad_typography", message);
}
function badToolbar(message = "Invalid toolbar.") {
  return new HttpError(400, "bad_toolbar", message);
}
function badAssets(message = "Invalid assets.") {
  return new HttpError(400, "bad_assets", message);
}
function badMeta(message = "Invalid metadata.") {
  return new HttpError(400, "bad_meta", message);
}

// ---------------------------------------------------------------------------
// Text cleaning (Global Constraints: strip control chars, NFC normalize)
// ---------------------------------------------------------------------------

export function cleanText(value, makeError, controlChars = CONTROL_CHARS_PATTERN) {
  if (typeof value !== "string") throw makeError();
  return value.replace(controlChars, "").normalize("NFC");
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(obj, expectedKeys) {
  const keys = Object.keys(obj);
  if (keys.length !== expectedKeys.length) return false;
  return expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(obj, key));
}

function parseRem(value) {
  if (typeof value !== "string") return null;
  const match = REM_PATTERN.exec(value);
  if (!match) return null;
  return Number(match[1]);
}

// ---------------------------------------------------------------------------
// Section validators
// ---------------------------------------------------------------------------

function validateColors(colors) {
  if (!isPlainObject(colors)) throw badColors();
  if (Object.keys(colors).length !== COLOR_KEYS.length) throw badColors();

  const cleaned = {};
  for (const key of COLOR_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(colors, key)) throw badColors();
    const value = colors[key];
    if (typeof value !== "string" || !HEX_COLOR_PATTERN.test(value)) throw badColors();
    cleaned[key] = value.toLowerCase();
  }
  return cleaned;
}

function validateLayout(layout) {
  if (!isPlainObject(layout)) throw badLayout();
  for (const key of Object.keys(layout)) {
    if (!LAYOUT_KEYS.includes(key) && !OPTIONAL_LAYOUT_KEYS.includes(key)) throw badLayout();
  }
  for (const key of LAYOUT_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(layout, key)) throw badLayout();
  }

  const { nav_type, struct_spacing, struct_radius_base, struct_content_width_centered, toolbar_enabled } = layout;

  if (!NAV_TYPES.includes(nav_type)) throw badLayout();

  const spacing = parseRem(struct_spacing);
  if (
    spacing === null ||
    spacing < STRUCT_BOUNDS.struct_spacing.min ||
    spacing > STRUCT_BOUNDS.struct_spacing.max
  ) {
    throw badLayout();
  }

  const radius = parseRem(struct_radius_base);
  if (
    radius === null ||
    radius < STRUCT_BOUNDS.struct_radius_base.min ||
    radius > STRUCT_BOUNDS.struct_radius_base.max
  ) {
    throw badLayout();
  }

  const width = parseRem(struct_content_width_centered);
  if (
    width === null ||
    width < STRUCT_BOUNDS.struct_content_width_centered.min ||
    width > STRUCT_BOUNDS.struct_content_width_centered.max
  ) {
    throw badLayout();
  }

  if (!BOOL01.includes(toolbar_enabled)) throw badLayout();

  const cleaned = { nav_type, struct_spacing, struct_radius_base, struct_content_width_centered, toolbar_enabled };

  for (const key of OPTIONAL_LAYOUT_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(layout, key)) continue;
    const value = layout[key];
    if (typeof value !== "string") throw badLayout();
    const { pattern, min, max } = MAIN_BG_BOUNDS[key];
    const match = pattern.exec(value);
    if (!match) throw badLayout();
    const n = Number(match[1]);
    if (n < min || n > max) throw badLayout();
    cleaned[key] = value;
  }

  return cleaned;
}

function validateTypography(typography) {
  if (!isPlainObject(typography)) throw badTypography();
  if (!hasExactKeys(typography, TYPOGRAPHY_KEYS)) throw badTypography();

  const { font_sans, font_mono, struct_font_sans, struct_font_mono } = typography;

  if (!FONT_SANS_TOKENS.includes(font_sans)) throw badTypography();
  if (!FONT_MONO_TOKENS.includes(font_mono)) throw badTypography();

  const cleanedSans = cleanText(struct_font_sans, badTypography);
  if (cleanedSans.length > FONT_STACK_MAX_LENGTH || !FONT_STACK_PATTERN.test(cleanedSans)) throw badTypography();

  const cleanedMono = cleanText(struct_font_mono, badTypography);
  if (cleanedMono.length > FONT_STACK_MAX_LENGTH || !FONT_STACK_PATTERN.test(cleanedMono)) throw badTypography();

  return {
    font_sans,
    font_mono,
    struct_font_sans: cleanedSans,
    struct_font_mono: cleanedMono,
  };
}

function validateToolbarItem(item) {
  if (!isPlainObject(item)) throw badToolbar();
  for (const key of Object.keys(item)) {
    if (!TOOLBAR_ITEM_KEYS.has(key)) throw badToolbar();
  }
  for (const key of TOOLBAR_REQUIRED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(item, key)) throw badToolbar();
  }

  const title = cleanText(item.title, badToolbar).trim();
  const titleBytes = utf8ByteLength(title);
  if (titleBytes < 1 || titleBytes > TOOLBAR_TITLE_MAX_BYTES) throw badToolbar();

  const url = cleanText(item.url, badToolbar);
  if (utf8ByteLength(url) > TOOLBAR_URL_MAX_BYTES || !URL_PATTERN.test(url)) throw badToolbar();

  if (!BOOL01.includes(item.enabled)) throw badToolbar();

  const cleaned = { title, url, enabled: item.enabled };

  if (Object.prototype.hasOwnProperty.call(item, "icon")) {
    const icon = cleanText(item.icon, badToolbar);
    if (icon.length > TOOLBAR_ICON_MAX_LENGTH || !ICON_PATTERN.test(icon)) throw badToolbar();
    cleaned.icon = icon;
  }

  return cleaned;
}

function validateToolbar(toolbar) {
  if (!Array.isArray(toolbar)) throw badToolbar();
  if (toolbar.length > TOOLBAR_MAX_ITEMS) throw badToolbar();
  return toolbar.map(validateToolbarItem);
}

function validateAssetItem(item, seenKinds) {
  if (!isPlainObject(item)) throw badAssets();
  for (const key of Object.keys(item)) {
    if (!ASSET_ITEM_KEYS.has(key)) throw badAssets();
  }
  for (const key of ASSET_REQUIRED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(item, key)) throw badAssets();
  }

  const { kind, sha256, size } = item;

  if (!ASSET_KINDS.includes(kind)) throw badAssets();
  if (seenKinds.has(kind)) throw badAssets();
  seenKinds.add(kind);

  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) throw badAssets();

  if (!Number.isInteger(size) || size <= 0) throw badAssets();

  // Oversize gets its own code and a message that names the slot, the size
  // and the limit. It is the one bad-assets case a sharer can actually act
  // on, and it is decided here -- from the manifest, before a single byte
  // moves -- so the router can say "your main background is 3.4 MB, the
  // limit is 2 MB" instead of failing halfway through the upload loop with a
  // generic error, or (worse) uploading fine and dying unapprovably at
  // review.
  if (size > ASSET_SIZE_LIMITS[kind]) {
    throw new HttpError(
      413,
      "asset_too_large",
      `Asset ${kind} is ${size} bytes, over the ${ASSET_SIZE_LIMITS[kind]} byte limit.`
    );
  }

  return { kind, sha256, size };
}

function validateAssets(assets) {
  if (!Array.isArray(assets)) throw badAssets();
  if (assets.length > ASSETS_MAX_ITEMS) throw badAssets();
  const seen = new Set();
  return assets.map((item) => validateAssetItem(item, seen));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function validatePayload(payload) {
  // A non-object payload is rejected on its own terms — before we even try
  // to size it — so the error message matches the actual reason instead of
  // misreporting an oversized-payload error for e.g. `undefined`.
  if (!isPlainObject(payload)) {
    throw badSchema("Payload must be an object.");
  }

  let serialized;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    throw badSchema("Payload is not JSON-serializable.");
  }

  // Size pre-check, before any deep walk.
  if (typeof serialized !== "string" || serialized.length > MAX_PAYLOAD_JSON_LENGTH) {
    throw badSchema("Payload exceeds the maximum size.");
  }

  for (const key of Object.keys(payload)) {
    if (!TOP_LEVEL_KEYS.has(key)) throw unknownField(`Unknown field: ${key}`);
  }

  if (payload.schema !== SCHEMA_VERSION) throw badSchema(`schema must be ${SCHEMA_VERSION}.`);
  if (payload.theme !== "aurora") throw unknownTheme("theme must be aurora.");

  const colors = validateColors(payload.colors);
  const layout = validateLayout(payload.layout);
  const typography = validateTypography(payload.typography);
  // `toolbar`/`assets` default to [] only when the key is truly absent.
  // An explicit `null` (or any other non-array value) must still fail the
  // section's own array check — it must not be silently coalesced away.
  const toolbar = validateToolbar(sectionOrEmpty(payload, "toolbar"));
  const assets = validateAssets(sectionOrEmpty(payload, "assets"));

  return { schema: SCHEMA_VERSION, theme: "aurora", colors, layout, typography, toolbar, assets };
}

function sectionOrEmpty(payload, key) {
  return Object.prototype.hasOwnProperty.call(payload, key) ? payload[key] : [];
}

// Signing is an account property, resolved by JOIN at read time -- it is not
// a publish parameter, so no author is accepted here. An older client that
// still sends one is not an error: unknown keys are simply not read.
export function validateMeta({ name, description } = {}) {
  if (typeof name !== "string") throw badMeta("name is required.");
  const cleanedName = cleanText(name, badMeta).trim();
  const nameBytes = utf8ByteLength(cleanedName);
  if (nameBytes < 1 || nameBytes > NAME_MAX_BYTES) {
    throw badMeta(`name must be 1-${NAME_MAX_BYTES} UTF-8 bytes.`);
  }

  const rawDescription = description ?? "";
  if (typeof rawDescription !== "string") throw badMeta("description must be a string.");
  const cleanedDescription = cleanText(rawDescription, badMeta);
  if (utf8ByteLength(cleanedDescription) > DESCRIPTION_MAX_BYTES) {
    throw badMeta(`description must be at most ${DESCRIPTION_MAX_BYTES} UTF-8 bytes.`);
  }

  return { name: cleanedName, description: cleanedDescription };
}

export const NICKNAME_MAX = NICKNAME_MAX_BYTES;

// The trim is load-bearing: cleanText only strips control characters and
// NFC-normalizes, so without it "Eamon " and "Eamon" fold to different
// nickname_lc values and both could be claimed past idx_devices_nick.
export function validateNickname(value) {
  const badNickname = () =>
    new HttpError(400, "invalid_nickname", `nickname must be 1-${NICKNAME_MAX_BYTES} UTF-8 bytes.`);

  if (typeof value !== "string") throw badNickname();
  const nickname = cleanText(value, badNickname).trim();
  const nicknameBytes = utf8ByteLength(nickname);
  if (nicknameBytes < 1 || nicknameBytes > NICKNAME_MAX_BYTES) throw badNickname();

  return { nickname, nickname_lc: nickname.toLowerCase() };
}

// ---------------------------------------------------------------------------
// Notices and schema policies (admin input)
// ---------------------------------------------------------------------------

export const THEMES = ["aurora"];
export const NOTICE_THEME_ANY = "*";
export const NOTICE_LEVELS = ["info", "warning", "critical"];
export const NOTICE_AUDIENCES = ["all", "creators"];
export const NOTICE_TITLE_MAX = 120;
export const NOTICE_BODY_MAX = 4000;
export const NOTICE_URL_MAX = 500;
export const SCHEMA_STATES = ["current", "deprecated", "unsupported"];

const NOTICE_KEYS = new Set([
  "theme", "level", "audience", "title", "body", "url", "i18n",
  "min_schema", "max_schema", "starts_at", "expires_at",
]);
const NOTICE_I18N_KEYS = new Set(["title", "body"]);
const NOTICE_LOCALE_PATTERN = /^[a-z]{2}(-[a-z]{2,4})?$/;
const NOTICE_HTTPS_PREFIX = "https://";
const NOTICE_LUCI_PATH_PATTERN = /^admin(\/[A-Za-z0-9_-]+)+$/;
const SCHEMA_POLICY_KEYS = new Set(["state", "sunset_at"]);

const TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const MS_PER_MINUTE = 60000;

function badNotice(message) {
  return new HttpError(400, "bad_notice", message);
}
function badPolicy(message) {
  return new HttpError(400, "bad_policy", message);
}

export function isPositiveInt(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

// Date.parse is not used: V8 rolls "02-30" over into March and accepts free
// text like "soon 5". A zone-less time is read as UTC, which is what the
// stored `YYYY-MM-DD HH:MM:SS` text means everywhere else in this database.
export function normalizeTimestamp(value, makeError) {
  if (value === null || value === undefined) return null;
  const match = typeof value === "string" ? TIMESTAMP_PATTERN.exec(value.trim()) : null;
  if (!match) throw makeError();

  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part) => Number(part ?? 0));
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const sameCalendarDay =
    wall.getUTCFullYear() === year && wall.getUTCMonth() === month - 1 && wall.getUTCDate() === day;
  if (!sameCalendarDay || hour > 23 || minute > 59 || second > 59) throw makeError();

  const zone = match[7];
  let offsetMinutes = 0;
  if (zone && zone !== "Z") {
    const [zoneHours, zoneMinutes] = zone.slice(1).split(":").map(Number);
    if (zoneHours > 23 || zoneMinutes > 59) throw makeError();
    offsetMinutes = (zone[0] === "-" ? -1 : 1) * (zoneHours * 60 + zoneMinutes);
  }

  return new Date(wall.getTime() - offsetMinutes * MS_PER_MINUTE)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}

function validateNoticeUrl(value) {
  const url = cleanText(value ?? "", () => badNotice("url must be a string.")).trim();
  if (url === "") return "";
  if (url.length > NOTICE_URL_MAX) throw badNotice(`url must be at most ${NOTICE_URL_MAX} characters.`);
  if (NOTICE_LUCI_PATH_PATTERN.test(url)) return url;

  let parsed = null;
  if (url.startsWith(NOTICE_HTTPS_PREFIX) && !/\s/.test(url)) {
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
  }
  // Credentials are refused because "https://trusted.example@evil.example"
  // reads as the first host and resolves to the second.
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw badNotice("url must be empty, an https:// URL, or a LuCI path starting with admin/.");
  }
  return url;
}

function validateNoticeText(value, label, { min, max, markdown = false }) {
  const text = cleanText(
    value,
    () => badNotice(`${label} must be a string.`),
    markdown ? MARKDOWN_CONTROL_CHARS_PATTERN : CONTROL_CHARS_PATTERN
  ).trim();
  if (text.length < min || text.length > max) {
    throw badNotice(`${label} must be ${min}-${max} characters.`);
  }
  return text;
}

function validateNoticeI18n(value) {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw badNotice("i18n must be an object.");

  const cleaned = {};
  for (const [locale, entry] of Object.entries(value)) {
    if (!NOTICE_LOCALE_PATTERN.test(locale)) throw badNotice(`i18n key "${locale}" is not a locale.`);
    if (!isPlainObject(entry)) throw badNotice(`i18n.${locale} must be an object.`);
    for (const key of Object.keys(entry)) {
      if (!NOTICE_I18N_KEYS.has(key)) throw badNotice(`i18n.${locale} only takes title and body.`);
    }

    const texts = {};
    if (entry.title !== undefined) {
      texts.title = validateNoticeText(entry.title, `i18n.${locale}.title`, { min: 1, max: NOTICE_TITLE_MAX });
    }
    if (entry.body !== undefined) {
      texts.body = validateNoticeText(entry.body, `i18n.${locale}.body`, { min: 0, max: NOTICE_BODY_MAX, markdown: true });
    }
    cleaned[locale] = texts;
  }
  return cleaned;
}

function validateSchemaBound(value, label) {
  if (value === undefined || value === null) return null;
  if (!isPositiveInt(value)) throw badNotice(`${label} must be null or a positive integer.`);
  return value;
}

// Unknown keys are refused rather than ignored: a misspelt `expire_at` would
// otherwise publish a broadcast that never ends.
export function validateNotice(input) {
  if (!isPlainObject(input)) throw badNotice("Notice must be an object.");
  for (const key of Object.keys(input)) {
    if (!NOTICE_KEYS.has(key)) throw badNotice(`Unknown field: ${key}`);
  }

  if (!THEMES.includes(input.theme) && input.theme !== NOTICE_THEME_ANY) {
    throw badNotice(`theme must be one of ${[...THEMES, NOTICE_THEME_ANY].join(", ")}.`);
  }
  if (!NOTICE_LEVELS.includes(input.level)) {
    throw badNotice(`level must be one of ${NOTICE_LEVELS.join(", ")}.`);
  }
  if (!NOTICE_AUDIENCES.includes(input.audience)) {
    throw badNotice(`audience must be one of ${NOTICE_AUDIENCES.join(", ")}.`);
  }

  const min_schema = validateSchemaBound(input.min_schema, "min_schema");
  const max_schema = validateSchemaBound(input.max_schema, "max_schema");
  if (min_schema !== null && max_schema !== null && min_schema > max_schema) {
    throw badNotice("min_schema must not exceed max_schema.");
  }

  const starts_at = normalizeTimestamp(input.starts_at, () => badNotice("starts_at is not a timestamp."));
  const expires_at = normalizeTimestamp(input.expires_at, () => badNotice("expires_at is not a timestamp."));
  if (starts_at !== null && expires_at !== null && starts_at >= expires_at) {
    throw badNotice("starts_at must be earlier than expires_at.");
  }

  return {
    theme: input.theme,
    level: input.level,
    audience: input.audience,
    title: validateNoticeText(input.title, "title", { min: 1, max: NOTICE_TITLE_MAX }),
    body: validateNoticeText(input.body ?? "", "body", { min: 0, max: NOTICE_BODY_MAX, markdown: true }),
    url: validateNoticeUrl(input.url),
    i18n: validateNoticeI18n(input.i18n),
    min_schema,
    max_schema,
    starts_at,
    expires_at,
  };
}

export function validateSchemaPolicy(input) {
  if (!isPlainObject(input)) throw badPolicy("Policy must be an object.");
  for (const key of Object.keys(input)) {
    if (!SCHEMA_POLICY_KEYS.has(key)) throw badPolicy(`Unknown field: ${key}`);
  }
  if (!SCHEMA_STATES.includes(input.state)) {
    throw badPolicy(`state must be one of ${SCHEMA_STATES.join(", ")}.`);
  }
  return {
    state: input.state,
    sunset_at: normalizeTimestamp(input.sunset_at, () => badPolicy("sunset_at is not a timestamp.")),
  };
}
