@echo off
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Requesting admin privileges...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

cd /d "%~dp0"

echo Cleaning...
dotnet clean MyProxyApp.Gui\MyProxyApp.Gui.csproj

echo.
echo Building...
dotnet build MyProxyApp.Gui\MyProxyApp.Gui.csproj
if %ERRORLEVEL% neq 0 (
    echo.
    echo Build failed!
    pause
    exit /b 1
)

echo.
echo Running...
set EXE=MyProxyApp.Gui\bin\Debug\net10.0-windows\OK-proxy.exe
if exist "%EXE%" (
    start "" "%EXE%"
) else (
    echo Built exe not found at %EXE%
    pause
    exit /b 1
)
pause
