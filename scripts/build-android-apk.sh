#!/usr/bin/env bash
# Reproducible APK build & optional local publish script for Agy Bot Android client (Jetpack Compose).
# Reads version from plugin.json (Single Source of Truth), verifies APK signature, writes to dist/,
# and optionally publishes to AGY_ANDROID_PUBLISH_DIR configured in gitignored scripts/build-android.local.env.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/clients/android"
DIST_DIR="$ROOT_DIR/dist"
BUILD_TYPE="release"

# Optional local (gitignored) overrides, e.g. AGY_ANDROID_PUBLISH_DIR for local Nginx/Tailscale distribution
if [[ -f "$ROOT_DIR/scripts/build-android.local.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/scripts/build-android.local.env"
  set +a
fi

for arg in "$@"; do
  case "$arg" in
    --debug) BUILD_TYPE="debug" ;;
    --release) BUILD_TYPE="release" ;;
    *)
      echo "Usage: $0 [--release | --debug]" >&2
      exit 1
      ;;
  esac
done

VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$ROOT_DIR/plugin.json','utf8')).version)")"
GIT_COMMIT="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo 'dev')"
BUILD_TIME="$(date '+%Y-%m-%d %H:%M %Z')"
SDK_DIR="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

# Gradle 8.13 supports JDK 17–21; override if default JAVA_HOME is JDK 22+ (e.g. JDK 25)
resolve_compatible_jdk() {
  local current_major=""
  if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
    current_major="$("$JAVA_HOME/bin/java" -version 2>&1 | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -n 1)"
  elif command -v java >/dev/null 2>&1; then
    current_major="$(java -version 2>&1 | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -n 1)"
  fi
  if [[ -n "$current_major" && "$current_major" -ge 17 && "$current_major" -le 21 ]]; then
    return 0
  fi
  if [[ -d "/Library/Java/JavaVirtualMachines/microsoft-17.jdk/Contents/Home" ]]; then
    export JAVA_HOME="/Library/Java/JavaVirtualMachines/microsoft-17.jdk/Contents/Home"
    return 0
  fi
  if [[ -x "/usr/libexec/java_home" ]]; then
    local j17
    j17="$(/usr/libexec/java_home -v 17 2>/dev/null || /usr/libexec/java_home -v 21 2>/dev/null || true)"
    if [[ -n "$j17" ]]; then
      export JAVA_HOME="$j17"
    fi
  fi
}
resolve_compatible_jdk

if [[ ! -f "$ANDROID_DIR/local.properties" && -d "$SDK_DIR" ]]; then
  printf "sdk.dir=%s\n" "$SDK_DIR" > "$ANDROID_DIR/local.properties"
fi

mkdir -p "$DIST_DIR"
cd "$ANDROID_DIR"

if [[ "$BUILD_TYPE" == "debug" ]]; then
  echo "[1/3] Building Debug APK (v${VERSION} / ${GIT_COMMIT})..."
  ./gradlew assembleDebug
  SRC_APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
  OUT_BASENAME="AgyBot-Android-v${VERSION}-debug.apk"
  LATEST_BASENAME="AgyBot-Android-latest-debug.apk"
else
  echo "[1/3] Building Release APK (v${VERSION} / ${GIT_COMMIT})..."
  ./gradlew assembleRelease
  SRC_APK="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
  OUT_BASENAME="AgyBot-Android-v${VERSION}.apk"
  LATEST_BASENAME="AgyBot-Android-latest.apk"
fi

OUT_APK="$DIST_DIR/$OUT_BASENAME"
echo "[2/3] Copying APK -> $OUT_APK"
cp -f "$SRC_APK" "$OUT_APK"

# Verify APK signature with Android build-tools apksigner when available
APKSIGNER="$(find "$SDK_DIR/build-tools" -maxdepth 2 -name apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
SIGNER_INFO=""
if [[ -n "$APKSIGNER" && -x "$APKSIGNER" ]]; then
  echo "[3/3] Verifying APK signature via $APKSIGNER..."
  SIGNER_INFO="$("$APKSIGNER" verify --print-certs "$OUT_APK")"
  echo "$SIGNER_INFO" | grep -E "Signer #1 certificate (DN|SHA-256)" || echo "$SIGNER_INFO"
  if [[ "$BUILD_TYPE" == "release" && -f "$ANDROID_DIR/keystore.local.properties" ]]; then
    if echo "$SIGNER_INFO" | grep -qi "Android Debug"; then
      echo "ERROR: Release APK was signed with Android Debug key despite keystore.local.properties being present!" >&2
      exit 1
    fi
  fi
fi

APK_SIZE="$(du -h "$OUT_APK" | awk '{print $1}')"
APK_SHA256="$(shasum -a 256 "$OUT_APK" | awk '{print $1}')"
echo "Built: $OUT_APK ($APK_SIZE, SHA-256: $APK_SHA256)"

