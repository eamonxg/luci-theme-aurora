"use strict";
"require baseclass";
"require ui";
import {
  getThemeModeLabels,
  matchPaletteEntry,
  parsePaletteQuery,
  splitHighlightRanges,
} from "@eamonxg/luci-theme-devkit/runtime/palette-core.js";

const RECENTS_KEY = "shadcn.palette.recents";

return baseclass.extend({
  initIndex(branch, branchUrl, helpers = {}) {
    if (helpers.sectionIcon) this._sectionIcon = helpers.sectionIcon;
    if (helpers.iconFile) this._iconFile = helpers.iconFile;
    if (helpers.isLogoutMenuItem) this._isLogoutMenuItem = helpers.isLogoutMenuItem;

    this.palIndex = [];
    this.palAliases = {};
    ui.menu.getChildren(branch).forEach((section) => {
      const subs = ui.menu.getChildren(section);
      if (subs.length === 0) {
        this.palIndex.push({
          title: _(section.title),
          group: null,
          icon: section.name,
          path: `${branchUrl}/${section.name}`,
          href: L.url(branchUrl, section.name),
          isLogout: Boolean(this._isLogoutMenuItem?.(section)),
        });
        return;
      }
      subs.forEach((page) => {
        const title = _(page.title);
        const group = _(section.title);
        const path = `${branchUrl}/${section.name}/${page.name}`;
        const node = section.children?.[page.name] ?? {};
        const tabs = ui.menu.getChildren(node);
        const type = node.action?.type;
        const target =
          type === "alias"
            ? node.action.path.replace(`${path}/`, "")
            : type === "firstchild" &&
              tabs.find((tab) => !tab.firstchild_ineligible)?.name;

        if (tabs.some((tab) => tab.name === target))
          this.palAliases[path] = `${path}/${target}`;
        else
          this.palIndex.push({
            title,
            group,
            icon: section.name,
            path,
            href: L.url(branchUrl, section.name, page.name),
            isLogout: false,
          });

        tabs.forEach((tab) =>
          this.palIndex.push({
            title: _(tab.title),
            parent: title,
            group,
            icon: section.name,
            path: `${path}/${tab.name}`,
            href: L.url(branchUrl, section.name, page.name, tab.name),
            isLogout: false,
          }),
        );
      });
    });

    const { light, dark } = getThemeModeLabels(L?.env?.lang);
    this.palModes = [
      { mode: "light", title: light, iconFile: "sun" },
      { mode: "dark", title: dark, iconFile: "moon" },
      { mode: "device", title: _("Automatic"), iconFile: "monitor" },
    ];
  },

  attachShell({ overlay, input, list, clear, cancel, onClose }) {
    if (this._attached) return;
    this._attached = true;
    this.palOverlay = overlay;
    this.palInput = input;
    this.palList = list;
    this._onClose = onClose;

    this.palInput.addEventListener("input", () => this._renderPalette());
    this.palInput.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this._palMove(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        this.palList.querySelector(".is-selected")?.click();
      }
    });

    clear.addEventListener("click", () => {
      this.palInput.value = "";
      this._renderPalette();
      this.palInput.focus();
    });
    cancel.addEventListener("click", () => this._onClose?.());

    this.palList.addEventListener("mousemove", (e) => {
      const row = e.target?.closest?.(".cmdk-row");
      if (row && !row.classList.contains("is-selected")) this._palSelect(row);
    });
  },

  open() {
    if (!this.palOverlay) return;
    this.palOverlay.hidden = false;
    this._renderPalette();
  },

  _palReadRecents() {
    try {
      const list = JSON.parse(localStorage.getItem(RECENTS_KEY));
      if (!Array.isArray(list)) return [];
      return [
        ...new Set(
          list
            .filter((path) => typeof path === "string")
            .map((path) => this.palAliases?.[path] ?? path),
        ),
      ];
    } catch {
      return [];
    }
  },

  _palRecordRecent(path) {
    try {
      localStorage.setItem(
        RECENTS_KEY,
        JSON.stringify([
          path,
          ...this._palReadRecents().filter((kept) => kept !== path),
        ]),
      );
    } catch {}
  },

  _palBrowsePages() {
    const recents = this._palReadRecents().filter((path) =>
      this.palIndex.some((page) => page.path === path && !page.isLogout),
    );
    const rank = (page) => {
      const at = recents.indexOf(page.path);
      return at < 0 ? 0 : recents.length - at;
    };
    return this.palIndex
      .filter((page) => !page.isLogout)
      .sort((a, b) => rank(b) - rank(a));
  },

  _renderPalette() {
    const { q, cmdOnly } = parsePaletteQuery(this.palInput.value);
    const themeNow = localStorage.getItem("shadcn.theme") || "device";

    let rows;
    if (q) {
      const hits = [];
      const pool = cmdOnly
        ? (this.palIndex || []).filter((page) => page.isLogout)
        : this.palIndex || [];
      pool.forEach((page) => {
        const m = this._palScore(
          q,
          page.title,
          page.path,
          page.group,
          page.parent,
        );
        if (m)
          hits.push({
            score: m.score,
            node: this._palPageRow(
              page,
              m.ranges,
              m.groupRanges,
              m.parentRanges,
            ),
          });
      });
      (this.palModes || []).forEach((cmd) => {
        const m = this._palScore(q, cmd.title, `theme ${cmd.mode}`);
        if (m)
          hits.push({
            score: m.score,
            node: this._palModeRow(cmd, themeNow, m.ranges),
          });
      });
      hits.sort((a, b) => b.score - a.score);
      rows = hits.map((h) => h.node);
    } else {
      rows = [];
      if (!cmdOnly) {
        this._palBrowsePages().forEach((page) =>
          rows.push(this._palPageRow(page, null)),
        );
      }
      rows.push(
        E("div", { class: "cmdk-group", role: "presentation" }, [_("Design")]),
      );
      (this.palModes || []).forEach((cmd) =>
        rows.push(this._palModeRow(cmd, themeNow, null)),
      );
      if (cmdOnly) {
        const logout = (this.palIndex || []).find((page) => page.isLogout);
        if (logout) rows.push(this._palPageRow(logout, null));
      }
    }

    if (!rows.length)
      rows = [
        E("div", { class: "cmdk-empty", role: "presentation" }, [
          _("No entries available"),
        ]),
      ];

    this.palList.replaceChildren(...rows);
    this.palList.scrollTop = 0;
    const built = this.palList.querySelectorAll(".cmdk-row");
    built.forEach((row, i) => (row.id = `cmdk-row-${i}`));
    if (built.length) this._palSelect(built[0]);
    else this.palInput.removeAttribute("aria-activedescendant");
  },

  _palPageRow(page, ranges, groupRanges, parentRanges) {
    const row = E(
      "a",
      {
        class: "cmdk-row",
        href: page.href,
        role: "option",
        "aria-selected": "false",
        tabindex: "-1",
      },
      [
        this._sectionIcon ? this._sectionIcon(page.icon, 15) : "",
        E(
          "span",
          { class: "cmdk-title" },
          page.parent && page.parent !== page.title
            ? [
                E(
                  "span",
                  { class: "cmdk-parent" },
                  this._palMark(page.parent, parentRanges),
                ),
                E(
                  "span",
                  { class: "cmdk-label" },
                  this._palMark(page.title, ranges),
                ),
              ]
            : this._palMark(page.title, ranges),
        ),
        page.group
          ? E(
              "span",
              { class: "cmdk-group-name" },
              this._palMark(page.group, groupRanges),
            )
          : "",
      ],
    );
    if (page.isLogout)
      row.addEventListener("click", () => {
        window.shadcnSuppressSidebarCache = true;
        try {
          sessionStorage.removeItem("shadcn.sidebar.cache");
        } catch {}
      });
    else row.addEventListener("click", () => this._palRecordRecent(page.path));
    return row;
  },

  _palModeRow(cmd, themeNow, ranges) {
    const active = themeNow === cmd.mode;
    const row = E(
      "button",
      {
        class: "cmdk-row cmdk-cmd",
        type: "button",
        role: "option",
        "aria-selected": "false",
        tabindex: "-1",
        "data-mode": cmd.mode,
      },
      [
        this._iconFile ? this._iconFile(cmd.iconFile, 15) : "",
        E("span", { class: "cmdk-title" }, this._palMark(cmd.title, ranges)),
        active ? E("span", { class: "cmdk-check", "aria-hidden": "true" }) : "",
      ],
    );
    row.addEventListener("click", () => {
      window.ShadcnSidebar?.applyTheme?.(cmd.mode);
      this._renderPalette();
      this.palInput.focus();
      const again = this.palList.querySelector(
        `.cmdk-row[data-mode="${cmd.mode}"]`,
      );
      if (again) this._palSelect(again);
    });
    return row;
  },

  _palScore(q, title, path, group, parent) {
    return matchPaletteEntry(
      q,
      {
        title,
        path: String(path || "").toLowerCase(),
        group,
        parent,
      },
      true,
    );
  },

  _palMark(title, ranges) {
    if (!ranges || title.toLowerCase().length !== title.length) return [title];
    return splitHighlightRanges(title, ranges).map((seg) =>
      seg.mark ? E("mark", {}, [seg.text]) : seg.text,
    );
  },

  _palSelect(row) {
    const prev = this.palList.querySelector(".is-selected");
    if (prev) {
      prev.classList.remove("is-selected");
      prev.setAttribute("aria-selected", "false");
    }
    row.classList.add("is-selected");
    row.setAttribute("aria-selected", "true");
    this.palInput.setAttribute("aria-activedescendant", row.id);
  },

  _palMove(delta) {
    const rows = [...this.palList.querySelectorAll(".cmdk-row")];
    if (!rows.length) return;
    const current = rows.findIndex((r) => r.classList.contains("is-selected"));
    const next = rows[(current + delta + rows.length) % rows.length];
    this._palSelect(next);
    next.scrollIntoView({ block: "nearest" });
  },
});
