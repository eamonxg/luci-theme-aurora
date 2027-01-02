"use strict";
"require baseclass";

return baseclass.extend(
  (() => {
    const THEME_KEY = "shadcn.theme";
    const SIDEBAR_KEY = "shadcn.sidebar";
    let started = false;
    let mobileQuery = null;
    let popoverTimer = null;

    const getSidebar = () => document.getElementById("sidebar");

    const updateThemeIcon = (isDark) => {
      const img = document.querySelector("#theme-toggle-btn img");
      if (!img) return;
      const media =
        document.documentElement.getAttribute("data-shadcn-media") ||
        "/luci-static/shadcn";
      img.src =
        String(media).replace(/\/$/, "") +
        (isDark ? "/icons/moon.svg" : "/icons/sun.svg");
    };

    const hideCollapsedPopover = () => {
      clearTimeout(popoverTimer);
      document.getElementById("sidebar-collapsed-popover")?.remove();
    };

    const showCollapsedPopover = (item) => {
      const section = item.getAttribute("data-section") || "";
      const existing = document.getElementById("sidebar-collapsed-popover");
      if (existing?.getAttribute("data-section") === section) return;

      hideCollapsedPopover();

      const links = item.querySelectorAll(".sidebar-sub-link");
      if (!links.length) return;

      const title = item.querySelector(".sidebar-label")?.textContent.trim() || "";
      const popover = document.createElement("div");
      popover.id = "sidebar-collapsed-popover";
      popover.className = "sidebar-collapsed-popover";
      popover.setAttribute("data-section", section);

      if (title) {
        const h = document.createElement("div");
        h.className = "sidebar-collapsed-popover-title";
        h.textContent = title;
        popover.appendChild(h);
      }

      const ul = document.createElement("ul");
      ul.className = "sidebar-collapsed-popover-list";
      links.forEach((link) => {
        const isActive = link
          .closest(".sidebar-sub-item")
          ?.classList.contains("active");
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = link.href;
        a.className =
          "sidebar-collapsed-popover-link" + (isActive ? " active" : "");
        a.textContent = link.textContent;
        li.appendChild(a);
        ul.appendChild(li);
      });

      popover.appendChild(ul);
      document.body.appendChild(popover);

      const sidebarRect = getSidebar().getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      popover.style.left = sidebarRect.right + 4 + "px";
      popover.style.top =
        Math.max(
          8,
          Math.min(itemRect.top, window.innerHeight - popover.offsetHeight - 8),
        ) + "px";
    };

    const api = {
      __init__() {
        if (getSidebar()?.getAttribute("data-shadcn-built") === "1") {
          start();
          return;
        }
        document.addEventListener("shadcn-sidebar-ready", start, { once: true });
      },

      applyTheme(theme) {
        const isDark =
          theme === "dark" ||
          (theme === "device" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches);
        document.documentElement.setAttribute("data-darkmode", isDark);
        localStorage.setItem(THEME_KEY, theme);
        updateThemeIcon(isDark);
      },

      toggleCollapse() {
        const sidebar = getSidebar();
        if (!sidebar) return;
        const next = sidebar.getAttribute("data-collapsed") !== "true";
        sidebar.setAttribute("data-collapsed", next);
        document.documentElement.setAttribute(
          "data-sidebar-collapsed",
          next ? "true" : "false",
        );
        document.documentElement.setAttribute("data-sidebar-anim", "");
        localStorage.setItem(SIDEBAR_KEY, next);
        hideCollapsedPopover();
        if (next) {
          document
            .querySelectorAll(".sidebar-accordion-item[data-open='true']")
            .forEach((el) => el.setAttribute("data-open", "false"));
        }
      },

      openDrawer() {
        const sidebar = getSidebar();
        if (!sidebar) return;
        sidebar.setAttribute("data-drawer-open", "true");
        document.getElementById("sidebar-overlay")?.classList.add("active");
        document.body.style.overflow = "hidden";
      },

      closeDrawer() {
        const sidebar = getSidebar();
        if (!sidebar) return;
        sidebar.setAttribute("data-drawer-open", "false");
        document.getElementById("sidebar-overlay")?.classList.remove("active");
        document.body.style.overflow = "";
      },

      _hideCollapsedPopover: hideCollapsedPopover,
    };

    function start() {
      const sidebar = getSidebar();
      if (started || sidebar?.getAttribute("data-shadcn-built") !== "1") return;
      started = true;

      api.applyTheme(localStorage.getItem(THEME_KEY) || "device");

      const bp = getComputedStyle(document.documentElement)
        .getPropertyValue("--breakpoint-md")
        .trim();
      mobileQuery = window.matchMedia(`(width < ${bp})`);
      mobileQuery.addEventListener("change", (e) => {
        if (!e.matches) hideCollapsedPopover();
      });

      sidebar.setAttribute(
        "data-collapsed",
        localStorage.getItem(SIDEBAR_KEY) === "true",
      );

      document
        .getElementById("sidebar-toggle-btn")
        ?.addEventListener("click", () => {
          if (mobileQuery.matches) api.closeDrawer();
          else api.toggleCollapse();
        });

      document.addEventListener("click", (e) => {
        const trigger = e.target.closest(".sidebar-nav-parent");
        if (!trigger || getSidebar()?.getAttribute("data-collapsed") === "true")
          return;
        const item = trigger.closest(".sidebar-accordion-item");
        if (!item) return;
        const isOpen = item.getAttribute("data-open") === "true";
        document
          .querySelectorAll(".sidebar-accordion-item[data-open='true']")
          .forEach((other) => {
            if (other !== item) other.setAttribute("data-open", "false");
          });
        item.setAttribute("data-open", isOpen ? "false" : "true");
      });

      const relevant = (node) =>
        node?.closest?.(".sidebar-accordion-item, #sidebar-collapsed-popover");

      document.addEventListener("mouseover", (e) => {
        if (getSidebar()?.getAttribute("data-collapsed") !== "true") return;
        if (e.target.closest("#sidebar-collapsed-popover")) {
          clearTimeout(popoverTimer);
          return;
        }
        const item = e.target.closest(".sidebar-accordion-item");
        if (item) {
          clearTimeout(popoverTimer);
          showCollapsedPopover(item);
        }
      });

      document.addEventListener("mouseout", (e) => {
        if (
          getSidebar()?.getAttribute("data-collapsed") === "true" &&
          relevant(e.target) &&
          !relevant(e.relatedTarget)
        ) {
          popoverTimer = setTimeout(hideCollapsedPopover, 100);
        }
      });

      document
        .getElementById("sidebar-hamburger")
        ?.addEventListener("click", () => api.openDrawer());
      document
        .getElementById("sidebar-overlay")
        ?.addEventListener("click", () => api.closeDrawer());
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") api.closeDrawer();
      });

      document
        .getElementById("theme-toggle-btn")
        ?.addEventListener("click", () => {
          const isDark =
            document.documentElement.getAttribute("data-darkmode") === "true";
          api.applyTheme(isDark ? "light" : "dark");
        });
      window
        .matchMedia("(prefers-color-scheme: dark)")
        .addEventListener("change", () => {
          if ((localStorage.getItem(THEME_KEY) || "device") === "device") {
            api.applyTheme("device");
          }
        });
    }

    return api;
  })(),
);
