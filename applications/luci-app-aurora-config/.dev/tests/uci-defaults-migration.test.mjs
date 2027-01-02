import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { repo } from "./paths.mjs";

const SCRIPT_80 = repo("root/etc/uci-defaults/80_aurora");
const SCRIPT_81 = repo("root/etc/uci-defaults/81_aurora-fonts");
const RPCD = repo("root/usr/libexec/rpcd/luci.aurora");
const SHARE_DIR = repo("root/usr/share/aurora");

// Real stateful UCI binary harness backed by Node so 80_aurora runs untouched
// under /bin/sh and exercises every read, set, delete, revert, and commit path.
const UCI_BIN_SOURCE = `#!/usr/bin/env node
const fs = require("fs");
const confFile = process.env.CONF_FILE;
const stageFile = confFile + ".uci_stage";
const args = process.argv.slice(2).filter((a) => a !== "-q");
const cmd = args[0];
const target = args[1] || "";

function parseUci(file) {
  if (!fs.existsSync(file)) throw new Error("missing");
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("CORRUPT_UCI_SYNTAX!!!")) throw new Error("corrupt");
  const sections = [];
  let cur = null;
  for (const raw of text.split("\\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let m = line.match(/^config\\s+([A-Za-z0-9_]+)(?:\\s+['"]?([A-Za-z0-9_]+)['"]?)?$/);
    if (m) {
      cur = { type: m[1], name: m[2] || "", opts: new Map() };
      sections.push(cur);
      continue;
    }
    m = line.match(/^option\\s+([A-Za-z0-9_]+)\\s+(?:'([^']*)'|"([^"]*)"|(\\S+))$/);
    if (m && cur) {
      cur.opts.set(m[1], m[2] ?? m[3] ?? m[4] ?? "");
    }
  }
  if (!sections.length) throw new Error("empty");
  return sections;
}

function serializeUci(sections) {
  const out = [];
  for (const s of sections) {
    out.push(s.name ? \`config \${s.type} '\${s.name}'\` : \`config \${s.type}\`);
    for (const [k, v] of s.opts.entries()) {
      out.push(\`\\toption \${k} '\${v}'\`);
    }
    out.push("");
  }
  return out.join("\\n");
}

function loadState() {
  return parseUci(fs.existsSync(stageFile) ? stageFile : confFile);
}

function saveStage(sections) {
  fs.writeFileSync(stageFile, serializeUci(sections));
}

function findTheme(sections) {
  return sections.find((s) => s.name === "theme");
}

try {
  if (cmd === "revert") {
    if (fs.existsSync(stageFile)) fs.unlinkSync(stageFile);
    process.exit(0);
  }
  if (cmd === "commit") {
    if (process.env.FAIL_UCI_COMMIT === "1") process.exit(1);
    if (fs.existsSync(stageFile)) {
      fs.renameSync(stageFile, confFile);
    } else {
      parseUci(confFile);
    }
    process.exit(0);
  }
  const sections = loadState();
  if (cmd === "show") {
    const lines = [];
    let anonIdx = 0;
    for (const s of sections) {
      const id = s.name || \`@\${s.type}[\${anonIdx++}]\`;
      if (target === "aurora.theme" && s.name !== "theme") continue;
      lines.push(\`aurora.\${id}=\${s.type}\`);
      for (const [k, v] of s.opts.entries()) {
        lines.push(\`aurora.\${id}.\${k}='\${v}'\`);
      }
    }
    process.stdout.write(lines.join("\\n") + (lines.length ? "\\n" : ""));
    process.exit(0);
  }
  if (cmd === "get") {
    const parts = target.split(".");
    const theme = findTheme(sections);
    if (parts.length === 2 && parts[1] === "theme") {
      if (!theme) process.exit(1);
      process.stdout.write(theme.type + "\\n");
      process.exit(0);
    }
    if (parts.length === 3 && parts[1] === "theme") {
      if (!theme || !theme.opts.has(parts[2])) process.exit(1);
      process.stdout.write(theme.opts.get(parts[2]) + "\\n");
      process.exit(0);
    }
    process.exit(1);
  }
  if (cmd === "set") {
    const eq = target.indexOf("=");
    const lhs = target.slice(0, eq);
    const rhs = target.slice(eq + 1).replace(/^'(.*)'$/, "$1");
    const parts = lhs.split(".");
    let theme = findTheme(sections);
    if (parts.length === 2 && parts[1] === "theme") {
      if (!theme) sections.unshift({ type: rhs, name: "theme", opts: new Map() });
      else theme.type = rhs;
    } else if (parts.length === 3 && parts[1] === "theme") {
      if (!theme) {
        theme = { type: "aurora", name: "theme", opts: new Map() };
        sections.unshift(theme);
      }
      theme.opts.set(parts[2], rhs);
    }
    saveStage(sections);
    process.exit(0);
  }
  if (cmd === "delete") {
    const parts = target.split(".");
    const theme = findTheme(sections);
    if (parts.length === 3 && parts[1] === "theme" && theme) {
      theme.opts.delete(parts[2]);
      saveStage(sections);
    }
    process.exit(0);
  }
} catch {
  process.exit(1);
}
`;

