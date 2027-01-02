#
# Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
# Licensed under the Apache License, Version 2.0.
#

include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI configuration UI for the Aurora theme
LUCI_DEPENDS:=+luci-base +rpcd-mod-ucode
LUCI_PKGARCH:=all

PKG_VERSION:=1.3.0
PKG_RELEASE:=20270102
PKG_LICENSE:=Apache-2.0

# jsmin (luci.mk's default JS minifier) predates ES6 and corrupts this
# package's sources -- regexes after arrows, template literals, inline CSS
# whitespace. Full story and repro: docs/DEVELOPMENT.md §11.
LUCI_MINIFY_JS:=0

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
