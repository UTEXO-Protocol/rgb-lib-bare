#!/bin/bash
set -euo pipefail

# Downloads the bare addon prebuilds from GitHub Releases. Runs automatically
# via npm postinstall.
#
# Every platform's prebuild is downloaded, as an app is often packaged for
# platforms other than the one it is built on (iOS and Android from a Mac).
# To download fewer, list the platforms in RGB_LIB_BARE_PLATFORMS, e.g.
# RGB_LIB_BARE_PLATFORMS=ios-arm64,android-arm64 npm install
# The static libraries (librgblibcffi.a) are only needed to build the addon
# from source: set RGB_LIB_BARE_STATIC=1 to download them too.
#
# The release tag is v<version from package.json>, so the binaries always
# match the published JS. Set RGB_LIB_BARE_RELEASE to use another tag.

REPO="UTEXO-Protocol/rgb-lib-bare"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PKG_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

PKG_VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$PKG_DIR/package.json" | head -1)"
if [ -z "$PKG_VERSION" ]; then
  echo "[rgb-lib-bare] ERROR: could not read version from package.json"
  exit 1
fi
VERSION="${RGB_LIB_BARE_RELEASE:-v$PKG_VERSION}"

# Assets to download
# Format: "github_asset_name:local_path"
PREBUILDS=(
  # iOS
  "utexo__rgb-lib-bare-ios-arm64.bare:prebuilds/ios-arm64/utexo__rgb-lib-bare.bare"
  "utexo__rgb-lib-bare-ios-arm64-simulator.bare:prebuilds/ios-arm64-simulator/utexo__rgb-lib-bare.bare"
  "utexo__rgb-lib-bare-ios-x64-simulator.bare:prebuilds/ios-x64-simulator/utexo__rgb-lib-bare.bare"
  # macOS
  "utexo__rgb-lib-bare-darwin-arm64.bare:prebuilds/darwin-arm64/utexo__rgb-lib-bare.bare"
  # Android
  "utexo__rgb-lib-bare-android-arm64.bare:prebuilds/android-arm64/utexo__rgb-lib-bare.bare"
  "utexo__rgb-lib-bare-android-arm.bare:prebuilds/android-arm/utexo__rgb-lib-bare.bare"
  "utexo__rgb-lib-bare-android-x64.bare:prebuilds/android-x64/utexo__rgb-lib-bare.bare"
  "utexo__rgb-lib-bare-android-ia32.bare:prebuilds/android-ia32/utexo__rgb-lib-bare.bare"
)
STATIC_LIBS=(
  "librgblibcffi-ios-arm64.a:lib/ios-arm64/librgblibcffi.a"
  "librgblibcffi-ios-arm64-simulator.a:lib/ios-arm64-simulator/librgblibcffi.a"
  "librgblibcffi-ios-x64-simulator.a:lib/ios-x64-simulator/librgblibcffi.a"
  "librgblibcffi-darwin-arm64.a:lib/darwin-arm64/librgblibcffi.a"
  "librgblibcffi-android-arm64.a:lib/android-arm64/librgblibcffi.a"
  "librgblibcffi-android-arm.a:lib/android-arm/librgblibcffi.a"
  "librgblibcffi-android-x64.a:lib/android-x64/librgblibcffi.a"
  "librgblibcffi-android-ia32.a:lib/android-ia32/librgblibcffi.a"
)

ALL_PLATFORMS="ios-arm64 ios-arm64-simulator ios-x64-simulator darwin-arm64 android-arm64 android-arm android-x64 android-ia32"

PLATFORMS="${RGB_LIB_BARE_PLATFORMS:-}"
PLATFORMS="$(echo "$PLATFORMS" | tr ',' ' ' | xargs)"
if [ -z "$PLATFORMS" ]; then
  PLATFORMS="$ALL_PLATFORMS"
fi
for PLATFORM in $PLATFORMS; do
  case " $ALL_PLATFORMS " in
    *" $PLATFORM "*) ;;
    *)
      echo "[rgb-lib-bare] ERROR: unknown platform \"$PLATFORM\" in RGB_LIB_BARE_PLATFORMS."
      echo "  Use any of: $ALL_PLATFORMS"
      exit 1
      ;;
  esac
done

SELECTED=("${PREBUILDS[@]}")
if [ "${RGB_LIB_BARE_STATIC:-}" = "1" ]; then
  SELECTED+=("${STATIC_LIBS[@]}")
fi

# keep the assets of the selected platforms (the platform is the local path's directory)
ASSETS=()
for entry in "${SELECTED[@]}"; do
  LOCAL="${entry##*:}"
  PLATFORM="$(basename "$(dirname "$LOCAL")")"
  case " $PLATFORMS " in
    *" $PLATFORM "*) ASSETS+=("$entry") ;;
  esac
done

cd "$PKG_DIR"

NEED_DOWNLOAD=false
for entry in "${ASSETS[@]}"; do
  LOCAL="${entry##*:}"
  if [ ! -f "$LOCAL" ]; then
    NEED_DOWNLOAD=true
    break
  fi
done

if [ "$NEED_DOWNLOAD" = false ]; then
  echo "[rgb-lib-bare] All binary assets present, skipping download."
  exit 0
fi

echo "[rgb-lib-bare] Downloading binary assets from $REPO@$VERSION..."

# Each asset is downloaded to a temporary file next to its target and renamed
# only once complete, so an interrupted download never leaves a file that a
# later run would take as present. The release assets are public, so plain
# HTTPS (curl) is enough: no GitHub login is needed.
TMP_FILE=""
cleanup() {
  if [ -n "$TMP_FILE" ]; then
    rm -f "$TMP_FILE"
  fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

for entry in "${ASSETS[@]}"; do
  ASSET_NAME="${entry%%:*}"
  LOCAL_PATH="${entry##*:}"

  if [ -f "$LOCAL_PATH" ]; then
    echo "  ✓ $LOCAL_PATH (exists)"
    continue
  fi

  mkdir -p "$(dirname "$LOCAL_PATH")"
  URL="https://github.com/$REPO/releases/download/$VERSION/$ASSET_NAME"
  TMP_FILE="$LOCAL_PATH.download.$$"
  echo "  ↓ $URL → $LOCAL_PATH"
  if ! curl -fSL --retry 3 --retry-delay 2 "$URL" -o "$TMP_FILE"; then
    echo "  ✗ Failed to download $ASSET_NAME"
    exit 1
  fi
  mv -f "$TMP_FILE" "$LOCAL_PATH"
  TMP_FILE=""

  SIZE=$(ls -lh "$LOCAL_PATH" | awk '{print $5}')
  echo "  ✓ $LOCAL_PATH ($SIZE)"
done

echo "[rgb-lib-bare] All binary assets downloaded."
