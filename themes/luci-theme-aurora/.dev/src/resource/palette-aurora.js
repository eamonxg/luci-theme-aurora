"use strict";
"require baseclass";
"require ui";

import {
  fuzzyMatch,
  getThemeModeLabels,
  matchPaletteEntry,
  matchPalettePath,
  parsePaletteQuery,
  splitHighlightRanges,
} from "@eamonxg/luci-theme-devkit/runtime/palette-core.js";

const PALETTE_RECENTS_KEY = "aurora.paletteRecents";

return baseclass.extend({
  fuzzyMatch(q, text) {
    return fuzzyMatch(q, text);
  },

  matchPalettePath(q, name) {
    return matchPalettePath(q, name);
  },

  matchPaletteEntry(q, page) {
    return matchPaletteEntry(q, page);
  },

  highlightPaletteMatch(title, ranges) {
    const str = String(title);
    if (!ranges || !ranges.length || str.toLowerCase().length !== str.length) {
      return [str];
    }
    return splitHighlightRanges(str, ranges).map((seg) =>
      seg.mark ? E("mark", {}, [seg.text]) : seg.text,
    );
  },

  initIndex(items, root) {
    if (this.paletteIndex) return;
    this.paletteIndex = [];
    this.paletteAliases = {};
    let logout = null;

    (items || []).forEach((item) => {
      if (item.isLogout) {
        logout = item;
        return;
      }
      if (!item.hasChildren) {
        this.paletteIndex.push({
          title: item.title,
          name: item.name,
          group: null,
          href: item.href,
        });
        return;
      }
      item.pages.forEach((page) => {
        const name = `${item.name}/${page.name}`;
        const node = root?.children?.[item.name]?.children?.[page.name] ?? {};
        const tabs = ui.menu.getChildren(node);
        const type = node.action?.type;
        const target =
          type === "alias"
            ? node.action.path.replace(`${root.name}/${name}/`, "")
            : type === "firstchild" &&
              tabs.find((tab) => !tab.firstchild_ineligible)?.name;

        if (tabs.some((tab) => tab.name === target))
          this.paletteAliases[name] = `${name}/${target}`;
        else
          this.paletteIndex.push({
            title: page.title,
            name,
            group: item.title,
            href: page.href,
          });

        tabs.forEach((tab) =>
          this.paletteIndex.push({
            title: _(tab.title),
            parent: page.title,
            name: `${name}/${tab.name}`,
            group: item.title,
            href: L.url(root.name, item.name, page.name, tab.name),
          }),
        );
      });
    });

    const { light, dark } = getThemeModeLabels(L?.env?.lang);
    [
      ["light", light],
      ["dark", dark],
      ["device", _("Automatic")],
    ].forEach(([mode, title]) =>
      this.paletteIndex.push({
        title,
        name: `theme ${mode}`,
        group: _("Design"),
        mode,
      }),
    );

    if (logout)
      this.paletteIndex.push({
        title: logout.title,
        name: logout.name,
        group: null,
        href: logout.href,
        isLogout: true,
      });
  },

  readPaletteRecents() {
    try {
      const list = JSON.parse(localStorage.getItem(PALETTE_RECENTS_KEY));
      if (!Array.isArray(list)) return [];
      return [
        ...new Set(
          list
            .filter((name) => typeof name === "string")
            .map((name) => this.paletteAliases?.[name] ?? name),
        ),
      ];
    } catch {
      return [];
    }
  },

  recordPaletteRecent(name) {
    try {
      localStorage.setItem(
        PALETTE_RECENTS_KEY,
        JSON.stringify([
          name,
          ...this.readPaletteRecents().filter((kept) => kept !== name),
        ]),
      );
    } catch {}
  },

  paletteBrowseRecents() {
    return this.readPaletteRecents().filter((name) =>
      this.paletteIndex.some(
        (page) => page.name === name && !page.mode && !page.isLogout,
      ),
    );
  },

  collectPaletteMatches(value) {
    const { q, cmdOnly } = parsePaletteQuery(value);
    const recents = q || cmdOnly ? [] : this.paletteBrowseRecents();
    const matches = [];

    for (const page of this.paletteIndex) {
      if (cmdOnly && !page.mode && !page.isLogout) continue;
      if (page.isLogout && !cmdOnly && !q) continue;
      const m = this.matchPaletteEntry(q, page);
      if (!m) continue;
      const at = recents.indexOf(page.name);
      matches.push({
        page,
        score: at < 0 ? m.score : recents.length - at,
        ranges: m.ranges,
        parentRanges: m.parentRanges,
      });
    }
    if (q || recents.length) matches.sort((a, b) => b.score - a.score);
    return matches;
  },

  renderPaletteResults(value) {
    const matches = this.collectPaletteMatches(value);
    const theme = localStorage.getItem("aurora.theme") || "device";

    this.paletteInput.removeAttribute("aria-activedescendant");
    this.paletteList.replaceChildren();

    if (!matches.length) {
      this.paletteList.appendChild(
        E("div", { class: "cmdk-empty" }, [_("No entries available")]),
      );
      return;
    }

    matches.forEach(({ page, ranges, parentRanges }, i) => {
      const current = page.mode && page.mode === theme;
      const attributes = {
        class: "cmdk-row",
        id: `cmdk-option-${i}`,
        role: "option",
        "aria-selected": "false",
        href: page.href || "#",
      };
      if (page.mode) attributes["data-mode"] = page.mode;
      else if (!page.isLogout) attributes["data-name"] = page.name;
      if (current) attributes["aria-current"] = "true";

      this.paletteList.appendChild(
        E("a", attributes, [
          E(
            "span",
            { class: "cmdk-title" },
            page.parent && page.parent !== page.title
              ? [
                  E(
                    "span",
                    { class: "cmdk-parent" },
                    this.highlightPaletteMatch(page.parent, parentRanges),
                  ),
                  E(
                    "span",
                    { class: "cmdk-label" },
                    this.highlightPaletteMatch(page.title, ranges),
                  ),
                ]
              : this.highlightPaletteMatch(page.title, ranges),
          ),
          current
            ? E("span", { class: "cmdk-group-name", "aria-hidden": "true" }, [
                E("mark", {}, ["✓"]),
              ])
            : page.group
              ? E("span", { class: "cmdk-group-name" }, [page.group])
              : "",
        ]),
      );
    });

    this.setPaletteSelection(this.paletteList.firstChild);
  },

  setPaletteSelection(row) {
    if (!row) return;
    const prev = this.paletteList.querySelector(".is-selected");
    prev?.classList.remove("is-selected");
    prev?.setAttribute("aria-selected", "false");
    row.classList.add("is-selected");
    row.setAttribute("aria-selected", "true");
    this.paletteInput.setAttribute("aria-activedescendant", row.id);
  },

  movePaletteSelection(delta) {
    const rows = [...this.paletteList.querySelectorAll(".cmdk-row")];
    if (!rows.length) return;
    const current = rows.findIndex((r) => r.classList.contains("is-selected"));
    const next = rows[(current + delta + rows.length) % rows.length];
    this.setPaletteSelection(next);
    next.scrollIntoView({ block: "nearest" });
  },

  hydrate(shell, items, root) {
    this.initIndex(items, root);
    if (this._hydrated) return;
    this._hydrated = true;

    const { panel, input, clear, cancel, results, close } = shell;
    this.palettePanel = panel;
    this.paletteInput = input;
    this.paletteList = results;

    clear.addEventListener("click", () => {
      input.value = "";
      this.renderPaletteResults("");
      input.focus();
    });
    input.addEventListener("input", () =>
      this.renderPaletteResults(input.value),
    );
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.movePaletteSelection(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Enter") {
        results.querySelector(".is-selected")?.click();
      }
    });
    results.addEventListener("mousemove", (e) => {
      const row = e.target?.closest?.(".cmdk-row");
      if (row && !row.classList.contains("is-selected"))
        this.setPaletteSelection(row);
    });
    results.addEventListener("click", (e) => {
      const row = e.target?.closest?.(".cmdk-row");
      if (!row) return;
      const mode = row.dataset.mode;
      if (!mode) {
        if (row.dataset.name) this.recordPaletteRecent(row.dataset.name);
        return;
      }
      e.preventDefault();
      if (typeof setTheme === "function") setTheme(mode);
      if (typeof syncSwitchers === "function") syncSwitchers();
      this.renderPaletteResults(input.value);
      this.setPaletteSelection(results.querySelector(`[data-mode="${mode}"]`));
      input.focus();
    });
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const focusables = [
        input,
        clear,
        ...results.querySelectorAll("a"),
        cancel,
      ].filter((el) => el.getClientRects().length);
      const edge = e.shiftKey ? focusables[0] : focusables.at(-1);
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? focusables.at(-1) : focusables[0]).focus();
      }
    });
    void close;
  },
});
