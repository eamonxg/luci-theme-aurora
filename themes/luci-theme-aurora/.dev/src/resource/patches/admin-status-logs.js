import { startLogViewer } from "@eamonxg/luci-theme-devkit/runtime/log-parser.js";

if (typeof document !== "undefined") {
  startLogViewer({ scroller: "window" });
}
