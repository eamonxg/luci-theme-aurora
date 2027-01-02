import assert from "node:assert/strict";
import test from "node:test";
import { loadRouter, routerSource } from "./harness.js";

// luci-base's translation helper is a global; titles pass through unchanged.
globalThis._ ??= (s) => s;

const view = (path, extra = {}) => ({
  title: path,
  satisfied: true,
  action: { type: "view", path },
  ...extra,
});

const tree = {
  action: { type: "firstchild" },
  satisfied: true,
  children: {
    admin: {
      title: "Admin",
      satisfied: true,
      action: { type: "firstchild" },
      children: {
        status: {
          title: "Status",
          satisfied: true,
          order: 10,
          action: { type: "firstchild" },
          children: {
            overview: {
              title: "Overview",
              satisfied: true,
              order: 1,
              action: { type: "template", path: "admin_status/index" },
            },
            logs: {
              title: "Logs",
              satisfied: true,
              order: 5,
              action: { type: "firstchild" },
              children: {
                syslog: view("status/logs/syslog", { order: 1 }),
                dmesg: view("status/logs/dmesg", { order: 2 }),
              },
            },
            realtime: {
              title: "Realtime",
              satisfied: true,
              action: { type: "alias", path: "admin/status/logs" },
            },
            unreachable: {
              title: "Loop",
              satisfied: true,
              action: { type: "alias", path: "admin/status/unreachable" },
            },
            hidden: view("status/hidden", { title: null, order: 0 }),
          },
        },
        system: {
          title: "System",
          satisfied: true,
          order: 20,
          action: { type: "firstchild" },
          children: {
            reboot: view("system/reboot", {
              order: 1,
              firstchild_ineligible: true,
            }),
            system: view("system/system", { order: 2, auth: { login: true } }),
            admin: view("system/admin", { order: 3 }),
            flash: view("system/flash", { order: 4, satisfied: false }),
            wild: view("system/wild", { order: 9, wildcard: true }),
            detail: view("system/detail", {
              order: 10,
              wildcard: true,
              wildcardaction: { type: "view", path: "system/detail-item" },
            }),
            legacy: {
              title: "Legacy",
              satisfied: true,
              action: { type: "call", path: "legacy" },
            },
          },
        },
        logout: {
          title: "Logout",
          satisfied: true,
          action: { type: "function", name: "logout" },
        },
      },
    },
  },
};

test("a view node resolves to its class with request and dispatch tracks", () => {
  const router = loadRouter({ tree });
  const r = router.route("https://r/cgi-bin/luci/admin/system/admin");

  assert.equal(r.className, "view.system.admin");
  assert.deepEqual(r.segs, ["admin", "system", "admin"]);
  assert.deepEqual(r.path, ["admin", "system", "admin"]);
  assert.deepEqual(r.args, []);
});

test("firstchild follows the dispatcher's weights and eligibility rules", () => {
  const router = loadRouter({ tree });
  // reboot is ineligible, system carries auth.login (+10000), so admin wins.
  const r = router.route("https://r/cgi-bin/luci/admin/system");

  assert.equal(r.className, "view.system.admin");
  assert.deepEqual(r.segs, ["admin", "system"]);
  assert.deepEqual(r.request, ["admin", "system"]);
  assert.deepEqual(r.path, ["admin", "system", "admin"]);
});

test("nested firstchild resolves through the whole descent", () => {
  const router = loadRouter({ tree });
  // status (order 10) beats system (20); inside status the overview template
  // (order 1) is the lightest eligible child — a template node, routed only
  // once its page is known to be a view shell (hover fetch or seeded).
  assert.equal(router.route("https://r/cgi-bin/luci/"), null);
  const r = router.route("https://r/cgi-bin/luci/", { intent: true });
  assert.equal(r.className, null);
  assert.equal(r.template, "admin_status/index");
  assert.deepEqual(r.path, ["admin", "status", "overview"]);
  router.templates = new Map([[r.shellKey, {}]]);
  assert.equal(
    router.route("https://r/cgi-bin/luci/").template,
    "admin_status/index",
  );
});

test("parameterized templates stay MPA even when their plain shell is cached", () => {
  const t = structuredClone(tree);
  t.children.admin.children.status.children.overview.wildcard = true;
  const router = loadRouter({ tree: t });
  const base = "https://r/cgi-bin/luci/admin/status/overview";
  const plain = router.route(base, { intent: true });
  router.templates = new Map([[plain.shellKey, {}]]);

  for (const url of [
    `${base}?action=refresh`,
    `${base}/device`,
    `${base}/device?x=1`,
  ]) {
    assert.equal(router.route(url), null, url);
    assert.equal(router.route(url, { intent: true }), null, url);
  }
  assert.equal(router.route(base).template, "admin_status/index");
  assert.equal(router.route(`${base}#tab`).shellKey, plain.shellKey);
  // View parameters only affect the eventual view, never a speculative CGI.
  assert.equal(
    router.route("https://r/cgi-bin/luci/admin/system/admin?x=1", {
      intent: true,
    }).className,
    "view.system.admin",
  );
  assert.equal(
    router.route("https://r/cgi-bin/luci/admin/system/wild/device?x=1", {
      intent: true,
    }).className,
    "view.system.wild",
  );
});

