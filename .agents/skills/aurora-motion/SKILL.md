---
name: aurora-motion
description: Use when a change adds, removes or adjusts motion in OpenWrt Aurora or Shadcn LuCI themes (transition, animation, View Transition, hover/press/focus feedback, menu or drawer timing, 动效/动画/过渡/丝滑) or when a request asks "what should this state look like when it changes". Maps each LuCI UI state to one effect (CSS animates, JS only decides when and how far), keeps main.css and theme JS within tightened native-CSS budgets, and rejects motion that janks a phone or replays on poll.
---

# Aurora & Shadcn Motion: Which State Gets Which Effect

## First principles

1. **The device is small.** The router has little RAM and flash, and stock `uhttpd` serves every byte uncompressed. Motion must not grow the theme. Decorative motion must be net ≤ 0 bytes across `main.css` and theme JS. Only a functional fix (§Traps) may add bytes, and each must stay under ~100 B.
2. **CSS does the moving; JS decides, in moderation.** Native CSS transitions and keyframes animate. JS may decide *when* and *how far* (see §JS). No animation library (`motion/mini` alone is ~9.8 KB raw). Respect the tightened v1.5/v0.7 raw-transfer budgets (`aurora/main.css ≤ 91 KB`, `menu-aurora.js ≤ 17.5 KB`; `shadcn/main.css ≤ 60.5 KB`, `menu+sidebar ≤ 15 KB`).
3. **Motion explains a state change, nothing else.** If a state is not in the table below, the answer is "no motion". Plain and quiet beats impressive.
4. **Never cause jank.** The client is usually a phone on the router's WiFi. See §Jank.

## State → effect

Allowed timings: `150 ms` for controls, `250 ms` for surfaces, `300–320 ms` only for large panels. Curves: `ease-out` for entering elements, `ease-in-out` for symmetric changes. `cubic-bezier(0.34,1.25,0.5,1)` is reserved for Aurora's floating shortcut button overshoot.

| State | Hook | Effect |
|---|---|---|
| Hover 悬停 (desktop only) | `:hover` | Colour change, instant. Icon-size controls may use `scale: 1.05`. |
| Focus 键盘聚焦 | `:focus-visible` | A focus ring appears. No movement. |
| Press 按下 | `:active` | `scale: 0.95`, only on icon-size controls. |
| Toggle 开关 | class flip | The thumb slides or the icon morphs (`.theme-switcher`, hamburger → X). |
| Expand / collapse 展开收起 | theme classes | Fade. Grid rows only where they already animate (mobile submenu / accordion). |
| Menu / drawer 菜单抽屉 | theme classes | Slide (`translate`) plus fade. A page scrim only dims; it is never blurred. Desktop sidebar pushes cleanly along its slide curve. |
| Tooltip 提示 | hover / focus | Fade plus `scale: 0.95 → 1`, after intent delay (`300 ms`). |
| Dropdown open 下拉打开 | `.cbi-dropdown[open]` | Opacity `.99 → 1` over `120 ms` (functional: fires `luci-base` focus hand-off, see Trap 2). |
| Modal open / close 弹窗 | `body.modal-overlay-active` | No added entry/exit effect (`luci-base` provides no exit hook). |
| Notification in / out 通知 | `.fade-in` / `.fade-out` | Single opacity transition (`250 ms`) with `@starting-style` entry; `1 ms` on `.fade-out` under reduced motion so `transitionend` fires for LuCI dismissal (Trap 1). |
| View / action loading 加载中 | `#view > .spinning`, `.spinning` | Spinner only; keeps spinning under reduced motion. |
| Page / route / tab ready 内容就绪 | `#view > *`, `[data-tab-active="true"]` | Immediate appearance; never add decorative page/tab entry keyframes. |
| Route leave 离开页面 | `#view.view-leaving` | Dim to `60%`. |
| Progress 进度 | `.cbi-progressbar > div` | Width (existing exception for LuCI inline-style progress bars; do not copy). |
| Drag / validation / disabled | `.dragging`, `.cbi-input-invalid`, `.alert-message.*`, `:disabled` | Static state style / colour + text only. Never shake or bounce. |
| Poll refresh 数据刷新 | `LuCI.poll`, every 5 s | **None, ever.** |
| Theme switch 主题切换 | `header.ut` / toggle handler | View Transition crossfade (when supported). |

Source lines for LuCI hooks: [references/luci-hooks.md](./references/luci-hooks.md).

### Never

