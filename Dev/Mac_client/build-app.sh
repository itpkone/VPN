#!/bin/sh
set -eu

cd "$(dirname "$0")"
export CLANG_MODULE_CACHE_PATH="$PWD/.build/module-cache"
swift build --configuration release --disable-sandbox
bin="$(swift build --configuration release --show-bin-path --disable-sandbox)"
app="$PWD/dist/PKONE Proxy.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
install -m 755 "$bin/OKProxy" "$app/Contents/MacOS/OKProxy"
engine_version=1.13.12
engine_name="sing-box-$engine_version-darwin-arm64"
engine_cache="$PWD/.build/engines"
mkdir -p "$engine_cache"
archive="$engine_cache/$engine_name.tar.gz"
if [ ! -f "$archive" ]; then
    curl -fLsS "https://github.com/SagerNet/sing-box/releases/download/v$engine_version/$engine_name.tar.gz" -o "$archive.tmp"
    mv "$archive.tmp" "$archive"
fi
echo "43eef86f0ea4a79c3696974f397a963c46a457ee46d1ffac9aa913944a5fc986  $archive" | shasum -a 256 -c -
tar -xzf "$archive" -C "$engine_cache"
install -m 755 "$engine_cache/$engine_name/sing-box" "$app/Contents/MacOS/sing-box"
cp "$engine_cache/$engine_name/LICENSE" "$app/Contents/Resources/sing-box-LICENSE"
codesign --force --sign - "$app/Contents/MacOS/sing-box"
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
