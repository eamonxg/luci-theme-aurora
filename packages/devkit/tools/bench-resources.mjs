#!/usr/bin/env node
/**
 * Zero-dependency CPU & memory resource benchmark harness for OpenWrt LuCI themes.
 *
 * Measures BOTH router-side (OpenWrt /proc via SSH) and browser-side (Chrome CDP)
 * CPU time and memory footprint across:
 *   1. --mode live            : Live OpenWrt router (bootstrap vs aurora vs shadcn)
 *                               - Active navigation (14 clicks across 7 standard LuCI views)
 *                               - Router Page Cache cold-load delta (after drop_caches)
 *                               - SPA 30-click memory stability / leak check
 *                               - Background-tab idle polling CPU & RPC count
 *   2. --mode release-compare : Old vs New GitHub Release assets in Chrome CDP
 *                               - CSS rule count, Style Recalc + Layout CPU (1x & 4x throttle)
 *                               - Login & Dashboard Renderer RSS + JS Heap
 *                               - aurora-config color engine parse/heap/derivation CPU
 *
 * Usage:
 *   node packages/devkit/tools/bench-resources.mjs --mode live --host 192.168.1.1 --out docs/benchmarks/out.json
 *   node packages/devkit/tools/bench-resources.mjs --mode release-compare --releases-dir <dir> --out docs/benchmarks/out.json
 */

import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const DEFAULT_VIEWS = [
  "admin/status/routesj",
  "admin/status/nftables",
  "admin/status/logs/syslog",
  "admin/status/processes",
  "admin/status/realtime/load",
  "admin/system/system",
  "admin/system/admin/password",
];

function parseArgs(argv) {
  const args = {
    mode: "live",
    host: "192.168.1.1",
    sshUser: "root",
    password: "",
    themes: ["bootstrap", "aurora", "shadcn"],
    views: DEFAULT_VIEWS,
    rounds: 3,
    idleSec: 20,
    leakClicks: 30,
    releasesDir: "",
    out: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === "--mode" && v) {
      args.mode = v;
      i++;
    } else if (k === "--host" && v) {
      args.host = v;
      i++;
    } else if (k === "--ssh-user" && v) {
      args.sshUser = v;
      i++;
    } else if (k === "--password" && v !== undefined) {
      args.password = v;
      i++;
    } else if (k === "--themes" && v) {
      args.themes = v.split(",").filter(Boolean);
      i++;
    } else if (k === "--views" && v) {
      args.views = v.split(",").filter(Boolean);
      i++;
    } else if (k === "--rounds" && v) {
      args.rounds = Math.max(1, Number(v) || 3);
      i++;
    } else if (k === "--idle-sec" && v) {
      args.idleSec = Math.max(5, Number(v) || 20);
      i++;
    } else if (k === "--leak-clicks" && v) {
      args.leakClicks = Math.max(10, Number(v) || 30);
      i++;
    } else if (k === "--releases-dir" && v) {
      args.releasesDir = v;
      i++;
    } else if (k === "--out" && v) {
      args.out = v;
      i++;
    }
  }
  return args;
}

function median(values) {
  const nums = values.filter((n) => typeof n === "number" && Number.isFinite(n));
  if (!nums.length) return null;
  const sorted = nums.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round(val, digits = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const p = 10 ** digits;
  return Math.round(val * p) / p;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    try {
      const p = execFileSync("which", [name], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  throw new Error("No Chrome/Chromium binary found (set CHROME_BIN)");
}

// ---------------------------------------------------------------------------
// Minimal zero-dependency Chrome CDP controller (Node 24 WebSocket)
// ---------------------------------------------------------------------------
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolveConnect, rejectConnect) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener("open", () => resolveConnect(), { once: true });
      ws.addEventListener("error", (e) => rejectConnect(e), { once: true });
      ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id) {
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
            else p.resolve(msg.result);
          }
        } else if (msg.method) {
          const key = `${msg.sessionId || ""}:${msg.method}`;
          for (const fn of this.listeners.get(key) || []) fn(msg.params, msg.sessionId);
          for (const fn of this.listeners.get(`*:${msg.method}`) || []) fn(msg.params, msg.sessionId);
        }
      });
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn, sessionId = "*") {
    const key = `${sessionId}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
    return () => this.listeners.get(key)?.delete(fn);
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function launchChrome() {
  const chromeBin = findChrome();
  const profileDir = mkdtempSync(join(tmpdir(), "aurora-bench-chrome-"));
  const proc = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-component-update",
      "--metrics-recording-only",
      "--mute-audio",
      "--window-size=1440,960",
      `--user-data-dir=${profileDir}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  let stderrBuf = "";
  const wsUrl = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(
      () => rejectUrl(new Error(`Chrome startup timed out:\n${stderrBuf}`)),
      15000,
    );
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolveUrl(m[1]);
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Chrome exited (${code}):\n${stderrBuf}`));
    });
  });

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();

  return {
    cdp,
    pid: proc.pid,
    async close() {
      cdp.close();
      try {
        proc.kill("SIGTERM");
      } catch {}
      await sleep(250);
      try {
        proc.kill("SIGKILL");
      } catch {}
      rmSync(profileDir, { recursive: true, force: true });
    },
  };
}

function getChromeRendererMemoryKiB(parentPid) {
  try {
    const out = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,command="], {
      encoding: "utf8",
    });
    let maxRendererRss = 0;
    let totalRendererRss = 0;
    let rendererCount = 0;
    for (const line of out.split("\n")) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
      if (!m) continue;
      const ppid = Number(m[2]);
      const rss = Number(m[3]);
      const cmd = m[4];
      if (ppid === parentPid && cmd.includes("--type=renderer")) {
        rendererCount++;
        totalRendererRss += rss;
        if (rss > maxRendererRss) maxRendererRss = rss;
      }
    }
    return { rendererCount, maxRendererRssKiB: maxRendererRss, totalRendererRssKiB: totalRendererRss };
  } catch {
    return { rendererCount: 0, maxRendererRssKiB: 0, totalRendererRssKiB: 0 };
  }
}

async function createPageSession(cdp) {
  const { browserContextId } = await cdp.send("Target.createBrowserContext", {
    disposeOnDetach: true,
  });
  const { targetId } = await cdp.send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });
  const { sessionId } = await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Network.enable", {}, sessionId);
  await cdp.send("Performance.enable", { timeDomain: "timeTicks" }, sessionId);
  await cdp.send("HeapProfiler.enable", {}, sessionId);
  await cdp.send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  await cdp.send(
    "Network.setExtraHTTPHeaders",
    { headers: { "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8" } },
    sessionId,
  );

  return {
    browserContextId,
    targetId,
    sessionId,
    async evalJs(expression) {
      const res = await cdp.send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (res.exceptionDetails) {
        throw new Error(
          `Runtime exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
        );
      }
      return res.result?.value;
    },
    async metrics(gc = false) {
      if (gc) {
        await cdp.send("HeapProfiler.collectGarbage", {}, sessionId);
        await sleep(50);
      }
      const [{ metrics }, dom] = await Promise.all([
        cdp.send("Performance.getMetrics", {}, sessionId),
        cdp.send("Memory.getDOMCounters", {}, sessionId),
      ]);
      const map = Object.fromEntries(metrics.map((m) => [m.name, m.value]));
      return {
        taskMs: (map.TaskDuration || 0) * 1000,
        scriptMs: (map.ScriptDuration || 0) * 1000,
        recalcStyleMs: (map.RecalcStyleDuration || 0) * 1000,
        layoutMs: (map.LayoutDuration || 0) * 1000,
        jsHeapUsedMiB: (map.JSHeapUsedSize || 0) / (1024 * 1024),
        jsHeapTotalMiB: (map.JSHeapTotalSize || 0) / (1024 * 1024),
        nodes: dom.nodes ?? map.Nodes ?? 0,
        listeners: dom.jsEventListeners ?? map.JSEventListeners ?? 0,
        documents: dom.documents ?? map.Documents ?? 0,
      };
    },
    async dispose() {
      try {
        await cdp.send("Target.disposeBrowserContext", { browserContextId });
      } catch {}
    },
  };
}

