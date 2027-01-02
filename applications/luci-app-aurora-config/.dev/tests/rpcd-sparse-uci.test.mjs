import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { repo } from "./paths.mjs";

const rpcd = readFileSync(repo("root/usr/libexec/rpcd/luci.aurora"), "utf8");
const defaultTpl = repo("root/usr/share/aurora/default.template");
const colorTokensConf = repo("root/usr/share/aurora/color-tokens.conf");
const fontPresetsConf = repo("root/usr/share/aurora/font-presets.conf");

function slice(name) {
  const start = rpcd.indexOf(`${name}() {`);
  assert.ok(start !== -1, `${name} not found in rpcd`);
  const end = rpcd.indexOf("\n}\n", start) + 3;
  return rpcd.slice(start, end);
}

test("sparse /etc/config/aurora: build_share_payload merges over default.template with 1 uci show and emits all 62 hex colors", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-sparse-"));
  const outJson = join(dir, "payload.json");
  const uciCallsLog = join(dir, "uci-calls.log");

  const tokens = readFileSync(colorTokensConf, "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .join(" ");

  // Sparse UCI state: only active_preset='default' and 1 custom brand color override!
  const sparseUciOut = [
    "aurora.theme.active_preset='default'",
    "aurora.theme.light_brand='#123456'",
  ].join("\n");

  const script = `
DEFAULT_TEMPLATE="${defaultTpl}"
FONT_PRESETS_FILE="${fontPresetsConf}"
FONT_CUSTOM_PATH="${dir}/custom"
ICON_PATH="${dir}/icons"
COLOR_TOKEN_KEYS="${tokens}"
PRESET_EXPECTED_COUNT=62

uci() {
  echo "$*" >> "${uciCallsLog}"
  case "$*" in
    *"show aurora.theme"*) printf '%s\\n' "$UCI_OUT" ;;
    *"show aurora"*) printf '%s\\n' "$UCI_OUT" ;;
    *) return 1 ;;
  esac
}

json_init() { :; }
json_add_int() { echo "INT $1=$2"; }
json_add_string() { echo "STR $1=$2"; }
json_add_object() { echo "OBJ $1"; }
json_close_object() { echo "/OBJ"; }
json_add_array() { echo "ARR $1"; }
json_close_array() { echo "/ARR"; }
json_dump() { :; }
json_cleanup() { :; }

require_color_token_keys() { [ "$PRESET_EXPECTED_COUNT" -gt 0 ]; }
is_valid_main_bg_value() { return 0; }
resolve_font_preset_id() { echo "default"; }
is_valid_font_stack() { [ -n "$1" ]; }
font_preset_stack() { echo "system-ui, sans-serif"; }
is_factory_image() { return 0; }
strip_control_chars() { printf '%s' "$1"; }

${slice("build_share_payload")}
build_share_payload "${outJson}"
`;

  try {
    const out = execFileSync("sh", ["-c", script], {
      encoding: "utf8",
      env: { ...process.env, UCI_OUT: sparseUciOut },
    });

    const colorBlock = out.slice(out.indexOf("OBJ colors"), out.indexOf("/OBJ"));
    const colorMatches = [...colorBlock.matchAll(/^STR ((?:light|dark)_[a-z_]+)=(#[0-9a-f]+)$/gm)];
    assert.equal(colorMatches.length, 62, "all 62 Hub v1 hex colors must be emitted on sparse UCI");
    const colorMap = Object.fromEntries(colorMatches.map((m) => [m[1], m[2]]));
    assert.equal(colorMap.light_brand, "#123456", "explicit UCI override wins over default.template");
    assert.equal(colorMap.light_bg, "#f7fafc", "omitted colour falls back to default.template");

    assert.match(out, /^STR nav_type=sidebar$/m);
    assert.match(out, /^STR struct_spacing=0\.25rem$/m);
    assert.match(out, /^STR struct_radius_base=0\.5rem$/m);
    assert.match(out, /^STR struct_content_width_centered=80rem$/m);
    assert.match(out, /^STR toolbar_enabled=1$/m);
    assert.match(out, /^STR struct_font_sans=system-ui,/m);

    const uciCalls = readFileSync(uciCallsLog, "utf8").trim().split("\n");
    const themeGets = uciCalls.filter((c) => c.includes("get aurora.theme."));
    assert.equal(themeGets.length, 0, `expected 0 per-token uci get forks in build_share_payload, got ${themeGets.length}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
