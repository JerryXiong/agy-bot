#!/usr/bin/env bash
# Build & package native macOS AgyBot.app + AgyBot-v<version>-<arch>.dmg (ad-hoc signed).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Optional local (gitignored) overrides, e.g. AGY_MAC_PUBLISH_DIR for local Nginx/LAN distribution
if [[ -f "$ROOT_DIR/scripts/build-macos.local.env" ]]; then
  # shellcheck disable=SC1091
  source "$ROOT_DIR/scripts/build-macos.local.env"
fi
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
GIT_COMMIT="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo 'dev')"
if [[ "$GIT_COMMIT" != "dev" ]] && [[ -n "$(git -C "$ROOT_DIR" status --porcelain --untracked-files=no 2>/dev/null)" ]]; then
  GIT_COMMIT="${GIT_COMMIT}-dirty"
fi
BUILD_TIME_SHORT="$(date '+%Y-%m-%d %H:%M')"
BUILD_TIME="$(date '+%Y-%m-%d %H:%M:%S %Z')"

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
node -e "
const fs = require('fs');
fs.writeFileSync(process.argv[1], JSON.stringify({
  version: process.argv[2],
  commit: process.argv[3],
  builtAt: process.argv[4],
}, null, 2) + '\n');
" "$SIDECAR_RES/build-meta.json" "$VERSION" "$GIT_COMMIT" "$BUILD_TIME_SHORT"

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
  <string>${GIT_COMMIT}</string>
  <key>AgyGitCommit</key>
  <string>${GIT_COMMIT}</string>
  <key>AgyBuildTime</key>
  <string>${BUILD_TIME_SHORT}</string>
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
echo "  App:     $APP_BUNDLE"
echo "  Version: v${VERSION} (${GIT_COMMIT})"
echo "  DMG:     $DMG_PATH ($(du -h "$DMG_PATH" | awk '{print $1}'))"

