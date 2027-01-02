#!/usr/bin/env node
/**
 * Zero-dependency headless Chrome CDP computed-style & geometry snapshot/diff
 * harness for LuCI themes in eamonxg/openwrt-aurora.
 *
 * Usage:
 *   node packages/devkit/tools/verify-computed-styles.mjs capture <aurora|shadcn> <out.json>
 *   node packages/devkit/tools/verify-computed-styles.mjs verify  <aurora|shadcn> <baseline.json> [--allow-intentional]
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { MicroColor } from "../../tokens/color-core.js";

const MONO_ROOT = resolve(import.meta.dirname, "../../..");

const KEY_PROPS = [
  "display",
  "position",
  "z-index",
  "box-sizing",
  "flex-direction",
  "align-items",
  "justify-content",
  "background-color",
  "color",
  "border-top-width",
  "border-top-style",
  "border-top-color",
  "border-top-left-radius",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "font-weight",
  "font-size",
  "text-transform",
  "opacity",
  "visibility",
  "box-shadow",
  "backdrop-filter",
];

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try {
      const p = execFileSync("which", [name], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  throw new Error("No Chrome/Chromium binary found (set CHROME_BIN)");
}

/** Canonical LuCI 25.12 DOM covering shell + widgets + modals + palette + syslog. */
function buildCanonicalHtml(theme, cssHref, navType = "sidebar") {
  const isAurora = theme === "aurora";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${cssHref}">
</head>
<body data-page="admin-status-overview" data-nav-type="${navType}">
  ${
    isAurora
      ? `<header><div class="header-content">
          <div class="navigation-controls"><button class="navigation-toggle" type="button"><svg viewBox="0 0 20 20"><line class="navigation-toggle-line navigation-toggle-line-top" x1="2.5" y1="5" x2="17.5" y2="5"/><line class="navigation-toggle-line navigation-toggle-line-middle" x1="2.5" y1="10" x2="17.5" y2="10"/><line class="navigation-toggle-line navigation-toggle-line-bottom" x1="2.5" y1="15" x2="17.5" y2="15"/></svg></button></div>
          <a class="brand" href="/">OpenWrt</a>
          <ul class="nav" id="topmenu"><li class="dropdown"><a class="menu menu-active" href="#">Status</a><div class="desktop-nav active"><ul class="desktop-nav-list"><li><a class="is-active-page" href="#">Overview</a></li></ul></div></li></ul>
          <ol class="header-crumb" id="header-crumb"><li class="current">Overview</li></ol>
          <button class="cmdk-trigger" id="cmdk-trigger" type="button"></button>
          <div id="indicators"><span data-indicator="poll-status" data-style="active">Refreshing</span><span data-indicator="uci-changes" data-count="2">2</span></div>
        </div></header>
        <aside class="sidebar-panel"><nav class="sidebar-panel-inner">
          <div class="sidebar-head"><a class="sidebar-brand" href="/">OpenWrt</a></div>
          <ul class="sidebar-list">
            <li class="navigation-group is-expanded is-active-group">
              <button class="nav-row navigation-group-toggle" data-section="status" type="button"><span class="nav-icon"></span><span class="nav-category-label">Status</span></button>
              <div class="navigation-group-region"><ul class="navigation-submenu-list sidebar-submenu"><li><a class="navigation-sublink is-active-page" href="#">Overview</a></li><li><a class="navigation-sublink" href="#">Firewall</a></li></ul></div>
            </li>
          </ul>
          <div class="sidebar-footer"><a class="nav-link" href="#">Log out</a></div>
        </nav></aside>`
      : `<div id="sidebar" data-shadcn-built="1">
          <aside class="shadcn-sidebar"><div class="sidebar-header"><span class="sidebar-brand-text">OpenWrt</span></div>
          <nav class="sidebar-nav"><div class="sidebar-accordion-item active" data-open="true"><button class="sidebar-nav-parent" type="button">Status</button><div class="sidebar-sub"><div class="sidebar-sub-inner"><div class="sidebar-sub-item active"><a class="sidebar-sub-link" href="#">Overview</a></div></div></div></div></nav></aside>
        </div>`
  }
  <div id="maincontent" tabindex="-1">
    <div id="tabmenu"><ul class="tabs"><li class="active"><a href="#">General</a></li><li><a href="#">Advanced</a></li></ul></div>
    <div id="view">
      <div class="alert-message warning"><h4>Warning Title</h4><p>Warning text</p><div class="right"><a class="btn" href="#">Action</a></div></div>
      <div class="alert-message success"><p>Saved</p></div>
      <div class="alert-message error"><p>Error</p></div>
      <div class="cbi-map">
        <h2>System</h2>
        <div class="cbi-map-descr">Configure basic system aspects.</div>
        <ul class="cbi-tabmenu"><li class="cbi-tab"><a href="#">Tab A</a></li><li data-errors="1"><a href="#">Tab B</a></li></ul>
        <div class="cbi-section">
          <h3>Network Interfaces</h3>
          <div class="cbi-section-descr">Logical interfaces.</div>
          <div class="network-status-table">
            <div class="ifacebox"><div class="ifacebox-head active">LAN</div><div class="ifacebox-body"><span class="ifacebadge ifacebadge-active">eth0</span><span class="zonebadge">lan</span></div></div>
          </div>
          <table class="table cbi-section-table">
            <thead><tr class="tr table-titles"><th class="th" data-sortable-row="true" data-sort-direction="asc">Name</th><th class="th">Status</th><th class="th">Actions</th></tr></thead>
            <tbody><tr class="tr"><td class="td" data-title="Name">br-lan</td><td class="td" data-title="Status"><div class="cbi-progressbar" title="65%"><div style="width:65%"></div></div></td><td class="td cbi-section-actions"><div><button class="cbi-button cbi-button-action" type="button">Edit</button><button class="cbi-button cbi-button-positive" type="button">Save</button><button class="cbi-button cbi-button-negative" type="button">Delete</button><button class="cbi-button" disabled type="button">Disabled</button></div></td></tr></tbody>
          </table>
          <div class="cbi-value">
            <label class="cbi-value-title">Hostname</label>
            <div class="cbi-value-field">
              <input class="cbi-input-text" type="text" value="OpenWrt">
              <input class="cbi-input-text cbi-input-invalid" type="text" value="bad">
              <select class="cbi-input-select"><option>UTC</option></select>
              <textarea class="cbi-input-textarea">notes</textarea>
              <span class="cbi-checkbox"><input type="checkbox" checked></span>
              <input type="radio" checked>
              <div class="cbi-dropdown" open><ul class="dropdown"><li display selected>Item 1</li><li>Item 2</li></ul><span class="open">▾</span></div>
              <div class="cbi-value-description"> router hostname</div>
            </div>
          </div>
          <span class="label">Default</span> <span class="label success">Up</span> <span class="label warning">Down</span> <span class="label notice">Pending</span>
          <span class="cbi-tooltip-container">Hover<span class="cbi-tooltip">Tooltip body</span></span>
        </div>
        <div class="cbi-page-actions"><div><button class="cbi-button cbi-button-apply" type="button">Save & Apply</button><button class="cbi-button cbi-button-save" type="button">Save</button><button class="cbi-button cbi-button-reset" type="button">Reset</button></div></div>
      </div>
      <div id="content_syslog" class="log-enhanced"><div class="syslog-view"><div class="log-row lv-info"><span class="log-time">Sat Jan  2 10:00:00 2027</span> <span class="log-sev">daemon.info</span> <span class="log-tag">netifd:</span> <span class="log-msg">Interface up</span></div><div class="log-row lv-err"><span class="log-sev">kern.err</span> <span class="log-msg">Fault</span></div></div></div>
    </div>
    ${isAurora ? `<footer><span>Powered by LuCI</span><ul class="breadcrumb"><li class="active"><a href="#">Auto Refresh</a></li></ul><div class="theme-switcher"><label class="theme-option active" data-theme="device"><input type="radio" checked><span class="theme-icon"></span></label></div></footer>` : ""}
  </div>
  <div class="cmdk-panel"><div class="cmdk-inputrow"><input class="cmdk-input" placeholder="Search..."><button class="cmdk-clear" type="button"></button></div><div class="cmdk-list"><a class="cmdk-row is-selected" href="#"><span class="cmdk-title"><mark>Over</mark>view</span><span class="cmdk-group-name">Status</span></a></div><div class="cmdk-footer"><kbd>ESC</kbd></div></div>
</body>
</html>`;
}

const PROBE_SELECTORS = [
  ["body", "body"],
  ["header", "header"],
  ["sidebar", ".sidebar-panel-inner, .shadcn-sidebar"],
  ["nav_active", ".navigation-sublink.is-active-page, .sidebar-sub-item.active .sidebar-sub-link"],
  ["maincontent", "#maincontent"],
  ["tabs_active", ".tabs > li.active > a"],
  ["tabmenu_active", ".cbi-tabmenu li.cbi-tab a"],
  ["alert_warn", ".alert-message.warning"],
  ["alert_err", ".alert-message.error"],
  ["card", "#maincontent .cbi-section"],
  ["card_h3", ".cbi-section h3"],
  ["ifacebox", ".ifacebox"],
  ["ifacebox_head", ".ifacebox-head.active"],
  ["ifacebadge", ".ifacebadge.ifacebadge-active"],
  ["table", "table.table"],
  ["table_th", "table.table th.th"],
  ["table_td", "table.table td.td"],
  ["progressbar", ".cbi-progressbar"],
  ["progressbar_fill", ".cbi-progressbar > div"],
  ["btn_default", ".cbi-button[disabled]"],
  ["btn_action", ".cbi-button-action"],
  ["btn_positive", ".cbi-button-positive"],
  ["btn_negative", ".cbi-button-negative"],
  ["input_text", ".cbi-input-text:not(.cbi-input-invalid)"],
  ["input_invalid", ".cbi-input-invalid"],
  ["select", "select.cbi-input-select"],
  ["textarea", "textarea.cbi-input-textarea"],
  ["checkbox", "input[type='checkbox']"],
  ["dropdown_menu", ".cbi-dropdown[open] > ul.dropdown"],
  ["label_success", ".label.success"],
  ["tooltip", ".cbi-tooltip"],
  ["syslog_view", ".syslog-view"],
  ["syslog_err_row", ".syslog-view .lv-err"],
  ["cmdk_panel", ".cmdk-panel"],
  ["cmdk_selected", ".cmdk-row.is-selected"],
];

async function captureTheme(theme) {
  const chromeBin = findChrome();
  const profile = mkdtempSync(join(tmpdir(), "cdp-styles-"));
  const workHtml = join(profile, `${theme}-canonical.html`);
  const cssPath = resolve(MONO_ROOT, `themes/luci-theme-${theme}/htdocs/luci-static/${theme}/main.css`);
  if (!existsSync(cssPath)) throw new Error(`Missing built stylesheet: ${cssPath}`);

  writeFileSync(workHtml, buildCanonicalHtml(theme, pathToFileURL(cssPath).href), "utf8");

  const chrome = spawn(
    chromeBin,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--allow-file-access-from-files",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(80);
    const f = join(profile, "DevToolsActivePort");
    if (existsSync(f)) port = +readFileSync(f, "utf8").split("\n")[0];
  }
  if (!port) throw new Error("Chrome did not expose DevToolsActivePort");

  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("CDP connect failed")), { once: true });
  });

  let mid = 0;
  const pending = new Map();
  const handlers = new Set();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else for (const h of handlers) h(m);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const id = ++mid;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const snapshot = { theme, capturedAt: new Date().toISOString(), matrix: {} };

  try {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);

    for (const width of [1280, 390]) {
      await send(
        "Emulation.setDeviceMetricsOverride",
        { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 },
        sessionId,
      );
      const loaded = new Promise((res) => {
        const h = (m) => {
          if (m.method === "Page.loadEventFired" && m.sessionId === sessionId) {
            handlers.delete(h);
            res();
          }
        };
        handlers.add(h);
      });
      await send("Page.navigate", { url: pathToFileURL(workHtml).href }, sessionId);
      await loaded;

      for (const dark of [false, true]) {
        const key = `${width}px_${dark ? "dark" : "light"}`;
        const expr = `(() => {
          document.documentElement.setAttribute("data-darkmode", ${JSON.stringify(String(dark))});
          for (const a of document.getAnimations()) {
            try { a.finish(); } catch {}
          }
          const probes = ${JSON.stringify(PROBE_SELECTORS)};
          const props = ${JSON.stringify(KEY_PROPS)};
          const out = {};
          // QModem top-level CSSOM progressbar check (P0-2 regression gate!)
          let topLevelProgressbar = false;
          for (const s of document.styleSheets) {
            try {
              for (const r of s.cssRules) {
                if (r.selectorText && r.selectorText.includes(".cbi-progressbar")) {
                  topLevelProgressbar = true;
                }
              }
            } catch {}
          }
          out.__cssom = { topLevelProgressbar };
          for (const [id, sel] of probes) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const cs = getComputedStyle(el);
            const styles = {};
            for (const p of props) styles[p] = cs.getPropertyValue(p);
            out[id] = styles;
          }
          return out;
        })()`;
        const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }, sessionId);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
        snapshot.matrix[key] = r.result.value;
      }
    }
    await send("Target.closeTarget", { targetId });
  } finally {
    ws.close();
    chrome.kill();
    await sleep(150);
    rmSync(profile, { recursive: true, force: true });
  }
  return snapshot;
}

const [mode, theme, filePath, ...flags] = process.argv.slice(2);
if (!["capture", "verify"].includes(mode) || !["aurora", "shadcn"].includes(theme) || !filePath) {
  console.error(
    "Usage: verify-computed-styles.mjs <capture|verify> <aurora|shadcn> <file.json> [--allow-intentional]",
  );
  process.exit(2);
}

const allowIntentional = flags.includes("--allow-intentional");
const current = await captureTheme(theme);

if (mode === "capture") {
  mkdirSync(dirname(resolve(filePath)), { recursive: true });
  writeFileSync(resolve(filePath), JSON.stringify(current, null, 2) + "\n", "utf8");
  console.log(`Captured ${theme} computed-style baseline -> ${filePath}`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(resolve(filePath), "utf8"));
const diffs = [];

// Strip Tailwind v4's transparent 0px placeholder shadow layers (`rgba(0, 0, 0, 0) 0px 0px 0px 0px`)
// so visible shadow geometry is compared strictly without false positives from removed --tw-* slots.
function normalizeShadow(val) {
  if (!val || val === "none") return "none";
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of val) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  const visible = parts.filter(
    (p) =>
      !/^(?:rgba\(0,\s*0,\s*0,\s*0\)|oklch\(0\s+0\s+0\s*\/\s*0\))\s+0px\s+0px\s+0px\s+0px(?:\s+inset)?$/.test(
        p,
      ),
  );
  return visible.length ? visible.join(", ") : "none";
}

function colorsEquivalent(a, b) {
  if (a === b) return true;
  if (!a || !b || a === "none" || b === "none") return false;
  try {
    const ca = new MicroColor(a).to("oklab");
    const cb = new MicroColor(b).to("oklab");
    if (Math.abs(ca.alpha - cb.alpha) > 0.006) return false;
    if (ca.alpha === 0 && cb.alpha === 0) return true;
    const dL = (ca.coords[0] || 0) - (cb.coords[0] || 0);
    const da = (ca.coords[1] || 0) - (cb.coords[1] || 0);
    const db = (ca.coords[2] || 0) - (cb.coords[2] || 0);
    return Math.hypot(dL, da, db) <= 0.003;
  } catch {
    return false;
  }
}

function shadowsEquivalent(a, b) {
  const na = normalizeShadow(a);
  const nb = normalizeShadow(b);
  if (na === nb) return true;
  if (na === "none" || nb === "none") return false;
  const colorTokenRe = /(?:oklch|oklab|lab|lch|rgb|rgba|hsl|hsla|color)\([^)]+\)/gi;
  const ca = [...na.matchAll(colorTokenRe)].map((m) => m[0]);
  const cb = [...nb.matchAll(colorTokenRe)].map((m) => m[0]);
  if (ca.length !== cb.length) return false;
  const skelA = na.replace(colorTokenRe, "<C>");
  const skelB = nb.replace(colorTokenRe, "<C>");
  if (skelA !== skelB) return false;
  return ca.every((col, idx) => colorsEquivalent(col, cb[idx]));
}

for (const [cell, baseProbes] of Object.entries(baseline.matrix)) {
  const curProbes = current.matrix[cell] ?? {};
  if (!curProbes.__cssom?.topLevelProgressbar) {
    diffs.push(`${cell} __cssom.topLevelProgressbar became false (QModem probe regression!)`);
  }
  for (const [id, baseStyles] of Object.entries(baseProbes)) {
    if (id === "__cssom") continue;
    const curStyles = curProbes[id];
    if (!curStyles) {
      diffs.push(`${cell} [${id}]: element missing in current snapshot`);
      continue;
    }
    for (const [prop, baseVal] of Object.entries(baseStyles)) {
      const curVal = curStyles[prop];
      if (baseVal === curVal) continue;
      if (
        (prop === "background-color" || prop === "color" || prop === "border-top-color") &&
        colorsEquivalent(baseVal, curVal)
      ) {
        continue;
      }
      if (prop === "box-shadow" && shadowsEquivalent(baseVal, curVal)) {
        continue;
      }
      // Invisible border-style / border-color differences when border-width is 0px on both sides
      if (
        (prop === "border-top-style" || prop === "border-top-color") &&
        baseStyles["border-top-width"] === "0px" &&
        curStyles["border-top-width"] === "0px"
      ) {
        continue;
      }
      // Intentional reviewed differences when --allow-intentional is enabled:
      // 1. Opaque dropdown_menu removing dead backdrop-filter blur
      // 2. Mobile cmdk_panel turning no-op saturate(1) into true backdrop-filter: none
      if (
        allowIntentional &&
        prop === "backdrop-filter" &&
        curVal === "none" &&
        (id === "dropdown_menu" || (id === "cmdk_panel" && baseVal === "saturate(1)"))
      ) {
        continue;
      }
      diffs.push(`${cell} [${id}] ${prop}: "${baseVal}" -> "${curVal}"`);
    }
  }
}

if (diffs.length > 0) {
  console.error(`Computed-style verification FAILED for ${theme} (${diffs.length} differences):`);
  for (const d of diffs.slice(0, 60)) console.error("  -", d);
  if (diffs.length > 60) console.error(`  ... and ${diffs.length - 60} more`);
  process.exit(1);
}

console.log(`Computed-style verification PASSED for ${theme} against ${filePath}`);