// ---------------------------------------------------------------------------
// Router SSH /proc telemetry (zero external dependencies on OpenWrt)
// ---------------------------------------------------------------------------
function sshExec(host, user, cmd) {
  return execFileSync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", `${user}@${host}`, cmd],
    { encoding: "utf8" },
  );
}

function readRouterSnapshot(host, user) {
  const script = `
echo "===SYSSTAT==="
head -n 1 /proc/stat
echo "===MEMINFO==="
grep -E "^(MemTotal|MemFree|MemAvailable|Buffers|Cached):" /proc/meminfo
echo "===PROCS==="
for name in uhttpd rpcd ubusd; do
  for pid in $(pidof "$name" 2>/dev/null); do
    [ -r "/proc/$pid/stat" ] || continue
    echo "PROC_BEGIN $name $pid"
    cat "/proc/$pid/stat"
    grep -E "^(VmRSS|VmHWM|VmSize):" "/proc/$pid/status" 2>/dev/null
    echo "PROC_END"
  done
done
`;
  const raw = sshExec(host, user, script);
  const snap = {
    sysActiveTicks: 0,
    sysTotalTicks: 0,
    memKiB: {},
    procs: {
      uhttpd: { pids: [], selfTicks: 0, childTicks: 0, rssKiB: 0, hwmKiB: 0 },
      rpcd: { pids: [], selfTicks: 0, childTicks: 0, rssKiB: 0, hwmKiB: 0 },
      ubusd: { pids: [], selfTicks: 0, childTicks: 0, rssKiB: 0, hwmKiB: 0 },
    },
  };

  let section = "";
  let curProc = null;
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === "===SYSSTAT===" || trimmed === "===MEMINFO===" || trimmed === "===PROCS===") {
      section = trimmed;
      continue;
    }
    if (section === "===SYSSTAT===" && trimmed.startsWith("cpu ")) {
      const cols = trimmed.split(/\s+/).slice(1).map(Number);
      // user(0) nice(1) system(2) idle(3) iowait(4) irq(5) softirq(6) steal(7)
      snap.sysActiveTicks = (cols[0] || 0) + (cols[1] || 0) + (cols[2] || 0) + (cols[5] || 0) + (cols[6] || 0);
      snap.sysTotalTicks = cols.reduce((a, b) => a + (b || 0), 0);
    } else if (section === "===MEMINFO===") {
      const m = trimmed.match(/^([^:]+):\s+(\d+)\s+kB$/);
      if (m) snap.memKiB[m[1]] = Number(m[2]);
    } else if (section === "===PROCS===") {
      if (trimmed.startsWith("PROC_BEGIN ")) {
        const [, name, pid] = trimmed.split(/\s+/);
        curProc = { name, pid: Number(pid), statRead: false };
      } else if (trimmed === "PROC_END") {
        curProc = null;
      } else if (curProc && !curProc.statRead) {
        curProc.statRead = true;
        const rparen = trimmed.lastIndexOf(")");
        if (rparen !== -1) {
          // Fields after ") ": index 0 is state (field 3), so utime(14)=11, stime(15)=12, cutime(16)=13, cstime(17)=14
          const f = trimmed.slice(rparen + 2).split(/\s+/);
          const utime = Number(f[11] || 0);
          const stime = Number(f[12] || 0);
          const cutime = Number(f[13] || 0);
          const cstime = Number(f[14] || 0);
          const slot = snap.procs[curProc.name];
          slot.pids.push(curProc.pid);
          slot.selfTicks += utime + stime;
          slot.childTicks += cutime + cstime;
        }
      } else if (curProc) {
        const m = trimmed.match(/^(VmRSS|VmHWM):\s+(\d+)\s+kB$/);
        if (m) {
          const slot = snap.procs[curProc.name];
          if (m[1] === "VmRSS") slot.rssKiB += Number(m[2]);
          if (m[1] === "VmHWM") slot.hwmKiB += Number(m[2]);
        }
      }
    }
  }
  return snap;
}

function diffRouterSnapshots(before, after, hz = 100) {
  const tickMs = 1000 / hz;
  const procs = {};
  let totalDaemonSelfMs = 0;
  let totalDaemonChildMs = 0;
  for (const name of ["uhttpd", "rpcd", "ubusd"]) {
    const b = before.procs[name];
    const a = after.procs[name];
    const selfMs = Math.max(0, a.selfTicks - b.selfTicks) * tickMs;
    const childMs = Math.max(0, a.childTicks - b.childTicks) * tickMs;
    totalDaemonSelfMs += selfMs;
    totalDaemonChildMs += childMs;
    procs[name] = {
      selfMs: round(selfMs, 1),
      childMs: round(childMs, 1),
      totalMs: round(selfMs + childMs, 1),
      rssBeforeKiB: b.rssKiB,
      rssAfterKiB: a.rssKiB,
      hwmAfterKiB: a.hwmKiB,
    };
  }
  const sysActiveMs = Math.max(0, after.sysActiveTicks - before.sysActiveTicks) * tickMs;
  const sysTotalMs = Math.max(0, after.sysTotalTicks - before.sysTotalTicks) * tickMs;
  return {
    daemonTotalMs: round(totalDaemonSelfMs + totalDaemonChildMs, 1),
    daemonSelfMs: round(totalDaemonSelfMs, 1),
    daemonChildMs: round(totalDaemonChildMs, 1),
    sysActiveMs: round(sysActiveMs, 1),
    sysCpuPct: sysTotalMs > 0 ? round((sysActiveMs / sysTotalMs) * 100, 2) : null,
    cachedDeltaKiB: (after.memKiB.Cached || 0) - (before.memKiB.Cached || 0),
    memAvailDeltaKiB: (after.memKiB.MemAvailable || 0) - (before.memKiB.MemAvailable || 0),
    procs,
  };
}

