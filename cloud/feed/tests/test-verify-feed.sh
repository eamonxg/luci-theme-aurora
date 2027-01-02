#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
srv=""
cleanup() {
  if [ -n "$srv" ]; then
    kill "$srv" 2>/dev/null || true
    wait "$srv" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

tools=${FEED_TOOLS:-}
if [ -z "$tools" ] || [ ! -x "$tools/usign" ]; then
  tools="$tmp/fake-tools"
  mkdir -p "$tools"
  cat > "$tools/usign" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{print $1}'; }
mode=$1; shift
msg="" sec="" pub="" sig=""
while [ $# -gt 0 ]; do
  case "$1" in
    -m) msg=$2; shift 2 ;;
    -s) sec=$2; shift 2 ;;
    -p) pub=$2; shift 2 ;;
    -x) sig=$2; shift 2 ;;
    -c) shift 2 ;;
    *) shift ;;
  esac
done
case "$mode" in
  -G)
    tok="key-$RANDOM-$$"
    printf '%s\n' "$tok" > "$sec"
    printf '%s\n' "$tok" > "$pub"
    ;;
  -S)
    printf '%s:%s\n' "$(cat "$sec")" "$(sha "$msg")" > "$sig"
    ;;
  -V)
    want="$(cat "$pub"):$(sha "$msg")"
    [ -f "$sig" ] && [ "$(cat "$sig")" = "$want" ]
    ;;
esac
EOS
  cat > "$tools/apk" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
root="" arch="" keys=""
while [ $# -gt 0 ]; do
  case "$1" in
    --root) root=$2; shift 2 ;;
    --arch) arch=$2; shift 2 ;;
    --keys-dir) keys=$2; shift 2 ;;
    --no-cache) shift ;;
    *) break ;;
  esac
done
sub=$1; shift
if [ -n "${FAKE_APK_ARCH_LOG:-}" ] && [ -n "$arch" ]; then
  printf '%s\n' "$arch" > "$FAKE_APK_ARCH_LOG"
fi
case "$sub" in
  add) exit 0 ;;
  update)
    repo_url=$(cat "$root/etc/apk/repositories")
    curl -fsS "$repo_url" -o "$root/lib/apk/db/packages.adb"
    ;;
  list)
    pkg=$1
    grep -E "^${pkg}-[0-9]" "$root/lib/apk/db/packages.adb" || true
    ;;
  fetch)
    exit 1 # Exercise verify-feed.sh curl fallback + apk verify
    ;;
  verify)
    while [ $# -gt 1 ]; do
      case "$1" in
        --root|--keys-dir) shift 2 ;;
        *) break ;;
      esac
    done
    apk_file=$1
    grep -q '^SIGNED_OK$' "$apk_file"
    ;;
  *) exit 1 ;;
esac
EOS
  chmod +x "$tools/usign" "$tools/apk"
fi

# Ensure `command -v wget` succeeds in verify-feed.sh apk branch even on minimal hosts:
export PATH="$PWD/tests/fixtures/fake-bin:$PATH"

mkdir -p "$tmp/www/snapshots/opkg" "$tmp/www/snapshots/apk/aarch64_cortex-a53"
printf 'IPK_PAYLOAD_AURORA' > "$tmp/www/snapshots/opkg/luci-theme-aurora_1.5.1_all.ipk"
ipk_sha=$(sha256_of "$tmp/www/snapshots/opkg/luci-theme-aurora_1.5.1_all.ipk")

cat > "$tmp/www/snapshots/opkg/Packages" <<EOS
Package: luci-theme-aurora
Version: 1.5.1
Filename: luci-theme-aurora_1.5.1_all.ipk
SHA256sum: $ipk_sha

Package: other
Version: 2
Filename: other_2_all.ipk
SHA256sum: 0000
EOS
gzip -9nc "$tmp/www/snapshots/opkg/Packages" > "$tmp/www/snapshots/opkg/Packages.gz"
"$tools/usign" -G -s "$tmp/u.sec" -p "$tmp/u.pub" -c t >/dev/null 2>&1
"$tools/usign" -S -m "$tmp/www/snapshots/opkg/Packages" -s "$tmp/u.sec" -x "$tmp/www/snapshots/opkg/Packages.sig"