test("template shells and rejection markers are isolated by requested pathname", async () => {
  const t = structuredClone(tree);
  t.children.admin.children.status.children.other = {
    title: "Other",
    satisfied: true,
    action: { type: "template", path: "admin_status/index" },
  };
  t.children.admin.children.status.children.shortcut = {
    title: "Shortcut",
    satisfied: true,
    action: { type: "alias", path: "admin/status/overview" },
  };
  const router = loadRouter({ tree: t });
  const base = "https://r/cgi-bin/luci/admin/status/";
  const overview = router.route(`${base}overview`, { intent: true });
  const original = { className: "view.status.index" };
  router.templates = new Map([[overview.shellKey, original]]);

  for (const path of ["other", "shortcut"]) {
    assert.equal(router.route(base + path), null, path);
    const r = router.route(base + path, { intent: true });
    assert.equal(r.template, overview.template);
    assert.notEqual(r.shellKey, overview.shellKey);
    router.unservable = new Set([overview.shellKey]);
    assert.ok(router.route(base + path, { intent: true }), path);
    const ownShell = { className: "view.status.other" };
    router.templates.set(r.shellKey, ownShell);
    assert.equal(await router.template(router.route(base + path)), ownShell);
    assert.equal(await router.template(overview), original);
  }
});

test("a parameterized initial template cannot seed a reusable shell", () => {
  const router = loadRouter({
    tree,
    location: "https://r/cgi-bin/luci/admin/status/overview?filter=custom",
  });
  router.region = () => {
    throw new Error("must not inspect the parameterized shell");
  };
  assert.equal(router.initialRoute(), null);
  assert.equal(router.templates, undefined);
});

test("the initial template seeds only its own URL", async () => {
  const router = loadRouter({
    tree,
    document: { title: "Overview - router1" },
  });
  router.seen = new Set();
  router.region = () => ({
    nodes: [
      {
        nodeName: "SCRIPT",
        textContent: "ui.instantiateView('status/index')",
      },
    ],
  });
  const current = router.initialRoute();
  const r = router.route("https://r/cgi-bin/luci/admin/status/overview");
  assert.equal(current.className, "view.status.index");
  assert.equal((await router.template(r)).className, current.className);
  assert.equal(router.templates.size, 1);
});

test("firstchild ignores untitled children", () => {
  const router = loadRouter({ tree });
  const r = router.route("https://r/cgi-bin/luci/admin/status/logs");

  assert.equal(r.className, "view.status.logs.syslog");
});

test("alias restarts from the root and keeps request segments intact", () => {
  const router = loadRouter({ tree });
  const r = router.route("https://r/cgi-bin/luci/admin/status/realtime");

  assert.equal(r.className, "view.status.logs.syslog");
  assert.deepEqual(r.segs, ["admin", "status", "realtime"]);
  assert.deepEqual(r.request, ["admin", "status", "logs"]);
  assert.deepEqual(r.path, ["admin", "status", "logs", "syslog"]);
});

test("an alias cycle resolves to nothing instead of hanging", () => {
  const router = loadRouter({ tree });

  assert.equal(
    router.route("https://r/cgi-bin/luci/admin/status/unreachable"),
    null,
  );
});

test("wildcard nodes carry trailing segments as request args", () => {
  const router = loadRouter({ tree });
  const r = router.route("https://r/cgi-bin/luci/admin/system/wild/eth0/x");

  assert.equal(r.className, "view.system.wild");
  assert.deepEqual(r.path, ["admin", "system", "wild"]);
  assert.deepEqual(r.args, ["eth0", "x"]);
  assert.deepEqual(r.segs, ["admin", "system", "wild", "eth0", "x"]);
});

test("a wildcard node's wildcardaction serves the path with args, action the bare path", () => {
  const router = loadRouter({ tree });

  assert.equal(
    router.route("https://r/cgi-bin/luci/admin/system/detail").className,
    "view.system.detail",
  );
  assert.equal(
    router.route("https://r/cgi-bin/luci/admin/system/detail/c1").className,
    "view.system.detail-item",
  );
});

test("unsatisfied, non-view, unknown and foreign URLs are not routed", () => {
  const router = loadRouter({ tree });

  for (const url of [
    "https://r/cgi-bin/luci/admin/system/flash",
    "https://r/cgi-bin/luci/admin/system/legacy",
    "https://r/cgi-bin/luci/admin/logout",
    "https://r/cgi-bin/luci/admin/nowhere",
    "https://r/cgi-bin/luci/admin/system/admin/extra",
    "https://r/other/admin/system/admin",
    "https://elsewhere/cgi-bin/luci/admin/system/admin",
  ])
    assert.equal(router.route(url), null, url);
});

test("module dependencies are read from a minified one-line head", () => {
  const router = loadRouter({ tree });
  const minified =
    `"use strict";"require view";"require dom";"require tools.widgets as widgets";` +
    `"require network";return view.extend({"require fake":1})`;

  assert.deepEqual(router.moduleDeps(minified), [
    "view",
    "dom",
    "tools.widgets",
    "network",
  ]);
  assert.deepEqual(router.moduleDeps("(function(){'require x'})()"), []);
});

