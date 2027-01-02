"use strict";
"require baseclass";

return baseclass.extend(
  (() => {
    const ID = "aurora-inbox";
    const STYLE_ID = "aurora-inbox-indicator";
    const INBOX_HASH = "#inbox";
    const ICON_CLASS = "aurora-inbox-icon";
    const PREFIX = "aurora.hub.";
    const SEL = 'span[data-indicator="' + ID + '"]';
    const IND = "#indicators " + SEL + "." + ICON_CLASS;

    const CSS =
      IND +
      "{position:relative;order:1;--aurora-inbox-icon:url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3e%3cpath d='M22 12h-6l-2 3h-4l-2-3H2'/%3e%3cpath d='M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z'/%3e%3c/svg%3e\")}" +
      IND +
      "::before{-webkit-mask:var(--aurora-inbox-icon) center/cover no-repeat;mask:var(--aurora-inbox-icon) center/cover no-repeat}" +
      IND +
      "[data-count]::after{content:attr(data-count);position:absolute;top:-2px;right:-2px;z-index:10;" +
      "display:flex;align-items:center;justify-content:center;min-width:12px;min-height:12px;" +
      "padding:0 2px;border-radius:99px;background:var(--danger,var(--destructive,#c0392b));color:var(--on-brand,var(--destructive-fg,#fff));" +
      "font-size:8px;font-weight:700;line-height:1;box-shadow:0 1px 2px #0002}";

    const req = (m) => L.require(m);
    const openInbox = () => {
      window.location.href = L.url("admin/system/aurora/marketplace") + INBOX_HASH;
    };

    const readJson = (k) => {
      try {
        return JSON.parse(localStorage.getItem(PREFIX + k));
      } catch {
        return null;
      }
    };

    const shouldLoad = () => {
      const t = readJson("noticesChecked");
      if (typeof t !== "number" || Date.now() - t >= 432e5) return true;
      const s = readJson("notices")?.value;
      return Boolean(
        s?.local?.feedMissing ||
          s?.notices?.some?.((n) => n && n.level !== "info") ||
          readJson("me")?.value?.configs?.length,
      );
    };

    const load = (poll) =>
      Promise.all([req("utils.notices"), req("utils.hub-api"), req("ui")]).then(([n, h, ui]) =>
        n.canOpen(ui).then((ok) =>
          !ok
            ? ui.hideIndicator(ID)
            : (poll && n.isDue(h.noticesCheckedAt(), Date.now())
                ? h.pollNotices().catch(() => null)
                : Promise.resolve()
              ).then(() => {
                const c = n.badgeCount(
                  h.noticesCache.getStale(),
                  h.meCache.getStale(),
                  h.inboxState(),
                );
                if (!c) return ui.hideIndicator(ID);
                if (!document.getElementById(STYLE_ID)) {
                  const st = E("style", { id: STYLE_ID, "data-luci-shell": "" });
                  st.textContent = CSS;
                  document.head.appendChild(st);
                }
                ui.showIndicator(ID, _("Inbox") + " " + c, openInbox, "active");
                const el = document.querySelector(SEL);
                if (el) {
                  el.setAttribute("data-count", c);
                  el.title = el.textContent;
                  if (window.getComputedStyle(el).fontSize === "0px") el.classList.add(ICON_CLASS);
                  el.parentNode.appendChild(el);
                }
              }),
        ),
      );

    return {
      INBOX_HASH,

      __init__() {
        if (!L?.env?.sessionid) return;
        if (!String(L?.env?.media ?? "").endsWith("/aurora")) return;
        document.addEventListener(
          "luci-loaded",
          () =>
            (window.requestIdleCallback || window.setTimeout)(() =>
              (shouldLoad() ? load(true) : req("ui").then((ui) => ui.hideIndicator(ID))).catch(
                () => {},
              ),
            ),
          { once: true },
        );
      },

      update() {
        return load(false).catch(() => {});
      },
    };
  })(),
);
