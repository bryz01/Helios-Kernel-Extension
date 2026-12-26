#!/bin/sh
# Builds a clean, flashable KernelSU / Magisk / APatch module zip from module/
set -eu

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
MOD_DIR="$REPO_ROOT/module"
DIST_DIR="$REPO_ROOT/dist"

VERSION="$(awk -F= '$1=="version"{print $2}' "$MOD_DIR/module.prop" | tr -d '\r')"
OUT_ZIP="$DIST_DIR/Helios-Kernel-Extension-${VERSION}.zip"

echo "==> Validating shell & JS syntax..."
for f in "$MOD_DIR/bin/heliosctl" "$MOD_DIR/bin/memreport.sh" "$MOD_DIR/customize.sh" "$MOD_DIR/service.sh" "$MOD_DIR/action.sh" "$MOD_DIR/uninstall.sh"; do
    sh -n "$f"
done
if command -v node >/dev/null 2>&1; then
    for f in "$MOD_DIR/webroot/parsers.js" "$MOD_DIR/webroot/presets.js" "$MOD_DIR/webroot/bridge.js" "$MOD_DIR/webroot/app.js"; do
        node --check "$f"
    done
else
    echo "    (skipping JS syntax check: node not installed)"
fi

echo "==> Building $OUT_ZIP..."
mkdir -p "$DIST_DIR"
rm -f "$OUT_ZIP"

chmod 755 "$MOD_DIR/bin/heliosctl" "$MOD_DIR/bin/memreport.sh" "$MOD_DIR/customize.sh" "$MOD_DIR/service.sh" "$MOD_DIR/action.sh" "$MOD_DIR/uninstall.sh"
(
    cd "$MOD_DIR"
    zip -r -q -X "$OUT_ZIP" . -x '*.DS_Store' '*__MACOSX*'
)

echo "==> Verifying zip archive..."
unzip -t "$OUT_ZIP" >/dev/null
unzip -l "$OUT_ZIP"
ls -lh "$OUT_ZIP"
echo "==> Done: $OUT_ZIP"