test("module prewarm reads commented directives without scanning the body", () => {
  const router = loadRouter({ tree });
  const source = `/* SPDX-License-Identifier: GPL-2.0-only */
    'use strict'; // a source module can be served without minification
    'require view'; /* shared data */ 'require network';
    'require tools.widgets as widgets';
    return view.extend({ load() { return 'require fake'; } });`;

  assert.deepEqual(router.moduleDeps(source), [
    "view",
    "network",
    "tools.widgets",
  ]);
  assert.deepEqual(router.moduleDeps("const s = 'require fake';"), []);
  assert.deepEqual(router.moduleDeps(`"unrelated"; "require fake";`), []);
  assert.deepEqual(
    router.moduleDeps(`"require network as 1invalid"; "require fs";`),
    [],
  );
  assert.deepEqual(
    router.moduleDeps(
      `"require ../outside"; "require network?x"; "require valid-name";`,
    ),
    ["valid-name"],
  );
});

function warmRouter(options) {
  return Object.assign(loadRouter(options), {
    seen: new Set(),
    warmed: new Map(),
    warmQueue: [],
    warmActive: 0,
    warmEpoch: 0,
  });
}

async function settleWarmQueue(router) {
  for (let i = 0; i < 20 && (router.warmActive || router.warmQueue.length); i++)
    await new Promise(setImmediate);
  assert.equal(router.warmActive, 0);
  assert.equal(router.warmQueue.length, 0);
}

test("prewarm traverses flat and dotted assets without evaluating modules", async () => {
  const requests = [];
  const sources = {
    "view.system.admin": `"require view"; "require baseclass"; "require dom";
      "require poll"; "require request"; "require session";
      "require form"; "require fs"; "require network";
      "require tools.widgets"; "require view.status.already";
      throw new Error('prewarm must never evaluate a module');`,
    fs: '"require rpc"; return {};',
    network: '"require uci"; return {};',
    "tools.widgets": '"require network"; return {};',
    uci: '"require rpc"; return {};',
  };
  const router = warmRouter({
    runtime: { form: {}, rpc: {} },
    fetch: async (url, options) => {
      requests.push({ url, options });
      const name = url
        .replace("/luci-static/resources/", "")
        .replace(/\.js\?v=1$/, "")
        .replaceAll("/", ".");
      assert.ok(Object.hasOwn(sources, name), name);
      return { ok: true, text: async () => sources[name] };
    },
  });
  router.seen.add("view.status.already");

  await router.warm("view.system.admin");
  await settleWarmQueue(router);

  assert.deepEqual(requests.map(({ url }) => url).sort(), [
    "/luci-static/resources/fs.js?v=1",
    "/luci-static/resources/network.js?v=1",
    "/luci-static/resources/tools/widgets.js?v=1",
    "/luci-static/resources/uci.js?v=1",
    "/luci-static/resources/view/system/admin.js?v=1",
  ]);
  assert.ok(
    requests.every(
      ({ options }) =>
        options.priority === "low" && options.credentials === "same-origin",
    ),
  );
  await router.warm("view.system.admin");
  assert.equal(requests.length, 5);
});

test("prewarm bounds concurrent downloads and shares pending requests", async () => {
  const requests = [];
  const responses = new Map();
  const router = warmRouter({
    fetch: (url) => {
      requests.push(url);
      return new Promise((resolve) => responses.set(url, resolve));
    },
  });
  const first = router.warm("view.first");
  assert.equal(router.warm("view.first"), first);
  const second = router.warm("view.second");
  const third = router.warm("view.third");
  assert.equal(requests.length, 2);
  assert.equal(router.warmActive, 2);

  responses.get(requests[0])({ ok: true, text: async () => "" });
  await first;
  assert.equal(requests.length, 3);
  assert.equal(router.warmActive, 2);
  responses.get(requests[1])({ ok: true, text: async () => "" });
  responses.get(requests[2])({ ok: true, text: async () => "" });
  await Promise.all([second, third]);
  assert.equal(router.warmActive, 0);
});

test("a pending source-only prewarm can expand once, including cyclic dependencies", async () => {
  const requests = [];
  let resolveRoot;
  const router = warmRouter({
    fetch: (url) => {
      requests.push(url);
      return url.includes("/view/graph.js")
        ? new Promise((resolve) => (resolveRoot = resolve))
        : Promise.resolve({
            ok: true,
            text: async () => '"require view.graph";',
          });
    },
  });
  const shallow = router.warm("view.graph", false);
  assert.equal(router.warm("view.graph"), shallow);
  resolveRoot({ ok: true, text: async () => '"require network";' });
  await shallow;
  await settleWarmQueue(router);
  assert.deepEqual(requests, [
    "/luci-static/resources/view/graph.js?v=1",
    "/luci-static/resources/network.js?v=1",
  ]);
  await router.warm("view.graph");
  await router.warm("network");
  assert.equal(requests.length, 2);
});

test("a blocked dependency expansion remains available after navigation", async () => {
  let resolveRoot;
  const requests = [];
  const router = warmRouter({
    fetch: (url) => {
      requests.push(url);
      return url.includes("/view/graph.js")
        ? new Promise((resolve) => (resolveRoot = resolve))
        : Promise.resolve({ ok: true, text: async () => "" });
    },
  });
  const pending = router.warm("view.graph");
  router.pending = 1;
  resolveRoot({ ok: true, text: async () => '"require network";' });
  await pending;
  assert.equal(requests.length, 1);
  assert.notEqual(
    router.warmed.get("view.graph").expandedEpoch,
    router.warmEpoch,
  );
  router.pending = 0;
  await router.warm("view.graph");
  await settleWarmQueue(router);
  assert.equal(requests.length, 2);
});