async function loginLuci(host, password = "") {
  const body = new URLSearchParams({
    luci_username: "root",
    luci_password: password,
  }).toString();
  const resp = await fetch(`http://${host}/cgi-bin/luci/`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    redirect: "manual",
  });
  const setCookie = resp.headers.get("set-cookie") || "";
  const m = setCookie.match(/(sysauth_http|sysauth)=([^;]+)/);
  if (!m) {
    throw new Error(`LuCI login failed (status ${resp.status}, set-cookie=${setCookie})`);
  }
  return { cookieName: m[1], cookieValue: m[2] };
}

async function waitForViewRendered(page, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await page.evalJs(
      `Boolean(document.querySelector('#view > :not(.spinning):not(script):not(style)'))`,
    );
    if (ok) return true;
    await sleep(40);
  }
  return false;
}

async function navigateLuciView(page, cdp, host, viewPath, expectSpa) {
  const targetUrl = `http://${host}/cgi-bin/luci/${viewPath}`;
  if (expectSpa) {
    // Prefer clicking the real menu anchor so router SPA intercepts naturally
    const clicked = await page.evalJs(`(() => {
      const target = ${JSON.stringify(`/cgi-bin/luci/${viewPath}`)};
      const a = Array.from(document.querySelectorAll('a[href]')).find(el => {
        try { return new URL(el.href, location.origin).pathname === target; } catch { return false; }
      });
      if (a) { a.click(); return 'clicked'; }
      if (window.navigation) { window.navigation.navigate(target); return 'navapi'; }
      location.href = target;
      return 'location';
    })()`);
    // Wait until pathname updates and view settles
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const done = await page.evalJs(`(() => {
        const pathOk = location.pathname === ${JSON.stringify(`/cgi-bin/luci/${viewPath}`)};
        const viewOk = Boolean(document.querySelector('#view > :not(.spinning):not(script):not(style)'));
        const busy = document.documentElement.classList.contains('luci-nav-loading') || Boolean(document.querySelector('#view .spinning'));
        return pathOk && viewOk && !busy;
      })()`);
      if (done) return clicked;
      await sleep(35);
    }
    return clicked;
  }

  // Full document reload (bootstrap)
  const loaded = new Promise((resolveLoad) => {
    const off = cdp.on(
      "Page.loadEventFired",
      () => {
        off();
        resolveLoad();
      },
      page.sessionId,
    );
  });
  await cdp.send("Page.navigate", { url: targetUrl }, page.sessionId);
  await Promise.race([loaded, sleep(15000)]);
  await waitForViewRendered(page, 15000);
  return "full-reload";
}

function attachNetworkTracker(cdp, sessionId) {
  const reqUrls = new Map();
  const stats = { wireBytes: 0, reqCount: 0, cgiCount: 0, ubusCount: 0, staticCount: 0 };
  const offReq = cdp.on(
    "Network.requestWillBeSent",
    (p) => {
      reqUrls.set(p.requestId, p.request.url);
    },
    sessionId,
  );
  const offFin = cdp.on(
    "Network.loadingFinished",
    (p) => {
      stats.reqCount++;
      stats.wireBytes += p.encodedDataLength || 0;
      const url = reqUrls.get(p.requestId) || "";
      if (url.includes("/cgi-bin/luci")) stats.cgiCount++;
      else if (url.includes("/ubus")) stats.ubusCount++;
      else stats.staticCount++;
    },
    sessionId,
  );
  return {
    stats,
    reset() {
      stats.wireBytes = 0;
      stats.reqCount = 0;
      stats.cgiCount = 0;
      stats.ubusCount = 0;
      stats.staticCount = 0;
    },
    detach() {
      offReq();
      offFin();
    },
  };
}

