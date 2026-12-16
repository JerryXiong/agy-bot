#!/usr/bin/env bash
# Build & launch an isolated macOS Dev UI preview bundle (`scratch/AgyBot-Dev.app`)
# with distinct Bundle ID (`com.jerryxiong.agybot.dev`), orange "DEV" icon badge,
# and NO embedded Sidecar so it never disturbs the stable resident `dist/AgyBot.app`.
set -euo pipefail

NO_LAUNCH=0
for arg in "$@"; do
  case "$arg" in
    --no-launch) NO_LAUNCH=1 ;;
    *)
      echo "Usage: $0 [--no-launch]" >&2
      exit 1
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPLE_DIR="$ROOT_DIR/clients/apple"
SCRATCH_DIR="$ROOT_DIR/scratch"
DEV_APP="$SCRATCH_DIR/AgyBot-Dev.app"
DEV_EXEC="AgyBotDev"
DEV_BUNDLE_ID="com.jerryxiong.agybot.dev"
TMP_WORK="$(mktemp -d)"
trap 'rm -rf "$TMP_WORK"' EXIT

mkdir -p "$SCRATCH_DIR"

echo "[1/4] Building debug binary (AgyBotMac)..."
swift build --package-path "$APPLE_DIR" --product AgyBotMac
BIN_DIR="$(swift build --package-path "$APPLE_DIR" --show-bin-path)"
BIN_PATH="$BIN_DIR/AgyBotMac"
if [[ ! -x "$BIN_PATH" ]]; then
  echo "Error: compiled binary not found at $BIN_PATH" >&2
  exit 1
fi

echo "[2/4] Generating DEV-badged AppIcon.icns..."
SRC_PNG="$ROOT_DIR/assets/icon-512.png"
BADGED_PNG="$TMP_WORK/icon-dev-512.png"
if [[ -f "$SRC_PNG" ]]; then
  swift - "$SRC_PNG" "$BADGED_PNG" <<'SWIFT'
import AppKit

let srcPath = CommandLine.arguments[1]
let dstPath = CommandLine.arguments[2]
guard let baseImage = NSImage(contentsOfFile: srcPath) else {
    fputs("Failed to load icon at \(srcPath)\n", stderr)
    exit(1)
}

let size = NSSize(width: 512, height: 512)
guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: 512,
    pixelsHigh: 512,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
) else {
    exit(1)
}

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

baseImage.draw(in: NSRect(origin: .zero, size: size))

let pillRect = NSRect(x: 236, y: 24, width: 248, height: 112)
let pillPath = NSBezierPath(roundedRect: pillRect, xRadius: 32, yRadius: 32)
NSColor(calibratedRed: 0.96, green: 0.45, blue: 0.08, alpha: 0.96).setFill()
pillPath.fill()
NSColor.white.withAlphaComponent(0.92).setStroke()
pillPath.lineWidth = 6
pillPath.stroke()

let attrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 72, weight: .heavy),
    .foregroundColor: NSColor.white,
]
let text = "DEV" as NSString
let textSize = text.size(withAttributes: attrs)
let textOrigin = NSPoint(
    x: pillRect.midX - textSize.width / 2,
    y: pillRect.midY - textSize.height / 2 - 2
)
text.draw(at: textOrigin, withAttributes: attrs)

NSGraphicsContext.restoreGraphicsState()

guard let pngData = rep.representation(using: .png, properties: [:]) else {
    exit(1)
}
try pngData.write(to: URL(fileURLWithPath: dstPath))
SWIFT

  ICONSET_DIR="$TMP_WORK/AppIcon.iconset"
  mkdir -p "$ICONSET_DIR"
  for sz in 16 32 64 128 256 512; do
    sips -z "$sz" "$sz" "$BADGED_PNG" --out "$ICONSET_DIR/icon_${sz}x${sz}.png" >/dev/null
    sz2=$((sz * 2))
    if [[ $sz2 -le 512 ]]; then
      sips -z "$sz2" "$sz2" "$BADGED_PNG" --out "$ICONSET_DIR/icon_${sz}x${sz}@2x.png" >/dev/null
    else
      cp "$BADGED_PNG" "$ICONSET_DIR/icon_${sz}x${sz}@2x.png"
    fi
  done
  iconutil -c icns "$ICONSET_DIR" -o "$TMP_WORK/AppIcon.icns"
fi

echo "[3/4] Assembling isolated $DEV_APP (without embedded Sidecar)..."
rm -rf "$DEV_APP"
TEMPLATE_APP="$ROOT_DIR/dist/AgyBot.app"
PLUGIN_VERSION="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).version" "$ROOT_DIR/plugin.json" 2>/dev/null || echo 'dev')"
GIT_COMMIT="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo 'dev')"

if [[ -d "$TEMPLATE_APP" ]]; then
  cp -R "$TEMPLATE_APP" "$DEV_APP"
  rm -rf "$DEV_APP/Contents/Resources/sidecar"
  rm -f "$DEV_APP/Contents/MacOS/"*
else
  mkdir -p "$DEV_APP/Contents/MacOS" "$DEV_APP/Contents/Resources"
  cat > "$DEV_APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${PLUGIN_VERSION}</string>
  <key>CFBundleVersion</key>
  <string>${GIT_COMMIT}-dev</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>Agy Bot Dev uses your microphone for voice-to-text testing.</string>
  <key>NSSpeechRecognitionUsageDescription</key>
  <string>Agy Bot Dev uses Apple Speech Recognition for dictation testing.</string>
  <key>NSPrincipalClass</key>
  <string>NSApplication</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST
fi

cp "$BIN_PATH" "$DEV_APP/Contents/MacOS/$DEV_EXEC"
chmod +x "$DEV_APP/Contents/MacOS/$DEV_EXEC"
if [[ -f "$TMP_WORK/AppIcon.icns" ]]; then
  cp "$TMP_WORK/AppIcon.icns" "$DEV_APP/Contents/Resources/AppIcon.icns"
fi

PLIST_PATH="$DEV_APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $DEV_BUNDLE_ID" "$PLIST_PATH" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string $DEV_BUNDLE_ID" "$PLIST_PATH"
/usr/libexec/PlistBuddy -c "Set :CFBundleName AgyBot Dev" "$PLIST_PATH" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleName string AgyBot Dev" "$PLIST_PATH"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName AgyBot Dev" "$PLIST_PATH" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string AgyBot Dev" "$PLIST_PATH"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable $DEV_EXEC" "$PLIST_PATH" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleExecutable string $DEV_EXEC" "$PLIST_PATH"
/usr/libexec/PlistBuddy -c "Set :CFBundleIconFile AppIcon" "$PLIST_PATH" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string AppIcon" "$PLIST_PATH"
/usr/libexec/PlistBuddy -c "Delete :CFBundleURLTypes" "$PLIST_PATH" 2>/dev/null || true

echo "[4/4] Signing & verifying $DEV_APP..."
codesign --force --deep --sign - "$DEV_APP"
codesign --verify --deep --strict "$DEV_APP"

if [[ "$NO_LAUNCH" -eq 1 ]]; then
  echo "Built isolated Dev preview bundle (--no-launch): $DEV_APP"
  exit 0
fi

# Stop ONLY prior Dev preview instances — never touch stable AgyBot.app or node sidecar
pkill -f "scratch/AgyBot-Dev.app/Contents/MacOS/$DEV_EXEC" 2>/dev/null || true
sleep 0.4

env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" SHELL="/bin/zsh" \
  PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  open -a "$DEV_APP"

echo "Launched isolated Dev UI client: $DEV_APP"
