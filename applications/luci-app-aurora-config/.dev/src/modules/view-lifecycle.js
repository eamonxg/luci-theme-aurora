/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * SPA lifecycle and view-scoped style helpers shared by Studio and Marketplace.
 * Mounted <style> elements stay inside the view root (#view) so they never
 * trigger router.js's head-stylesheet poison detector, and registered cleanup
 * callbacks run immediately on LuCI SPA `luci-navigate` transitions.
 */

export function createViewDisposer() {
  const cleanups = new Set();
  let disposed = false;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (typeof document !== "undefined" && document.removeEventListener) {
      document.removeEventListener("luci-navigate", onNavigate);
    }
    for (const fn of cleanups) {
      try {
        fn();
      } catch {}
    }
    cleanups.clear();
  };

  function onNavigate() {
    dispose();
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("luci-navigate", onNavigate, { once: true });
  }

  return {
    add(fn) {
      if (typeof fn !== "function") return () => {};
      if (disposed) {
        fn();
        return () => {};
      }
      cleanups.add(fn);
      return () => cleanups.delete(fn);
    },
    listen(target, type, handler, options) {
      if (!target?.addEventListener) return () => {};
      target.addEventListener(type, handler, options);
      return this.add(() => target.removeEventListener(type, handler, options));
    },
    isDisposed: () => disposed,
    dispose,
  };
}

export function createViewStyleRegistry() {
  const pending = new Map();
  let host = null;

  return {
    mount(styleEl) {
      if (!styleEl || !styleEl.id) return;
      if (host) {
        if (!host.querySelector("#" + styleEl.id)) {
          host.insertBefore(styleEl, host.firstChild);
        }
      } else if (!pending.has(styleEl.id)) {
        pending.set(styleEl.id, styleEl);
      }
    },
    attach(rootEl) {
      if (!rootEl) return;
      host = rootEl;
      for (const [id, styleEl] of pending) {
        if (!rootEl.querySelector("#" + id)) {
          rootEl.insertBefore(styleEl, rootEl.firstChild);
        }
      }
      pending.clear();
    },
  };
}

export function createStylePreviewRestorer(target = document.documentElement) {
  const saved = new Map();

  return {
    set(prop, value) {
      const style = target?.style;
      if (!style) return;
      if (!saved.has(prop)) {
        saved.set(prop, style.getPropertyValue(prop));
      }
      style.setProperty(prop, value);
    },
    commit() {
      saved.clear();
    },
    restore() {
      const style = target?.style;
      if (!style) {
        saved.clear();
        return;
      }
      for (const [prop, prev] of saved) {
        if (prev) style.setProperty(prop, prev);
        else style.removeProperty(prop);
      }
      saved.clear();
    },
  };
}