// ---------------------------------------------------------------------------
// MODE 1: Live OpenWrt router + Chrome CDP resource benchmark
// ---------------------------------------------------------------------------
async function runLiveBenchmark(args) {
  const deviceInfo = sshExec(
    args.host,
    args.sshUser,
    `echo "model=$(cat /tmp/sysinfo/model 2>/dev/null)"
     echo "release=$(grep PRETTY_NAME /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d '\"')"
     echo "orig_theme=$(uci get luci.main.mediaurlbase 2>/dev/null)"
     echo "arch=$(uname -m)"
     echo "cpus=$(nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo)"`,
  );
  const meta = Object.fromEntries(
    deviceInfo
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const idx = l.indexOf("=");
        return [l.slice(0, idx), l.slice(idx + 1)];
      }),
  );
  const originalTheme = meta.orig_theme || "/luci-static/aurora";
  console.log(
    `[live] Target ${args.host} (${meta.model}, ${meta.arch}, ${meta.cpus} CPUs, original theme: ${originalTheme})`,
  );

  const chrome = await launchChrome();
  const report = {
    mode: "live",
    date: new Date().toISOString(),
    host: args.host,
    device: {
      model: meta.model,
      arch: meta.arch,
      cpus: Number(meta.cpus) || null,
      release: meta.release,
    },
    config: {
      themes: args.themes,
      views: args.views,
      clicksPerNavRound: args.views.length * 2,
      rounds: args.rounds,
      leakClicks: args.leakClicks,
      idleSec: args.idleSec,
    },
    themes: {},
  };

  try {
    const auth = await loginLuci(args.host, args.password);
    for (const theme of args.themes) {
      report.themes[theme] = {
        activeNavRounds: [],
        coldPageCacheRounds: [],
        spaLeakCheck: null,
        backgroundIdle: null,
        summary: {},
      };
    }

    // 1) Active navigation rounds (interleaved order to eliminate thermal/drift bias)
    for (let roundIdx = 0; roundIdx < args.rounds; roundIdx++) {
      const order =
        roundIdx % 2 === 0 ? [...args.themes] : [...args.themes].reverse();
      for (const theme of order) {
        const isSpa = theme !== "bootstrap";
        sshExec(
          args.host,
          args.sshUser,
          `uci set luci.main.mediaurlbase='/luci-static/${theme}' && uci commit luci`,
        );
        await sleep(300);

        const page = await createPageSession(chrome.cdp);
        const net = attachNetworkTracker(chrome.cdp, page.sessionId);
        try {
          await chrome.cdp.send(
            "Network.setCookie",
            {
              name: auth.cookieName,
              value: auth.cookieValue,
              domain: args.host,
              path: "/cgi-bin/luci/",
            },
            page.sessionId,
          );
          // Warm landing on overview
          const initLoad = new Promise((r) => {
            const off = chrome.cdp.on(
              "Page.loadEventFired",
              () => {
                off();
                r();
              },
              page.sessionId,
            );
          });
          await chrome.cdp.send(
            "Page.navigate",
            { url: `http://${args.host}/cgi-bin/luci/admin/status/overview` },
            page.sessionId,
          );
          await Promise.race([initLoad, sleep(15000)]);
          await waitForViewRendered(page, 15000);
          await sleep(500);

          // Baseline snapshots
          net.reset();
          let prevBrowser = await page.metrics(true);
          let accTaskMs = 0;
          let accScriptMs = 0;
          let accStyleMs = 0;
          let accLayoutMs = 0;
          const routerBefore = readRouterSnapshot(args.host, args.sshUser);
          const t0 = performance.now();

          // 2 full passes across the 7 standard views = 14 clicks
          const seq = [...args.views, ...args.views];
          for (const view of seq) {
            await navigateLuciView(page, chrome.cdp, args.host, view, isSpa);
            await sleep(120);
            const curBrowser = await page.metrics(false);
            const stepDelta = (cur, prev) => (cur >= prev ? cur - prev : cur);
            accTaskMs += stepDelta(curBrowser.taskMs, prevBrowser.taskMs);
            accScriptMs += stepDelta(curBrowser.scriptMs, prevBrowser.scriptMs);
            accStyleMs += stepDelta(curBrowser.recalcStyleMs, prevBrowser.recalcStyleMs);
            accLayoutMs += stepDelta(curBrowser.layoutMs, prevBrowser.layoutMs);
            prevBrowser = curBrowser;
          }

          const wallMs = performance.now() - t0;
          await sleep(200);
          const routerAfter = readRouterSnapshot(args.host, args.sshUser);
          const browserAfter = await page.metrics(true);
          const procMem = getChromeRendererMemoryKiB(chrome.pid);
          const rDiff = diffRouterSnapshots(routerBefore, routerAfter);

          const sample = {
            round: roundIdx + 1,
            clicks: seq.length,
            wallMs: round(wallMs, 1),
            router: rDiff,
            browser: {
              taskDeltaMs: round(accTaskMs, 1),
              scriptDeltaMs: round(accScriptMs, 1),
              recalcStyleDeltaMs: round(accStyleMs, 1),
              layoutDeltaMs: round(accLayoutMs, 1),
              jsHeapUsedMiB: round(browserAfter.jsHeapUsedMiB, 2),
              nodes: browserAfter.nodes,
              listeners: browserAfter.listeners,
              rendererRssMiB: round(procMem.maxRendererRssKiB / 1024, 2),
            },
            network: {
              wireKiB: round(net.stats.wireBytes / 1024, 1),
              reqCount: net.stats.reqCount,
              cgiCount: net.stats.cgiCount,
              ubusCount: net.stats.ubusCount,
            },
          };
          report.themes[theme].activeNavRounds.push(sample);
          console.log(
            `[live][nav r${roundIdx + 1}] ${theme.padEnd(9)} | router daemon CPU=${sample.router.daemonTotalMs}ms (uhttpd=${sample.router.procs.uhttpd.totalMs}ms, child=${sample.router.procs.uhttpd.childMs}ms) | browser task=${sample.browser.taskDeltaMs}ms style=${sample.browser.recalcStyleDeltaMs}ms | heap=${sample.browser.jsHeapUsedMiB}MiB rss=${sample.browser.rendererRssMiB}MiB | wire=${sample.network.wireKiB}KiB cgi=${sample.network.cgiCount}`,
          );
        } finally {
          net.detach();
          await page.dispose();
        }
      }
    }

    // 2) Cold load + Router Page Cache delta (2 rounds each after drop_caches)
    for (const theme of args.themes) {
      const isSpa = theme !== "bootstrap";
      sshExec(
        args.host,
        args.sshUser,
        `uci set luci.main.mediaurlbase='/luci-static/${theme}' && uci commit luci`,
      );
      for (let r = 0; r < 2; r++) {
        sshExec(args.host, args.sshUser, `sync && echo 3 > /proc/sys/vm/drop_caches`);
        await sleep(300);
        const routerBefore = readRouterSnapshot(args.host, args.sshUser);

        const page = await createPageSession(chrome.cdp);
        const net = attachNetworkTracker(chrome.cdp, page.sessionId);
        try {
          // Visit unauthenticated login page first (cold CSS + login assets)
          const loginLoad = new Promise((res) => {
            const off = chrome.cdp.on("Page.loadEventFired", () => { off(); res(); }, page.sessionId);
          });
          await chrome.cdp.send("Page.navigate", { url: `http://${args.host}/cgi-bin/luci/` }, page.sessionId);
          await Promise.race([loginLoad, sleep(10000)]);
          await sleep(400);
          const loginMetrics = await page.metrics(true);
          const loginRss = getChromeRendererMemoryKiB(chrome.pid);

          // Set auth cookie & load overview + 3 views
          await chrome.cdp.send(
            "Network.setCookie",
            {
              name: auth.cookieName,
              value: auth.cookieValue,
              domain: args.host,
              path: "/cgi-bin/luci/",
            },
            page.sessionId,
          );
          const ovLoad = new Promise((res) => {
            const off = chrome.cdp.on("Page.loadEventFired", () => { off(); res(); }, page.sessionId);
          });
          await chrome.cdp.send(
            "Page.navigate",
            { url: `http://${args.host}/cgi-bin/luci/admin/status/overview` },
            page.sessionId,
          );
          await Promise.race([ovLoad, sleep(15000)]);
          await waitForViewRendered(page, 15000);
          for (const view of args.views.slice(0, 3)) {
            await navigateLuciView(page, chrome.cdp, args.host, view, isSpa);
            await sleep(100);
          }
          await sleep(300);
          const routerAfter = readRouterSnapshot(args.host, args.sshUser);
          const rDiff = diffRouterSnapshots(routerBefore, routerAfter);
          const sample = {
            round: r + 1,
            routerCachedDeltaKiB: rDiff.cachedDeltaKiB,
            routerDaemonCpuMs: rDiff.daemonTotalMs,
            loginBrowser: {
              taskMs: round(loginMetrics.taskMs, 1),
              scriptMs: round(loginMetrics.scriptMs, 1),
              recalcStyleMs: round(loginMetrics.recalcStyleMs, 1),
              layoutMs: round(loginMetrics.layoutMs, 1),
              jsHeapUsedMiB: round(loginMetrics.jsHeapUsedMiB, 2),
              rendererRssMiB: round(loginRss.maxRendererRssKiB / 1024, 2),
            },
            totalWireKiB: round(net.stats.wireBytes / 1024, 1),
          };
          report.themes[theme].coldPageCacheRounds.push(sample);
          console.log(
            `[live][cold r${r + 1}] ${theme.padEnd(9)} | router Cached Δ=${sample.routerCachedDeltaKiB} KiB | login browser task=${sample.loginBrowser.taskMs}ms heap=${sample.loginBrowser.jsHeapUsedMiB}MiB rss=${sample.loginBrowser.rendererRssMiB}MiB`,
          );
        } finally {
          net.detach();
          await page.dispose();
        }
      }
    }

    // 3) SPA Memory Stability / Leak Check (30 consecutive clicks)
    for (const theme of args.themes) {
      const isSpa = theme !== "bootstrap";
      sshExec(
        args.host,
        args.sshUser,
        `uci set luci.main.mediaurlbase='/luci-static/${theme}' && uci commit luci`,
      );
      await sleep(250);
      const page = await createPageSession(chrome.cdp);
      try {
        await chrome.cdp.send(
          "Network.setCookie",
          {
            name: auth.cookieName,
            value: auth.cookieValue,
            domain: args.host,
            path: "/cgi-bin/luci/",
          },
          page.sessionId,
        );
        const initLoad = new Promise((r) => {
          const off = chrome.cdp.on("Page.loadEventFired", () => { off(); r(); }, page.sessionId);
        });
        await chrome.cdp.send(
          "Page.navigate",
          { url: `http://${args.host}/cgi-bin/luci/admin/status/overview` },
          page.sessionId,
        );
        await Promise.race([initLoad, sleep(15000)]);
        await waitForViewRendered(page, 15000);
        await sleep(300);

        const checkpoints = [];
        const checkAt = new Set([1, 10, 20, args.leakClicks]);
        for (let i = 1; i <= args.leakClicks; i++) {
          const view = args.views[(i - 1) % args.views.length];
          await navigateLuciView(page, chrome.cdp, args.host, view, isSpa);
          if (checkAt.has(i)) {
            await sleep(200);
            const m = await page.metrics(true);
            const rss = getChromeRendererMemoryKiB(chrome.pid);
            checkpoints.push({
              click: i,
              view,
              jsHeapUsedMiB: round(m.jsHeapUsedMiB, 2),
              nodes: m.nodes,
              listeners: m.listeners,
              documents: m.documents,
              rendererRssMiB: round(rss.maxRendererRssKiB / 1024, 2),
            });
          }
        }
        report.themes[theme].spaLeakCheck = {
          clicks: args.leakClicks,
          checkpoints,
          heapGrowthMiB: round(
            checkpoints[checkpoints.length - 1].jsHeapUsedMiB - checkpoints[0].jsHeapUsedMiB,
            2,
          ),
          nodeGrowth: checkpoints[checkpoints.length - 1].nodes - checkpoints[0].nodes,
          listenerGrowth:
            checkpoints[checkpoints.length - 1].listeners - checkpoints[0].listeners,
        };
        const first = checkpoints[0];
        const last = checkpoints[checkpoints.length - 1];
        console.log(
          `[live][leak ${args.leakClicks}x] ${theme.padEnd(9)} | heap ${first.jsHeapUsedMiB} -> ${last.jsHeapUsedMiB} MiB (Δ${report.themes[theme].spaLeakCheck.heapGrowthMiB}) | nodes ${first.nodes} -> ${last.nodes} | listeners ${first.listeners} -> ${last.listeners}`,
        );
      } finally {
        await page.dispose();
      }
    }

    // 4) Background Tab Idle Polling Test (realtime/load hidden for idleSec)
    for (const theme of args.themes) {
      sshExec(
        args.host,
        args.sshUser,
        `uci set luci.main.mediaurlbase='/luci-static/${theme}' && uci commit luci`,
      );
      await sleep(250);
      const page = await createPageSession(chrome.cdp);
      const net = attachNetworkTracker(chrome.cdp, page.sessionId);
      let fgTargetId = null;
      try {
        await chrome.cdp.send(
          "Network.setCookie",
          {
            name: auth.cookieName,
            value: auth.cookieValue,
            domain: args.host,
            path: "/cgi-bin/luci/",
          },
          page.sessionId,
        );
        const initLoad = new Promise((r) => {
          const off = chrome.cdp.on("Page.loadEventFired", () => { off(); r(); }, page.sessionId);
        });
        await chrome.cdp.send(
          "Page.navigate",
          { url: `http://${args.host}/cgi-bin/luci/admin/status/realtime/load` },
          page.sessionId,
        );
        await Promise.race([initLoad, sleep(15000)]);
        await waitForViewRendered(page, 15000);
        await sleep(1500);

        // Open a foreground tab in the same browserContext so the LuCI tab becomes natively hidden
        const created = await chrome.cdp.send("Target.createTarget", {
          url: "about:blank",
          browserContextId: page.browserContextId,
        });
        fgTargetId = created.targetId;
        await chrome.cdp.send("Target.activateTarget", { targetId: fgTargetId });
        await sleep(1000);

        const visState = await page.evalJs(`document.visibilityState`);
        net.reset();
        const routerBefore = readRouterSnapshot(args.host, args.sshUser);
        const browserBefore = await page.metrics(false);
        await sleep(args.idleSec * 1000);
        const routerAfter = readRouterSnapshot(args.host, args.sshUser);
        const browserAfter = await page.metrics(false);
        const rDiff = diffRouterSnapshots(routerBefore, routerAfter);

        report.themes[theme].backgroundIdle = {
          durationSec: args.idleSec,
          visibilityState: visState,
          ubusRequests: net.stats.ubusCount,
          totalRequests: net.stats.reqCount,
          wireKiB: round(net.stats.wireBytes / 1024, 1),
          routerDaemonCpuMs: rDiff.daemonTotalMs,
          routerUhttpdMs: rDiff.procs.uhttpd.totalMs,
          routerRpcdMs: rDiff.procs.rpcd.totalMs,
          routerUbusdMs: rDiff.procs.ubusd.totalMs,
          browserTaskDeltaMs: round(Math.max(0, browserAfter.taskMs - browserBefore.taskMs), 1),
        };
        console.log(
          `[live][idle ${args.idleSec}s] ${theme.padEnd(9)} | vis=${visState} | ubus=${net.stats.ubusCount} reqs | router daemon CPU=${rDiff.daemonTotalMs}ms | browser task=${report.themes[theme].backgroundIdle.browserTaskDeltaMs}ms`,
        );
      } finally {
        if (fgTargetId) {
          try {
            await chrome.cdp.send("Target.closeTarget", { targetId: fgTargetId });
          } catch {}
        }
        net.detach();
        await page.dispose();
      }
    }

    // Build summaries
    for (const theme of args.themes) {
      const t = report.themes[theme];
      t.summary = {
        navWallMedianMs: round(median(t.activeNavRounds.map((r) => r.wallMs)), 1),
        routerDaemonCpuMedianMs: round(median(t.activeNavRounds.map((r) => r.router.daemonTotalMs)), 1),
        routerUhttpdCpuMedianMs: round(median(t.activeNavRounds.map((r) => r.router.procs.uhttpd.totalMs)), 1),
        routerUhttpdChildCpuMedianMs: round(median(t.activeNavRounds.map((r) => r.router.procs.uhttpd.childMs)), 1),
        routerSysCpuMedianMs: round(median(t.activeNavRounds.map((r) => r.router.sysActiveMs)), 1),
        routerUhttpdRssKiB: round(median(t.activeNavRounds.map((r) => r.router.procs.uhttpd.rssAfterKiB)), 0),
        routerUhttpdHwmKiB: round(median(t.activeNavRounds.map((r) => r.router.procs.uhttpd.hwmAfterKiB)), 0),
        routerColdCachedDeltaKiB: round(median(t.coldPageCacheRounds.map((r) => r.routerCachedDeltaKiB)), 0),
        browserNavTaskMedianMs: round(median(t.activeNavRounds.map((r) => r.browser.taskDeltaMs)), 1),
        browserNavScriptMedianMs: round(median(t.activeNavRounds.map((r) => r.browser.scriptDeltaMs)), 1),
        browserNavStyleMedianMs: round(median(t.activeNavRounds.map((r) => r.browser.recalcStyleDeltaMs)), 1),
        browserNavLayoutMedianMs: round(median(t.activeNavRounds.map((r) => r.browser.layoutDeltaMs)), 1),
        browserJsHeapMedianMiB: round(median(t.activeNavRounds.map((r) => r.browser.jsHeapUsedMiB)), 2),
        browserRendererRssMedianMiB: round(median(t.activeNavRounds.map((r) => r.browser.rendererRssMiB)), 2),
        navWireMedianKiB: round(median(t.activeNavRounds.map((r) => r.network.wireKiB)), 1),
        navCgiMedianCount: round(median(t.activeNavRounds.map((r) => r.network.cgiCount)), 0),
        spa30ClickHeapGrowthMiB: t.spaLeakCheck?.heapGrowthMiB ?? null,
        spa30ClickNodeGrowth: t.spaLeakCheck?.nodeGrowth ?? null,
        bgIdleUbusReqs: t.backgroundIdle?.ubusRequests ?? null,
        bgIdleRouterDaemonCpuMs: t.backgroundIdle?.routerDaemonCpuMs ?? null,
      };
    }
  } finally {
    // Always restore router's original theme!
    try {
      sshExec(
        args.host,
        args.sshUser,
        `uci set luci.main.mediaurlbase='${originalTheme}' && uci commit luci`,
      );
      console.log(`[live] Restored router theme to ${originalTheme}`);
    } catch (e) {
      console.error(`[live] Failed to restore theme: ${e.message}`);
    }
    await chrome.close();
  }

  return report;
}

