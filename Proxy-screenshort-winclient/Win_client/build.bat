@echo off
setlocal

echo ============================================
echo   OK-Proxy Windows - Production Build
echo ============================================
echo.

:: Clean
echo [1/4] Cleaning...
dotnet clean MyProxyApp.sln -c Release
if exist "publish" rmdir /s /q "publish"
:: Nuke stale bin/obj so old AssemblyName metadata doesn't linger
for %%D in ("MyProxyApp.Gui\bin" "MyProxyApp.Gui\obj") do if exist %%D rmdir /s /q %%D

:: Build production (Gui self-contained, single-project).
:: AssemblyName is set in the csproj — do NOT pass -p:AssemblyName here.
echo.
echo [2/4] Building production...
dotnet publish MyProxyApp.Gui\MyProxyApp.Gui.csproj -c Release -r win-x64 --self-contained true -o publish
if %errorlevel% neq 0 (
    echo [ERROR] Build failed!
    pause
    exit /b 1
)

:: Copy core and assets
echo.
echo [3/4] Copying core + assets...
xcopy /E /I /Y "core" "publish\core"
xcopy /E /I /Y "MyProxyApp.Gui\Assets" "publish\Assets"

echo.
echo [4/4] Build complete!
echo.
echo ============================================
echo   Output: publish\OK-proxy.exe
echo ============================================
for %%A in ("publish\OK-proxy.exe") do echo   Size: %%~zA bytes
echo.
pause