python3 -m http.server -d "$tmp/www" 18082 >/dev/null 2>&1 &
srv=$!
sleep 1

# 1. Valid opkg index + matching Packages.gz + matching .ipk SHA256sum passes:
VERIFY_SKIP_HEADERS=1 scripts/verify-feed.sh http://127.0.0.1:18082 opkg snapshots/opkg "$tools" "$tmp/u.pub" luci-theme-aurora

# 2. Missing package fails:
if VERIFY_SKIP_HEADERS=1 scripts/verify-feed.sh http://127.0.0.1:18082 opkg snapshots/opkg "$tools" "$tmp/u.pub" luci-theme-aurora missing-pkg 2>/dev/null; then
  echo "missing pkg must fail"
  exit 1
fi

# 3. Wrong public key fails:
"$tools/usign" -G -s "$tmp/w.sec" -p "$tmp/w.pub" -c w >/dev/null 2>&1
if VERIFY_SKIP_HEADERS=1 scripts/verify-feed.sh http://127.0.0.1:18082 opkg snapshots/opkg "$tools" "$tmp/w.pub" luci-theme-aurora 2>/dev/null; then
  echo "wrong key must fail"
  exit 1
fi

# 4. Stale/mismatched Packages.gz vs signed Packages fails immediately:
printf 'STALE_GZ' | gzip -9nc > "$tmp/www/snapshots/opkg/Packages.gz"
if VERIFY_SKIP_HEADERS=1 scripts/verify-feed.sh http://127.0.0.1:18082 opkg snapshots/opkg "$tools" "$tmp/u.pub" luci-theme-aurora 2>/dev/null; then
  echo "mismatched Packages.gz vs signed Packages must fail"
  exit 1
fi
gzip -9nc "$tmp/www/snapshots/opkg/Packages" > "$tmp/www/snapshots/opkg/Packages.gz"

# 5. Tampered .ipk binary (SHA256sum mismatch against signed Packages) fails:
printf 'TAMPERED_IPK' > "$tmp/www/snapshots/opkg/luci-theme-aurora_1.5.1_all.ipk"
if VERIFY_SKIP_HEADERS=1 scripts/verify-feed.sh http://127.0.0.1:18082 opkg snapshots/opkg "$tools" "$tmp/u.pub" luci-theme-aurora 2>/dev/null; then
  echo "tampered .ipk SHA256sum must fail"
  exit 1
fi

# 6. APK verification checks VERIFY_ARCH, fetches .apk, and runs apk verify:
if [ -z "${FEED_TOOLS:-}" ]; then
  printf 'luci-theme-aurora-1.5.1-r1 noarch {luci-theme-aurora} (Apache-2.0)\n' > "$tmp/www/snapshots/apk/aarch64_cortex-a53/packages.adb"
  printf 'APK_DATA\nSIGNED_OK\n' > "$tmp/www/snapshots/apk/aarch64_cortex-a53/luci-theme-aurora-1.5.1-r1.apk"
  cp keys/eamonxg.pem "$tmp/apk.pem"
  FAKE_APK_ARCH_LOG="$tmp/apk-arch" VERIFY_ARCH="aarch64_cortex-a53" VERIFY_SKIP_HEADERS=1 \
    scripts/verify-feed.sh http://127.0.0.1:18082 apk snapshots/apk/aarch64_cortex-a53 "$tools" "$tmp/apk.pem" luci-theme-aurora
  [ "$(cat "$tmp/apk-arch")" = "aarch64_cortex-a53" ] || { echo "VERIFY_ARCH not forwarded to apk"; exit 1; }

  printf 'UNSIGNED_TAMPERED_APK\n' > "$tmp/www/snapshots/apk/aarch64_cortex-a53/luci-theme-aurora-1.5.1-r1.apk"
  if VERIFY_ARCH="aarch64_cortex-a53" VERIFY_SKIP_HEADERS=1 \
    scripts/verify-feed.sh http://127.0.0.1:18082 apk snapshots/apk/aarch64_cortex-a53 "$tools" "$tmp/apk.pem" luci-theme-aurora 2>/dev/null; then
    echo "unsigned/tampered .apk must fail apk verify"
    exit 1
  fi
fi
