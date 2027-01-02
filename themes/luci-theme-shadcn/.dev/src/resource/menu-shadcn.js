"use strict";
"require baseclass";
"require ui";

return baseclass.extend(
  (() => {
    const ICON_MAP = {
      status: "activity",
      system: "settings",
      network: "network",
      services: "layers",
      nas: "hard-drive",
      control: "sliders-horizontal",
      vpn: "shield",
      docker: "container",
      statistics: "chart-bar",
      nlbw: "gauge",
      asterisk: "phone",
      logout: "log-out",
      default: "layout-dashboard",
    };

    const CACHE_KEY = "shadcn.sidebar.cache";

    const mediaBase = () => {
      const raw =
        document.documentElement?.getAttribute?.("data-shadcn-media") ||
        document.getElementById?.("sidebar")?.getAttribute("data-media") ||
        "/luci-static/shadcn";
      return String(raw).replace(/\/$/, "");
    };

    const iconFile = (name, size) =>
      E("img", {
        src: `${mediaBase()}/icons/${name}.svg`,
        width: String(size),
        height: String(size),
        alt: "",
        loading: "lazy",
        class: "shadcn-icon",
      });

    const sectionIcon = (sectionName, size) =>
      iconFile(
        ICON_MAP[String(sectionName || "").toLowerCase()] || ICON_MAP.default,
        size,
      );

    const isLogoutItem = (section) => {
      const n = String(section?.name ?? "").toLowerCase();
      return n === "logout" || n.endsWith("/logout");
    };

    const resolveMenuBranch = (tree) => {
      const dp = L.env.dispatchpath || [];
      const rp = L.env.requestpath || [];
      const top = ui.menu.getChildren(tree);
      let branchName = (rp.length && rp[0]) || (dp.length && dp[0]) || "admin";
      let branch = top.find((item) => item.name === branchName) || null;
      if (!branch && top.length === 1) {
        branch = top[0];
        branchName = branch.name;
      }
      if (!branch) branch = tree;
      return { branch, branchUrl: branch.name || branchName };
    };

    let palBound = false;
    let palBranch = null;
    let palBranchUrl = "";
    let palGen = 0;
    let palReturn = null;
    let palOverlay = null;
    let palInput = null;
    let palList = null;
    let palShellRefs = null;
    let palEnginePromise = null;

    const ensurePaletteShell = (closeFn) => {
      if (palOverlay) return;
      palInput = E("input", {
        class: "cmdk-input",
        type: "text",
        placeholder: _("Type to filter…"),
        "aria-label": _("Type to filter…"),
        role: "combobox",
        "aria-expanded": "true",
        "aria-controls": "cmdk-list",
        "aria-autocomplete": "list",
        autocomplete: "off",
        spellcheck: "false",
        enterkeyhint: "go",
      });
      const clear = E("button", {
        class: "cmdk-clear",
        type: "button",
        "aria-label": _("Clear"),
      });
      const cancel = E("button", { class: "cmdk-cancel", type: "button" }, [
        _("Cancel"),
      ]);
      palList = E("div", {
        id: "cmdk-list",
        class: "cmdk-list",
        role: "listbox",
        "aria-label": _("Navigation"),
      });
      const footer = E("div", { class: "cmdk-footer" }, [
        E("span", { class: "cmdk-hint" }, [
          E("kbd", {}, ["↑"]),
          E("kbd", {}, ["↓"]),
          _("Select"),
        ]),
        E("span", { class: "cmdk-hint" }, [E("kbd", {}, ["↵"]), _("OK")]),
        E("span", { class: "cmdk-hint" }, [E("kbd", {}, [">"]), _("Command")]),
        E("span", { class: "cmdk-hint cmdk-hint-close" }, [
          E("kbd", {}, ["esc"]),
          _("Close"),
        ]),
      ]);
      const panel = E(
        "div",
        {
          class: "cmdk-panel",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": _("Navigation"),
        },
        [
          E("div", { class: "cmdk-inputrow" }, [palInput, clear, cancel]),
          palList,
          footer,
        ],
      );
      panel.addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const ring = [palInput, clear, cancel].filter(
          (el) => el.offsetParent !== null,
        );
        if (!ring.length) return;
        e.preventDefault();
        const at = ring.indexOf(document.activeElement);
        ring[(at + (e.shiftKey ? -1 : 1) + ring.length) % ring.length].focus();
      });
      palOverlay = E("div", { id: "cmdk-overlay", hidden: "" }, [panel]);
      palOverlay.addEventListener("pointerdown", (e) => {
        if (e.target === palOverlay) closeFn();
      });
      palShellRefs = {
        overlay: palOverlay,
        input: palInput,
        list: palList,
        clear,
        cancel,
        onClose: closeFn,
      };
      document.body.appendChild(palOverlay);
    };

    const loadPaletteEngine = () => {
      if (!palEnginePromise) {
        palEnginePromise = L.require("palette-shadcn").catch((err) => {
          palEnginePromise = null;
          throw err;
        });
      }
      return palEnginePromise;
    };

    const renderSidebarNav = (branch, branchUrl) => {
      const nav = document.getElementById("sidebar-nav");
      const foot = document.getElementById("sidebar-footer");
      if (!nav) return;

      const children = ui.menu.getChildren(branch);
      const dp = L.env.dispatchpath || [];
      const restored =
        document
          .getElementById("sidebar")
          ?.getAttribute("data-shadcn-restored") === "1";
      const openSections = restored
        ? Array.from(
            nav.querySelectorAll('.sidebar-accordion-item[data-open="true"]'),
            (el) => el.getAttribute("data-section"),
          )
        : null;
      const savedScrollTop = restored ? nav.scrollTop : 0;

      nav.innerHTML = "";
      if (foot) {
        foot.innerHTML = "";
        foot.hidden = true;
      }

      const closeMobile = () => window.ShadcnSidebar?.closeDrawer?.();

      children.forEach((section) => {
        if (isLogoutItem(section) && foot) {
          const isActive = dp[1] == section.name;
          foot.appendChild(
            E(
              "a",
              {
                class: "sidebar-logout" + (isActive ? " active" : ""),
                href: L.url(branchUrl, section.name),
                "aria-label": _(section.title),
                onclick: closeMobile,
              },
              [
                E("span", { class: "sidebar-icon", "aria-hidden": "true" }, [
                  sectionIcon(section.name, 18),
                ]),
                E("span", { class: "sidebar-label" }, [_(section.title)]),
              ],
            ),
          );
          foot.hidden = false;
          return;
        }

        const subs = ui.menu.getChildren(section);
        const isActive = dp[1] == section.name;
        const iconEl = sectionIcon(section.name, 18);

        if (!subs.length) {
          nav.appendChild(
            E(
              "div",
              { class: "sidebar-nav-item" + (isActive ? " active" : "") },
              [
                E(
                  "a",
                  {
                    class: "sidebar-nav-parent no-sub",
                    href: L.url(branchUrl, section.name),
                    onclick: closeMobile,
                  },
                  [
                    E("span", { class: "sidebar-icon", "aria-hidden": "true" }, [
                      iconEl,
                    ]),
                    E("span", { class: "sidebar-label" }, [_(section.title)]),
                  ],
                ),
              ],
            ),
          );
          return;
        }

        nav.appendChild(
          E(
            "div",
            {
              class: "sidebar-accordion-item" + (isActive ? " active" : ""),
              "data-open": isActive ? "true" : "false",
              "data-section": section.name,
            },
            [
              E("button", { class: "sidebar-nav-parent", type: "button" }, [
                E("span", { class: "sidebar-icon", "aria-hidden": "true" }, [
                  iconEl,
                ]),
                E("span", { class: "sidebar-label" }, [_(section.title)]),
                E("span", { class: "sidebar-chevron", "aria-hidden": "true" }, [
                  iconFile("chevron-down", 18),
                ]),
              ]),
              E("div", { class: "sidebar-accordion-sub" }, [
                E(
                  "ul",
                  { class: "sidebar-sub-list" },
                  subs.map((page) =>
                    E(
                      "li",
                      {
                        class:
                          "sidebar-sub-item" +
                          (isActive && dp[2] == page.name ? " active" : ""),
                      },
                      [
                        E(
                          "a",
                          {
                            class: "sidebar-sub-link",
                            href: L.url(branchUrl, section.name, page.name),
                            onclick: closeMobile,
                          },
                          [_(page.title)],
                        ),
                      ],
                    ),
                  ),
                ),
              ]),
            ],
          ),
        );
      });

      if (restored) {
        nav.querySelectorAll(".sidebar-accordion-item").forEach((item) => {
          item.setAttribute(
            "data-open",
            openSections.includes(item.getAttribute("data-section"))
              ? "true"
              : "false",
          );
        });
        nav.scrollTop = savedScrollTop;
      }
    };

    const renderBreadcrumb = (branch) => {
      const crumb = document.getElementById("topbar-breadcrumb");
      if (!crumb) return;
      crumb.innerHTML = "";
      const dp = L.env.dispatchpath || [];
      const sectionNode = branch?.children?.[dp[1] || ""];
      const pageNode = sectionNode?.children?.[dp[2] || ""];
      if (sectionNode) {
        crumb.appendChild(
          E("span", { class: "breadcrumb-item" }, [_(sectionNode.title)]),
        );
      }
      if (pageNode) {
        crumb.appendChild(
          E("span", { class: "breadcrumb-sep" }, [iconFile("chevron-right", 14)]),
        );
        crumb.appendChild(
          E("span", { class: "breadcrumb-item active" }, [_(pageNode.title)]),
        );
      }
    };

    const renderTabMenu = (tree, url, level = 0) => {
      const container = document.getElementById("tabmenu");
      if (!container) return;
      const l = level + 1;
      const children = ui.menu.getChildren(tree);
      if (!children.length) return;
      const ul = E("ul", { class: "tabs" });
      const dp = L.env.dispatchpath || [];
      let activeNode = null;
      children.forEach((child) => {
        const isActive = dp[l + 2] == child.name;
        ul.appendChild(
          E(
            "li",
            {
              class: "tabmenu-item-%s %s".format(
                child.name,
                isActive ? " active" : "",
              ),
            },
            [E("a", { href: L.url(url, child.name) }, [_(child.title)])],
          ),
        );
        if (isActive) activeNode = child;
      });
      container.appendChild(ul);
      container.style.display = "";
      if (activeNode) renderTabMenu(activeNode, `${url}/${activeNode.name}`, l);
      return ul;
    };

    const renderTabs = (tree) => {
      const dp = L.env.dispatchpath || [];
      const tab = document.getElementById("tabmenu");
      if (tab) {
        tab.innerHTML = "";
        tab.style.display = "none";
      }
      if (dp.length < 3) return;
      let node = tree;
      let url = "";
      for (let i = 0; i < 3 && node; i++) {
        const key = dp[i];
        if (!node.children?.[key]) return;
        node = node.children[key];
        url += (url ? "/" : "") + key;
      }
      if (node) renderTabMenu(node, url);
    };

    return {
      __init__() {
        this.renderSidebarChrome();
        this.initUciIndicator();
        document.dispatchEvent(new Event("shadcn-sidebar-ready"));
        ui.menu.load().then((tree) => {
          this.render(tree);
          this.cacheSidebar();
          window.addEventListener("pagehide", () => this.cacheSidebar());
        });
      },

      cacheSidebar() {
        if (window.shadcnSuppressSidebarCache) return;
        const sidebar = document.getElementById("sidebar");
        const nav = document.getElementById("sidebar-nav");
        if (!sidebar || !nav) return;
        try {
          sessionStorage.setItem(
            CACHE_KEY,
            JSON.stringify({
              v: 2,
              stamp: document.body.dataset.navStamp,
              html: sidebar.innerHTML,
              scroll: nav.scrollTop || 0,
            }),
          );
        } catch {}
      },

      renderSidebarChrome() {
        const sidebar = document.getElementById("sidebar");
        if (!sidebar) return;
        const host = sidebar.getAttribute("data-hostname") || "Shadcn";
        if (sidebar.getAttribute("data-shadcn-built") === "1") {
          const brand = sidebar.querySelector(".sidebar-brand-text");
          if (brand && brand.textContent !== host) brand.textContent = host;
          return;
        }
        sidebar.setAttribute("data-shadcn-built", "1");
        while (sidebar.firstChild) sidebar.removeChild(sidebar.firstChild);

        sidebar.appendChild(
          E("div", { class: "sidebar-header" }, [
            E("a", { class: "sidebar-brand", href: "/" }, [
              E("img", {
                class: "sidebar-logo",
                src: `${mediaBase()}/images/logo.svg`,
                alt: "Shadcn",
                width: "24",
                height: "24",
              }),
              E("span", { class: "sidebar-brand-text" }, [host]),
            ]),
            E(
              "button",
              {
                id: "sidebar-toggle-btn",
                class: "sidebar-toggle",
                type: "button",
                "aria-label": _("Navigation"),
              },
              [
                E("span", { class: "icon-collapse" }, [
                  iconFile("panel-left-close", 16),
                ]),
                E("span", { class: "icon-expand" }, [
                  iconFile("panel-left-open", 16),
                ]),
              ],
            ),
          ]),
        );
        sidebar.appendChild(
          E("nav", { class: "sidebar-nav", id: "sidebar-nav" }),
        );
        sidebar.appendChild(
          E("div", { class: "sidebar-footer", id: "sidebar-footer", hidden: "" }),
        );
      },

      render(tree) {
        const { branch, branchUrl } = resolveMenuBranch(tree);
        this.tree = tree;
        this.branch = branch;
        this.branchUrl = branchUrl;
        renderSidebarNav(branch, branchUrl);
        renderBreadcrumb(branch);
        this.initPalette(branch, branchUrl);
        renderTabs(tree);
      },

      syncRoute() {
        if (!this.tree) return;
        const sidebar = document.getElementById("sidebar");
        if (sidebar) {
          sidebar
            .querySelectorAll(".active")
            .forEach((el) => el.classList.remove("active"));
          const path = new URL(
            L.url(...(L.env.dispatchpath || []).slice(0, 3)),
            location.href,
          ).pathname;
          let best = null;
          let bestLen = -1;
          sidebar
            .querySelectorAll(
              "a.sidebar-sub-link, a.sidebar-nav-parent, a.sidebar-logout",
            )
            .forEach((a) => {
              const p = a.pathname;
              if ((path === p || path.startsWith(p + "/")) && p.length > bestLen) {
                best = a;
                bestLen = p.length;
              }
            });
          if (best) {
            const sub = best.closest(".sidebar-sub-item");
            if (sub) {
              sub.classList.add("active");
              const acc = best.closest(".sidebar-accordion-item");
              if (acc) {
                acc.classList.add("active");
                if (sidebar.getAttribute("data-collapsed") !== "true") {
                  sidebar
                    .querySelectorAll(".sidebar-accordion-item")
                    .forEach((item) =>
                      item.setAttribute(
                        "data-open",
                        item === acc ? "true" : "false",
                      ),
                    );
                }
              }
            } else if (best.classList.contains("sidebar-logout")) {
              best.classList.add("active");
            } else {
              best.closest(".sidebar-nav-item")?.classList.add("active");
            }
          }
        }
        renderBreadcrumb(this.branch);
        renderTabs(this.tree);
      },

      closeSurfaces() {
        this.closePalette();
        window.ShadcnSidebar?.closeDrawer?.();
        window.ShadcnSidebar?._hideCollapsedPopover?.();
      },

      initPalette(branch, branchUrl) {
        const trigger = document.getElementById("cmdk-trigger");
        if (!trigger || palBound) return;
        palBound = true;
        palBranch = branch;
        palBranchUrl = branchUrl;
        const isMac = /Mac|iP(ad|hone|od)/.test(navigator.platform);
        trigger.setAttribute(
          "aria-keyshortcuts",
          isMac ? "Meta+K" : "Control+K",
        );
        trigger.addEventListener("click", () => this.openPalette());
        document.addEventListener("keydown", (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (
            (isMac ? e.metaKey : e.ctrlKey) &&
            !e.altKey &&
            !e.shiftKey &&
            (e.key || "").toLowerCase() === "k"
          ) {
            e.preventDefault();
            if (palOverlay && !palOverlay.hidden) this.closePalette();
            else this.openPalette();
          } else if (e.key === "Escape" && palOverlay && !palOverlay.hidden) {
            this.closePalette();
          }
        });
      },

      openPalette() {
        ensurePaletteShell(() => this.closePalette());
        const gen = ++palGen;
        const from = document.activeElement;
        palReturn =
          from && from !== document.body && !palOverlay.contains(from)
            ? from
            : null;
        palOverlay.hidden = false;
        palInput.focus();
        palInput.select();

        loadPaletteEngine()
          .then((engine) => {
            if (gen !== palGen || palOverlay.hidden) return;
            if (!engine.palIndex && palBranch) {
              engine.initIndex(palBranch, palBranchUrl, {
                sectionIcon,
                iconFile,
                isLogoutMenuItem: isLogoutItem,
              });
            }
            engine.attachShell(palShellRefs);
            engine.open();
          })
          .catch(() => {});
      },

      closePalette() {
        if (!palOverlay || palOverlay.hidden) return;
        palGen++;
        palOverlay.hidden = true;
        palInput.value = "";
        const back = palReturn || document.getElementById("cmdk-trigger");
        palReturn = null;
        if (back?.isConnected) back.focus();
      },

      initUciIndicator() {
        const original = ui.changes?.setIndicator;
        if (!original) return;
        ui.changes.setIndicator = function (n) {
          original.call(this, n);
          document
            .querySelectorAll('[data-indicator="uci-changes"]')
            .forEach((el) => el.setAttribute("data-count", n || 0));
        };
      },
    };
  })(),
);
