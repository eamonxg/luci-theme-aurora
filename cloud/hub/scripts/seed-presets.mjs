// Cold-start / sync seed: publish or update the 5 Aurora built-in presets as
// official "Aurora" configs on the Themes Hub.
//
// Modes:
//   node hub/scripts/seed-presets.mjs --dry   # validate all 5 templates locally, touch nothing
//   node hub/scripts/seed-presets.mjs --sql   # emit D1 SQL UPDATE statements (no seed token needed)
//   node hub/scripts/seed-presets.mjs         # upsert via HTTP API using seed-device-token.txt
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  BUILTIN_PRESETS,
  COLOR_TOKENS,
  HEX_COLOR_PATTERN,
  SCHEMA_VERSION,
  parseFontPresetStacks,
} from "@eamonxg/luci-theme-tokens/aurora/schema";
import { validateMeta, validatePayload } from "../src/validate.js";
import { canonicalJson, contentHash } from "../src/ids.js";

// Templates dir: arg 1, or $AURORA_APP, or applications/luci-app-aurora-config inside this monorepo.
const inRepoShare = new URL("../../../applications/luci-app-aurora-config/root/usr/share/aurora", import.meta.url).pathname;
const APP = process.argv.find((a, i) => i >= 2 && !a.startsWith("--"))
  || process.env.AURORA_APP
  || inRepoShare;
const HUB = process.env.AURORA_HUB || "https://themes.eamonxg.fun";
const DRY = process.argv.includes("--dry");
const SQL = process.argv.includes("--sql");
const TOKEN_FILE = new URL(
  process.env.SEED_TOKEN_FILE ? "file://" + process.env.SEED_TOKEN_FILE : "./seed-device-token.txt",
  import.meta.url,
);

const fileTokens = readFileSync(`${APP}/color-tokens.conf`, "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));
if (fileTokens.join(",") !== COLOR_TOKENS.join(",")) {
  throw new Error(
    `color-tokens.conf (${fileTokens.length}) drifted from COLOR_TOKENS (${COLOR_TOKENS.length})`,
  );
}

// Reverse-map struct_font_{sans,mono} stacks to roster IDs via font-presets.conf,
// using the shared parser from @eamonxg/luci-theme-tokens/aurora/schema.
const FONT_IDS = parseFontPresetStacks(readFileSync(`${APP}/font-presets.conf`, "utf8"));

// Parse `option key 'value'` / `option key value` lines from a template's theme section.
function parseTheme(file) {
  const out = {};
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const t = raw.trim();
    if (t.startsWith("config ") && !/^config\s+aurora\b/.test(t)) break;
    const m = t.match(/^option\s+(\S+)\s+'([^']*)'|^option\s+(\S+)\s+(\S+)/);
    if (!m) continue;
    if (m[1] !== undefined) out[m[1]] = m[2];
    else out[m[3]] = m[4];
  }
  return out;
}

// Parse each template's own `config toolbar_item` blocks.
function parseToolbar(file) {
  const toolbar = [];
  let cur = null;
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const t = raw.trim();
    if (t === "config toolbar_item") {
      cur = {};
      toolbar.push(cur);
      continue;
    }
    if (t.startsWith("config ")) {
      cur = null;
      continue;
    }
    if (!cur) continue;
    const m = t.match(/^option\s+(\S+)\s+'([^']*)'|^option\s+(\S+)\s+(\S+)/);
    if (!m) continue;
    const k = m[1] ?? m[3];
    const v = m[2] ?? m[4];
    if (["title", "url", "icon", "enabled"].includes(k) && v !== "") cur[k] = v;
  }
  return toolbar;
}

function buildPayload(id) {
  const file = `${APP}/${id}.template`;
  const t = parseTheme(file);
  const colors = {};
  for (const tok of COLOR_TOKENS) {
    for (const mode of ["light", "dark"]) {
      const key = `${mode}_${tok}`;
      const v = t[key];
      if (!v || !HEX_COLOR_PATTERN.test(v)) throw new Error(`${id}: bad/missing color ${key}=${v}`);
      colors[key] = v.toLowerCase();
    }
  }
  if (Object.keys(colors).length !== COLOR_TOKENS.length * 2) {
    throw new Error(`${id}: expected ${COLOR_TOKENS.length * 2} colors`);
  }

  const layout = {
    nav_type: t.nav_type,
    struct_spacing: t.struct_spacing,
    struct_radius_base: t.struct_radius_base,
    struct_content_width_centered: t.struct_content_width_centered,
    toolbar_enabled: t.toolbar_enabled,
  };

  const font_sans = FONT_IDS.sans.get(t.struct_font_sans);
  const font_mono = FONT_IDS.mono.get(t.struct_font_mono);
  if (!font_sans) throw new Error(`${id}: struct_font_sans matches no entry in font-presets.conf`);
  if (!font_mono) throw new Error(`${id}: struct_font_mono matches no entry in font-presets.conf`);

  const typography = {
    font_sans,
    font_mono,
    struct_font_sans: t.struct_font_sans,
    struct_font_mono: t.struct_font_mono,
  };

  const toolbar = parseToolbar(file);
  return validatePayload({
    schema: SCHEMA_VERSION,
    theme: "aurora",
    colors,
    layout,
    typography,
    toolbar,
    assets: [],
  });
}

const sqlQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";

const entries = [];
for (const p of BUILTIN_PRESETS) {
  const meta = validateMeta({
    name: `${p.name} · ${p.zh}`,
    description: `Aurora built-in ${p.name} preset · Aurora 内置${p.zh}预设`,
  });
  const payload = buildPayload(p.id);
  const canonical = canonicalJson(payload);
  const hash = await contentHash(payload);
  entries.push({ preset: p, meta, payload, canonical, hash });
}

if (SQL) {
  const lines = [
    "-- Sync official Aurora built-in presets in place (preserves config IDs and download counts).",
  ];
  for (const { meta, canonical, hash } of entries) {
    lines.push(
      `UPDATE configs` +
        ` SET description = ${sqlQuote(meta.description)},` +
        ` payload = ${sqlQuote(canonical)},` +
        ` content_hash = ${sqlQuote(hash)},` +
        ` version = version + 1,` +
        ` updated_at = datetime('now')` +
        ` WHERE theme = 'aurora'` +
        ` AND status = 'active'` +
        ` AND name = ${sqlQuote(meta.name)}` +
        ` AND device_id = (SELECT id FROM devices WHERE nickname_lc = 'aurora')` +
        ` AND NOT EXISTS (SELECT 1 FROM configs c2 WHERE c2.theme = 'aurora' AND c2.status = 'active' AND c2.content_hash = ${sqlQuote(hash)} AND c2.id != configs.id);`,
    );
  }
  process.stdout.write(lines.join("\n") + "\n");
  process.exit(0);
}

if (DRY) {
  for (const { preset, meta, payload, canonical, hash } of entries) {
    console.log(
      `[dry] ${meta.name} (${preset.id}): nav=${payload.layout.nav_type}, ` +
        `fonts=${payload.typography.font_sans}/${payload.typography.font_mono}, ` +
        `radius=${payload.layout.struct_radius_base}, spacing=${payload.layout.struct_spacing}, ` +
        `toolbar=${payload.toolbar.length} (${payload.layout.toolbar_enabled === "1" ? "on" : "off"}), ` +
        `bytes=${canonical.length}, hash=${hash.slice(0, 12)}`,
    );
  }
  process.exit(0);
}

// A dry/sql run must not mint an identity. Only live HTTP mode reads or creates
// the seed device token.
let token;
if (existsSync(TOKEN_FILE)) token = readFileSync(TOKEN_FILE, "utf8").trim();
else {
  token = randomBytes(32).toString("hex");
  writeFileSync(TOKEN_FILE, token + "\n");
}

// Claim/verify the "Aurora" nickname on the seed device's profile and collect
// any active presets it already owns so re-runs update them in place via PUT
// instead of inserting duplicate rows when a preset's look changes.
const meRes = await fetch(`${HUB}/api/v1/me`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ device_token: token, nickname: "Aurora" }),
});
const me = await meRes.json().catch(() => ({}));
if (me.error) throw new Error(`could not claim the "Aurora" nickname: ${me.error}`);
console.log(`seed profile: ${me.nickname} · #${me.id}`);

const existingByName = new Map();
for (const c of me.configs || []) {
  if (c.status === "active" && !existingByName.has(c.name)) {
    existingByName.set(c.name, c.id);
  }
}

for (const { preset, meta, payload } of entries) {
  const existingId = existingByName.get(meta.name);
  const url = existingId
    ? `${HUB}/api/v1/themes/aurora/configs/${encodeURIComponent(existingId)}`
    : `${HUB}/api/v1/themes/aurora/configs`;
  const method = existingId ? "PUT" : "POST";
  const body = {
    device_token: token,
    name: meta.name,
    description: meta.description,
    payload,
    assets: [],
  };
  const r = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  console.log(`${meta.name} (${preset.id}) [${method}]: HTTP ${r.status} ${JSON.stringify(j)}`);
}

console.log("\nseed device token saved at:", TOKEN_FILE.pathname);
const list = await (await fetch(`${HUB}/api/v1/themes/aurora/configs?sort=new`)).json();
console.log(
  "gallery now has",
  list.items?.length ?? "?",
  "configs:",
  (list.items || []).map((i) => i.name).join(" | "),
);
