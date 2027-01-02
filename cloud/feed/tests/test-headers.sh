#!/usr/bin/env bash
# Validate site/_headers using Cloudflare Workers Static Assets matching rules:
# - No rule may contain more than one '*' wildcard
# - No asset URL may match more than one rule setting Cache-Control
# - Binary packages get max-age=3600; indexes and manifest.json get max-age=30, must-revalidate
set -euo pipefail
cd "$(dirname "$0")/.."

python3 - site/_headers <<'PY'
import re, sys

text = open(sys.argv[1], "r", encoding="utf-8").read()
rules = []
cur = None

for lineno, raw in enumerate(text.splitlines(), 1):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    if line.startswith("/"):
        wc = line.count("*")
        if wc > 1:
            sys.exit(f"line {lineno}: multiple '*' wildcards forbidden in Cloudflare _headers: {line}")
        if wc > 0 and re.search(r":splat(?!\w)", line):
            sys.exit(f"line {lineno}: cannot combine '*' and ':splat': {line}")
        cur = {"path": line, "headers": [], "lineno": lineno}
        rules.append(cur)
    else:
        if cur is None or ":" not in line:
            sys.exit(f"line {lineno}: malformed header line: {raw}")
        k, v = line.split(":", 1)
        cur["headers"].append((k.strip(), v.strip()))

def compile_cf_rule(rule_path: str) -> re.Pattern:
    # Exact Cloudflare Workers Assets generateRuleRegExp behavior:
    # '*' -> '.*' (splat across segments), ':name' -> '[^/]+' (single segment)
    parts = [re.escape(p) for p in rule_path.split("*")]
    expr = "(?<splat>.*)".replace("?<splat>", "?:").join(parts)
    expr = re.sub(r":([A-Za-z]\w*)", r"(?P<\1>[^/]+)", expr)
    return re.compile("^" + expr + "$")

compiled = [(r, compile_cf_rule(r["path"])) for r in rules]

BIN_CC = "public, max-age=3600, no-transform"
IDX_CC = "public, max-age=30, must-revalidate, no-transform"

cases = [
    ("/snapshots/opkg/luci-theme-aurora_1.5.1-r20270102_all.ipk", BIN_CC, "application/octet-stream"),
    ("/snapshots/opkg/x86_64/hello-arch_1.0_x86_64.ipk", BIN_CC, "application/octet-stream"),
    ("/snapshots/apk/luci-theme-aurora-1.5.1-r20270102.apk", BIN_CC, "application/octet-stream"),
    ("/snapshots/apk/aarch64_cortex-a53/hello-arch-1.0.apk", BIN_CC, "application/octet-stream"),
    ("/snapshots/opkg/Packages", IDX_CC, None),
    ("/snapshots/opkg/Packages.gz", IDX_CC, "application/octet-stream"),
    ("/snapshots/opkg/Packages.sig", IDX_CC, None),
    ("/snapshots/opkg/index.json", IDX_CC, None),
    ("/snapshots/opkg/x86_64/Packages", IDX_CC, None),
    ("/snapshots/opkg/x86_64/Packages.gz", IDX_CC, "application/octet-stream"),
    ("/snapshots/opkg/x86_64/Packages.sig", IDX_CC, None),
    ("/snapshots/opkg/x86_64/index.json", IDX_CC, None),
    ("/snapshots/apk/packages.adb", IDX_CC, "application/octet-stream"),
    ("/snapshots/apk/index.json", IDX_CC, None),
    ("/snapshots/apk/x86_64/packages.adb", IDX_CC, "application/octet-stream"),
    ("/snapshots/apk/x86_64/index.json", IDX_CC, None),
    ("/manifest.json", IDX_CC, None),
    ("/install.sh", "public, max-age=300, must-revalidate", None),
    ("/uninstall.sh", "public, max-age=300, must-revalidate", None),
    ("/assets/paper-dark.webp", "public, max-age=604800", None),
    ("/", None, None),
]

for url, want_cc, want_ct in cases:
    matched = [r for r, rx in compiled if rx.match(url)]
    cc_vals = [v for r in matched for k, v in r["headers"] if k.lower() == "cache-control"]
    ct_vals = [v for r in matched for k, v in r["headers"] if k.lower() == "content-type"]
    if len(cc_vals) > 1:
        sys.exit(f"{url} matched multiple Cache-Control headers: {cc_vals} via {[r['path'] for r in matched]}")
    if len(ct_vals) > 1:
        sys.exit(f"{url} matched multiple Content-Type headers: {ct_vals} via {[r['path'] for r in matched]}")
    got_cc = cc_vals[0] if cc_vals else None
    if got_cc != want_cc:
        sys.exit(f"{url}: expected Cache-Control={want_cc!r}, got {got_cc!r}")
    if want_ct is not None:
        got_ct = ct_vals[0] if ct_vals else None
        if got_ct != want_ct:
            sys.exit(f"{url}: expected Content-Type={want_ct!r}, got {got_ct!r}")
PY
