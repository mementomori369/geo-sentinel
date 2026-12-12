#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT_DIR/native/GeoLocator.m"
APP_DIR="$ROOT_DIR/resources/GeoLocator.app"
MACOS_DIR="$APP_DIR/Contents/MacOS"
PLIST="$APP_DIR/Contents/Info.plist"

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR"

echo "[GEO-SENTINEL] Building Universal macOS CoreLocation helper via clang (arm64 + x86_64)..."
clang -O2 -fobjc-arc -Wno-deprecated-declarations \
  -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 \
  -framework CoreLocation -framework AppKit -framework Foundation \
  "$SRC" -o "$MACOS_DIR/GeoLocator"
chmod +x "$MACOS_DIR/GeoLocator"

cat > "$PLIST" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>GeoLocator</string>
  <key>CFBundleIdentifier</key>
  <string>com.geosentinel.locator</string>
  <key>CFBundleName</key>
  <string>GEO-SENTINEL Locator</string>
  <key>CFBundleDisplayName</key>
  <string>GEO-SENTINEL 現在地測位</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>3.3.1</string>
  <key>CFBundleVersion</key>
  <string>331</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSLocationUsageDescription</key>
  <string>GEO-SENTINELが現在地周辺の災害リスク・避難場所・気象情報を高精度に取得するために位置情報を使用します。</string>
  <key>NSLocationWhenInUseUsageDescription</key>
  <string>GEO-SENTINELが現在地周辺の災害リスク・避難場所・気象情報を高精度に取得するために位置情報を使用します。</string>
</dict>
</plist>
EOF

codesign --force --deep --sign - "$APP_DIR"
xattr -cr "$APP_DIR" 2>/dev/null || true
echo "[GEO-SENTINEL] Built & ad-hoc signed $APP_DIR"
file "$MACOS_DIR/GeoLocator"