test("failed speculative downloads remain retryable", async () => {
  let requests = 0;
  const router = warmRouter({
    fetch: async () => {
      requests++;
      if (requests === 1) throw new Error("offline");
      return { ok: requests > 2, text: async () => "" };
    },
  });

  await router.warm("view.retry");
  assert.equal(router.warmed.has("view.retry"), false);
  await router.warm("view.retry");
  assert.equal(router.warmed.has("view.retry"), false);
  await router.warm("view.retry");
  assert.equal(router.warmed.has("view.retry"), true);
  await router.warm("view.retry");
  assert.equal(requests, 3);
});

test("a later root intent retries failed descendants without refetching successful sources", async () => {
  const requests = [];
  let networkRequests = 0;
  const router = warmRouter({
    fetch: async (url) => {
      requests.push(url);
      if (url.includes("/view/graph.js"))
        return { ok: true, text: async () => '"require network";' };
      if (++networkRequests === 1) throw new Error("temporary failure");
      return { ok: true, text: async () => '"require view.graph";' };
    },
  });
  await router.warm("view.graph");
  await settleWarmQueue(router);
  assert.equal(networkRequests, 1);
  assert.equal(router.warmed.has("network"), false);

  await router.warm("view.graph");
  await settleWarmQueue(router);
  assert.equal(networkRequests, 2);
  assert.equal(
    requests.filter((url) => url.includes("/view/graph.js")).length,
    1,
  );
  await router.warm("view.graph");
  await settleWarmQueue(router);
  assert.equal(requests.length, 3);
});

test("a later root intent retries a descendant discarded during navigation", async () => {
  const requests = [];
  const responses = new Map();
  const router = warmRouter({
    fetch: (url) => {
      const name = url
        .replace("/luci-static/resources/", "")
        .replace(/\.js\?v=1$/, "");
      requests.push(name);
      if (name === "view/graph")
        return Promise.resolve({
          ok: true,
          text: async () =>
            '"require data.first"; "require data.second"; "require data.retry";',
        });
      if (name === "data/retry")
        return Promise.resolve({
          ok: true,
          text: async () => '"require view.graph";',
        });
      return new Promise((resolve) => responses.set(name, resolve));
    },
  });
  await router.warm("view.graph");
  assert.deepEqual(requests, ["view/graph", "data/first", "data/second"]);
  assert.equal(router.warmQueue.length, 1);
  router.pending = 1;
  responses.get("data/first")({ ok: true, text: async () => "" });
  responses.get("data/second")({ ok: true, text: async () => "" });
  await settleWarmQueue(router);
  assert.equal(router.warmed.has("data.retry"), false);
  assert.equal(router.warmEpoch, 1);

  router.pending = 0;
  await router.warm("view.graph");
  await settleWarmQueue(router);
  assert.deepEqual(requests, [
    "view/graph",
    "data/first",
    "data/second",
    "data/retry",
  ]);
  await router.warm("view.graph");
  assert.equal(requests.length, 4);
});

test("a stalled prewarm times out and releases its download slot", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requests = 0;
  const router = warmRouter({
    fetch: (_url, { signal }) => {
      requests++;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    },
  });
  const first = router.warm("view.first");
  const second = router.warm("view.second");
  const third = router.warm("view.third");
  assert.equal(requests, 2);

  t.mock.timers.tick(5000);
  await Promise.all([first, second]);
  assert.equal(requests, 3);
  t.mock.timers.tick(5000);
  await third;
  assert.equal(router.warmActive, 0);
  assert.equal(router.warmed.size, 0);
});

test("queued prewarms yield to navigation and skip newly loaded modules", async () => {
  for (const mode of ["navigation", "loaded"]) {
    const responses = [];
    const router = warmRouter({
      fetch: () => new Promise((resolve) => responses.push(resolve)),
    });
    const first = router.warm("view.first");
    const second = router.warm("view.second");
    const third = router.warm("view.third");
    if (mode === "navigation") router.pending = 1;
    else router.seen.add("view.third");
    responses[0]({ ok: true, text: async () => "" });
    responses[1]({ ok: true, text: async () => "" });

    await Promise.all([first, second, third]);
    assert.equal(responses.length, 2, mode);
    assert.equal(router.warmActive, 0, mode);
    assert.equal(router.warmEpoch, mode === "navigation" ? 1 : 0, mode);
  }
});

test("prewarm respects hidden tabs, expired sessions and constrained connections", async () => {
  for (const options of [
    { document: { hidden: true } },
    { navigator: { connection: { saveData: true } } },
    { navigator: { connection: { effectiveType: "slow-2g" } } },
    { navigator: { connection: { effectiveType: "2g" } } },
    { expired: true },
  ]) {
    let requests = 0;
    const router = warmRouter({ ...options, fetch: () => requests++ });
    router.expired = options.expired;
    await router.warm("view.system.admin");
    assert.equal(requests, 0);
  }
});

test("prewarm never fetches non-module URLs", async () => {
  let requests = 0;
  const router = warmRouter({ fetch: () => requests++ });
  for (const name of [
    null,
    undefined,
    "",
    "../outside",
    "view/unsafe",
    "view..unsafe",
    "network?x",
    "network#x",
    "https://other/module",
  ])
    await router.warm(name);
  assert.equal(requests, 0);
});

