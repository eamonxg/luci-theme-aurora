import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createStylePreviewRestorer,
  createViewDisposer,
  createViewStyleRegistry,
} from "../src/modules/view-lifecycle.js";
import { repo, srcPath } from "./paths.mjs";

test("cross-package SPA contract: router.js never treats aurora-notices or studio styles as poisoned", async () => {
  const [preloadSrc, studioSrc, routerSrc] = await Promise.all([
    readFile(srcPath("preload/aurora-notices.js"), "utf8"),
    readFile(srcPath("view/aurora/studio.js"), "utf8"),
    readFile(repo("../../packages/devkit/runtime/router.js"), "utf8"),
  ]);

  assert.match(
    preloadSrc,
    /E\("style",\s*\{\s*id:\s*STYLE_ID,\s*"data-luci-shell":\s*""\s*\}\)/,
    "aurora-notices.js must stamp data-luci-shell on its <head> style",
  );
  assert.match(
    routerSrc,
    /!el\.hasAttribute\(SHELL_ATTR\)/,
    "devkit router.js poisoned() must dynamically allow data-luci-shell elements",
  );

  // Every <style> in studio.js must either live inside #view via mountStudioStyle
  // or carry data-luci-shell when attached to document.head (#aurora-preview-fonts).
  const headAppends = [...studioSrc.matchAll(/document\.head\.appendChild\(([^)]+)\)/g)].map(
    (m) => m[1].trim(),
  );
  assert.deepEqual(
    headAppends,
    ["styleEl"],
    "only #aurora-preview-fonts may append a <style> to document.head",
  );
  assert.match(
    studioSrc,
    /styleEl\.id = "aurora-preview-fonts";\s*styleEl\.setAttribute\("data-luci-shell", ""\);/,
    "#aurora-preview-fonts must carry data-luci-shell",
  );
});