Blur or mask reveal, parallax, scroll-linked or scroll-triggered motion, stagger on rows/cards/sections, text reveal, tilt, magnetic or cursor-follow effects, hover lift or shadow on `.cbi-section` or `#view`, skeleton screens, layout (FLIP) animation, crossfading tab panes, shake, loops other than `.spinning`, autoplay, and any motion on polled content.

## Bytes (Native CSS + LightningCSS)

All theme stylesheets use **pure native modern CSS** (zero Tailwind CSS, zero `@apply`, zero `--tw-*`). Keep motion rules minimal:

- Write allowed motion as a **single CSS shorthand declaration** (e.g., `transition: opacity 150ms ease-out;`), never separate `transition-property`/`transition-duration`/`transition-timing-function` longhands unless overriding a delay.
- Prefer adding a selector to an existing motion rule's selector list over declaring a new rule.
- Do not add `@starting-style` for decorative motion. The approved exception is the shared `.fade-in` utility for LuCI notifications.
- Verify byte delta after `corepack pnpm build` by comparing `wc -c` against `git show HEAD:themes/luci-theme-aurora/htdocs/luci-static/aurora/main.css | wc -c` (or `shadcn/main.css`), and ensure `corepack pnpm test` passes all tightened raw-transfer budgets.

## Jank

- Animate only compositor properties: `opacity`, `translate`, `scale`, `transform`. Never animate `width`, `height`, `margin`, `box-shadow`, `filter`, `backdrop-filter`, or `background` (only existing exceptions: `.cbi-progressbar > div` width, mobile submenu/accordion grid rows, and desktop sidebar push).
- Never animate an element that carries `backdrop-filter: blur(...)`—it re-rasterises every frame. Animate an unblurred child instead.
- Keep `visibility` out of the tween: write `transition: opacity 220ms ease-out, visibility 0s 220ms;` and set `transition-delay: 0s;` on the shown state.
- Swap hover/state colors instantly (`color`/`background-color` transitions repaint on the main thread every frame).
- Always name transitioned properties explicitly. Never use `transition: all` (enforced by tests) and never leave permanent `will-change` layers.
- Under `prefers-reduced-motion: reduce`, disable decorative motion while keeping the scoped `1 ms` functional transition on `.fade-out` (Trap 1).
- Verify at `4×` CPU throttling in DevTools Performance (see `aurora-performance` `references/runtime.md` R1–R3).

## JS

JS is worth its bytes where CSS cannot decide (reference: mega-menu in `menu-aurora.js`):

- **Hover intent and aim**: Delay first open; hold open category while pointer moves toward panel; clear all timers on leave.
- **Measure once, then cache**: Measure after `document.fonts.ready` in `requestIdleCallback`, write to CSS custom properties (`--mega-menu-height`, `--mega-menu-duration`), invalidate only on resize.
- **Sequencing and cleanup**: Toggle classes (`.active` → `.closing` → removed) and pair every `transitionend` wait with a fallback timer.
- **Reduced motion**: Check `prefers-reduced-motion` before JS-timed motion and jump straight to the end state.
- **Forbidden**: per-frame `requestAnimationFrame` style loops, scroll/pointer listeners solely for decoration, hot-handler forced layout reads (`offsetHeight`, `getBoundingClientRect`), and uncancelled `el.animate()`.

## Traps (reproduced on real OpenWrt devices)

`luci-base` acts on `transitionend`, which only fires if a transition actually runs:

1. **Dismissed notifications never leave the DOM**: An entry keyframe holding `opacity` blocks the exit transition. Use one opacity transition (`.fade-in` / `.fade-out`) with `@starting-style` as optional entry enhancement, and retain a `1 ms` opacity transition on `.fade-out` under reduced motion.
2. **Arrow keys cannot enter `.cbi-dropdown`**: Without a transition on `.cbi-dropdown > ul`, focus never moves into the list. Keep a subtle `opacity` transition (`0.99 → 1`, `120 ms ease-out`) so `transitionend` fires.

### Verification

- Rebuild and run tests: `corepack pnpm build && corepack pnpm test` (covers `themes/luci-theme-aurora/.dev/tests/compat.test.js`, `runtime-performance.test.js`, and `build-performance.test.js`).
- When touching `.fade-in`/`.fade-out`, dropdowns, or reduced-motion rules, run the device probe against a reachable router (report as unverified if unreachable):
  ```sh
  MAIN_CSS=themes/luci-theme-aurora/htdocs/luci-static/aurora/main.css \
    node .agents/skills/aurora-motion/scripts/transitionend-probe.mjs
  ```
