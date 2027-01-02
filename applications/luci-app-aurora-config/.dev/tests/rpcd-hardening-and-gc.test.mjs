import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { repo } from "./paths.mjs";

const RPCD = repo("root/usr/libexec/rpcd/luci.aurora");
const rpcd = readFileSync(RPCD, "utf8");
const SHARE_DIR = repo("root/usr/share/aurora");

function slice(name) {
  const start = rpcd.indexOf(`${name}() {`);
  assert.ok(start !== -1, `${name} not found in luci.aurora`);
  const end = rpcd.indexOf("\n}\n", start) + 3;
  return rpcd.slice(start, end);
}

function constant(name) {
  const m = rpcd.match(new RegExp(`^readonly ${name}=(.*)$`, "m"));
  assert.ok(m, `constant ${name} not found`);
  return `readonly ${name}=${m[1]}\n`;
}

function runSh(script, env = {}) {
  return spawnSync("sh", ["-c", script], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

// ---------------------------------------------------------------------------
// #17 Exclusive locking (acquire_config_lock / release_config_lock) & .tmp.$$
// ---------------------------------------------------------------------------

test("acquire_config_lock / release_config_lock enforce mutual exclusion and recover dead-PID stale locks (#17)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-lock-"));
  const lockDir = join(dir, "aurora_cfg.lock");
  try {
    const base =
      `CONFIG_LOCK_DIR="${lockDir}"\n` +
      slice("current_shell_pid") +
      slice("acquire_config_lock") +
      slice("release_config_lock");

    // 1. Stale lock held by dead PID 99999999 is automatically recovered
    mkdirSync(lockDir);
    writeFileSync(join(lockDir, "pid"), "99999999\n");
    const recovered = runSh(
      base + `\nacquire_config_lock && echo ACQUIRED && [ -s "$CONFIG_LOCK_DIR/pid" ] && release_config_lock && [ ! -d "$CONFIG_LOCK_DIR" ] && echo RELEASED\n`,
    );
    assert.equal(recovered.status, 0);
    assert.match(recovered.stdout, /ACQUIRED/);
    assert.match(recovered.stdout, /RELEASED/);

    // 2. Live PID holding lock blocks a competing writer (with fast 2-tick retry)
    mkdirSync(lockDir);
    writeFileSync(join(lockDir, "pid"), `${process.pid}\n`);
    const fastLock = base.replace("while [ \"$tries\" -lt 150 ]", "while [ \"$tries\" -lt 2 ]");
    const blocked = runSh(
      fastLock + `\nacquire_config_lock && echo UNEXPECTED || echo LOCKED\nrelease_config_lock\n`,
    );
    assert.match(blocked.stdout, /LOCKED/);
    assert.equal(
      existsSync(lockDir),
      true,
      "non-owner release_config_lock must never delete another live process's lock",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("font CSS, preload, and custom .face writers use PID-unique .tmp.$$ filenames (#17)", () => {
  assert.match(slice("write_combined_font_css"), /tmp_file="\$FONT_CSS_FILE\.tmp\.\$\$"/);
  assert.match(slice("write_font_preload"), /preload_tmp="\$FONT_PATH\/preload\.txt\.tmp\.\$\$"/);
  assert.match(slice("apply_hub_font_asset"), /\$\{slot\}-\$\{slug\}\.face\.tmp\.\$\$/);
  assert.match(slice("cache_font_slot"), /face_tmp="\$FONT_PATH\/aurora-font-\$\{slot\}\.face\.tmp\.\$\$"/);
  assert.match(rpcd, /"\$FONT_CUSTOM_PATH\/\$\{slot\}-\$\{slug\}\.face\.tmp\.\$\$"/);
  assert.doesNotMatch(rpcd, /preload\.txt\.tmp"/);
  assert.doesNotMatch(rpcd, /aurora-font\.css\.tmp"/);
});

// ---------------------------------------------------------------------------
// #17 hub_apply_worker transactional staging, backup_failed & commit_failed rollback
// ---------------------------------------------------------------------------

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function runHubApplyScenario(opts) {
  const dir = mkdtempSync(join(tmpdir(), "aurora-apply-tx-"));
  const iconPath = join(dir, "www-images");
  const fontPath = join(dir, "www-fonts");
  const fontCustomPath = join(fontPath, "custom");
  const deviceDir = join(dir, "etc-aurora");
  const jobPath = join(dir, "jobs");
  const confFile = join(dir, "aurora.conf");
  const uciDb = join(dir, "uci.db");
  const pingLog = join(dir, "pings.log");
  mkdirSync(iconPath, { recursive: true });
  mkdirSync(fontCustomPath, { recursive: true });
  mkdirSync(deviceDir, { recursive: true });
  mkdirSync(jobPath, { recursive: true });

  writeFileSync(confFile, "config aurora 'theme'\n\toption light_brand '#112233'\n");
  writeFileSync(join(iconPath, "existing-bg.png"), "user-wallpaper");
  writeFileSync(
    uciDb,
    [
      "aurora.theme=aurora",
      "aurora.theme.light_brand=#112233",
      "aurora.theme.struct_main_bg=url('/luci-static/aurora/images/existing-bg.png')",
    ].join("\n") + "\n",
  );

  const assetBytes = opts.assetBytes ?? PNG_MAGIC;
  const assetSha =
    opts.declaredSha ?? createHash("sha256").update(assetBytes).digest("hex");
  const assetFile = join(dir, "remote-asset.bin");
  writeFileSync(assetFile, assetBytes);

  const script = `
HUB_BASE="https://themes.eamonxg.fun"
DEVICE_DIR="${deviceDir}"
HUB_JOB_PATH="${jobPath}"
CONFIG_FILE="${confFile}"
CONFIG_LOCK_DIR="${join(dir, "cfg.lock")}"
ICON_PATH="${iconPath}"
FONT_PATH="${fontPath}"
FONT_CUSTOM_PATH="${fontCustomPath}"
FONT_CSS_FILE="${fontPath}/aurora-font.css"
DEFAULT_TEMPLATE="${join(SHARE_DIR, "default.template")}"
SAGE_GREEN_TEMPLATE="${join(SHARE_DIR, "sage-green.template")}"
AMBER_SAND_TEMPLATE="${join(SHARE_DIR, "amber-sand.template")}"
MONOCHROME_TEMPLATE="${join(SHARE_DIR, "monochrome.template")}"
SKY_BLUE_TEMPLATE="${join(SHARE_DIR, "sky-blue.template")}"
COLOR_TOKENS_FILE="${join(SHARE_DIR, "color-tokens.conf")}"
${constant("MAX_UPLOAD")}
${constant("MAX_SHARED_IMAGE")}
${constant("MAX_SHARED_TOOLBAR_ICON")}
${constant("MAX_SHARED_TOOLBAR_ICONS")}

${slice("has_control_char")}
${slice("strip_control_chars")}
${slice("current_shell_pid")}
${slice("acquire_config_lock")}
${slice("release_config_lock")}
${slice("ensure_job_dir")}
${slice("write_hub_job_status")}
${slice("sniff_image_ext")}
${slice("is_safe_svg")}
${slice("hub_asset_ext_ok")}
${slice("hub_asset_target_name")}
${slice("hub_asset_uci_option")}
${slice("is_hub_asset_name")}
${slice("apply_hub_asset")}
${slice("apply_hub_bg_tunables")}
${slice("clear_inherited_assets")}
${slice("drop_missing_toolbar_icons")}
${slice("rollback_hub_stage_undo")}
${slice("sweep_hub_images")}
${slice("sweep_hub_fonts")}
${slice("first_font_family")}
${slice("hub_font_family_slug")}

ensure_device_identity() { DEVICE_TOKEN="a"; DEVICE_HASH="deadbeef"; return 0; }
ensure_active_source() { :; }
backup_if_mine() {
  [ "${opts.failBackup ? "1" : "0"}" = "1" ] && return 1
  THEME_BACKUP_TAKEN=1
  return 0
}
check_free_space() {
  [ "${opts.failSpace ? "1" : "0"}" = "1" ] && return 1
  return 0
}
hub_http_get() { printf '%s' "$BODY_JSON"; return 0; }
hub_http_post() { printf 'POST %s\\n' "$1" >> "${pingLog}"; return 0; }
validate_and_apply_hub_payload() {
  if [ "$2" = "validate_only" ]; then
    HUB_CUSTOM_TB_COUNT=0
    return 0
  fi
  uci -q set "aurora.theme.light_brand=#998877"
  return 0
}
fetch_verified() {
  [ "${opts.failDownload ? "1" : "0"}" = "1" ] && return 1
  cp "${assetFile}" "$1" || return 1
  actual=$(shasum -a 256 "$1" | awk '{print $1}')
  [ "$actual" = "$2" ] || { rm -f "$1"; return 1; }
  return 0
}
update_icon_cache_timestamp() { uci -q set "aurora.theme.icon_cache_version=123"; }
record_active_source() {
  uci -q set "aurora.theme.active_source=$1"
  uci -q commit aurora
}
sync_and_cache_fonts_from_uci() { :; }

# Minimal json_load / json_select stub for the single-asset manifest in tests
json_load() { :; }
json_cleanup() { :; }
_in_assets=0; _asset_done=0
json_select() {
  if [ "$1" = "assets" ]; then _in_assets=1; _asset_done=0; return 0; fi
  if [ "$1" = "1" ] && [ "$_in_assets" = 1 ] && [ "$_asset_done" = 0 ]; then _asset_done=1; return 0; fi
  if [ "$1" = ".." ]; then return 0; fi
  return 1
}
json_get_var() {
  case "$2" in
    kind) eval "$1='${opts.assetKind || "logo_svg"}'" ;;
    sha256) eval "$1='${assetSha}'" ;;
    url) eval "$1='/assets/cfg123/${opts.assetKind || "logo_svg"}'" ;;
    size) eval "$1='${opts.declaredSize || ""}'" ;;
  esac
}

uci() {
  cmd=""; arg=""
  for a in "$@"; do
    case "$a" in -*) continue ;; esac
    if [ -z "$cmd" ]; then cmd="$a"; else arg="$a"; break; fi
  done
  case "$cmd" in
    show)
      src="${uciDb}"
      [ -f "${uciDb}.stage" ] && src="${uciDb}.stage"
      awk '{ i=index($0,"="); printf "%s=%c%s%c\\n", substr($0,1,i-1), 39, substr($0,i+1), 39 }' "$src"
      ;;
    get)
      src="${uciDb}"
      [ -f "${uciDb}.stage" ] && src="${uciDb}.stage"
      v=$(grep "^\${arg}=" "$src" | head -1 | cut -d= -f2-)
      [ -n "$v" ] || return 1
      printf '%s\\n' "$v"
      ;;
    set)
      [ -f "${uciDb}.stage" ] || cp "${uciDb}" "${uciDb}.stage"
      k="\${arg%%=*}"; v="\${arg#*=}"
      grep -v "^\${k}=" "${uciDb}.stage" > "${uciDb}.t"; mv "${uciDb}.t" "${uciDb}.stage"
      printf '%s=%s\\n' "$k" "$v" >> "${uciDb}.stage"
      ;;
    delete)
      [ -f "${uciDb}.stage" ] || cp "${uciDb}" "${uciDb}.stage"
      grep -v "^\${arg}=" "${uciDb}.stage" > "${uciDb}.t"; mv "${uciDb}.t" "${uciDb}.stage"
      ;;
    revert)
      rm -f "${uciDb}.stage"
      ;;
    commit)
      [ "${opts.failCommit ? "1" : "0"}" = "1" ] && return 1
      [ -f "${uciDb}.stage" ] && mv -f "${uciDb}.stage" "${uciDb}"
      return 0
      ;;
  esac
}

${slice("hub_apply_worker")}
hub_apply_worker "jobtx1" "cfg123"
`;

  const res = runSh(script, { BODY_JSON: "{}" });
  const statusText = existsSync(join(jobPath, "jobtx1.status"))
    ? readFileSync(join(jobPath, "jobtx1.status"), "utf8")
    : "";
  const uciFinal = readFileSync(uciDb, "utf8");
  const iconsFinal = readdirSync(iconPath).sort();
  const pings = existsSync(pingLog) ? readFileSync(pingLog, "utf8").trim() : "";
  const stageRemains = existsSync("/tmp/aurora_hub_stage_jobtx1");
  rmSync("/tmp/aurora_hub_stage_jobtx1", { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
  return { rc: res.status, statusText, uciFinal, iconsFinal, pings, stageRemains, stderr: res.stderr };
}

test("hub_apply_worker aborts cleanly in staging before touching UCI or /www when any asset fails (#17)", () => {
  // 1. Checksum mismatch
  const badSha = runHubApplyScenario({
    assetKind: "favicon_png",
    assetBytes: PNG_MAGIC,
    declaredSha: "f".repeat(64),
  });
  assert.notEqual(badSha.rc, 0);
  assert.match(badSha.statusText, /state=error\nstep=assets\nerror=asset_download_failed/);
  assert.match(badSha.uciFinal, /light_brand=#112233/, "UCI colors must not be partially committed");
  assert.deepEqual(badSha.iconsFinal, ["existing-bg.png"], "/www images must be untouched");
  assert.equal(badSha.pings, "", "failed apply must never fire /download ping");
  assert.equal(badSha.stageRemains, false, "staging dir must be cleaned up");

  // 2. Malicious SVG with <script> passing SHA-256 still aborts in staging
  const badSvg = runHubApplyScenario({
    assetKind: "logo_svg",
    assetBytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  assert.match(badSvg.statusText, /error=asset_download_failed/);
  assert.match(badSvg.uciFinal, /light_brand=#112233/);
  assert.deepEqual(badSvg.iconsFinal, ["existing-bg.png"]);

  // 3. Insufficient overlay disk space aborts with insufficient_space
  const noSpace = runHubApplyScenario({ assetKind: "favicon_png", failSpace: true });
  assert.match(noSpace.statusText, /error=insufficient_space/);
  assert.match(noSpace.uciFinal, /light_brand=#112233/);

  // 4. Backup write failure aborts with backup_failed instead of overwriting user config
  const noBackup = runHubApplyScenario({ assetKind: "favicon_png", failBackup: true });
  assert.match(noBackup.statusText, /error=backup_failed/);
  assert.match(noBackup.uciFinal, /light_brand=#112233/);
  assert.deepEqual(noBackup.iconsFinal, ["existing-bg.png"]);

  // 5. uci commit failure rolls back staged /www files and UCI changes, reporting commit_failed
  const commitFail = runHubApplyScenario({ assetKind: "favicon_png", failCommit: true });
  assert.match(commitFail.statusText, /state=error\nstep=finalize\nerror=commit_failed/);
  assert.match(commitFail.uciFinal, /light_brand=#112233/);
  assert.deepEqual(
    commitFail.iconsFinal,
    ["existing-bg.png"],
    "staged hub-favicon-* in /www must be rolled back on uci commit failure",
  );
  assert.equal(commitFail.pings, "");

  // 6. Happy path commits atomically, marks done, and fires /download ping
  const ok = runHubApplyScenario({ assetKind: "favicon_png" });
  assert.equal(ok.rc, 0, ok.stderr);
  assert.match(ok.statusText, /state=done\nstep=finalize\nerror=/);
  assert.match(ok.uciFinal, /light_brand=#998877/);
  assert.match(ok.uciFinal, /active_source=hub:cfg123/);
  assert.equal(ok.iconsFinal.some((f) => f.startsWith("hub-favicon-")), true);
  assert.match(ok.pings, /POST \/api\/v1\/themes\/aurora\/configs\/cfg123\/download/);
});

// ---------------------------------------------------------------------------
// #18 Sparse baseline equivalence & read-only derivation (#22)
// ---------------------------------------------------------------------------

test("sparse default config matches template_fingerprint(default.template) and derive_active_source_readonly never writes UCI (#18, #22)", () => {
  const defaultTpl = join(SHARE_DIR, "default.template");
  // Build sparse UCI output containing only non-color/non-struct options + default.template's 4 toolbar_items
  const sparseUci = [
    "aurora.theme=aurora",
    "aurora.theme.config_version='7'",
    "aurora.theme.active_preset='default'",
    "aurora.theme.nav_type='sidebar'",
    "aurora.theme.toolbar_enabled='1'",
    "aurora.theme.logo_svg='logo.svg'",
    "aurora.theme.favicon_ico='favicon.ico'",
    "aurora.theme.pwa_icon_192='app-icon-192x192.png'",
    "aurora.theme.pwa_icon_512='app-icon-512x512.png'",
    "aurora.cfg01=toolbar_item",
    "aurora.cfg01.enabled='1'",
    "aurora.cfg01.title='Overview'",
    "aurora.cfg01.url='/cgi-bin/luci/admin/status/overview'",
    "aurora.cfg01.icon='overview.svg'",
    "aurora.cfg02=toolbar_item",
    "aurora.cfg02.enabled='1'",
    "aurora.cfg02.title='System'",
    "aurora.cfg02.url='/cgi-bin/luci/admin/system/system'",
    "aurora.cfg02.icon='system.svg'",
    "aurora.cfg03=toolbar_item",
    "aurora.cfg03.enabled='0'",
    "aurora.cfg03.title='Software'",
    "aurora.cfg03.url='/cgi-bin/luci/admin/system/package-manager'",
    "aurora.cfg03.icon='software.svg'",
    "aurora.cfg04=toolbar_item",
    "aurora.cfg04.enabled='1'",
    "aurora.cfg04.title='Network'",
    "aurora.cfg04.url='/cgi-bin/luci/admin/network/network'",
    "aurora.cfg04.icon='network.svg'",
  ].join("\n");

  const script = `
DEFAULT_TEMPLATE="${defaultTpl}"
SAGE_GREEN_TEMPLATE="${join(SHARE_DIR, "sage-green.template")}"
AMBER_SAND_TEMPLATE="${join(SHARE_DIR, "amber-sand.template")}"
MONOCHROME_TEMPLATE="${join(SHARE_DIR, "monochrome.template")}"
SKY_BLUE_TEMPLATE="${join(SHARE_DIR, "sky-blue.template")}"
md5sum() { cksum; }
uci() {
  cmd=""; arg=""
  for a in "$@"; do
    case "$a" in -*) continue ;; esac
    if [ -z "$cmd" ]; then cmd="$a"; else arg="$a"; break; fi
  done
  case "$cmd" in
    show) printf '%s\\n' "$UCI_OUT" ;;
    get)
      v=$(printf '%s\\n' "$UCI_OUT" | grep -F "$arg=" | head -1 | sed "s/^[^=]*='//;s/'\\$//")
      [ -n "$v" ] || return 1
      printf '%s\\n' "$v"
      ;;
    set|commit|delete)
      echo "FORBIDDEN_WRITE:$cmd" >&2
      exit 99
      ;;
  esac
}
${slice("normalize_preset_name")}
${slice("resolve_preset_path")}
${slice("theme_fingerprint")}
${slice("template_fingerprint")}
${slice("derive_active_source_readonly")}
derive_active_source_readonly
printf '%s|%s\\n' "$DERIVED_ACTIVE_SOURCE" "$DERIVED_MODIFIED"
`;

  // Untouched sparse default -> builtin:default, modified=0, zero UCI writes
  const clean = runSh(script, { UCI_OUT: sparseUci });
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout.trim(), "builtin:default|0");

  // Legacy user who customized toolbar shortcut URL -> builtin:default, modified=1, zero UCI writes
  const editedToolbar = runSh(script, {
    UCI_OUT: sparseUci.replace("/cgi-bin/luci/admin/system/system", "/cgi-bin/luci/admin/services/openclash"),
  });
  assert.equal(editedToolbar.status, 0);
  assert.equal(editedToolbar.stdout.trim(), "builtin:default|1");
});

// ---------------------------------------------------------------------------
// #19 Atomic writes, device.key readback verification, and partial restore safety
// ---------------------------------------------------------------------------

test("write_device_key_atomic enforces 0600 permissions, verifies 64-hex readback, and leaves existing key intact on failure (#19)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-key-"));
  const keyPath = join(dir, "device.key");
  try {
    const validKey = "0123456789abcdef".repeat(4);
    const script = `DEVICE_DIR="${dir}"\n${slice("write_device_key_atomic")}\n`;

    assert.equal(runSh(script + `write_device_key_atomic "${validKey}"\n`).status, 0);
    assert.equal(readFileSync(keyPath, "utf8"), validKey);
    assert.equal(statSync(keyPath).mode & 0o777, 0o600);

    // Invalid key shape fails readback check and preserves existing device.key
    assert.notEqual(runSh(script + `write_device_key_atomic "not-64-hex"\n`).status, 0);
    assert.equal(readFileSync(keyPath, "utf8"), validKey);

    // Symlink at device.key is rejected without following
    const symDir = join(dir, "sym");
    mkdirSync(symDir);
    const targetFile = join(dir, "victim");
    writeFileSync(targetFile, "untouched");
    symlinkSync(targetFile, join(symDir, "device.key"));
    assert.notEqual(
      runSh(`DEVICE_DIR="${symDir}"\n${slice("write_device_key_atomic")}\nwrite_device_key_atomic "${validKey}"\n`).status,
      0,
    );
    assert.equal(readFileSync(targetFile, "utf8"), "untouched");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("restore_pre_hub_images and restore_pre_hub_fonts keep backup_dir when any cp -p fails (#19)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-restore-"));
  const iconPath = join(dir, "icons");
  const fontCustom = join(dir, "fonts-custom");
  const deviceDir = join(dir, "device");
  mkdirSync(iconPath);
  mkdirSync(fontCustom);
  mkdirSync(join(deviceDir, "pre-hub-images"), { recursive: true });
  mkdirSync(join(deviceDir, "pre-hub-fonts"), { recursive: true });
  writeFileSync(join(deviceDir, "pre-hub-images", "logo.svg"), "saved-logo");
  writeFileSync(join(deviceDir, "pre-hub-fonts", "sans-my.woff2"), "saved-font");

  try {
    // Stub cp to fail (simulating ENOSPC mid-restore): backup dirs MUST survive
    const failScript = `
ICON_PATH="${iconPath}"
FONT_CUSTOM_PATH="${fontCustom}"
DEVICE_DIR="${deviceDir}"
cp() { return 1; }
${slice("restore_pre_hub_images")}
${slice("restore_pre_hub_fonts")}
restore_pre_hub_images && echo IMG_OK || echo IMG_FAIL
restore_pre_hub_fonts && echo FNT_OK || echo FNT_FAIL
`;
    const failed = runSh(failScript);
    assert.match(failed.stdout, /IMG_FAIL/);
    assert.match(failed.stdout, /FNT_FAIL/);
    assert.equal(existsSync(join(deviceDir, "pre-hub-images", "logo.svg")), true);
    assert.equal(existsSync(join(deviceDir, "pre-hub-fonts", "sans-my.woff2")), true);

    // Real cp succeeds: files restored and backup dirs removed
    const okScript = `
ICON_PATH="${iconPath}"
FONT_CUSTOM_PATH="${fontCustom}"
DEVICE_DIR="${deviceDir}"
${slice("restore_pre_hub_images")}
${slice("restore_pre_hub_fonts")}
restore_pre_hub_images && restore_pre_hub_fonts && echo ALL_OK
`;
    const ok = runSh(okScript);
    assert.match(ok.stdout, /ALL_OK/);
    assert.equal(readFileSync(join(iconPath, "logo.svg"), "utf8"), "saved-logo");
    assert.equal(readFileSync(join(fontCustom, "sans-my.woff2"), "utf8"), "saved-font");
    assert.equal(existsSync(join(deviceDir, "pre-hub-images")), false);
    assert.equal(existsSync(join(deviceDir, "pre-hub-fonts")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// #21 OpenWrt 23.05/24.10 hub_http_delete fallback
// ---------------------------------------------------------------------------

test("hub_http_delete uses --method=DELETE when supported and falls back to POST .../delete on OpenWrt 23.05/24.10 (#21)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-del-"));
  const bodyFile = join(dir, "body.json");
  writeFileSync(bodyFile, '{"device_token":"abc"}');
  try {
    const harness = (supportsMethod) => `
HUB_BASE="https://themes.eamonxg.fun"
HUB_HTTP_STATUS=""
_WGET_HAS_METHOD=""
run_with_timeout() { shift; "$@"; }
wget() {
  if [ "$1" = "--help" ]; then
    ${supportsMethod ? 'echo "Usage: wget --method=METHOD --body-file=FILE"' : 'echo "Usage: wget --post-file=FILE"'}
    return 0
  fi
  echo "WGET $*"
  # write empty reply to -O target
  while [ $# -gt 0 ]; do
    if [ "$1" = "-O" ]; then printf '{}' > "$2"; break; fi
    shift
  done
  return 0
}
${slice("hub_http_gone")}
${slice("hub_http_post")}
${slice("hub_http_delete")}
hub_http_delete "/api/v1/themes/aurora/configs/abc123" "${bodyFile}"
`;
    const modern = runSh(harness(true));
    assert.equal(modern.status, 0);
    assert.match(modern.stdout, /--method=DELETE --body-file=/);
    assert.match(modern.stdout, /https:\/\/themes\.eamonxg\.fun\/api\/v1\/themes\/aurora\/configs\/abc123/);

    const legacy = runSh(harness(false));
    assert.equal(legacy.status, 0);
    assert.doesNotMatch(legacy.stdout, /--method=DELETE/);
    assert.match(legacy.stdout, /--post-file=/);
    assert.match(
      legacy.stdout,
      /https:\/\/themes\.eamonxg\.fun\/api\/v1\/themes\/aurora\/configs\/abc123\/delete/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// #22 & #23 Read-only hub_me, JSON response validation, upload symlink/magic/SVG, import_config TOCTOU
// ---------------------------------------------------------------------------

test("is_valid_json_object rejects HTML proxy errors, arrays, and empty strings while accepting JSON objects (#23)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-json-"));
  const jfBin = join(dir, "jsonfilter");
  // Simulate OpenWrt's jsonfilter (-s <str> -e '@')
  writeFileSync(
    jfBin,
    `#!/usr/bin/env node
const s = process.argv[3] || "";
try { JSON.parse(s); process.exit(0); } catch { process.exit(1); }
`,
  );
  chmodSync(jfBin, 0o755);
  try {
    const check = (payload) =>
      runSh(
        `${slice("is_valid_json_object")}\nis_valid_json_object "$PAYLOAD" && echo VALID || echo INVALID\n`,
        { PATH: `${dir}:${process.env.PATH}`, PAYLOAD: payload },
      ).stdout.trim();

    assert.equal(check('{"id":"abc","configs":[]}'), "VALID");
    assert.equal(check('  { "nickname": "eamon" }\n'), "VALID");
    assert.equal(check(""), "INVALID");
    assert.equal(check("<html><body>502 Bad Gateway</body></html>"), "INVALID");
    assert.equal(check("[]"), "INVALID");
    assert.equal(check('{"truncated":'), "INVALID");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("receive_upload rejects symlinks, shipped theme filenames, extension/magic mismatches, and XSS SVGs (#23)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-upload-"));
  try {
    const base =
      constant("MAX_UPLOAD") +
      slice("has_control_char") +
      slice("is_theme_shipped_image") +
      slice("sniff_image_ext") +
      slice("is_safe_svg") +
      slice("receive_upload");

    // 1. Symlink at upload temp path is rejected without deleting symlink target
    const secret = join(dir, "secret.png");
    writeFileSync(secret, PNG_MAGIC);
    const symTmp = join(dir, "tmp-sym");
    symlinkSync(secret, symTmp);
    const symRes = runSh(base + `\nreceive_upload "${symTmp}" image "custom.png"\n`);
    assert.notEqual(symRes.status, 0);
    assert.match(symRes.stdout, /No uploaded file/);
    assert.equal(existsSync(secret), true, "symlink target must remain untouched");

    // 2. Built-in shipped theme image names are rejected
    for (const shipped of ["logo.svg", "favicon.ico", "app-icon-192x192.png", "overview.svg", "network.svg"]) {
      const f = join(dir, "shipped-upload");
      writeFileSync(f, shipped.endsWith(".svg") ? '<svg xmlns="http://www.w3.org/2000/svg"></svg>' : PNG_MAGIC);
      const r = runSh(base + `\nreceive_upload "${f}" image "${shipped}"\n`);
      assert.notEqual(r.status, 0, `${shipped} must be rejected`);
      assert.match(r.stdout, /Cannot overwrite built-in theme asset/);
      assert.equal(existsSync(f), false, "rejected temp upload must be cleaned up");
    }

    // 3. Extension / magic-byte mismatch (.png with plain text or JPEG bytes) is rejected
    const fakePng = join(dir, "fake.png");
    writeFileSync(fakePng, "not actually png bytes");
    const mismatch = runSh(base + `\nreceive_upload "${fakePng}" image "my-icon.png"\n`);
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stdout, /Image content does not match file extension/);

    // 4. Unsafe SVGs are rejected; clean SVG and valid PNG/ICO pass
    const unsafeSvgs = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body>x</body></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html,<script>alert(1)</script>"/></svg>',
    ];
    for (const bad of unsafeSvgs) {
      const f = join(dir, "bad.svg");
      writeFileSync(f, bad);
      const r = runSh(base + `\nreceive_upload "${f}" image "custom.svg"\n`);
      assert.notEqual(r.status, 0, `unsafe SVG must be rejected: ${bad}`);
      assert.match(r.stdout, /Unsafe or invalid SVG file/);
    }

    const cleanSvg = join(dir, "clean.svg");
    writeFileSync(cleanSvg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
    assert.equal(runSh(base + `\nreceive_upload "${cleanSvg}" image "brand.svg"\n`).status, 0);

    const validIco = join(dir, "valid.ico");
    writeFileSync(validIco, Buffer.from([0x00, 0x00, 0x01, 0x00, 1, 0, 16, 16]));
    assert.equal(runSh(base + `\nreceive_upload "${validIco}" image "custom.ico"\n`).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export_config and import_config reject symlinks and import_config moves upload into private mktemp dir once before validation (#19, #23)", () => {
  const exportBranch = rpcd.slice(rpcd.indexOf('"export_config")'), rpcd.indexOf('"import_config")'));
  assert.match(exportBranch, /\[ -L "\$EXPORT_CONFIG_TMP" \]/);
  assert.match(exportBranch, /"\$\{EXPORT_CONFIG_TMP\}\.tmp\.\$\$"/);
  assert.match(exportBranch, /mv -f "\$\{EXPORT_CONFIG_TMP\}\.tmp\.\$\$" "\$EXPORT_CONFIG_TMP"/);

  const importBranch = rpcd.slice(rpcd.indexOf('"import_config")'), rpcd.indexOf('"list_icons")'));
  const mvIdx = importBranch.indexOf('mv -f "$IMPORT_CONFIG_TMP" "$import_dir/aurora"');
  const validateIdx = importBranch.indexOf('validate_import_color_options "$import_dir"');
  const installIdx = importBranch.indexOf('cp "$import_dir/aurora" "${CONFIG_FILE}.tmp.$$"');
  assert.ok(mvIdx > 0 && validateIdx > mvIdx && installIdx > validateIdx);
  assert.doesNotMatch(
    importBranch.slice(mvIdx + 50),
    /cp "\$IMPORT_CONFIG_TMP"/,
    "import_config must never re-read $IMPORT_CONFIG_TMP after moving it into $import_dir",
  );
});

// ---------------------------------------------------------------------------
// #24 Hub font ownership tagging, sweep_hub_fonts GC & active-only @font-face CSS
// ---------------------------------------------------------------------------

test("sweep_hub_fonts removes unreferenced source=hub fonts while keeping active/backed-up hub fonts and all source=upload fonts (#24)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-font-gc-"));
  const fontCustom = join(dir, "custom");
  const deviceDir = join(dir, "device");
  mkdirSync(fontCustom, { recursive: true });
  mkdirSync(deviceDir, { recursive: true });

  const seedFont = (base, family, stack, tag) => {
    writeFileSync(join(fontCustom, `${base}.woff2`), "wOF2data");
    writeFileSync(
      join(fontCustom, `${base}.meta`),
      tag ? `${family}|${stack}|${tag}\n` : `${family}|${stack}\n`,
    );
    writeFileSync(
      join(fontCustom, `${base}.face`),
      `@font-face {\n  font-family: "${family}";\n  src: url("/luci-static/aurora/fonts/custom/${base}.woff2") format("woff2");\n}\n`,
    );
  };

  // 1. Active Hub sans font -> must be kept
  seedFont("sans-active-hub", "Active Hub Sans", '"Active Hub Sans", sans-serif', "source=hub");
  // 2. Stale Hub sans font from a previous theme -> must be swept
  seedFont("sans-stale-hub", "Stale Hub Sans", '"Stale Hub Sans", sans-serif', "source=hub");
  // 3. Backed-up Hub mono font referenced in pre-hub-backup.conf -> must be kept for rollback
  seedFont("mono-backup-hub", "Backup Hub Mono", '"Backup Hub Mono", monospace', "source=hub");
  writeFileSync(
    join(deviceDir, "pre-hub-backup.conf"),
    `config aurora 'theme'\n\toption struct_font_mono '"Backup Hub Mono", monospace'\n`,
  );
  // 4. Inactive user-uploaded font (source=upload) -> must NEVER be swept
  seedFont("sans-user-upload", "My Uploaded Font", '"My Uploaded Font", sans-serif', "source=upload");
  // 5. Legacy untagged user-uploaded font -> must NEVER be swept
  seedFont("mono-legacy-upload", "Legacy User Mono", '"Legacy User Mono", monospace', "");

  try {
    const script = `
FONT_CUSTOM_PATH="${fontCustom}"
DEVICE_DIR="${deviceDir}"
uci() {
  case "$*" in
    *struct_font_sans*) printf '%s\\n' '"Active Hub Sans", sans-serif' ;;
    *struct_font_mono*) printf '%s\\n' 'ui-monospace, monospace' ;;
    *) return 1 ;;
  esac
}
${slice("first_font_family")}
${slice("extract_conf_option")}
${slice("sweep_hub_fonts")}
sweep_hub_fonts
`;
    const res = runSh(script);
    assert.equal(res.status, 0, res.stderr);

    const remaining = readdirSync(fontCustom).sort();
    assert.equal(remaining.includes("sans-stale-hub.woff2"), false, "stale Hub woff2 must be swept");
    assert.equal(remaining.includes("sans-stale-hub.meta"), false, "stale Hub meta must be swept");
    assert.equal(remaining.includes("sans-stale-hub.face"), false, "stale Hub face must be swept");

    for (const kept of ["sans-active-hub", "mono-backup-hub", "sans-user-upload", "mono-legacy-upload"]) {
      assert.equal(remaining.includes(`${kept}.woff2`), true, `${kept}.woff2 must be preserved`);
      assert.equal(remaining.includes(`${kept}.meta`), true, `${kept}.meta must be preserved`);
      assert.equal(remaining.includes(`${kept}.face`), true, `${kept}.face must be preserved`);
    }

    // Also verify write_combined_font_css only emits @font-face for active struct_font_sans / struct_font_mono
    const fontPath = join(dir, "fonts");
    mkdirSync(fontPath, { recursive: true });
    const cssScript = `
FONT_PATH="${fontPath}"
FONT_CUSTOM_PATH="${fontCustom}"
FONT_CSS_FILE="${fontPath}/aurora-font.css"
get_font_meta() { echo "sans|default|System|system-ui"; return 0; }
uci() {
  case "$*" in
    *struct_font_sans*) printf '%s\\n' '"Active Hub Sans", sans-serif' ;;
    *struct_font_mono*) printf '%s\\n' '"Legacy User Mono", monospace' ;;
    *) return 1 ;;
  esac
}
${slice("has_control_char")}
${slice("first_font_family")}
${slice("write_default_font_face")}
${slice("write_font_preload")}
${slice("write_combined_font_css")}
write_combined_font_css "default" "default" "" ""
`;
    const cssRes = runSh(cssScript);
    assert.equal(cssRes.status, 0, cssRes.stderr);
    const combinedCss = readFileSync(join(fontPath, "aurora-font.css"), "utf8");
    assert.match(combinedCss, /font-family: "Active Hub Sans"/);
    assert.match(combinedCss, /font-family: "Legacy User Mono"/);
    assert.doesNotMatch(combinedCss, /My Uploaded Font/, "inactive custom fonts must not bloat aurora-font.css");
    assert.doesNotMatch(combinedCss, /Backup Hub Mono/, "inactive backed-up fonts must not be injected");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rpcd constants and lightweight get_system_info stay aligned with client (#25, #29)", () => {
  const rpcdSource = readFileSync(repo(".dev/src/rpcd/luci.aurora"), "utf8");
  assert.doesNotMatch(rpcdSource, /2 MiB/, "stale 2 MiB comment must be updated to 8 MiB");
  assert.match(rpcdSource, /8 MiB/);
  const sysBranch = rpcd.slice(rpcd.indexOf('"get_system_info")'), rpcd.indexOf('"hub_apply")'));
  assert.match(sysBranch, /json_add_object "versions"/);
  assert.match(sysBranch, /json_add_installed_versions/);
  assert.match(sysBranch, /json_add_feed_status/);
});
