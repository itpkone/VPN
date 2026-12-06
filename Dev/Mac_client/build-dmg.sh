#!/bin/sh
set -eu

cd "$(dirname "$0")"
./build-app.sh
app="$PWD/dist/OKProxy.app"
codesign --verify --strict "$app"
version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")
architecture=$(lipo -archs "$app/Contents/MacOS/OKProxy")
image="$PWD/dist/OKProxy-$version-macOS-$architecture.dmg"

stage=$(mktemp -d "${TMPDIR:-/tmp}/okproxy-dmg.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/OKProxy"
ditto "$app" "$stage/OKProxy/OKProxy.app"
ditto ChromeProxy "$stage/OKProxy/ChromeProxy"
ln -s /Applications "$stage/OKProxy/Applications"
cat > "$stage/OKProxy/Install.txt" <<'INSTRUCTIONS'
Install OKProxy for macOS

1. Drag OKProxy.app onto Applications.
2. Install sing-box using Homebrew: brew install sing-box
3. Open OKProxy from Applications, enter your username, and connect.

For Chrome profile routing, copy ChromeProxy from this disk image to a
permanent folder, such as Documents. Open chrome://extensions in the
profile you want to route, turn on Developer mode, and choose Load
unpacked. Select the copied ChromeProxy folder. When OKProxy shows
Local proxy ready, enable the extension from Chrome's toolbar.

For other apps with their own proxy settings, use HTTP or SOCKS5 at
127.0.0.1:2080.

This internal build is ad hoc signed and has no Apple notarization.
INSTRUCTIONS
hdiutil create -quiet -srcfolder "$stage/OKProxy" -volname "OKProxy" -format UDZO "$stage/OKProxy.dmg"
hdiutil verify "$stage/OKProxy.dmg"
mv -f "$stage/OKProxy.dmg" "$image"
shasum -a 256 "$image"
