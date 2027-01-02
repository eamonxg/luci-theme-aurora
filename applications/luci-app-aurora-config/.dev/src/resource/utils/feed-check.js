"use strict";
"require baseclass";

// 更新源相关的纯判断：版本比对与软件包页定位。
// 刻意不碰 DOM、不发请求 —— 这样它们能被真正单元测试，而不是只做正则断言。

const PACKAGE_PAGE_CANDIDATES = ["package-manager", "opkg", "packages"];

return baseclass.extend({
  PACKAGE_PAGE_CANDIDATES: PACKAGE_PAGE_CANDIDATES,

  // "1.1.3-r20260803" → 20260803；其余形态一律 null（兼容历史调用点与单测）。
  parseRevision: function (version) {
    const match = /-r(\d{8})\b/.exec(String(version == null ? "" : version));
    return match ? Number(match[1]) : null;
  },

  // 解析完整 OpenWrt 包版本 `<major>.<minor>.<patch>-(r?)<release>`：
  // - apk 方案带 `-r` 前缀（如 `1.5.0-r20260803`、`1.5.0-r1`）
  // - opkg 方案不带 `r`（如 `1.5.0-20260803`、`1.5.0-1`）
  // 无修订号后缀的裸 semver（如 `1.1.3`）或 LuCI 日期哈希一律返回 null。
  parsePackageVersion: function (version) {
    const match = /^(\d+)\.(\d+)\.(\d+)-(r?)(\d+)$/.exec(
      String(version == null ? "" : version).trim(),
    );
    if (!match) return null;
    return {
      scheme: match[4] === "r" ? "apk" : "opkg",
      tuple: [
        Number(match[1]),
        Number(match[2]),
        Number(match[3]),
        Number(match[5]),
      ],
    };
  },

  // 仅在同一包管理修订方案（apk vs apk、opkg vs opkg）内按
  // (major, minor, patch, release) 字典序比较，跨方案或无法解析时保持沉默。
  isNewer: function (installed, available) {
    const a = this.parsePackageVersion(installed);
    const b = this.parsePackageVersion(available);
    if (!a || !b || a.scheme !== b.scheme) return false;
    for (let i = 0; i < 4; i++) {
      if (b.tuple[i] !== a.tuple[i]) return b.tuple[i] > a.tuple[i];
    }
    return false;
  },

  // 从 manifest.json 里取某渠道某包的版本。结构由 feed 的 gen-manifest.sh
  // 生成：channels[渠道][格式] 是一个 {pkg, version} 数组。
  findManifestVersion: function (manifest, channel, format, pkg) {
    const entries = manifest?.channels?.[channel]?.[format];
    if (!Array.isArray(entries)) return null;
    const hit = entries.find((entry) => entry?.pkg === pkg);
    return hit?.version || null;
  },

  pickPackageManagerPath: function (menuTree) {
    const system = menuTree?.children?.admin?.children?.system?.children;
    if (!system) return null;
    const name = PACKAGE_PAGE_CANDIDATES.find((candidate) => {
      const node = system[candidate];
      return node && node.satisfied !== false;
    });
    return name ? `admin/system/${name}` : null;
  },
});