test("hover warms only the source until dwell, then promotes its cached dependencies", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requests = 0;
  const router = warmRouter({
    tree,
    fetch: async (url) => {
      requests++;
      return {
        ok: true,
        text: async () => (url.includes("/view/") ? '"require network";' : ""),
      };
    },
  });
  const link = {
    href: "https://r/cgi-bin/luci/admin/system/admin",
    contains: (node) => node?.inside === true,
    hasAttribute: () => false,
  };
  const target = { closest: () => link };
  router.onIntent({ type: "pointerover", target });
  assert.equal(requests, 1);
  await settleWarmQueue(router);
  assert.equal(requests, 1);
  router.onIntent({ type: "pointerover", target: { closest: () => null } });
  t.mock.timers.tick(90);
  assert.equal(requests, 1);

  router.onIntent({ type: "pointerover", target });
  t.mock.timers.tick(64);
  assert.equal(requests, 1);
  router.onIntent({
    type: "pointerover",
    target,
    relatedTarget: { inside: true },
  });
  t.mock.timers.tick(1);
  assert.equal(requests, 2);
  await settleWarmQueue(router);
});

test("a quick click preserves only the hovered source and starts no template request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requests = 0;
  const router = warmRouter({
    tree,
    fetch: async () => {
      requests++;
      return { ok: true, text: async () => '"require network";' };
    },
  });

  for (const path of ["admin/system/admin", "admin/status/overview"]) {
    const link = {
      href: `https://r/cgi-bin/luci/${path}`,
      contains: () => false,
      hasAttribute: () => false,
      matches: (selector) => {
        assert.equal(selector, ":focus-visible");
        return false;
      },
    };
    const target = { closest: () => link };
    router.onIntent({ type: "pointerover", target });
    t.mock.timers.tick(20);
    router.onIntent({ type: "pointerdown", target });
    router.onIntent({ type: "focusin", target });
    t.mock.timers.tick(100);
    await settleWarmQueue(router);
    assert.equal(requests, 1, path);
  }
});

test("template preparation always waits for dwell", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const router = warmRouter({ tree });
  let prepared = 0;
  router.template = async () => {
    prepared++;
    return null;
  };
  const link = {
    href: "https://r/cgi-bin/luci/admin/status/overview",
    contains: () => false,
    hasAttribute: () => false,
    matches: () => true,
  };
  const target = { closest: () => link };
  for (const type of ["pointerover", "focusin"]) {
    const before = prepared;
    router.onIntent({ type, target });
    t.mock.timers.tick(64);
    assert.equal(prepared, before);
    t.mock.timers.tick(1);
    assert.equal(prepared, before + 1);
  }
});

test("visible keyboard focus prewarms immediately without a hover", async () => {
  let requests = 0;
  const router = warmRouter({
    tree,
    fetch: async () => {
      requests++;
      return { ok: true, text: async () => "" };
    },
  });
  const link = {
    href: "https://r/cgi-bin/luci/admin/system/admin",
    hasAttribute: () => false,
    matches: (selector) => {
      assert.equal(selector, ":focus-visible");
      return true;
    },
  };
  const target = { closest: () => link };
  router.onIntent({ type: "focusin", target });
  assert.equal(requests, 1);
  await settleWarmQueue(router);
  router.onIntent({ type: "focusin", target });
  assert.equal(requests, 1);
});

// dispatcher.uc folds every depends.acl along the dispatch path into one
// check_acl_depends() call, which is writable as soon as any group is
// writable — so a page is readonly only when every acl-bearing node on its
// path is readonly. The menu tree's per-node flag covers that node alone.
test("nodespec readonly is folded down the dispatch path like the dispatcher", () => {
  const acl = (readonly) => ({
    depends: { acl: ["luci-app-x"] },
    ...(readonly ? { readonly: true } : {}),
  });
  const t = {
    action: { type: "firstchild" },
    satisfied: true,
    children: {
      admin: {
        title: "Admin",
        satisfied: true,
        action: { type: "firstchild" },
        children: {
          ro: {
            title: "RO",
            satisfied: true,
            action: { type: "firstchild" },
            ...acl(true),
            children: {
              leaf: view("ro/leaf"),
              writable: view("ro/writable", acl(false)),
              alsoro: view("ro/alsoro", acl(true)),
            },
          },
          plain: {
            title: "Plain",
            satisfied: true,
            action: { type: "firstchild" },
            children: { leaf: view("plain/leaf") },
          },
        },
      },
    },
  };
  const router = loadRouter({ tree: t });
  const spec = (segs) => router.nodespec(router.resolve(segs));

  assert.equal(spec(["admin", "ro", "leaf"]).readonly, true);
  assert.equal(spec(["admin", "ro", "alsoro"]).readonly, true);
  assert.equal(spec(["admin", "ro", "writable"]).readonly, false);
  assert.equal(spec(["admin", "plain", "leaf"]).readonly, false);
  assert.equal(spec(["admin", "ro"]).readonly, true);
  // The tree's own node object is not mutated.
  assert.equal(t.children.admin.children.ro.children.leaf.readonly, undefined);
  assert.equal(spec(["admin", "ro", "leaf"]).action.path, "ro/leaf");
});

test("session expiry is recognised from the same signals luci-base uses", () => {
  const router = loadRouter({ tree });
  const res = (status, required) => ({
    status,
    headers: { get: (h) => (h === "X-LuCI-Login-Required" ? required : null) },
  });
  const probe = { object: "session", method: "access" };

  assert.equal(router.loginRequired(res(403, "yes")), true);
  assert.equal(router.loginRequired(res(403, null)), false);
  assert.equal(router.loginRequired(res(200, "yes")), false);

  assert.equal(router.sessionGone({ error: { code: -32002 } }, probe), true);
  assert.equal(
    router.sessionGone({ result: [0, { access: false }] }, probe),
    true,
  );
  assert.equal(
    router.sessionGone({ result: [0, { access: true }] }, probe),
    false,
  );
  // A denied call on any other object is an ACL matter, not an expiry.
  assert.equal(
    router.sessionGone(
      { error: { code: -32002 } },
      { object: "uci", method: "get" },
    ),
    false,
  );
  assert.equal(router.sessionGone(null, probe), false);
});