if [[ -n "${AGY_MAC_PUBLISH_DIR:-}" ]]; then
  mkdir -p "$AGY_MAC_PUBLISH_DIR"
  DMG_BASENAME="$(basename "$DMG_PATH")"
  LATEST_BASENAME="${APP_NAME}-latest-${ARCH}.dmg"
  cp -f "$DMG_PATH" "$AGY_MAC_PUBLISH_DIR/$DMG_BASENAME"
  cp -f "$DMG_PATH" "$AGY_MAC_PUBLISH_DIR/$LATEST_BASENAME"

  DMG_SIZE="$(du -h "$DMG_PATH" | awk '{print $1}')"
  DMG_SHA256="$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')"
  GIT_REV="$GIT_COMMIT"

  # Generate lightweight static download index for LAN / Tailscale browser access
  DMG_ROWS=""
  while IFS= read -r fname; do
    [[ -z "$fname" ]] && continue
    fsize="$(du -h "$AGY_MAC_PUBLISH_DIR/$fname" | awk '{print $1}')"
    fmtime="$(stat -f '%Sm' -t '%Y-%m-%d %H:%M' "$AGY_MAC_PUBLISH_DIR/$fname" 2>/dev/null || echo '')"
    DMG_ROWS="${DMG_ROWS}<li><a href=\"./${fname}\">${fname}</a> <span>${fsize} · ${fmtime}</span></li>"
  done < <(ls -1t "$AGY_MAC_PUBLISH_DIR"/*.dmg 2>/dev/null | xargs -n1 basename)

  CURL_UPDATE_SECTION=""
  if [[ -n "${AGY_MAC_PUBLISH_URL:-}" ]]; then
    CLEAN_BASE_URL="${AGY_MAC_PUBLISH_URL%/}"
    CURL_CMD="curl -fsSL ${CLEAN_BASE_URL}/${LATEST_BASENAME} -o /tmp/AgyBot.dmg &amp;&amp; hdiutil attach /tmp/AgyBot.dmg -nobrowse -quiet -mountpoint /tmp/agy_mnt &amp;&amp; osascript -e 'tell application \"AgyBot\" to quit' 2&gt;/dev/null; rm -rf /Applications/AgyBot.app &amp;&amp; cp -R /tmp/agy_mnt/AgyBot.app /Applications/ &amp;&amp; hdiutil detach /tmp/agy_mnt -quiet &amp;&amp; rm -f /tmp/AgyBot.dmg &amp;&amp; open /Applications/AgyBot.app"
    CURL_UPDATE_SECTION="<div class=\"cmd-head\"><strong>Zero-Quarantine 1-Line Update (curl, skips Gatekeeper prompt):</strong><button class=\"copy-btn\" onclick=\"copyCode('cmd-curl', this)\">Copy</button></div><pre id=\"cmd-curl\">${CURL_CMD}</pre>"
  fi

  cat > "$AGY_MAC_PUBLISH_DIR/index.html" <<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agy Bot macOS Downloads</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; max-width: 680px; margin: 44px auto; padding: 0 20px; color: #0f172a; background: #f8fafc; line-height: 1.5; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 22px 24px; box-shadow: 0 2px 10px rgba(15,23,42,.04); margin-bottom: 18px; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .meta { font-size: 13px; color: #64748b; margin-bottom: 16px; }
  .btn { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 9px; font-size: 14px; }
  .btn:hover { background: #1d4ed8; }
  .btn-sec { background: #f1f5f9; color: #0f172a; margin-left: 8px; }
  .btn-sec:hover { background: #e2e8f0; }
  .cmd-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; font-size: 13.5px; }
  .cmd-head:first-child { margin-top: 0; }
  .copy-btn { border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; border-radius: 6px; padding: 3px 10px; font-size: 12px; cursor: pointer; font-weight: 500; }
  .copy-btn:hover { background: #e2e8f0; }
  .hint { font-size: 12px; color: #64748b; margin: 4px 0 10px; }
  pre { background: #0f172a; color: #e2e8f0; padding: 10px 12px; border-radius: 8px; font-size: 12px; overflow-x: auto; margin: 6px 0 12px; }
  .sha { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #64748b; word-break: break-all; margin-top: 10px; }
  ul { list-style: none; padding: 0; margin: 8px 0 0; }
  li { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
  li:last-child { border-bottom: none; }
  li a { color: #2563eb; text-decoration: none; font-family: ui-monospace, Menlo, monospace; }
  li span { color: #64748b; font-size: 12px; }
</style>
</head>
<body>
  <div class="card">
    <h1>Agy Bot for macOS · v${VERSION} <span style="font-size:14px;font-weight:500;color:#64748b;font-family:ui-monospace,Menlo,monospace;">(${GIT_REV})</span></h1>
    <div class="meta">Arch: ${ARCH} · Size: ${DMG_SIZE} · Commit: <code>${GIT_REV}</code> · Built: ${BUILD_TIME}</div>
    <div>
      <a class="btn" href="./${DMG_BASENAME}">Download ${DMG_BASENAME}</a>
      <a class="btn btn-sec" href="./${LATEST_BASENAME}">Latest Link</a>
    </div>
    <div class="sha">SHA-256: ${DMG_SHA256}</div>
  </div>
  <div class="card">
    <div class="cmd-head">
      <strong>Browser DMG Install / Overwrite (clear macOS Gatekeeper quarantine):</strong>
      <button class="copy-btn" onclick="copyCode('cmd-xattr', this)">Copy</button>
    </div>
    <pre id="cmd-xattr">xattr -cr /Applications/AgyBot.app &amp;&amp; open /Applications/AgyBot.app</pre>
    <div class="hint">If macOS shows "Apple could not verify AgyBot", click <b>Done</b> (not Move to Trash) and run the command above once — or allow via System Settings &rarr; Privacy &amp; Security &rarr; Open Anyway.</div>
    ${CURL_UPDATE_SECTION}
    <strong>All Builds</strong>
    <ul>${DMG_ROWS}</ul>
  </div>
<script>
function copyCode(id, btn) {
  const txt = document.getElementById(id)?.textContent || '';
  if (!txt) return;
  navigator.clipboard.writeText(txt).then(() => {
    const prev = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = prev; }, 1400);
  });
}
</script>
</body>
</html>
HTML

  echo "Published to: $AGY_MAC_PUBLISH_DIR"
  echo "  File:   $AGY_MAC_PUBLISH_DIR/$DMG_BASENAME"
  echo "  Latest: $AGY_MAC_PUBLISH_DIR/$LATEST_BASENAME"
  if [[ -n "${AGY_MAC_PUBLISH_URL:-}" ]]; then
    echo "  LAN URL:       ${AGY_MAC_PUBLISH_URL}"
  fi
  if [[ -n "${AGY_MAC_PUBLISH_TAILSCALE_URL:-}" ]]; then
    echo "  Tailscale URL: ${AGY_MAC_PUBLISH_TAILSCALE_URL}"
  fi
fi
