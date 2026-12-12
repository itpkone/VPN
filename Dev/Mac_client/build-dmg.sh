#!/bin/sh
set -eu

cd "$(dirname "$0")"
./build-app.sh
app="$PWD/dist/PKONE Proxy.app"
codesign --verify --strict "$app"
version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")
architecture=$(lipo -archs "$app/Contents/MacOS/OKProxy")
image="$PWD/dist/PKONE_Proxy_v${version}_macOS-$architecture.dmg"

stage=$(mktemp -d "${TMPDIR:-/tmp}/okproxy-dmg.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/OKProxy"
ditto "$app" "$stage/OKProxy/PKONE Proxy.app"
ln -s /Applications "$stage/OKProxy/Applications"
cat > "$stage/OKProxy/Install.txt" <<'INSTRUCTIONS'
Install PKONE Proxy for macOS

1. Drag PKONE Proxy.app onto Applications.
2. Open PKONE Proxy from Applications, enter your username, and connect.

This Apple silicon build uses an ad hoc signature. If macOS blocks it, review
the app in System Settings > Privacy & Security before choosing Open Anyway.
INSTRUCTIONS
hdiutil create -quiet -srcfolder "$stage/OKProxy" -volname "PKONE Proxy" -format UDZO "$stage/OKProxy.dmg"
hdiutil verify "$stage/OKProxy.dmg"
mv -f "$stage/OKProxy.dmg" "$image"
shasum -a 256 "$image"