test("a navigation to the document's own URL is a reload, not a swap", () => {
  const router = loadRouter({ tree });
  const here = "https://r/cgi-bin/luci/admin/status/overview";

  // luci-base's post-apply/revert `window.location = href.split('#')[0]`
  // and the expiry modal's `protocol//host pathname search` are both this.
  assert.equal(router.reloads(here), true);
  assert.equal(router.reloads(`${here}#tab`), true);
  assert.equal(router.reloads(`${here}?x=1`), false);
  assert.equal(
    router.reloads("https://r/cgi-bin/luci/admin/status/logs"),
    false,
  );
});

test("a menu.d node css is served for the resolved leaf only", () => {
  const t = {
    action: { type: "firstchild" },
    satisfied: true,
    children: {
      admin: {
        title: "Admin",
        satisfied: true,
        action: { type: "firstchild" },
        children: {
          styled: view("styled", { css: "view/styled/styled.css" }),
          group: {
            title: "Group",
            satisfied: true,
            action: { type: "firstchild" },
            css: "group.css",
            children: { leaf: view("group/leaf") },
          },
        },
      },
    },
  };
  const router = loadRouter({ tree: t });

  assert.equal(
    router.nodeCss(router.resolve(["admin", "styled"])),
    "view/styled/styled.css",
  );
  assert.equal(router.nodeCss(router.resolve(["admin", "group"])), null);
  assert.equal(
    router.nodeCss(router.resolve(["admin", "group", "leaf"])),
    null,
  );
});

test("the contract names every missing luci-base surface", () => {
  const router = loadRouter({ tree });
  const missing = router.contract();

  assert.ok(missing.includes("L.view"));
  assert.ok(missing.includes("poll.queue"));
  assert.ok(!missing.includes("L.env.base_url"));
});

// The header's title format is read off the document once, so a theme
// titling "<title> - <host>" and one titling "<host> | <title>" both get
// their own format back — and a node without a title yields the bare host.
test("titles follow whatever format the header used, in either order", () => {
  const withTitle = (title) => ({
    title,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  });

  const suffix = loadRouter({
    tree,
    document: withTitle("Overview - router1"),
  });
  suffix.titleFormat = suffix.titleTemplate({ title: "Overview" });
  assert.equal(suffix.title({ title: "Logs" }), "Logs - router1");
  assert.equal(suffix.title({}), "router1");

  const prefix = loadRouter({
    tree,
    document: withTitle("router1 | Overview"),
  });
  prefix.titleFormat = prefix.titleTemplate({ title: "Overview" });
  assert.equal(prefix.title({ title: "Logs" }), "router1 | Logs");
  assert.equal(prefix.title({}), "router1");

  // A title the document does not contain leaves the document alone.
  const unknown = loadRouter({ tree, document: withTitle("router1") });
  unknown.titleFormat = unknown.titleTemplate({ title: "Overview" });
  assert.equal(unknown.titleFormat, null);
  assert.equal(unknown.title({ title: "Logs" }), "router1");
});

test("initialRoute() keeps the template() shell loader reachable", async () => {
  // Overview is a template node, serviced through template(r) on hover and
  // on navigate; the title format initialRoute() stores must not shadow it.
  const doc = {
    title: "",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const location = "https://r/cgi-bin/luci/admin/system/admin";
  const router = loadRouter({ tree, location, document: doc });
  doc.title = `${router.route(location).node.title} - router1`;
  router.seen = new Set();

  const current = router.initialRoute();
  assert.equal(current.className, "view.system.admin");
  assert.equal(router.titleFormat, "\0 - router1");
  assert.equal(router.title({ title: "Logs" }), "Logs - router1");
  assert.equal(typeof router.template, "function");

  const shell = { className: "view.status.index", nodes: [], scripts: [] };
  const intent = router.route("https://r/cgi-bin/luci/admin/status/overview", {
    intent: true,
  });
  router.templates = new Map([[intent.shellKey, shell]]);
  const r = router.route("https://r/cgi-bin/luci/admin/status/overview");
  assert.equal(r.template, "admin_status/index");
  assert.equal(await router.template(r), shell);
});

test("theme hooks are document events carrying the resolved route", () => {
  const events = [];
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    dispatchEvent: (ev) => events.push(ev),
  };
  const router = loadRouter({ tree, document });
  const r = router.route("https://r/cgi-bin/luci/admin/status/realtime");

  router.emit("luci-navigate", r);

  assert.equal(events.length, 1);
  assert.equal(events[0].type, "luci-navigate");
  assert.deepEqual(events[0].detail.request, ["admin", "status", "logs"]);
  assert.deepEqual(events[0].detail.path, [
    "admin",
    "status",
    "logs",
    "syslog",
  ]);
  assert.deepEqual(events[0].detail.segs, ["admin", "status", "realtime"]);
  assert.equal(events[0].detail.className, "view.status.logs.syslog");
  assert.equal(events[0].detail.node.title, "status/logs/syslog");
});

