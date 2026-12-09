#!/bin/sh
set -eu

cd "$(dirname "$0")"
export CLANG_MODULE_CACHE_PATH="$PWD/.build/module-cache"
swift build --configuration release --disable-sandbox
bin="$(swift build --configuration release --show-bin-path --disable-sandbox)"
app="$PWD/dist/PKONE Proxy.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
install -m 755 "$bin/OKProxy" "$app/Contents/MacOS/OKProxy"
cp Info.plist "$app/Contents/Info.plist"
cp Assets/world_map.png "$app/Contents/Resources/world_map.png"
iconset="$PWD/.build/OKProxy.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" Assets/icon.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2))
    sips -z "$double" "$double" Assets/icon.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/OKProxy.icns"
codesign --force --sign - "$app"
printf '%s\n' "$app"