function run80(initialConfig, extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), "aurora-80-"));
  const binDir = join(dir, "bin");
  const confDir = join(dir, "etc-config");
  const deviceDir = join(dir, "etc-aurora");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(confDir, { recursive: true });
  mkdirSync(deviceDir, { recursive: true });

  const uciBin = join(binDir, "uci");
  writeFileSync(uciBin, UCI_BIN_SOURCE);
  chmodSync(uciBin, 0o755);
  const loggerBin = join(binDir, "logger");
  writeFileSync(loggerBin, "#!/bin/sh\nexit 0\n");
  chmodSync(loggerBin, 0o755);

  const confFile = join(confDir, "aurora");
  if (initialConfig !== null) {
    writeFileSync(confFile, initialConfig);
  }

  const env = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH}`,
    CONF_FILE: confFile,
    DEVICE_DIR: deviceDir,
    DEFAULT_TEMPLATE: join(SHARE_DIR, "default.template"),
    SAGE_GREEN_TEMPLATE: join(SHARE_DIR, "sage-green.template"),
    AMBER_SAND_TEMPLATE: join(SHARE_DIR, "amber-sand.template"),
    MONOCHROME_TEMPLATE: join(SHARE_DIR, "monochrome.template"),
    SKY_BLUE_TEMPLATE: join(SHARE_DIR, "sky-blue.template"),
    COLOR_TOKENS_FILE: join(SHARE_DIR, "color-tokens.conf"),
    ...extraEnv,
  };

  const res = spawnSync("sh", [SCRIPT_80], { encoding: "utf8", env });
  const confAfter = existsSync(confFile) ? readFileSync(confFile, "utf8") : null;
  const backupFile = join(deviceDir, "pre-migrate.conf");
  const backupAfter = existsSync(backupFile) ? readFileSync(backupFile, "utf8") : null;
  rmSync(dir, { recursive: true, force: true });
  return { status: res.status, confAfter, backupAfter, stderr: res.stderr };
}

test("80_aurora: fresh install generates sparse v7 config with default toolbar items (#20)", () => {
  const { status, confAfter, backupAfter } = run80(null);
  assert.equal(status, 0);
  assert.equal(backupAfter, null);
  assert.match(confAfter, /option config_version '7'/);
  assert.match(confAfter, /option active_preset 'default'/);
  assert.match(confAfter, /config toolbar_item/);
  assert.doesNotMatch(confAfter, /option light_bg /);
  assert.doesNotMatch(confAfter, /option struct_spacing /);
});

test("80_aurora: existing customized v7 config is preserved intact (#20)", () => {
  const customV7 = [
    "config aurora 'theme'",
    "\toption config_version '7'",
    "\toption active_preset 'sage-green'",
    "\toption light_brand '#ff5500'",
    "\toption logo_svg 'my-brand.svg'",
    "\toption struct_main_bg 'url(/luci-static/aurora/images/wall.webp)'",
    "",
    "config toolbar_item",
    "\toption enabled '1'",
    "\toption title 'HomeLab'",
    "\toption url 'https://nas.lan'",
    "\toption icon 'nas.png'",
    "",
  ].join("\n");

  const { status, confAfter, backupAfter } = run80(customV7);
  assert.equal(status, 0);
  assert.equal(backupAfter, null);
  assert.match(confAfter, /option light_brand '#ff5500'/);
  assert.match(confAfter, /option logo_svg 'my-brand\.svg'/);
  assert.match(confAfter, /option struct_main_bg 'url\(\/luci-static\/aurora\/images\/wall\.webp\)'/);
  assert.match(confAfter, /option title 'HomeLab'/);
});

test("80_aurora: downgrade onto newer schema (config_version > 7) leaves config untouched and exits 0 (#20)", () => {
  const futureV9 = [
    "config aurora 'theme'",
    "\toption config_version '9'",
    "\toption future_quantum_glow '#abcdef'",
    "\toption light_obsolete_future '#112233'",
    "",
  ].join("\n");

  const { status, confAfter, backupAfter } = run80(futureV9);
  assert.equal(status, 0);
  assert.equal(backupAfter, null);
  assert.equal(confAfter, futureV9, "newer config_version must not be overwritten or downgraded");
});

test("80_aurora: pre-v7 upgrade backs up, renames struct_container_max_width, prunes only obsolete color keys, and preserves user overrides (#20)", () => {
  const legacyV5 = [
    "config aurora 'theme'",
    "\toption config_version '5'",
    "\toption nav_type 'mega-menu'",
    "\toption struct_container_max_width '96rem'",
    "\toption light_brand '#123456'",
    "\toption dark_bg '#0a0b0d'",
    "\toption light_legacy_removed_token '#deadbe'",
    "\toption dark_old_v1_accent '#abcdef'",
    "\toption logo_svg 'my-logo.svg'",
    "",
    "config toolbar_item",
    "\toption enabled '1'",
    "\toption title 'Router'",
    "\toption url '/cgi-bin/luci/admin/network'",
    "\toption icon 'my-router.svg'",
    "",
  ].join("\n");

  const { status, confAfter, backupAfter } = run80(legacyV5);
  assert.equal(status, 0);
  assert.equal(backupAfter, legacyV5, "pre-migration config must be backed up to /etc/aurora/pre-migrate.conf");
  assert.match(confAfter, /option config_version '7'/);
  assert.match(confAfter, /option struct_content_width_centered '96rem'/);
  assert.doesNotMatch(confAfter, /struct_container_max_width/);
  assert.match(confAfter, /option light_brand '#123456'/);
  assert.match(confAfter, /option dark_bg '#0a0b0d'/);
  assert.match(confAfter, /option nav_type 'mega-menu'/);
  assert.match(confAfter, /option logo_svg 'my-logo\.svg'/);
  assert.match(confAfter, /option title 'Router'/);
  assert.doesNotMatch(confAfter, /light_legacy_removed_token/);
  assert.doesNotMatch(confAfter, /dark_old_v1_accent/);
});

test("80_aurora: exits non-zero on corrupt config, missing template, or uci commit failure so boot retains uci-defaults (#20)", () => {
  // Corrupt / unreadable config -> exit 1
  assert.equal(run80("CORRUPT_UCI_SYNTAX!!!\n").status, 1);

  // Fresh install with missing template -> exit 1
  assert.equal(
    run80(null, {
      DEFAULT_TEMPLATE: "/nonexistent/default.template",
      SAGE_GREEN_TEMPLATE: "/nonexistent/sage.template",
      AMBER_SAND_TEMPLATE: "/nonexistent/amber.template",
      MONOCHROME_TEMPLATE: "/nonexistent/mono.template",
      SKY_BLUE_TEMPLATE: "/nonexistent/sky.template",
    }).status,
    1,
  );

  // Simulated ENOSPC / commit failure during upgrade -> exit 1
  const legacy = "config aurora 'theme'\n\toption config_version '6'\n\toption light_brand '#112233'\n";
  assert.equal(run80(legacy, { FAIL_UCI_COMMIT: "1" }).status, 1);
});

test("81_aurora-fonts and migrate-fonts: missing optional /www theme dir exits 0, critical failure exits 1 (#20)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-81-"));
  try {
    const okStub = join(dir, "rpcd-ok");
    writeFileSync(okStub, "#!/bin/sh\n[ \"$1\" = \"migrate-fonts\" ] && exit 0\nexit 1\n");
    chmodSync(okStub, 0o755);
    assert.equal(
      spawnSync("sh", [SCRIPT_81], { env: { ...process.env, RPCD_SCRIPT: okStub } }).status,
      0,
    );

    const failStub = join(dir, "rpcd-fail");
    writeFileSync(failStub, "#!/bin/sh\nexit 1\n");
    chmodSync(failStub, 0o755);
    assert.equal(
      spawnSync("sh", [SCRIPT_81], { env: { ...process.env, RPCD_SCRIPT: failStub } }).status,
      1,
      "81_aurora-fonts must exit 1 when migrate-fonts fails critically",
    );

    // Verify migrate_font_cache in luci.aurora handles absent /www/luci-static/aurora gracefully
    const rpcdSrc = readFileSync(RPCD, "utf8");
    const start = rpcdSrc.indexOf("migrate_font_cache() {");
    const end = rpcdSrc.indexOf("\n}\n", start) + 3;
    const fn = rpcdSrc.slice(start, end);
    const out = spawnSync(
      "sh",
      [
        "-c",
        `FONT_PATH="${join(dir, "missing-www/fonts")}"\nFONT_CSS_FILE="$FONT_PATH/aurora-font.css"\n${fn}\nmigrate_font_cache\n`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(out.status, 0, "missing optional /www/luci-static/aurora must be a graceful no-op");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