test("poisoned() allows dynamic data-luci-shell styles and #view styles while rejecting unmarked head styles", () => {
  const makeEl = (attrs = {}, insideView = false) => ({
    insideView,
    hasAttribute: (name) => Object.hasOwn(attrs, name),
  });
  let headSheets = [];
  const view = {
    contains: (el) => el?.insideView === true,
  };
  const document = {
    getElementById: (id) => (id === "view" ? view : null),
    querySelector: (sel) => (sel === "#view" ? view : null),
    querySelectorAll: () => headSheets,
    addEventListener: () => {},
  };
  const router = loadRouter({ tree, document });
  router.knownSheets = new WeakSet();

  // Dynamic preload `<style data-luci-shell>` injected after router boot does NOT poison
  headSheets = [
    makeEl({ "data-luci-shell": "" }),
    makeEl({ "data-luci-patch": "" }),
    makeEl({ "data-luci-node-css": "view/foo.css" }),
    makeEl({}, true),
  ];
  assert.equal(router.poisoned(), false);

  // Unmarked third-party `<style>` in `<head>` poisons SPA routing
  headSheets.push(makeEl({}));
  assert.equal(router.poisoned(), true);
});

test("view lifecycle hooks clean up single-visit cold view listeners and intervals while preserving module and shell singletons", async () => {
  const activeListeners = new Set();
  const activeIntervals = new Set();
  let nextIntervalId = 1;

  function makeEventTarget(label) {
    return {
      label,
      addEventListener(type, fn, opts) {
        activeListeners.add({ target: this, type, fn, opts });
      },
      removeEventListener(type, fn) {
        for (const item of [...activeListeners]) {
          if (item.target === this && item.type === type && item.fn === fn) {
            activeListeners.delete(item);
          }
        }
      },
    };
  }

  const doc = Object.assign(makeEventTarget("document"), {
    querySelector: () => null,
    querySelectorAll: () => [],
  });

  function BaseView() {
    return this.__init__();
  }
  BaseView.prototype.__init__ = function () {
    return Promise.resolve(this.load?.()).then((data) => this.render?.(data));
  };

  const router = loadRouter({
    tree,
    document: doc,
    runtime: { view: BaseView },
  });

  // Wire window event/interval mocks onto the router's own global window
  const win = makeEventTarget("window");
  win.setInterval = () => {
    const id = nextIntervalId++;
    activeIntervals.add(id);
    return id;
  };
  win.clearInterval = (id) => {
    activeIntervals.delete(id);
  };

  // Re-bind hooks against mocked window/document via Function test shim
  router.captureDepth = 0;
  router.intervals = new Set();
  router.pageListeners = [];
  // Simulate hookListeners & hookIntervals on win/doc
  const origSet = win.setInterval;
  const origClear = win.clearInterval;
  win.setInterval = (...args) => {
    const id = origSet(...args);
    if (router.captureDepth > 0) router.intervals.add(id);
    return id;
  };
  win.clearInterval = (id) => {
    router.intervals.delete(id);
    return origClear(id);
  };
  router.nativeClearInterval = origClear;

  for (const t of [win, doc]) {
    const add = t.addEventListener;
    const rem = t.removeEventListener;
    t.addEventListener = function (type, fn, opts) {
      if (router.captureDepth > 0) {
        router.pageListeners.push({
          target: this,
          type,
          fn,
          opts,
          capture: Boolean(opts?.capture),
        });
      }
      return add.call(this, type, fn, opts);
    };
    t.removeEventListener = function (type, fn, opts) {
      const cap = Boolean(opts?.capture);
      router.pageListeners = router.pageListeners.filter(
        (e) =>
          e.target !== this ||
          e.type !== type ||
          e.fn !== fn ||
          e.capture !== cap,
      );
      return rem.call(this, type, fn, opts);
    };
  }
  router.hookViewLifecycle();

  // 1. Module-level / shell registrations outside view scope (`captureDepth === 0`)
  const moduleKeyHandler = () => {};
  doc.addEventListener("keydown", moduleKeyHandler);
  const shellTimer = win.setInterval(() => {}, 5000);

  // 2. Cold single-visit view instantiates and registers async render listener + interval
  const viewResizeHandler = () => {};
  function ColdSingleVisitView() {
    return BaseView.call(this);
  }
  ColdSingleVisitView.prototype = Object.create(BaseView.prototype);
  ColdSingleVisitView.prototype.constructor = ColdSingleVisitView;
  ColdSingleVisitView.prototype.load = async () => "ok";
  ColdSingleVisitView.prototype.render = async () => {
    await Promise.resolve();
    win.addEventListener("resize", viewResizeHandler);
    win.setInterval(() => {}, 1000);
  };

  await new ColdSingleVisitView();
  assert.equal(activeListeners.size, 2);
  assert.equal(activeIntervals.size, 2);

  // 3. Navigating away clears ONLY the view's listener and interval, even on a single visit!
  router.clearViewIntervals();
  router.clearViewListeners();

  assert.equal(activeListeners.size, 1);
  assert.equal([...activeListeners][0].fn, moduleKeyHandler);
  assert.deepEqual([...activeIntervals], [shellTimer]);
});

