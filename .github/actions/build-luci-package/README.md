# build-luci-package (`.github/actions/build-luci-package`)

Local composite GitHub Action inside `eamonxg/openwrt-aurora` that compiles OpenWrt / LuCI packages inside OpenWrt SDK container images and emits packages, `build-info.json` metadata, and SDK indexing tools.

## Usage

```yaml
- uses: ./.github/actions/build-luci-package
  with:
    sdk: "25.12.5"            # 24.10.4 -> ipk, 25.12.5 / main -> apk (decided by the SDK)
    arch: x86_64              # any package arch the SDK publishes, e.g. aarch64_cortex-a53
    packages: '[{"pkg":"luci-theme-aurora","path":"themes/luci-theme-aurora"}]'
  env:
    USIGN_KEY: ${{ secrets.USIGN_PRIVATE_KEY }}   # optional, signs ipk output
    APK_KEY:   ${{ secrets.APK_PRIVATE_KEY }}     # optional, signs apk output
```

## Package Spec

| Key | Meaning |
| --- | --- |
| `pkg` | Package name (required) |
| `path` | Local runner path holding the package directory (its root contains `Makefile`) |
| `repo` | `owner/name` or git URL; requires `ref` as a 40-char commit SHA |
| `subpath` | With `repo`: sparse-checkout only this subdirectory, record `source_tree` (`<sha>:<subpath>`), and inject `luci.mk`-compatible `PKG_SRC_VERSION` / `PKG_PO_VERSION` from git history when the `Makefile` does not pin `PKG_VERSION` |
| `feed` | With `repo`: override an upstream feed (`base`, `packages`, `luci`, `routing`, `telephony`, `video`) with `repo@ref` |
| `arch` | `"all"` (default, must build noarch), `"any"` (arch-specific), or a list of arches |
| `langs` | Languages whose `luci-i18n-base-*` packages are installed and enabled before compilation (skips unknown locales on older SDKs cleanly) |
