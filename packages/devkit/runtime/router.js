"use strict";
"require baseclass";
"require ui";
"require poll";
"require rpc";

// Same-document navigation for LuCI view pages. Theme-neutral: the theme
// marks the sheets its header renders (data-luci-shell), the dispatched
// node css (data-luci-node-css) and page-scoped patches (data-luci-patch),
// and listens to two document events — `luci-navigate` (L.env points at the
// destination, the old view is torn down, nothing is rendered yet) and
// `luci-navigated` (the swap is committed). Design, boundaries and the
// invariants each step keeps: docs/router.md.
const RT = window.L;
const RENDER_TIMEOUT = 15000;
const PATCH_ATTR = "data-luci-patch";
const NODE_CSS_ATTR = "data-luci-node-css";
const SHELL_ATTR = "data-luci-shell";
// A navigation shorter than this stays silent; longer ones show the top bar.
const PROGRESS_DELAY = 150;
const INTENT_DELAY = 65;
const WARM_CONCURRENCY = 2;
const WARM_TIMEOUT = 5000;
const INSTANTIATE = /instantiateView\(\s*['"]([^'"]+)['"]/;
const TITLE_SLOT = "\0";

const supported = () =>
  typeof navigation === "object" &&
  navigation !== null &&
  typeof navigation.addEventListener === "function" &&
  typeof NavigateEvent === "function" &&
  "intercept" in NavigateEvent.prototype;

const nodeWeight = (node) =>
  Math.min(node.order ?? 9999, 9999) + (node.auth?.login ? 10000 : 0);

// Port of dispatcher.uc resolve_firstchild(): the ACL check is skipped
// because /admin/menu is already filtered for the session.
function firstChild(node) {
  let candidate = null;

  for (const [name, child] of Object.entries(node.children ?? {})) {
    if (!child.satisfied || !child.title || typeof child.action !== "object")
      continue;

    if (child.action?.type === "firstchild") {
      if (candidate && nodeWeight(candidate.node) <= nodeWeight(child))
        continue;
      if (firstChild(child)) candidate = { name, node: child };
    } else if (!child.firstchild_ineligible) {
      if (!candidate || nodeWeight(candidate.node) > nodeWeight(child))
        candidate = { name, node: child };
    }
  }

  return candidate;
}

// segs (as requested) → { node, path (dispatch), args }, or null.
function resolve(tree, segs) {
  let node = tree;
  let path = [];
  let args = [];
  let i = 0;

  for (let hops = 0; hops < 32; hops++) {
    while (i < segs.length) {
      const child = node.children?.[segs[i]];

      if (child && child.satisfied === false) return null;
      if (!child) {
        if (!node.wildcard) return null;
        args = segs.slice(i);
        i = segs.length;
        break;
      }

      node = child;
      path.push(segs[i++]);
    }

    const type = node.action?.type;

    if (type === "alias") {
      segs = [
        ...String(node.action.path ?? "")
          .split("/")
          .filter(Boolean),
        ...args,
      ];
      node = tree;
      path = [];
      args = [];
      i = 0;
    } else if (type === "firstchild") {
      const pick = firstChild(node);

      if (!pick) return null;
      node = pick.node;
      path.push(pick.name);
    } else {
      return { node, path, args, request: segs };
    }
  }

  return null;
}

// dispatcher.uc pushes every depends.acl along the dispatch path into one
// check_acl_depends() call, which is writable as soon as any group is
// writable; the tree's per-node readonly flag covers that node's acl alone.
function readonlyAlong(tree, path) {
  const gated = [];
  let node = tree;

  for (const name of path) {
    node = node?.children?.[name];
    if (node?.depends?.acl?.length) gated.push(node);
  }

  return gated.length > 0 && gated.every((n) => n.readonly === true);
}

// dispatcher.uc keeps a `path/*` entry's action apart as wildcardaction and
// runs it only when request args are present; the bare path keeps action.
const actionOf = (node, args) =>
  args.length && typeof node?.wildcardaction === "object"
    ? node.wildcardaction
    : node?.action;

function viewClass(action) {
  if (action?.type === "view" && action.path)
    return `view.${action.path.replace(/\//g, ".")}`;

  return null;
}

// These classes live inside luci.js and have no standalone asset. Other
// dotless names (network, fs, form, uci, ...) are real modules too.
const BUILTIN_MODULES = new Set([
  "baseclass",
  "dom",
  "poll",
  "request",
  "session",
  "view",
]);
// Prewarming only accepts LuCI's usual dotted asset names. Unusual names
// remain loadable by LuCI itself; speculation must never build query URLs
// or paths outside the module directory from a directive.
const MODULE_NAME = /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/;
const PRAGMA =
  /(?:\s|;|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(["'])(use[ \t]+strict|require[ \t]+[^"'\r\n]+)\1/y;

function pragmaDeps(source) {
  const head = source.slice(0, 4096);
  const deps = [];
  PRAGMA.lastIndex = 0;
  for (let m; (m = PRAGMA.exec(head)); ) {
    const dep = /^require[ \t]+(\S+)(?:[ \t]+as[ \t]+[a-zA-Z_]\S*)?$/.exec(
      m[2],
    );
    if (dep) {
      if (MODULE_NAME.test(dep[1])) deps.push(dep[1]);
    } else if (!/^use[ \t]+strict$/.test(m[2])) break;
  }

  return deps;
}

const moduleUrl = (name) =>
  `${RT.env.base_url}/${name.replace(/\./g, "/")}.js${
    RT.env.resource_version ? `?v=${RT.env.resource_version}` : ""
  }`;

// Separators a theme may put between the hostname and the page title.
const TITLE_SEPARATOR = /\s*[|\-–—:·]\s*\0|\0\s*[|\-–—:·]\s*/;

return baseclass.extend({
  __init__() {
    if (!supported() || !RT?.env?.scriptname) return;
    const missing = this.contract();
    if (missing.length) {
      console.warn(
        `luci-router: luci-base surface missing, staying MPA: ${missing.join(", ")}`,
      );
      return;
    }

    this.gen = 0;
    this.seen = new Set();
    this.warmed = new Map();
    this.warmQueue = [];
    this.warmActive = 0;
    this.warmEpoch = 0;
    this.inflight = Promise.resolve();
    this.captureDepth = 0;
    this.intervals = new Set();
    this.pageListeners = [];
    this.leaveListeners = [];
    this.scrolls = new Map();
    this.hookIntervals();
    this.hookListeners();
    this.hookPolls();
    this.hookViewLifecycle();
    this.hookSession();
    this.hookVisibility();

    // The menu module is uniformly named menu-<theme>; the theme is the base
    // name of the media dir (aurora, shadcn, bootstrap…). Deriving it keeps a
    // theme literal out of this file while giving the router the instance
    // whose syncRoute()/closeSurfaces() it drives — no per-theme glue in the
    // theme's menu module. A theme without such a module simply gets null.
    const theme = RT.env.media.split("/").filter(Boolean).pop();
    Promise.all([
      ui.menu.load(),
      RT.require(`menu-${theme}`).catch(() => null),
    ]).then(([tree, menu]) => {
      this.tree = tree;
      this.menu = menu;
      const current = this.initialRoute();
      if (!current) return;
      // A document prefetch the router will never load is wasted CPU.
      document.querySelector('script[type="speculationrules"]')?.remove();
      this.status = document.body.appendChild(
        E("div", {
          id: "luci-nav-status",
          role: "status",
          "aria-live": "polite",
          "aria-atomic": "true",
        }),
      );
      navigation.addEventListener("navigate", (ev) => this.onNavigate(ev));
      document.addEventListener("pointerover", (ev) => this.onIntent(ev));
      document.addEventListener("pointerdown", (ev) => this.onIntent(ev));
      document.addEventListener("focusin", (ev) => this.onIntent(ev));
      this.watchInitialRender(current);
    });
  },

  // Every luci-base surface the router leans on, by name. A missing one means
  // upstream moved and the safe answer is the MPA the theme was before — with
  // a warning, not a broken page. Kept in step with docs/router.md.
  contract() {
    const roots = { L: RT, rpc, poll, ui, window };
    const need = [
      "L.view",
      "L.require",
      "L.dom.content",
      "L.env.base_url",
      "L.env.resource",
      "L.env.media",
      "L.Request.addInterceptor",
      "L.uci.load",
      "L.uci.unload",
      "L.uci.state",
      "rpc.addInterceptor",
      "poll.queue",
      "poll.start",
      "poll.stop",
      "poll.active",
      "ui.menu.load",
      "ui.hideModal",
      "ui.hideIndicator",
      "window.E",
    ];
    const lookup = (path) =>
      path.split(".").reduce((o, k) => (o == null ? o : o[k]), roots);

    return need.filter((path) => lookup(path) == null);
  },

  // Theme hooks fire as document events; detail is the resolved route
  // ({ request, path, segs, args, node, className, url, template }).
  emit(type, r) {
    const prev = this.captureDepth;
    this.captureDepth = 0;
    try {
      document.dispatchEvent(new CustomEvent(type, { detail: r }));
    } finally {
      this.captureDepth = prev;
    }
    if (type === "luci-navigate" && this.leaveListeners?.length) {
      for (const e of this.leaveListeners.splice(0))
        e.target.removeEventListener(e.type, e.fn, e.opts);
    }
  },

  // A hidden tab keeps polling on a full load; on a weak router that is
  // RPC work nobody sees. Stopped while hidden, resumed on return unless the
  // user paused it or the session died meanwhile.
  hookVisibility() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.pausedByVisibility = poll.active();
        if (this.pausedByVisibility) poll.stop();
      } else if (this.pausedByVisibility) {
        this.pausedByVisibility = false;
        if (!this.expired) poll.start();
      }
    });
  },

  // Turbo Drive's progress bar, in shape: the element exists only while a
  // navigation shows it (inserted after PROGRESS_DELAY, removed after the
  // done fade), its width is driven inline and trickles in ever-smaller
  // steps until commit, so a slow render never looks stuck. Overlapping
  // navigations share the bar.
  progressStart() {
    this.pending = (this.pending ?? 0) + 1;
    clearTimeout(this.progressTimer);
    this.progressTimer = setTimeout(() => {
      if (this.bar) return;
      this.bar = document.body.appendChild(
        E("div", { id: "luci-nav-progress", "aria-hidden": "true" }),
      );
      this.bar.offsetWidth; // commit the resting width so the first step transitions
      this.trickle(10);
    }, PROGRESS_DELAY);
  },

  trickle(value) {
    if (!this.bar) return;
    this.bar.style.width = `${value}%`;
    this.trickleTimer = setTimeout(
      () => this.trickle(value + (100 - value) / 30),
      300,
    );
  },

  progressEnd() {
    if (--this.pending > 0) return;
    clearTimeout(this.progressTimer);
    clearTimeout(this.trickleTimer);
    const bar = this.bar;
    if (!bar) return;
    this.bar = null;
    bar.dataset.state = "done";
    bar.style.width = "100%";
    setTimeout(() => bar.remove(), 300);
  },

  sheets() {
    const byId = (id) =>
      document.getElementById?.(id) ?? document.querySelector?.(`#${id}`);
    const view = byId("view");
    const regionNodes = byId("maincontent") ? this.region().nodes : [];

    return [
      ...document.querySelectorAll('style, link[rel~="stylesheet"]'),
    ].filter(
      (el) =>
        !view?.contains?.(el) &&
        !regionNodes.some((n) => n === el || n.contains?.(el)),
    );
  },

  poisoned() {
    return this.sheets().some(
      (el) =>
        !this.knownSheets?.has(el) &&
        !el.hasAttribute(SHELL_ATTR) &&
        !el.hasAttribute(PATCH_ATTR) &&
        !el.hasAttribute(NODE_CSS_ATTR),
    );
  },

  runInViewScope(fn) {
    this.captureDepth = (this.captureDepth | 0) + 1;
    const dec = () =>
      (this.captureDepth = Math.max(0, (this.captureDepth | 0) - 1));
    try {
      const out = fn();
      if (out?.finally) return out.finally(dec);
      dec();
      return out;
    } catch (err) {
      dec();
      throw err;
    }
  },

  hookViewLifecycle() {
    const proto = RT?.view?.prototype;
    if (typeof proto?.__init__ !== "function" || proto.__lr) return;
    const self = this;
    const origInit = proto.__init__;
    const wrap = (inst, key) => {
      const fn = inst[key];
      if (typeof fn !== "function" || fn.__lr) return;
      const w = function (...args) {
        return self.runInViewScope(() => fn.apply(this, args));
      };
      w.__lr = 1;
      inst[key] = w;
    };
    proto.__init__ = function (...args) {
      for (const k of ["load", "render", "addFooter"]) wrap(this, k);
      return origInit.apply(this, args);
    };
    proto.__lr = 1;
  },

  hookIntervals() {
    const self = this;
    const set = window.setInterval;
    const clear = window.clearInterval;
    this.intervals ??= new Set();

    window.setInterval = function (...args) {
      const id = set.apply(window, args);
      if ((self.captureDepth ?? 0) > 0) self.intervals.add(id);
      return id;
    };
    window.clearInterval = function (id) {
      self.intervals.delete(id);
      return clear.call(window, id);
    };
    this.nativeClearInterval = clear;
  },

  // window/document listeners registered while a view's load/render/addFooter
  // or template inline script runs (`captureDepth > 0`). Module-level factory
  // evaluation runs at `captureDepth === 0`, so module singletons survive
  // while per-view listeners are always removed on teardown.
  hookListeners() {
    const self = this;
    const captureOf = (opts) =>
      typeof opts === "boolean" ? opts : Boolean(opts?.capture);
    this.pageListeners ??= [];
    this.leaveListeners ??= [];

    for (const target of [window, document]) {
      const add = target.addEventListener;
      const remove = target.removeEventListener;
      target.addEventListener = function (type, fn, opts) {
        if ((self.captureDepth ?? 0) > 0 && typeof fn === "function") {
          (type === "luci-navigate"
            ? self.leaveListeners
            : self.pageListeners
          ).push({
            target: this,
            type,
            fn,
            opts,
            capture: captureOf(opts),
          });
        }
        return add.call(this, type, fn, opts);
      };
      target.removeEventListener = function (type, fn, opts) {
        const cap = captureOf(opts);
        const keep = (e) =>
          e.target !== this ||
          e.type !== type ||
          e.fn !== fn ||
          e.capture !== cap;
        self.pageListeners = self.pageListeners.filter(keep);
        self.leaveListeners = (self.leaveListeners ?? []).filter(keep);
        return remove.call(this, type, fn, opts);
      };
    }
  },

  hookPolls() {
    if (typeof poll?.add !== "function" || poll.__lr) return;
    const add = poll.add;
    poll.add = (fn, iv) => {
      const r = add.call(poll, fn, iv);
      if (!this.captureDepth && fn) fn.__luciShell = 1;
      return r;
    };
    poll.__lr = 1;
  },

  // luci-base answers an expired session with a modal and Poll.stop(); a
  // same-document swap would dismiss both and browse on. The signals are the
  // ones luci-base itself acts on: a 403 asking for login, or the
  // session.access probe it fires after any -32002 coming back denied.
  hookSession() {
    RT.Request?.addInterceptor?.((res) => {
      if (this.loginRequired(res)) this.expired = true;
    });
    rpc?.addInterceptor?.((msg, req) => {
      if (this.sessionGone(msg, req)) this.expired = true;
    });
  },

  loginRequired(res) {
    return (
      res?.status === 403 && res.headers?.get("X-LuCI-Login-Required") === "yes"
    );
  },

  sessionGone(msg, req) {
    if (req?.object !== "session" || req?.method !== "access" || !msg)
      return false;
    if (msg.error) return true;
    const data = Array.isArray(msg.result) ? msg.result[1] : msg.result;
    return data?.access === false;
  },

  // A navigation to the document's own URL is a reload by another name:
  // luci-base reloads after apply/revert with `window.location = href` (a
  // "replace" navigation, not a "reload"), expecting the server to re-render
  // theme, language, hostname and menu — as does a click on the current
  // page's own link. Those go to the server like an F5.
  reloads(url) {
    return url.split("#")[0] === window.location.href.split("#")[0];
  },

  nodespec(r) {
    return { ...r.node, readonly: readonlyAlong(this.tree, r.path) };
  },

  nodeCss(r) {
    return typeof r.node.css === "string" && r.node.css ? r.node.css : null;
  },

  // The header titles the document from the hostname and the node title in
  // its own order and separator. Cutting the current title out of
  // document.title at boot leaves that format as a template; a node without
  // a title drops the slot and the separator next to it.
  titleTemplate(node) {
    const title = node.title ? _(node.title) : "";
    return title && document.title.includes(title)
      ? document.title.replace(title, TITLE_SLOT)
      : null;
  },

  title(node) {
    const t = this.titleFormat;
    if (!t) return document.title;
    if (node.title) return t.replace(TITLE_SLOT, _(node.title));
    return t.replace(TITLE_SEPARATOR, "").replace(TITLE_SLOT, "");
  },

  // Themes that scroll #maincontent instead of the window keep their own
  // offsets: the Navigation API only restores the document's scroll.
  scroller() {
    const main = document.getElementById("maincontent");
    if (!main) return null;
    const overflow = getComputedStyle(main).overflowY;
    return overflow === "auto" || overflow === "scroll" ? main : null;
  },

  clearViewListeners() {
    const active = this.pageListeners ?? [];
    this.pageListeners = [];
    for (const e of active)
      e.target.removeEventListener(e.type, e.fn, e.opts);
  },

  clearViewIntervals() {
    if (!this.intervals) return;
    for (const id of [...this.intervals]) {
      if (id === poll?.timer) continue;
      this.nativeClearInterval.call(window, id);
      this.intervals.delete(id);
    }
  },

  segsFromURL(url) {
    const u = new URL(url, window.location.href);
    const base = RT.env.scriptname;

    if (u.origin !== window.location.origin || !u.pathname.startsWith(base))
      return null;

    return u.pathname
      .slice(base.length)
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
  },

  // A view node is served directly. A template node is served once its
  // server-rendered page is known to be a view shell (its region contains an
  // instantiateView call): the shell is fetched on hover/focus (onIntent) or
  // seeded from the document itself, so the decision here stays synchronous
  // and a Lua template page never costs a wasted fetch or an error path.
  route(url, { intent = false } = {}) {
    const segs = this.segsFromURL(url);
    const resolved = segs && this.resolve(segs);
    if (!resolved) return null;
    const action = actionOf(resolved.node, resolved.args);
    const className = viewClass(action);
    const path = action?.path;
    const target =
      action?.type === "template" ? new URL(url, window.location.href) : null;
    // Parameterized templates may perform server work or render a different
    // shell. Even aliases sharing a template can observe a different path.
    const shellKey = target && `${path}\0${target.pathname}`;
    const template =
      target &&
      !target.search &&
      !resolved.args.length &&
      (intent
        ? !this.unservable?.has(shellKey)
        : this.templates?.has(shellKey));

    return className || template
      ? {
          segs,
          className,
          template: template && path,
          shellKey,
          url,
          ...resolved,
        }
      : null;
  },

  // Fetch a template URL once per document and keep the content region the
  // server rendered — the page's own helper scripts, <h2>, Lua includes —
  // instead of re-implementing them by hand. Not a view shell → remembered
  // as unservable so it is not fetched again this document.
  template(r) {
    this.templates ??= new Map();
    if (this.templates.has(r.shellKey))
      return Promise.resolve(this.templates.get(r.shellKey));
    // One request per template URL per document, however many intent events
    // (pointerover, keyboard focusin) arrive before it resolves.
    this.templateLoads ??= new Map();
    if (!this.templateLoads.has(r.shellKey))
      this.templateLoads.set(
        r.shellKey,
        fetch(r.url, { credentials: "same-origin" })
          .then((res) => res.text())
          .then((html) => {
            const doc = new DOMParser().parseFromString(html, "text/html");
            const main = doc.getElementById("maincontent");
            const start = main?.querySelector("#tabmenu");
            const end = main?.querySelector(":scope > footer");
            const nodes = [];

            for (let n = start?.nextSibling; n && n !== end; n = n.nextSibling)
              nodes.push(n);

            return this.rememberShell(r.shellKey, nodes);
          })
          .finally(() => this.templateLoads.delete(r.shellKey)),
      );

    return this.templateLoads.get(r.shellKey);
  },

  // Region nodes → { className, nodes, scripts }: inline scripts are split
  // into the instantiateView call (which names the class) and the helpers,
  // #view is replaced by an empty shell, everything else is cloned.
  rememberShell(path, nodes) {
    const shell = { className: null, nodes: [], scripts: [] };

    for (const n of nodes) {
      if (n.nodeName === "SCRIPT") {
        // luci-base's own bootstrap (luci.js + `L = new LuCI(env)`) sits in
        // this region too; only the template's inline helpers are replayed.
        const m = n.textContent.match(INSTANTIATE);
        if (m) shell.className = `view.${m[1].replace(/\//g, ".")}`;
        else if (
          !n.src &&
          n.textContent.trim() &&
          !/new LuCI\(/.test(n.textContent)
        )
          shell.scripts.push(n.textContent);
      } else if (n.nodeType === 1 && n.id === "view") {
        shell.nodes.push(E("div", { id: "view" }));
      } else if (n.nodeType === 1 && n.querySelector("#view")) {
        shell.className = null;
        break;
      } else shell.nodes.push(document.importNode(n, true));
    }

    if (shell.className) this.templates.set(path, shell);
    else (this.unservable ??= new Set()).add(path);

    return shell.className ? shell : null;
  },

  resolve(segs) {
    return resolve(this.tree, segs);
  },

  moduleDeps(source) {
    return pragmaDeps(source);
  },

  // The document's first view is LuCI's; wait for it like any other render
  // so a click during its load cannot be painted over by it. A document the
  // router could not have rendered (call/cbi/function pages) carries scripts
  // only a document death retires, so the router never takes over from one.
  initialRoute() {
    const current = this.route(window.location.href, { intent: true });

    if (!current) return null;
    if (current.template) {
      // The document IS the rendered template: keep its region as the shell
      // so a later visit needs no fetch.
      this.templates ??= new Map();
      const shell = this.rememberShell(current.shellKey, this.region().nodes);
      if (!shell) return null;
      current.className = shell.className;
    }
    this.seen.add(current.className);
    // Own field: `template` is the shell loader below and `r.template` a path.
    this.titleFormat = this.titleTemplate(current.node);
    return current;
  },

  isViewDone(v) {
    return Boolean(
      v.querySelector(":scope > :not(.spinning):not(script)") ||
        (v.childElementCount === 0 && v.dataset.luciStarted),
    );
  },

  // A first render that never completes is a failure like any other: the
  // first navigation's `await previous` rejects into the hard-load fallback
  // instead of staging next to a chain that may still paint. If the initial
  // view instantiated before router.__init__ hooked L.view.prototype.__init__
  // and is still mid-render, open a fallback capture scope until it settles.
  watchInitialRender() {
    const view = document.getElementById("view");
    if (!view) return;
    const pendingBootRender =
      !this.isViewDone(view) && (this.captureDepth ?? 0) === 0;
    const wait = () => this.rendered(view);
    this.inflight = pendingBootRender ? this.runInViewScope(wait) : wait();
    this.inflight.catch(() => {});
  },

  rendered(view) {
    const done = (v) => this.isViewDone(v);
    if (done(view)) return Promise.resolve();

    // A render that never completes is a failure, not a completion: committing
    // a spinner and releasing the serialization would let the still-running
    // chain paint into a later navigation's #view.
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => finish(reject, new Error("view did not render in time")),
        RENDER_TIMEOUT,
      );
      const observer = new MutationObserver(() => {
        if (done(view)) finish(resolve);
      });
      function finish(settle, value) {
        clearTimeout(timer);
        observer.disconnect();
        settle(value);
      }
      view.dataset.luciStarted = "1";
      observer.observe(view, { childList: true });
    });
  },

  onIntent(ev) {
    const a = ev.target?.closest?.("a[href]");
    // pointerover bubbles from icons/labels inside the same link. Do not
    // restart the dwell timer for those moves or scan the menu tree again.
    if (ev.type === "pointerover" && a?.contains(ev.relatedTarget)) return;
    clearTimeout(this.intentTimer);
    // A press has no guaranteed lead over the demand request. Cancel the
    // pending hover without starting a competing low-priority download.
    if (
      ev.type === "pointerdown" ||
      !a ||
      a.target ||
      a.hasAttribute("download") ||
      !this.canWarm()
    )
      return;
    // Mouse presses also emit focusin. Only visible keyboard focus is an
    // independent opportunity to prepare before the eventual activation.
    if (ev.type === "focusin" && !a.matches(":focus-visible")) return;

    const r = this.route(a.href, { intent: true });
    if (!r) return;
    const prepare = () => {
      if (!this.canWarm()) return;
      if (r.template)
        this.template(r)
          .then((tpl) => tpl && this.warm(tpl.className))
          .catch(() => {});
      else this.warm(r.className);
    };
    // Start only the view's source on hover. Dwell or keyboard focus earns
    // the dependency walk; a template CGI request always waits for intent.
    if (ev.type === "pointerover" || r.template) {
      if (!r.template) this.warm(r.className, false);
      this.intentTimer = setTimeout(prepare, INTENT_DELAY);
    } else prepare();
  },

  canWarm() {
    const connection = navigator.connection;
    return (
      !this.expired &&
      !this.pending &&
      !document.hidden &&
      !connection?.saveData &&
      !/^(slow-)?2g$/.test(connection?.effectiveType ?? "")
    );
  },

  moduleLoaded(name) {
    // LuCI attaches loaded instances to L's prototype. Re-fetching those
    // modules buys nothing, even when this router did not load them itself.
    const loaded = name.split(".").reduce((o, key) => o?.[key], RT);
    return BUILTIN_MODULES.has(name) || !!loaded || this.seen.has(name);
  },

  warm(name, expand = true) {
    if (
      typeof name !== "string" ||
      !MODULE_NAME.test(name) ||
      this.moduleLoaded(name) ||
      !this.canWarm()
    )
      return Promise.resolve();
    const cached = this.warmed.get(name);
    if (cached) {
      if (expand) {
        cached.expand = true;
        this.expandWarm(cached);
      }
      return cached.promise;
    }

    const entry = { name, expand };
    entry.promise = new Promise((resolve) => (entry.finish = resolve));
    this.warmed.set(name, entry);
    this.warmQueue.push(entry);
    this.drainWarmQueue();
    return entry.promise;
  },

  expandWarm(entry) {
    if (
      !entry.expand ||
      entry.expandedEpoch === this.warmEpoch ||
      !entry.deps ||
      !this.canWarm() ||
      this.moduleLoaded(entry.name)
    )
      return;
    // Mark before recursing so cycles terminate within an epoch. Failed or
    // discarded descendants advance it, allowing a later intent to retry
    // that graph without downloading its successful sources again.
    entry.expandedEpoch = this.warmEpoch;
    for (const dep of entry.deps) this.warm(dep);
  },

  drainWarmQueue() {
    while (this.warmActive < WARM_CONCURRENCY && this.warmQueue.length) {
      const entry = this.warmQueue.shift();
      const { name, finish } = entry;
      const loaded = this.moduleLoaded(name);
      if (!this.canWarm() || loaded) {
        if (!loaded) this.warmEpoch++;
        this.warmed.delete(name);
        finish();
        continue;
      }
      this.warmActive++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WARM_TIMEOUT);
      fetch(moduleUrl(name), {
        priority: "low",
        credentials: "same-origin",
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) throw new Error("module prewarm failed");
          return res.text();
        })
        .then((src) => {
          entry.deps = pragmaDeps(src);
          this.expandWarm(entry);
        })
        // Speculative failures are silent and retryable on the next intent.
        .catch(() => {
          this.warmed.delete(name);
          this.warmEpoch++;
        })
        .finally(() => {
          clearTimeout(timer);
          this.warmActive--;
          finish();
          this.drainWarmQueue();
        });
    }
  },

  onNavigate(ev) {
    if (this.bypass) {
      this.bypass = false;
      return;
    }
    if (
      !ev.canIntercept ||
      ev.hashChange ||
      ev.downloadRequest !== null ||
      ev.formData ||
      ev.navigationType === "reload" ||
      this.reloads(ev.destination.url)
    )
      return;

    const r = this.route(ev.destination.url);
    if (!r || this.expired || this.poisoned()) return;

    // The departing entry's inner-scroller offset (currentEntry still names
    // it during dispatch); put back on traversal, top on push, in commit().
    const scroller = this.scroller();
    if (scroller && navigation.currentEntry)
      this.scrolls.set(navigation.currentEntry.key, scroller.scrollTop);

    ev.intercept({
      focusReset: "manual",
      scroll: "after-transition",
      handler: () => this.navigate(r, ev),
    });
  },

  async navigate(r, ev) {
    const gen = ++this.gen;
    const previous = this.inflight;
    let release;
    this.inflight = new Promise((res) => (release = res));
    this.progressStart();

    try {
      await previous;
      if (gen !== this.gen || ev.signal.aborted) return;

      const tpl = r.template ? await this.template(r) : null;
      if (tpl) r.className = tpl.className;
      if (gen !== this.gen || ev.signal.aborted) return;

      // Teardown, environment and the theme's turn happen in one synchronous
      // run: a listener sees L.env already pointing at the destination and
      // no view alive.
      this.teardown();
      this.setEnvironment(r);
      this.menu?.syncRoute?.();
      this.emit("luci-navigate", r);
      await this.flushUci();
      if (gen !== this.gen || ev.signal.aborted) return;

      this.applyNodeCss(this.nodeCss(r));

      const view = this.stage(tpl);
      const done = this.rendered(view);
      const cold = !this.seen.has(r.className);
      this.seen.add(r.className);

      const instance = await RT.require(r.className);
      if (!(instance instanceof RT.view))
        throw new TypeError(`${r.className} is not a LuCI.view`);
      if (!cold) new instance.constructor();
      await done;
      if (gen !== this.gen) return;
      await this.commit(view, ev);
      this.emit("luci-navigated", r);
      this.status.textContent = document.title;
      // Programmatic focus on the landmark; themes style the ring away
      // (iOS WebKit would otherwise ring it like a stuck progress bar).
      document.getElementById("maincontent")?.focus({ preventScroll: true });
    } catch (err) {
      console.error("luci-router:", err);
      if (gen !== this.gen) return;
      this.bypass = true;
      window.location.href = ev.destination.url;
      await new Promise(() => {});
    } finally {
      this.progressEnd();
      release();
    }
  },

  teardown() {
    poll.queue.splice(
      0,
      poll.queue.length,
      ...poll.queue.filter((e) => e?.__luciShell || e?.fn?.__luciShell),
    );
    poll.stop();
    poll.start();
    ui.hideIndicator("poll-status");
    this.clearViewIntervals();
    this.clearViewListeners();
    ui.hideModal();
    this.menu?.closeSurfaces?.();
  },

  // Documents start with an empty uci cache; network.js answers out of it
  // for the whole document, so its packages are refilled and awaited.
  async flushUci() {
    const uci = RT.uci;
    if (!uci?.state) return;

    // uci.loaded keeps a package's request promise — a rejected one too —
    // until unload(); flush it as well or every later view inherits the
    // rejection.
    const loaded = Object.keys({ ...uci.state.values, ...uci.loaded });
    if (loaded.length) uci.unload(loaded);

    if (RT.network) {
      const pkgs = ["network", "luci"];
      if (RT.hasSystemFeature?.("wifi")) pkgs.push("wireless");
      // A failed refill propagates: the catch in navigate() hard-loads the
      // destination rather than leaving network.js on an empty config.
      await uci.load(pkgs);
    }
  },

  // An alias is re-dispatched server-side, so requestpath and data-page carry
  // the alias target while pathinfo keeps the URL as requested.
  setEnvironment(r) {
    RT.env.requestpath = r.request;
    RT.env.dispatchpath = r.path;
    RT.env.pathinfo = `/${r.segs.join("/")}`;
    RT.env.nodespec = this.nodespec(r);
    document.body.dataset.page = r.request.join("-");
    document.title = this.title(r.node);
  },

  region() {
    const main = document.getElementById("maincontent");
    const start = document.getElementById("tabmenu");
    const end = main.querySelector(":scope > footer");
    const nodes = [];

    for (let n = start ? start.nextSibling : main.firstChild; n && n !== end; )
      (nodes.push(n), (n = n.nextSibling));

    return { main, start, end, nodes };
  },

  // The incoming view renders into an invisible but laid-out #view placed
  // first in tree order (getElementById returns the first), so the outgoing
  // page stays on screen until the new one is ready. Laid out, not
  // display:none: views size their graphs from #view.offsetWidth in render().
  stage(tpl) {
    const { main, start, end } = this.region();
    const wrapper = E("div", { class: "view-staging" });

    for (const old of main.querySelectorAll(":scope > #view"))
      old.classList.add("view-leaving");
    if (tpl) {
      for (const n of tpl.nodes) wrapper.appendChild(n.cloneNode(true));
    } else wrapper.appendChild(E("div", { id: "view" }));
    main.insertBefore(wrapper, start ? start.nextSibling : (end ?? null));
    // Connect wrapper first so inline template helper scripts execute inside
    // runInViewScope (`captureDepth > 0`) rather than after it returns.
    if (tpl?.scripts.length) {
      this.runInViewScope(() =>
        wrapper.appendChild(
          E("script", {}, `{\n${tpl.scripts.join("\n")}\n}`),
        ),
      );
    }

    return wrapper.querySelector("#view");
  },

  commit(view, ev) {
    const wrapper = view.parentNode;
    const swap = () => {
      for (const n of this.region().nodes) {
        if (n === wrapper) continue;
        // dom.content() drops the data-idref registry entries that would
        // otherwise keep the departed subtree (and its class instances) alive.
        if (n.nodeType === 1) RT.dom.content(n, null);
        n.remove();
      }
      wrapper.replaceWith(...wrapper.childNodes);
      const scroller = this.scroller();
      if (scroller)
        scroller.scrollTop =
          ev.navigationType === "traverse"
            ? (this.scrolls.get(ev.destination.key) ?? 0)
            : 0;
    };
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (document.startViewTransition && !reduce)
      return document.startViewTransition(swap).updateCallbackDone;
    swap();
  },

  // menu.d `css` is linked by the header for the dispatched node; the same
  // link is kept per page here — disabled, not removed, when leaving.
  applyNodeCss(css) {
    for (const link of document.querySelectorAll(`link[${NODE_CSS_ATTR}]`))
      link.disabled = link.getAttribute(NODE_CSS_ATTR) !== css;
    if (css && !document.querySelector(`link[${NODE_CSS_ATTR}="${css}"]`))
      document.head.appendChild(
        E("link", {
          rel: "stylesheet",
          href: `${RT.env.resource}/${css}`,
          [NODE_CSS_ATTR]: css,
        }),
      );
  },
});