if [[ -n "${AGY_ANDROID_PUBLISH_DIR:-}" ]]; then
  mkdir -p "$AGY_ANDROID_PUBLISH_DIR"
  cp -f "$OUT_APK" "$AGY_ANDROID_PUBLISH_DIR/$OUT_BASENAME"
  cp -f "$OUT_APK" "$AGY_ANDROID_PUBLISH_DIR/$LATEST_BASENAME"

  # Update index.html with an Android APK download card (preserving existing macOS cards)
  APK_ROWS=""
  while IFS= read -r fname; do
    [[ -z "$fname" ]] && continue
    fsize="$(du -h "$AGY_ANDROID_PUBLISH_DIR/$fname" | awk '{print $1}')"
    fmtime="$(stat -f '%Sm' -t '%Y-%m-%d %H:%M' "$AGY_ANDROID_PUBLISH_DIR/$fname" 2>/dev/null || echo '')"
    APK_ROWS="${APK_ROWS}<li><a href=\"./${fname}\">${fname}</a> <span>${fsize} · ${fmtime}</span></li>"
  done < <(ls -1t "$AGY_ANDROID_PUBLISH_DIR"/*.apk 2>/dev/null | xargs -n1 basename)

  ANDROID_CARD="<!-- AGY_ANDROID_CARD_START -->
  <div class=\"card\">
    <h1>Agy Bot for Android · v${VERSION} <span style=\"font-size:14px;font-weight:500;color:#64748b;font-family:ui-monospace,Menlo,monospace;\">(${GIT_COMMIT})</span></h1>
    <div class=\"meta\">Min SDK 26 (Android 8.0+) · Size: ${APK_SIZE} · Commit: <code>${GIT_COMMIT}</code> · Built: ${BUILD_TIME}</div>
    <div>
      <a class=\"btn\" href=\"./${OUT_BASENAME}\">Download ${OUT_BASENAME}</a>
      <a class=\"btn btn-sec\" href=\"./${LATEST_BASENAME}\">Latest APK</a>
    </div>
    <div class=\"sha\">SHA-256: ${APK_SHA256}</div>
    <ul style=\"margin-top:12px;\">${APK_ROWS}</ul>
  </div>
  <!-- AGY_ANDROID_CARD_END -->"

  INDEX_HTML="$AGY_ANDROID_PUBLISH_DIR/index.html"
  if [[ -f "$INDEX_HTML" ]]; then
    ANDROID_CARD_CONTENT="$ANDROID_CARD" INDEX_HTML_PATH="$INDEX_HTML" node -e '
      const fs = require("fs");
      const p = process.env.INDEX_HTML_PATH;
      const card = process.env.ANDROID_CARD_CONTENT;
      let html = fs.readFileSync(p, "utf8");
      const markerRe = /<!-- AGY_ANDROID_CARD_START -->[\s\S]*?<!-- AGY_ANDROID_CARD_END -->/;
      if (markerRe.test(html)) {
        html = html.replace(markerRe, card);
      } else if (html.includes("<body>")) {
        html = html.replace("<body>", "<body>\n  " + card);
      } else {
        html += "\n" + card;
      }
      fs.writeFileSync(p, html, "utf8");
    '
  else
    cat > "$INDEX_HTML" <<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agy Bot Downloads</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; max-width: 680px; margin: 44px auto; padding: 0 20px; color: #0f172a; background: #f8fafc; line-height: 1.5; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 22px 24px; box-shadow: 0 2px 10px rgba(15,23,42,.04); margin-bottom: 18px; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .meta { font-size: 13px; color: #64748b; margin-bottom: 16px; }
  .btn { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 9px; font-size: 14px; }
  .btn-sec { background: #f1f5f9; color: #0f172a; margin-left: 8px; }
  .sha { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #64748b; word-break: break-all; margin-top: 10px; }
  ul { list-style: none; padding: 0; margin: 8px 0 0; }
  li { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
  li:last-child { border-bottom: none; }
  li a { color: #2563eb; text-decoration: none; font-family: ui-monospace, Menlo, monospace; }
  li span { color: #64748b; font-size: 12px; }
</style>
</head>
<body>
  ${ANDROID_CARD}
</body>
</html>
HTML
  fi

  echo "Published to: $AGY_ANDROID_PUBLISH_DIR"
  echo "  File:   $AGY_ANDROID_PUBLISH_DIR/$OUT_BASENAME"
  echo "  Latest: $AGY_ANDROID_PUBLISH_DIR/$LATEST_BASENAME"
  if [[ -n "${AGY_ANDROID_PUBLISH_URL:-}" ]]; then
    echo "  LAN URL:       ${AGY_ANDROID_PUBLISH_URL}"
  fi
  if [[ -n "${AGY_ANDROID_PUBLISH_TAILSCALE_URL:-}" ]]; then
    echo "  Tailscale URL: ${AGY_ANDROID_PUBLISH_TAILSCALE_URL}"
  fi
fi
