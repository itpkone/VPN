dotnet build "MyProxyApp.Gui/MyProxyApp.Gui.csproj" -c Debug

dotnet run --project MyProxyApp.Gui
## Windows updates via OSS

1. Use a dedicated release bucket or HTTPS endpoint for the Windows release files. Keep the screenshot bucket separate and private. Download URLs must be directly accessible via HTTPS without OSS credentials.
2. Generate an RSA key pair with `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out update-private.pem` and `openssl pkey -in update-private.pem -pubout -out update-public.pem`. Keep the private key outside the repository and OSS.
3. Before building the first update-capable installer, set `Updates.ManifestUrl` in `MyProxyApp.Gui/appsettings.json` to the HTTPS URL for `windows/latest.json`. Set `Updates.PublicKeyPem` to the public PEM text with line breaks JSON-escaped as `\n`. Existing users install this first build manually.
4. For subsequent releases, bump the app, assembly and installer versions together. Build the installer using `clears/proxy.iss` on Windows. If using Windows code signing, sign the installer before generating the manifest. From this directory, run `node releases/sign-update.mjs 1.5.2 /path/to/OKProxy_Setup_v1.5.2.exe /secure/path/update-private.pem`. Use a fresh manifest output path for each release.
5. Upload the versioned installer to `windows/` first, then upload `latest.json` to the same prefix with `Cache-Control: no-cache`. Test from an older update-capable Windows installation.

The app checks before connecting, prompts before downloading, and verifies the release signature and installer checksum. Setup runs interactively and uses the existing installation directory.

### Require an update before connecting

Pass the minimum supported version as the final argument to the signing script.

```sh
node releases/sign-update.mjs 1.5.3 OKProxy_Setup_v1.5.3.exe /secure/update-private.pem latest.json 1.5.3
```

Both clients check their feed before starting a VPN connection. A signed minimum version higher than the installed version blocks new connections and offers the update. If the feed becomes unreachable, the client keeps enforcing the highest minimum it saw during that app session. A fresh process can connect while the feed is unreachable. Keep the minimum unset for optional Windows updates. Existing builds that lack enforcement must first be upgraded manually.

### Build the Windows installer

On Windows, with the .NET SDK and Inno Setup 6 installed, run `powershell -ExecutionPolicy Bypass -File .\build-installer.ps1` from this directory. The script publishes into a temporary directory and creates `releases\OKProxy_Setup_v<version>_win-x64.exe`. Distribute the installer to users. Use that same installer for the signed update manifest.
