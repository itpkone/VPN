param(
    [string]$CompilerPath
)

$ErrorActionPreference = 'Stop'

if (-not $CompilerPath) {
    $compiler = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($compiler) {
        $CompilerPath = $compiler.Source
    } else {
        $CompilerPath = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
    }
}
if (-not (Test-Path -LiteralPath $CompilerPath -PathType Leaf)) {
    throw 'Inno Setup compiler (ISCC.exe) is required. Install Inno Setup 6 or pass -CompilerPath.'
}

$stage = Join-Path ([IO.Path]::GetTempPath()) ('PKONE Proxy-publish-' + [guid]::NewGuid())
try {
    $project = Join-Path $PSScriptRoot 'MyProxyApp.Gui\MyProxyApp.Gui.csproj'
    & dotnet publish $project -c Release -r win-x64 --self-contained true -o $stage
    if ($LASTEXITCODE -ne 0) { throw 'Windows publish failed.' }

    foreach ($file in @('PKONE Proxy.exe', 'appsettings.json', 'core\sing-box.exe', 'core\wintun.dll')) {
        if (-not (Test-Path -LiteralPath (Join-Path $stage $file) -PathType Leaf)) {
            throw "Published app is missing $file."
        }
    }

    $settings = Get-Content -LiteralPath (Join-Path $stage 'appsettings.json') -Raw | ConvertFrom-Json
    $version = $settings.AppVersion -replace '^v', ''
    $scriptPath = Join-Path $PSScriptRoot 'clears\proxy.iss'
    if ((Get-Content -LiteralPath $scriptPath -Raw) -notmatch ('#define MyAppVersion "' + [regex]::Escape($version) + '"')) {
        throw 'App and installer versions must match.'
    }

    $output = Join-Path $PSScriptRoot 'releases'
    & $CompilerPath "/DPublishSource=$stage" "/O$output" $scriptPath
    if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }

    $installer = Join-Path $output "PKONE_Proxy_Setup_v${version}_win-x64.exe"
    Get-FileHash -Algorithm SHA256 -LiteralPath $installer
} finally {
    if (Test-Path -LiteralPath $stage) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
