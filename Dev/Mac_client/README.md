# OKProxy for macOS

A SwiftUI desktop client for the existing OKProxy API and VLESS servers. This
build runs sing-box as a local HTTP and SOCKS5 proxy for apps configured to use
it. “Local proxy ready” means the local listener is accepting connections.
Sending a request through it checks the upstream connection.

## Build and run

Requires macOS 13 or later, Swift 6, and sing-box installed with Homebrew.

```sh
brew install sing-box
./build-app.sh
open dist/OKProxy.app
```

Enter your OKProxy username and click the **Power** button. If the server
asks for an authenticator code, enter the six-digit code from your OKProxy
entry in your authenticator app. Configure a supported app to
use HTTP or SOCKS5 at **127.0.0.1:2080**. Click **Disconnect** to stop the
local proxy. If you configure a proxy in macOS network settings, remove it
there before using that network without OKProxy.

To test HTTPS forwarding and remote DNS resolution via SOCKS5:

```sh
curl --max-time 15 --proxy socks5h://127.0.0.1:2080 https://example.com/
```

If port 2080 is occupied, close the app using that port before connecting.
For first-time two-factor setup, scan the QR code displayed by OKProxy and enter the first code from your authenticator.

The app uses the existing HTTPS account endpoint for authorization, sends
the VLESS configuration to sing-box over standard input, and rechecks
authorization while connected. It supports TCP profiles using TLS or
REALITY. The app bundle uses ad hoc signing for local development.
Upload and download speeds show bytes handled by the local proxy. The
language menu offers English, Thai, and Chinese.

A system-wide VPN and automatic per-app routing are outside this build.

## Required releases via OSS

Set `OKProxyUpdateManifestURL` in `Info.plist` to the HTTPS URL for `macos/latest.json`. Set `OKProxyUpdatePublicKey` to the Base64-encoded PKCS#1 RSA public key in DER format.

```sh
openssl rsa -in /secure/update-private.pem -RSAPublicKey_out -outform DER | openssl base64 -A
node ../Win_client/releases/sign-update.mjs 0.1.1 OKProxy-0.1.1-macOS-arm64.dmg /secure/update-private.pem latest.json 0.1.1
```

Use the same version in the bundle and signed manifest. Publish the finalized DMG first, then upload the manifest to the same folder with `Cache-Control: no-cache`. Keep the signing key out of OSS and the app. The first build with this configuration needs manual installation.

When a verified release requires an upgrade, the client blocks new connections and offers to download and open the verified DMG. Quit the running app and replace it from the DMG before reconnecting. The app keeps enforcing the largest verified minimum version seen during its current run if the feed later becomes unavailable.
