#!/usr/bin/env bash
# Build the Gambit Android APK (a WebView wrapper around the bundled game).
#
# Requirements (all available in Termux via pkg):
#   openjdk-17 (or newer), aapt2, d8, apksigner, zip, unzip, python3
#   plus an Android platform android.jar (from platform-35_r02.zip or the SDK)
#
# Usage:
#   GAMBIT_KEYSTORE=~/.gambit-signing/gambit-release.jks \
#   GAMBIT_KEYSTORE_PASS="$(cat ~/.gambit-signing/pass.txt)" \
#   bash android/build.sh /path/to/android-35/android.jar
#
# Optional env: GAMBIT_KEY_ALIAS (default: gambit), ANDROID_JAR (instead of $1).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT/android"
BUILD="$ANDROID_DIR/build"
ANDROID_JAR="${1:-${ANDROID_JAR:-}}"

if [ -z "$ANDROID_JAR" ] || [ ! -f "$ANDROID_JAR" ]; then
  echo "error: pass the path to android.jar (e.g. android-35/android.jar)" >&2
  exit 1
fi
if [ -z "${GAMBIT_KEYSTORE:-}" ] || [ -z "${GAMBIT_KEYSTORE_PASS:-}" ]; then
  echo "error: set GAMBIT_KEYSTORE and GAMBIT_KEYSTORE_PASS to sign the APK" >&2
  exit 1
fi
KEY_ALIAS="${GAMBIT_KEY_ALIAS:-gambit}"

rm -rf "$BUILD"
mkdir -p "$BUILD/assets/www" "$BUILD/gen" "$BUILD/classes" "$BUILD/dex"

# 1) Bundle the website inside the APK.
cp -r "$ROOT/index.html" "$ROOT/css" "$ROOT/js" "$ROOT/assets" \
      "$ROOT/site.webmanifest" "$ROOT/sw.js" "$BUILD/assets/www/"

# 2) Compile resources and link the unsigned APK.
aapt2 compile --dir "$ANDROID_DIR/res" -o "$BUILD/compiled_res.zip"
aapt2 link -o "$BUILD/unsigned-base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  -R "$BUILD/compiled_res.zip" \
  -A "$BUILD/assets" \
  --java "$BUILD/gen" \
  --auto-add-overlay

# 3) Compile Java and dex it.
javac -source 8 -target 8 -Xlint:-options \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD/classes" \
  "$ANDROID_DIR/src/io/github/peace07m/gambit/MainActivity.java" \
  "$BUILD/gen/io/github/peace07m/gambit/R.java"
d8 --min-api 23 --lib "$ANDROID_JAR" --output "$BUILD/dex" \
  "$BUILD"/classes/io/github/peace07m/gambit/*.class

# 4) Add classes.dex, align stored entries, then sign.
cp "$BUILD/unsigned-base.apk" "$BUILD/unsigned.apk"
(cd "$BUILD/dex" && zip -q -X "$BUILD/unsigned.apk" classes.dex)
python3 "$ANDROID_DIR/align_apk.py" "$BUILD/unsigned.apk" "$BUILD/aligned-unsigned.apk"
apksigner sign \
  --ks "$GAMBIT_KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$GAMBIT_KEYSTORE_PASS" \
  --key-pass "pass:$GAMBIT_KEYSTORE_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$BUILD/gambit-chess.apk" \
  "$BUILD/aligned-unsigned.apk"
rm -f "$BUILD/unsigned-base.apk" "$BUILD/unsigned.apk" "$BUILD/aligned-unsigned.apk"

echo "Built $BUILD/gambit-chess.apk ($(stat -c %s "$BUILD/gambit-chess.apk") bytes)"
