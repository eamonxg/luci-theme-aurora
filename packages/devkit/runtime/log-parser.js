/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Shared LuCI System Log & Kernel Log (`admin-status-logs`) parser and DOM
 * viewer runtime. Scroll target is parameterized (`"window"` for Aurora,
 * `"#maincontent"` for Shadcn).
 */

export const FACILITIES = new Set([
  "kern",
  "user",
  "mail",
  "daemon",
  "auth",
  "syslog",
  "lpr",
  "news",
  "uucp",
  "cron",
  "authpriv",
  "ftp",
  "ntp",
  "security",
  "console",
  "local0",
  "local1",
  "local2",
  "local3",
  "local4",
  "local5",
  "local6",
  "local7",
  "unknown",
]);

export const SEVERITIES = new Set([
  "emerg",
  "alert",
  "crit",
  "err",
  "warn",
  "notice",
  "info",
  "debug",
]);

export const SEV_CLASS = {
  emerg: "crit",
  alert: "crit",
  crit: "crit",
  err: "err",
  warn: "warn",
  notice: "notice",
  info: "info",
  debug: "debug",
};

export const PARSE_GATE = 0.8;

export function splitTag(rest) {
  const m = rest.match(/^([A-Za-z0-9_./-]+(?:\[\d+\])?):\s+([\s\S]*)$/);
  return m ? { tag: m[1], msg: m[2] } : { tag: "", msg: rest };
}

export function parseSyslogLine(line) {
  let m = line.match(/^\[(.+?)\]\s+(\w+)\.(\w+):\s+([\s\S]*)$/);
  if (m && FACILITIES.has(m[2]) && SEVERITIES.has(m[3])) {
    return {
      time: `[${m[1]}]`,
      fac: m[2],
      sev: m[3],
      sevTok: `${m[2]}.${m[3]}:`,
      ...splitTag(m[4]),
    };
  }
  m = line.match(
    /^(\w{3} \w{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}) (\w+)\.(\w+) ([\s\S]*)$/,
  );
  if (m && FACILITIES.has(m[2]) && SEVERITIES.has(m[3])) {
    return {
      time: m[1],
      fac: m[2],
      sev: m[3],
      sevTok: `${m[2]}.${m[3]}`,
      ...splitTag(m[4]),
    };
  }
  return null;
}

export function parseDmesgLine(line) {
  const m = line.match(/^(\[\s*\d+\.\d+\])\s?([\s\S]*)$/);
  if (!m) return null;
  return {
    time: m[1],
    fac: "",
    sev: "",
    sevTok: "",
    tag: "",
    msg: m[2],
  };
}

export function evaluate(value, parseLine) {
  const lines = value ? value.split(/\n/) : [];
  const rows = lines.map((line) => ({ line, parsed: parseLine(line) }));
  const parsed = rows.reduce((n, r) => n + (r.parsed ? 1 : 0), 0);
  return { rows, ratio: rows.length ? parsed / rows.length : 1 };
}

/**
 * Mount the `admin-status-logs` live viewer into the current document.
 * @param {{ scroller?: "window" | string }} [opts]
 *   `"window"` scrolls `window` (Aurora); a selector like `"#maincontent"`
 *   scrolls that inner element (Shadcn).
 */
export function startLogViewer({ scroller = "window" } = {}) {
  if (typeof document === "undefined") return null;

  let parseLine = parseSyslogLine;
  let timer = null;
  let arrival = null;
  let viewer = null;
  let lastValue = null;

  function span(cls, text, title) {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    if (title) el.title = title;
    return el;
  }

  function buildRow(entry) {
    const row = document.createElement("div");
    if (!entry.parsed) {
      row.className = "log-row";
      row.textContent = entry.line;
      return row;
    }
    const p = entry.parsed;
    row.className = "log-row" + (p.sev ? ` lv-${SEV_CLASS[p.sev]}` : "");
    row.appendChild(span("log-time", p.time));
    if (p.sevTok) {
      row.appendChild(document.createTextNode(" "));
      row.appendChild(span("log-sev", p.sevTok));
    }
    if (p.tag) {
      row.appendChild(document.createTextNode(" "));
      row.appendChild(span("log-tag", p.tag + ":"));
    }
    row.appendChild(document.createTextNode(" "));
    row.appendChild(span("log-msg", p.msg));
    return row;
  }

  function selectionInside(el) {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    return el.contains(sel.anchorNode) || el.contains(sel.focusNode);
  }

  function teardown(container) {
    if (viewer) viewer.remove();
    viewer = null;
    container.classList.remove("log-enhanced");
  }

  function render(textarea, container, rows) {
    if (!viewer) {
      viewer = document.createElement("div");
      viewer.className = "syslog-view";
      viewer.tabIndex = 0;
      viewer.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          const sel = window.getSelection();
          sel.removeAllRanges();
          const range = document.createRange();
          range.selectNodeContents(viewer);
          sel.addRange(range);
        }
      });
      textarea.insertAdjacentElement("afterend", viewer);
      container.classList.add("log-enhanced");
    }
    const frag = document.createDocumentFragment();
    for (const entry of rows) frag.appendChild(buildRow(entry));
    viewer.replaceChildren(frag);
  }

  function isPinnedToBottom() {
    if (!viewer) return false;
    if (scroller === "window") {
      return (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 40
      );
    }
    const el = document.querySelector(scroller);
    return Boolean(el && el.scrollTop + el.clientHeight >= el.scrollHeight - 40);
  }

  function scrollToBottom() {
    if (scroller === "window") {
      window.scrollTo(0, document.documentElement.scrollHeight);
    } else {
      const el = document.querySelector(scroller);
      if (el) el.scrollTop = el.scrollHeight;
    }
  }

  function tick() {
    const textarea = document.getElementById("syslog");
    const container = document.getElementById("content_syslog");
    if (!textarea || !container) return;
    const value = textarea.value;
    if (value === lastValue) return;
    if (viewer && selectionInside(viewer)) return;
    lastValue = value;
    const { rows, ratio } = evaluate(value, parseLine);
    if (ratio >= PARSE_GATE) {
      const follow = isPinnedToBottom();
      render(textarea, container, rows);
      if (follow) scrollToBottom();
    } else {
      teardown(container);
    }
  }

  function mount() {
    if (timer) return;
    const page = document.body?.dataset?.page || "";
    parseLine = /(^|-)dmesg(-|$)/.test(page) ? parseDmesgLine : parseSyslogLine;
    lastValue = null;
    timer = setInterval(tick, 1000);
    if (document.getElementById("syslog")) {
      tick();
    } else {
      arrival = new MutationObserver(function () {
        if (!document.getElementById("syslog")) return;
        arrival.disconnect();
        arrival = null;
        tick();
      });
      arrival.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    }
  }

  function unmount() {
    clearInterval(timer);
    timer = null;
    arrival?.disconnect();
    arrival = null;
    const container = document.getElementById("content_syslog");
    if (container) teardown(container);
    viewer = null;
  }

  (window.luciPatches ??= {})["admin-status-logs"] = { mount, unmount };
  mount();
  return { mount, unmount };
}