// ---------------------------------------------------------------------------
// MODE 2: Old vs New GitHub Release Browser CPU & Memory Benchmark
// ---------------------------------------------------------------------------
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

function buildHeavyLuciDashboardHtml(theme, cssPath, extraHead = "") {
  // Generates a realistic ~1,600-node OpenWrt LuCI dashboard (tables, progress bars,
  // tabs, CBI form sections, badges, buttons, sidebar) to exercise CSS selector matching,
  // style recalc, and layout engines realistically.
  const rows = Array.from({ length: 45 }, (_, i) => {
    const pct = (i * 17) % 100;
    return `<div class="tr cbi-rowstyle-${(i % 2) + 1}">
      <div class="td">192.168.1.${10 + i}</div>
      <div class="td">AA:BB:CC:DD:${String(i).padStart(2, "0")}:FF</div>
      <div class="td"><span class="ifacebadge">lan-br${i % 4}</span></div>
      <div class="td"><div class="cbi-progressbar" title="${pct}%"><div style="width:${pct}%"></div></div></div>
      <div class="td cbi-section-actions"><div><button class="btn cbi-button cbi-button-edit">Edit</button><button class="btn cbi-button cbi-button-remove">Delete</button></div></div>
    </div>`;
  }).join("");

  const formFields = Array.from({ length: 30 }, (_, i) => {
    return `<div class="cbi-value">
      <label class="cbi-value-title" for="f-${i}">Setting Option ${i + 1}</label>
      <div class="cbi-value-field">
        <input id="f-${i}" class="cbi-input-text" type="text" value="value-${i}" />
        <div class="cbi-value-description">Description for OpenWrt UCI configuration parameter ${i + 1}.</div>
      </div>
    </div>`;
  }).join("");

  const navItems = Array.from({ length: 8 }, (_, g) => {
    const subs = Array.from(
      { length: 6 },
      (_, s) => `<li><a class="navigation-sublink sidebar-sub-link" href="#g${g}-s${s}">Submenu ${g}.${s}</a></li>`,
    ).join("");
    return `<li class="navigation-group sidebar-accordion-item ${g === 0 ? "is-expanded active" : ""}">
      <button class="nav-row navigation-group-toggle sidebar-nav-parent" type="button">Section ${g + 1}</button>
      <div class="navigation-group-region sidebar-sub"><ul class="navigation-submenu-list sidebar-submenu">${subs}</ul></div>
    </li>`;
  }).join("");

  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LuCI Benchmark — ${theme}</title>
  <link rel="stylesheet" href="${cssPath}">
  ${extraHead}
</head>
<body class="lang_zh-cn" data-page="admin-status-overview" data-nav-type="sidebar" data-darkmode="false">
  <header><div class="header-content"><a class="brand" href="/">OpenWrt</a><div id="indicators"><span data-indicator="poll-status" data-style="active">Active</span></div></div></header>
  <aside id="sidebar" class="sidebar-panel shadcn-sidebar"><nav class="sidebar-panel-inner sidebar-nav"><ul class="sidebar-list">${navItems}</ul></nav></aside>
  <div id="maincontent">
    <div id="tabmenu"><ul class="tabs"><li class="active"><a href="#t1">Overview</a></li><li><a href="#t2">Interfaces</a></li><li><a href="#t3">Firewall</a></li></ul></div>
    <div id="view">
      <h2>Status Overview</h2>
      <div class="cbi-map">
        <div class="cbi-section">
          <h3>Active Connections &amp; Leases</h3>
          <div class="table">${rows}</div>
        </div>
        <div class="cbi-section">
          <h3>System Settings</h3>
          ${formFields}
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildLoginHtml(theme, cssPath, extraHead = "") {
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Login — ${theme}</title>
  <link rel="stylesheet" href="${cssPath}">
  ${extraHead}
</head>
<body class="login-page" data-darkmode="false">
  <div class="login-container">
    <div class="login-card">
      <h1>OpenWrt</h1>
      <form method="post">
        <div class="cbi-value"><label>Username</label><input type="text" value="root"></div>
        <div class="cbi-value"><label>Password</label><input type="password" value=""></div>
        <button class="btn cbi-button-positive" type="submit">Log in</button>
      </form>
    </div>
  </div>
</body>
</html>`;
}

async function runReleaseCompareBenchmark(args) {
  if (!args.releasesDir || !existsSync(args.releasesDir)) {
    throw new Error("--releases-dir pointing to extracted old/new release trees is required");
  }
  const rootDir = resolve(args.releasesDir);

  const server = createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/bench/dashboard") {
      const theme = u.searchParams.get("theme") || "aurora";
      const css = u.searchParams.get("css") || "";
      const extraCss = u.searchParams.get("extraCss") || "";
      const extraHead = extraCss ? `<link rel="stylesheet" href="${extraCss}">` : "";
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(buildHeavyLuciDashboardHtml(theme, css, extraHead));
      return;
    }
    if (u.pathname === "/bench/login") {
      const theme = u.searchParams.get("theme") || "aurora";
      const css = u.searchParams.get("css") || "";
      const extraCss = u.searchParams.get("extraCss") || "";
      const bgImg = u.searchParams.get("bgImg") || "";
      const extraHead = [
        extraCss ? `<link rel="stylesheet" href="${extraCss}">` : "",
        bgImg ? `<style>body{background:url('${bgImg}') center/cover no-repeat fixed;}</style>` : "",
      ].join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(buildLoginHtml(theme, css, extraHead));
      return;
    }
    if (u.pathname === "/bench/tokens") {
      const scripts = (u.searchParams.get("scripts") || "").split(",").filter(Boolean);
      const tags = scripts.map((s) => `<script src="${s}"></script>`).join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(`<!doctype html><html><head><meta charset="utf-8">${tags}</head><body>OK</body></html>`);
      return;
    }

    const rel = u.pathname.replace(/^\/+/, "");
    const filePath = resolve(rootDir, rel);
    if (!filePath.startsWith(rootDir) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME[ext] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(readFileSync(filePath));
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const chrome = await launchChrome();

  const report = {
    mode: "release-compare",
    date: new Date().toISOString(),
    rounds: args.rounds,
    themes: {},
    configEngine: {},
  };

  try {
    const themeSpecs = [
      {
        id: "shadcn",
        oldVer: "v0.6.0",
        newVer: "v0.7.0",
        oldDashboardCss: "/old/shadcn/www/luci-static/shadcn/main.css",
        newDashboardCss: "/new/shadcn/www/luci-static/shadcn/main.css",
        oldDashboardExtraCss: "",
        newDashboardExtraCss: "",
        oldLoginCss: "/old/shadcn/www/luci-static/shadcn/login.css",
        newLoginCss: "/new/shadcn/www/luci-static/shadcn/login.css",
        oldLoginExtraCss: "/old/shadcn/www/luci-static/shadcn/main.css",
        newLoginExtraCss: "",
        oldBgImg: "/old/shadcn/www/luci-static/shadcn/images/login-bg.jpeg",
        newBgImg: "",
      },
      {
        id: "aurora",
        oldVer: "v1.4.0",
        newVer: "v1.5.0",
        oldDashboardCss: "/old/aurora/www/luci-static/aurora/main.css",
        newDashboardCss: "/new/aurora/www/luci-static/aurora/main.css",
        oldDashboardExtraCss: "/old/aurora/www/luci-static/aurora/fonts/aurora-font.css",
        newDashboardExtraCss: "",
        oldLoginCss: "/old/aurora/www/luci-static/aurora/login.css",
        newLoginCss: "/new/aurora/www/luci-static/aurora/login.css",
        oldLoginExtraCss: "/old/aurora/www/luci-static/aurora/fonts/aurora-font.css",
        newLoginExtraCss: "",
        oldBgImg: "",
        newBgImg: "",
      },
    ];

    for (const spec of themeSpecs) {
      report.themes[spec.id] = {
        oldVer: spec.oldVer,
        newVer: spec.newVer,
        dashboard1x: { old: [], new: [] },
        dashboard4x: { old: [], new: [] },
        login1x: { old: [], new: [] },
        summary: {},
      };

      const runs = Math.max(5, args.rounds * 2);
      for (const throttle of [1, 4]) {
        const key = throttle === 1 ? "dashboard1x" : "dashboard4x";
        for (let r = 0; r < runs; r++) {
          for (const side of r % 2 === 0 ? ["old", "new"] : ["new", "old"]) {
            const cssPath = side === "old" ? spec.oldDashboardCss : spec.newDashboardCss;
            const extraCss = side === "old" ? spec.oldDashboardExtraCss : spec.newDashboardExtraCss;
            const page = await createPageSession(chrome.cdp);
            const net = attachNetworkTracker(chrome.cdp, page.sessionId);
            try {
              if (throttle > 1) {
                await chrome.cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle }, page.sessionId);
              }
              const loaded = new Promise((res) => {
                const off = chrome.cdp.on("Page.loadEventFired", () => { off(); res(); }, page.sessionId);
              });
              await chrome.cdp.send(
                "Page.navigate",
                { url: `${origin}/bench/dashboard?theme=${spec.id}&css=${encodeURIComponent(cssPath)}&extraCss=${encodeURIComponent(extraCss)}` },
                page.sessionId,
              );
              await Promise.race([loaded, sleep(15000)]);
              // Ensure fonts finish loading if declared
              await page.evalJs(`document.fonts ? document.fonts.ready.then(() => true) : true`);
              await sleep(100);

              const info = await page.evalJs(`(() => {
                let ruleCount = 0;
                const walk = (list) => {
                  for (const r of list) {
                    ruleCount++;
                    if (r.cssRules) walk(r.cssRules);
                  }
                };
                for (const s of document.styleSheets) {
                  try { walk(s.cssRules); } catch {}
                }
                return { ruleCount, domNodes: document.getElementsByTagName('*').length };
              })()`);

              const beforeToggle = await page.metrics(true);
              // Force 20 Light <-> Dark theme flips to stress style recalculation & layout
              await page.evalJs(`(() => {
                for (let i = 0; i < 20; i++) {
                  const dark = i % 2 === 0;
                  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
                  document.documentElement.classList.toggle('dark', dark);
                  document.body.setAttribute('data-darkmode', dark ? 'true' : 'false');
                  void document.body.offsetHeight;
                }
                return true;
              })()`);
              const afterToggle = await page.metrics(true);
              const rss = getChromeRendererMemoryKiB(chrome.pid);

              report.themes[spec.id][key][side].push({
                ruleCount: info.ruleCount,
                domNodes: info.domNodes,
                wireKiB: round(net.stats.wireBytes / 1024, 1),
                initTaskMs: round(beforeToggle.taskMs, 2),
                initStyleMs: round(beforeToggle.recalcStyleMs, 2),
                initLayoutMs: round(beforeToggle.layoutMs, 2),
                toggle20StyleMs: round(Math.max(0, afterToggle.recalcStyleMs - beforeToggle.recalcStyleMs), 2),
                toggle20LayoutMs: round(Math.max(0, afterToggle.layoutMs - beforeToggle.layoutMs), 2),
                totalStyleAndLayoutMs: round(afterToggle.recalcStyleMs + afterToggle.layoutMs, 2),
                jsHeapUsedMiB: round(afterToggle.jsHeapUsedMiB, 2),
                rendererRssMiB: round(rss.maxRendererRssKiB / 1024, 2),
              });
            } finally {
              net.detach();
              await page.dispose();
            }
          }
        }
      }

      // Login page (captures bundled wallpaper bitmap decode + bundled font memory!)
      for (let r = 0; r < runs; r++) {
        for (const side of r % 2 === 0 ? ["old", "new"] : ["new", "old"]) {
          const cssPath = side === "old" ? spec.oldLoginCss : spec.newLoginCss;
          const extraCss = side === "old" ? spec.oldLoginExtraCss : spec.newLoginExtraCss;
          const bgImg = side === "old" ? spec.oldBgImg : spec.newBgImg;
          const page = await createPageSession(chrome.cdp);
          const net = attachNetworkTracker(chrome.cdp, page.sessionId);
          try {
            const loaded = new Promise((res) => {
              const off = chrome.cdp.on("Page.loadEventFired", () => { off(); res(); }, page.sessionId);
            });
            const url = `${origin}/bench/login?theme=${spec.id}&css=${encodeURIComponent(cssPath)}&extraCss=${encodeURIComponent(extraCss)}&bgImg=${encodeURIComponent(bgImg)}`;
            await chrome.cdp.send("Page.navigate", { url }, page.sessionId);
            await Promise.race([loaded, sleep(15000)]);
            await page.evalJs(`document.fonts ? document.fonts.ready.then(() => true) : true`);
            await sleep(200);
            const m = await page.metrics(true);
            const rss = getChromeRendererMemoryKiB(chrome.pid);
            report.themes[spec.id].login1x[side].push({
              wireKiB: round(net.stats.wireBytes / 1024, 1),
              taskMs: round(m.taskMs, 2),
              styleAndLayoutMs: round(m.recalcStyleMs + m.layoutMs, 2),
              jsHeapUsedMiB: round(m.jsHeapUsedMiB, 2),
              rendererRssMiB: round(rss.maxRendererRssKiB / 1024, 2),
            });
          } finally {
            net.detach();
            await page.dispose();
          }
        }
      }

      const summarizeBucket = (arr) => ({
        ruleCount: arr[0]?.ruleCount ?? null,
        wireKiB: round(median(arr.map((x) => x.wireKiB)), 1),
        initStyleMs: round(median(arr.map((x) => x.initStyleMs)), 2),
        initLayoutMs: round(median(arr.map((x) => x.initLayoutMs)), 2),
        toggle20StyleMs: round(median(arr.map((x) => x.toggle20StyleMs)), 2),
        toggle20LayoutMs: round(median(arr.map((x) => x.toggle20LayoutMs)), 2),
        totalStyleAndLayoutMs: round(median(arr.map((x) => x.totalStyleAndLayoutMs)), 2),
        rendererRssMiB: round(median(arr.map((x) => x.rendererRssMiB)), 2),
      });
      const summarizeLogin = (arr) => ({
        wireKiB: round(median(arr.map((x) => x.wireKiB)), 1),
        taskMs: round(median(arr.map((x) => x.taskMs)), 2),
        styleAndLayoutMs: round(median(arr.map((x) => x.styleAndLayoutMs)), 2),
        rendererRssMiB: round(median(arr.map((x) => x.rendererRssMiB)), 2),
      });

      report.themes[spec.id].summary = {
        dashboard1x: {
          old: summarizeBucket(report.themes[spec.id].dashboard1x.old),
          new: summarizeBucket(report.themes[spec.id].dashboard1x.new),
        },
        dashboard4x: {
          old: summarizeBucket(report.themes[spec.id].dashboard4x.old),
          new: summarizeBucket(report.themes[spec.id].dashboard4x.new),
        },
        login1x: {
          old: summarizeLogin(report.themes[spec.id].login1x.old),
          new: summarizeLogin(report.themes[spec.id].login1x.new),
        },
      };
      const s = report.themes[spec.id].summary;
      console.log(
        `[release][${spec.id}] rules ${s.dashboard1x.old.ruleCount} -> ${s.dashboard1x.new.ruleCount} | 1x style+layout ${s.dashboard1x.old.totalStyleAndLayoutMs} -> ${s.dashboard1x.new.totalStyleAndLayoutMs}ms | 4x style+layout ${s.dashboard4x.old.totalStyleAndLayoutMs} -> ${s.dashboard4x.new.totalStyleAndLayoutMs}ms | login RSS ${s.login1x.old.rendererRssMiB} -> ${s.login1x.new.rendererRssMiB} MiB`,
      );
    }

    // Benchmark aurora-config color engine: v1.2.5 (colorjs.io + tokens) vs v1.3.0 (zero-dep OKLCH tokens.global.js)
    const oldColorJs = "/old/config/www/luci-static/resources/utils/color.global.js";
    const oldTokensJs = "/old/config/www/luci-static/resources/utils/tokens.global.js";
    const newTokensJs = "/new/config/www/luci-static/resources/utils/tokens.global.js";
    if (
      existsSync(join(rootDir, oldColorJs.slice(1))) &&
      existsSync(join(rootDir, newTokensJs.slice(1)))
    ) {
      const cfgResults = { old: [], new: [] };
      for (let r = 0; r < 6; r++) {
        for (const side of r % 2 === 0 ? ["old", "new"] : ["new", "old"]) {
          const scripts =
            side === "old" ? `${oldColorJs},${oldTokensJs}` : newTokensJs;
          const page = await createPageSession(chrome.cdp);
          const net = attachNetworkTracker(chrome.cdp, page.sessionId);
          try {
            const loaded = new Promise((res) => {
              const off = chrome.cdp.on("Page.loadEventFired", () => { off(); res(); }, page.sessionId);
            });
            await chrome.cdp.send(
              "Page.navigate",
              { url: `${origin}/bench/tokens?scripts=${encodeURIComponent(scripts)}` },
              page.sessionId,
            );
            await Promise.race([loaded, sleep(10000)]);
            await sleep(80);
            const m = await page.metrics(true);
            const rss = getChromeRendererMemoryKiB(chrome.pid);
            cfgResults[side].push({
              wireKiB: round(net.stats.wireBytes / 1024, 1),
              scriptMs: round(m.scriptMs, 2),
              taskMs: round(m.taskMs, 2),
              jsHeapUsedMiB: round(m.jsHeapUsedMiB, 3),
              rendererRssMiB: round(rss.maxRendererRssKiB / 1024, 2),
            });
          } finally {
            net.detach();
            await page.dispose();
          }
        }
      }
      const sumCfg = (arr) => ({
        wireKiB: round(median(arr.map((x) => x.wireKiB)), 1),
        scriptMs: round(median(arr.map((x) => x.scriptMs)), 2),
        taskMs: round(median(arr.map((x) => x.taskMs)), 2),
        jsHeapUsedMiB: round(median(arr.map((x) => x.jsHeapUsedMiB)), 3),
        rendererRssMiB: round(median(arr.map((x) => x.rendererRssMiB)), 2),
      });
      report.configEngine = {
        oldVer: "v1.2.5 (colorjs.io)",
        newVer: "v1.3.0 (zero-dep OKLCH)",
        old: sumCfg(cfgResults.old),
        new: sumCfg(cfgResults.new),
      };
      console.log(
        `[release][config color engine] wire ${report.configEngine.old.wireKiB} -> ${report.configEngine.new.wireKiB} KiB | script ${report.configEngine.old.scriptMs} -> ${report.configEngine.new.scriptMs}ms | heap ${report.configEngine.old.jsHeapUsedMiB} -> ${report.configEngine.new.jsHeapUsedMiB} MiB`,
      );
    }
  } finally {
    await chrome.close();
    server.close();
  }

  return report;
}

const args = parseArgs(process.argv.slice(2));
const result =
  args.mode === "release-compare"
    ? await runReleaseCompareBenchmark(args)
    : await runLiveBenchmark(args);

if (args.out) {
  const outPath = resolve(args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(`Saved benchmark results to ${outPath}`);
}