test("view-lifecycle helpers mount styles inside view root and tear down cleanly on luci-navigate", () => {
  const listeners = new Map();
  const prevDoc = globalThis.document;
  globalThis.document = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };

  try {
    // 1. Style registry queues pre-render styles and prepends once without duplicates.
    const registry = createViewStyleRegistry();
    const children = [];
    const root = {
      get firstChild() {
        return children[0] || null;
      },
      querySelector(sel) {
        return children.find((el) => "#" + el.id === sel) || null;
      },
      insertBefore(node) {
        children.unshift(node);
      },
    };
    registry.mount({ id: "s1" });
    registry.mount({ id: "s1" });
    registry.attach(root);
    registry.mount({ id: "s2" });
    registry.mount({ id: "s1" });
    assert.deepEqual(
      children.map((c) => c.id),
      ["s2", "s1"],
    );

    // 2. Preview restorer rolls back unsaved inline properties and retains committed ones.
    const vars = new Map([["--spacing", "0.25rem"]]);
    const target = {
      style: {
        getPropertyValue: (k) => vars.get(k) || "",
        setProperty: (k, v) => vars.set(k, v),
        removeProperty: (k) => vars.delete(k),
      },
    };
    const restorer = createStylePreviewRestorer(target);
    restorer.set("--spacing", "0.40rem");
    restorer.set("--radius-base", "1rem");
    assert.equal(vars.get("--spacing"), "0.40rem");
    assert.equal(vars.get("--radius-base"), "1rem");
    restorer.restore();
    assert.equal(vars.get("--spacing"), "0.25rem");
    assert.equal(vars.has("--radius-base"), false);

    restorer.set("--spacing", "0.30rem");
    restorer.commit();
    restorer.restore();
    assert.equal(vars.get("--spacing"), "0.30rem");

    // 3. Disposer fires cleanup callbacks and detaches listeners on luci-navigate.
    let cleaned = 0;
    const winListeners = new Set();
    const fakeWin = {
      addEventListener: (_t, fn) => winListeners.add(fn),
      removeEventListener: (_t, fn) => winListeners.delete(fn),
    };
    const disposer = createViewDisposer();
    disposer.add(() => {
      cleaned += 1;
    });
    const handler = () => {};
    disposer.listen(fakeWin, "resize", handler);
    assert.equal(winListeners.has(handler), true);

    for (const fn of [...(listeners.get("luci-navigate") || [])]) fn();
    assert.equal(disposer.isDisposed(), true);
    assert.equal(cleaned, 1);
    assert.equal(winListeners.has(handler), false);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("studio.js cancels font polling timers and suppresses async font CSS/DOM writes after luci-navigate (#15)", async () => {
  const studioSrc = await readFile(srcPath("view/aurora/studio.js"), "utf8");

  assert.match(studioSrc, /disposer\.add\(clearFontPollTimer\)/);
  assert.match(
    studioSrc,
    /const applyFontCss = \(selected\) => \{\s*if \(disposer\.isDisposed\(\)\) return Promise\.resolve\(\);/,
  );
  assert.match(
    studioSrc,
    /\.then\(\(css\) => \{\s*if \(disposer\.isDisposed\(\)\) return;\s*let styleEl = document\.getElementById\("aurora-preview-fonts"\);/,
  );
  assert.match(
    studioSrc,
    /const pollFontCache =[\s\S]*?disposer\.isDisposed\(\)\) return;[\s\S]*?fontPollTimer = window\.setTimeout\(\(\) => \{\s*fontPollTimer = null;\s*if \(disposer\.isDisposed\(\)\) return;/,
  );
  assert.match(
    studioSrc,
    /callPrepareFont\(\s*selected\.sans,\s*selected\.mono,\s*selected\.sansStack,\s*selected\.monoStack,\s*\)/,
  );

  // Behavioral check: simulate a pending pollFontCache timer + in-flight applyFontCss
  // fetch across a luci-navigate event and verify zero DOM mutations occur post-dispose.
  const navListeners = new Set();
  const prevDoc = globalThis.document;
  const headNodes = [];
  const rootProps = new Map();
  globalThis.document = {
    addEventListener(type, fn) {
      if (type === "luci-navigate") navListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "luci-navigate") navListeners.delete(fn);
    },
    head: { appendChild: (el) => headNodes.push(el) },
    documentElement: {
      style: { setProperty: (k, v) => rootProps.set(k, v) },
    },
    getElementById: () => null,
    createElement: (tag) => ({ tag, setAttribute() {} }),
  };

  try {
    const scheduled = new Map();
    const cleared = [];
    let nextId = 1;
    const fakeWin = {
      setTimeout(fn) {
        const id = nextId++;
        scheduled.set(id, fn);
        return id;
      },
      clearTimeout(id) {
        cleared.push(id);
        scheduled.delete(id);
      },
    };

    const disposer = createViewDisposer();
    let fontPollTimer = null;
    const clearFontPollTimer = () => {
      if (fontPollTimer !== null) {
        fakeWin.clearTimeout(fontPollTimer);
        fontPollTimer = null;
      }
    };
    disposer.add(clearFontPollTimer);

    let resolveCssFetch;
    const inFlightFetch = new Promise((res) => {
      resolveCssFetch = res;
    });

    const applyFontCss = (fontStack) => {
      if (disposer.isDisposed()) return Promise.resolve();
      return inFlightFetch.then((css) => {
        if (disposer.isDisposed()) return;
        const styleEl = globalThis.document.createElement("style");
        styleEl.textContent = css;
        globalThis.document.head.appendChild(styleEl);
        globalThis.document.documentElement.style.setProperty("--font-sans", fontStack);
      });
    };

    let pollCount = 0;
    const pollFontCache = () => {
      if (disposer.isDisposed()) return;
      clearFontPollTimer();
      fontPollTimer = fakeWin.setTimeout(() => {
        fontPollTimer = null;
        if (disposer.isDisposed()) return;
        pollCount += 1;
      }, 1500);
    };

    pollFontCache();
    const pendingPromise = applyFontCss('"Inter", sans-serif');
    assert.equal(scheduled.size, 1);

    // Navigate away before timer fires or fetch resolves.
    for (const fn of [...navListeners]) fn();
    assert.equal(disposer.isDisposed(), true);
    assert.deepEqual(cleared, [1], "pending poll timer must be cleared on leave");
    assert.equal(scheduled.size, 0);

    resolveCssFetch("@font-face { font-family: Inter; }");
    await pendingPromise;
    assert.equal(headNodes.length, 0, "disposed view must not inject #aurora-preview-fonts");
    assert.equal(rootProps.size, 0, "disposed view must not mutate documentElement.style");
    assert.equal(pollCount, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});