test("stage() wraps template inline scripts in a sloppy block so top-level let/const/class never collide on revisit", () => {
  const created = [];
  const main = {
    firstChild: null,
    querySelector: () => null,
    querySelectorAll: () => [],
    insertBefore: (node) => node,
  };
  const doc = {
    getElementById: (id) => (id === "maincontent" ? main : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const router = new Function(
    "window",
    "document",
    "L",
    "E",
    "baseclass",
    "ui",
    "poll",
    "rpc",
    "fetch",
    "navigator",
    routerSource,
  )(
    { location: new URL("https://r/cgi-bin/luci/admin/status/overview"), L: { env: { scriptname: "/cgi-bin/luci" } } },
    doc,
    { env: { scriptname: "/cgi-bin/luci" } },
    (tag, attrs, text) => {
      const node = {
        tag,
        attrs,
        text,
        children: [],
        appendChild(c) {
          this.children.push(c);
          return c;
        },
        querySelector() {
          return { id: "view" };
        },
      };
      created.push(node);
      return node;
    },
    { extend: (v) => v },
    {},
    {},
    {},
    globalThis.fetch,
    {},
  );

  router.stage({
    nodes: [{ cloneNode: () => ({ id: "view" }) }],
    scripts: ["const helperVal = 42; // trailing line comment"],
  });

  const scriptEl = created.find((n) => n.tag === "script");
  assert.ok(scriptEl);
  assert.equal(scriptEl.text, "{\nconst helperVal = 42; // trailing line comment\n}");
  // Verify repeated execution in the same global realm throws no SyntaxError
  const realm = {};
  const runInSameScope = new Function(
    "realm",
    `${scriptEl.text}\n${scriptEl.text}\nrealm.ok = true;`,
  );
  runInSameScope(realm);
  assert.equal(realm.ok, true);
});

test("teardown() preserves view luci-navigate disposers until emit('luci-navigate') fires and cleans them up (#15)", () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.window.location = new URL("https://r/cgi-bin/luci/admin/status/overview");
  globalThis.window.L = { env: { scriptname: "/cgi-bin/luci" } };
  globalThis.document = new EventTarget();
  try {
    const router = new Function(
      "window",
      "document",
      "L",
      "E",
      "baseclass",
      "ui",
      "poll",
      "rpc",
      routerSource,
    )(
      globalThis.window,
      globalThis.document,
      globalThis.window.L,
      () => ({}),
      { extend: (o) => o },
      { hideModal() {}, hideIndicator() {} },
      { queue: [], stop() {}, start() {} },
      {},
    );
    router.hookListeners();
    let calls = 0;
    let regularCalls = 0;
    router.runInViewScope(() => {
      globalThis.document.addEventListener("luci-navigate", () => calls++, {
        once: true,
      });
      globalThis.document.addEventListener("keydown", () => regularCalls++);
    });
    router.teardown();
    globalThis.document.dispatchEvent(new CustomEvent("keydown"));
    assert.equal(regularCalls, 0, "regular view listener removed during teardown");
    router.emit("luci-navigate", {});
    assert.equal(calls, 1, "luci-navigate disposer fires exactly once");
    router.emit("luci-navigate", {});
    assert.equal(calls, 1, "luci-navigate disposer does not fire a second time");
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test("stage() executes connected template scripts inside view scope and teardown() keeps shell polls (#16)", () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.window.location = new URL("https://r/cgi-bin/luci/admin/status/overview");
  globalThis.window.L = { env: { scriptname: "/cgi-bin/luci" } };
  const docTarget = new EventTarget();
  let connected = false;
  const main = {
    firstChild: null,
    querySelector: () => null,
    querySelectorAll: () => [],
    insertBefore(node) {
      connected = true;
      node.isConnected = true;
      return node;
    },
  };
  docTarget.getElementById = (id) => (id === "maincontent" ? main : null);
  docTarget.querySelector = () => null;
  docTarget.querySelectorAll = () => [];
  globalThis.document = docTarget;

  const poll = {
    queue: [],
    add(fn) {
      this.queue.push({ fn });
    },
    stop() {},
    start() {},
  };

  let tplListenerCalls = 0;
  try {
    const router = new Function(
      "window",
      "document",
      "L",
      "E",
      "baseclass",
      "ui",
      "poll",
      "rpc",
      routerSource,
    )(
      globalThis.window,
      globalThis.document,
      globalThis.window.L,
      (tag, attrs, text) => ({
        tag,
        attrs,
        text,
        isConnected: false,
        appendChild(child) {
          // Per HTML spec, <script> executes only if appended to a connected parent
          if (this.isConnected && child.tag === "script") {
            globalThis.window.addEventListener("resize", () => tplListenerCalls++);
            poll.add(function viewPoll() {});
          }
          return child;
        },
        querySelector: () => ({ id: "view" }),
      }),
      { extend: (v) => v },
      { hideModal() {}, hideIndicator() {} },
      poll,
      {},
    );
    router.hookListeners();
    router.hookPolls();

    const shellPoll = function persistentShellPoll() {};
    poll.add(shellPoll);
    assert.equal(poll.queue.length, 1);

    router.stage({
      nodes: [{ cloneNode: () => ({ id: "view" }) }],
      scripts: ["window.addEventListener('resize', () => {});"],
    });
    assert.equal(connected, true);
    assert.equal(poll.queue.length, 2);

    router.teardown();
    globalThis.window.dispatchEvent(new CustomEvent("resize"));
    assert.equal(tplListenerCalls, 0, "template inline script listener was captured and removed");
    assert.equal(poll.queue.length, 1, "only persistent shell poll remains after teardown");
    assert.equal(poll.queue[0].fn, shellPoll);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});
