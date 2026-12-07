#!/usr/bin/env bash
# Build & package native macOS AgyBot.app + AgyBot-v<version>-<arch>.dmg (ad-hoc signed).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPLE_DIR="$ROOT_DIR/clients/apple"
DIST_DIR="$ROOT_DIR/dist"
APP_NAME="AgyBot"
BUNDLE_ID="com.jerryxiong.agybot"
PLUGIN_VERSION="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).version" "$ROOT_DIR/plugin.json")"
if [[ -z "$PLUGIN_VERSION" ]]; then
  echo "Error: failed to read version from $ROOT_DIR/plugin.json" >&2
  exit 1
fi
VERSION="${AGY_MAC_VERSION:-$PLUGIN_VERSION}"
ARCH="$(uname -m)"

mkdir -p "$DIST_DIR"
APP_BUNDLE="$DIST_DIR/${APP_NAME}.app"
DMG_PATH="$DIST_DIR/${APP_NAME}-v${VERSION}-${ARCH}.dmg"
TMP_WORK="$(mktemp -d)"
trap 'rm -rf "$TMP_WORK"' EXIT

echo "[1/5] Building Swift release binary (${APP_NAME}Mac)..."
swift build -c release --package-path "$APPLE_DIR" --product AgyBotMac

BIN_DIR="$(swift build -c release --package-path "$APPLE_DIR" --show-bin-path)"
BIN_PATH="$BIN_DIR/AgyBotMac"
if [[ ! -x "$BIN_PATH" ]]; then
  echo "Error: compiled binary not found at $BIN_PATH" >&2
  exit 1
fi

echo "[2/5] Generating macOS AppIcon.icns from assets/icon-512.png..."
ICONSET_DIR="$TMP_WORK/AppIcon.iconset"
mkdir -p "$ICONSET_DIR"
SRC_PNG="$ROOT_DIR/assets/icon-512.png"
if [[ -f "$SRC_PNG" ]]; then
  for sz in 16 32 64 128 256 512; do
    sips -z "$sz" "$sz" "$SRC_PNG" --out "$ICONSET_DIR/icon_${sz}x${sz}.png" >/dev/null
    sz2=$((sz * 2))
    if [[ $sz2 -le 512 ]]; then
      sips -z "$sz2" "$sz2" "$SRC_PNG" --out "$ICONSET_DIR/icon_${sz}x${sz}@2x.png" >/dev/null
    else
      cp "$SRC_PNG" "$ICONSET_DIR/icon_${sz}x${sz}@2x.png"
    fi
  done
  iconutil -c icns "$ICONSET_DIR" -o "$TMP_WORK/AppIcon.icns"
fi

echo "[3/5] Assembling $APP_BUNDLE..."
rm -rf "$APP_BUNDLE"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"
cp "$BIN_PATH" "$APP_BUNDLE/Contents/MacOS/$APP_NAME"
chmod +x "$APP_BUNDLE/Contents/MacOS/$APP_NAME"
if [[ -f "$TMP_WORK/AppIcon.icns" ]]; then
  cp "$TMP_WORK/AppIcon.icns" "$APP_BUNDLE/Contents/Resources/AppIcon.icns"
fi

# Bundle zero-dependency Sidecar runtime so standalone DMG launches work out-of-the-box without installing the plugin
SIDECAR_RES="$APP_BUNDLE/Contents/Resources/sidecar"
mkdir -p "$SIDECAR_RES/sidecars/client" "$SIDECAR_RES/assets"
cp "$ROOT_DIR/plugin.json" "$SIDECAR_RES/plugin.json"
cp "$ROOT_DIR/sidecars/client/main.mjs" "$SIDECAR_RES/sidecars/client/main.mjs"
cp -R "$ROOT_DIR/sidecars/client/server" "$SIDECAR_RES/sidecars/client/server"
cp -R "$ROOT_DIR/sidecars/client/web" "$SIDECAR_RES/sidecars/client/web"
cp "$ROOT_DIR/assets/"* "$SIDECAR_RES/assets/"

cat > "$APP_BUNDLE/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Agy Bot</string>
  <key>CFBundleExecutable</key>
  <string>${APP_NAME}</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Agy Bot</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>Agy Bot uses your microphone for live voice-to-text input in chat.</string>
  <key>NSSpeechRecognitionUsageDescription</key>
  <string>Agy Bot uses Apple Speech Recognition to transcribe your voice directly into the message composer.</string>
  <key>NSPrincipalClass</key>
  <string>NSApplication</string>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key>
      <string>${BUNDLE_ID}.pair</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>agybot</string>
      </array>
    </dict>
  </array>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

echo "[4/5] Applying ad-hoc code signature..."
codesign --force --deep --sign - "$APP_BUNDLE"

echo "[5/5] Creating DMG installer at $DMG_PATH..."
DMG_STAGE="$TMP_WORK/dmg_stage"
mkdir -p "$DMG_STAGE"
cp -R "$APP_BUNDLE" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"
rm -f "$DMG_PATH"
hdiutil create -volname "Agy Bot ${VERSION}" -srcfolder "$DMG_STAGE" -ov -format UDZO "$DMG_PATH" >/dev/null

echo "Done!"
echo "  App: $APP_BUNDLE"
echo "  DMG: $DMG_PATH ($(du -h "$DMG_PATH" | awk '{print $1}'))"
