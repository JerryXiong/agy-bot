#!/usr/bin/env bash
# Reproducible APK build script for Agy Bot Android client (Jetpack Compose).
# Reads version from plugin.json (Single Source of Truth) and writes artifact under dist/.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/clients/android"
DIST_DIR="$ROOT_DIR/dist"
BUILD_TYPE="release"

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
if [[ ! -f "$ANDROID_DIR/local.properties" && -d "${ANDROID_HOME:-$HOME/Library/Android/sdk}" ]]; then
  printf "sdk.dir=%s\n" "${ANDROID_HOME:-$HOME/Library/Android/sdk}" > "$ANDROID_DIR/local.properties"
fi

mkdir -p "$DIST_DIR"
cd "$ANDROID_DIR"

if [[ "$BUILD_TYPE" == "debug" ]]; then
  echo "[1/2] Building Debug APK (v${VERSION})..."
  ./gradlew assembleDebug
  SRC_APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
  OUT_APK="$DIST_DIR/AgyBot-Android-v${VERSION}-debug.apk"
else
  echo "[1/2] Building Release APK (v${VERSION})..."
  ./gradlew assembleRelease
  SRC_APK="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
  OUT_APK="$DIST_DIR/AgyBot-Android-v${VERSION}.apk"
fi

echo "[2/2] Copying APK -> $OUT_APK"
cp -f "$SRC_APK" "$OUT_APK"
ls -lh "$OUT_APK"
