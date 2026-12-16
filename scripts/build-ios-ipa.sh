#!/usr/bin/env bash
# Build & package unsigned iOS AgyBotIOS.app -> dist/AgyBot-iOS-v<version>-unsigned.ipa
# Suitable for SideStore / AltStore / Sideloadly / personal signing certificates.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IOS_PROJ="$ROOT_DIR/clients/apple/AgyBotIOS/AgyBotIOS.xcodeproj"
DIST_DIR="$ROOT_DIR/dist"
PLUGIN_VERSION="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).version" "$ROOT_DIR/plugin.json")"
if [[ -z "$PLUGIN_VERSION" ]]; then
  echo "Error: failed to read version from $ROOT_DIR/plugin.json" >&2
  exit 1
fi

VERSION="${AGY_IOS_VERSION:-$PLUGIN_VERSION}"
GIT_COMMIT="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo 'dev')"
if [[ "$GIT_COMMIT" != "dev" ]] && [[ -n "$(git -C "$ROOT_DIR" status --porcelain --untracked-files=no 2>/dev/null)" ]]; then
  GIT_COMMIT="${GIT_COMMIT}-dirty"
fi
BUILD_TIME="$(date '+%Y-%m-%d %H:%M:%S %Z')"

mkdir -p "$DIST_DIR"
IPA_PATH="$DIST_DIR/AgyBot-iOS-v${VERSION}-unsigned.ipa"
TMP_WORK="$(mktemp -d)"
trap 'rm -rf "$TMP_WORK"' EXIT

ARCHIVE_PATH="$TMP_WORK/AgyBotIOS.xcarchive"

echo "[1/4] Archiving AgyBotIOS (Release, generic/platform=iOS, unsigned)..."
xcodebuild archive \
  -project "$IOS_PROJ" \
  -scheme AgyBotIOS \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_PATH" \
  MARKETING_VERSION="$VERSION" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  AD_HOC_CODE_SIGNING_ALLOWED=YES \
  -quiet

APP_BUNDLE="$ARCHIVE_PATH/Products/Applications/AgyBotIOS.app"
if [[ ! -d "$APP_BUNDLE" ]]; then
  echo "Error: archived app bundle not found at $APP_BUNDLE" >&2
  exit 1
fi

echo "[2/4] Injecting build metadata into Info.plist..."
INFO_PLIST="$APP_BUNDLE/Info.plist"
/usr/libexec/PlistBuddy -c "Set :AgyGitCommit $GIT_COMMIT" "$INFO_PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :AgyGitCommit string $GIT_COMMIT" "$INFO_PLIST"
/usr/libexec/PlistBuddy -c "Set :AgyBuildTime $BUILD_TIME" "$INFO_PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :AgyBuildTime string $BUILD_TIME" "$INFO_PLIST"

echo "[3/4] Packaging unsigned .ipa..."
PAYLOAD_DIR="$TMP_WORK/Payload"
mkdir -p "$PAYLOAD_DIR"
cp -R "$APP_BUNDLE" "$PAYLOAD_DIR/AgyBotIOS.app"
rm -f "$IPA_PATH"
(cd "$TMP_WORK" && zip -qr "$IPA_PATH" Payload)

echo "[4/4] Verifying architecture & checksum..."
lipo -info "$PAYLOAD_DIR/AgyBotIOS.app/AgyBotIOS"
SHA256="$(shasum -a 256 "$IPA_PATH" | awk '{print $1}')"
BYTES="$(wc -c < "$IPA_PATH" | tr -d ' ')"

echo ""
echo "✅ Built unsigned IPA:"
echo "   Path:   $IPA_PATH"
echo "   Size:   $BYTES bytes"
echo "   SHA256: $SHA256"
