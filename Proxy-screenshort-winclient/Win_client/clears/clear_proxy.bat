@echo off
setlocal

:: === Auto-elevate to Administrator ===
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting administrator privileges...
    powershell -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

cd /d "%~dp0"

echo ========================================
echo Running as Administrator
echo ========================================

:: === Kill Xray/V2Ray processes ===
taskkill /f /im xray.exe 2>nul
taskkill /f /im v2ray.exe 2>nul
taskkill /f /im v2rayN.exe 2>nul
taskkill /f /im clash.exe 2>nul
taskkill /f /im sing-box.exe 2>nul

:: === Clear User Proxy Settings ===
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyEnable /t REG_DWORD /d 0 /f
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyServer /t REG_SZ /d "" /f
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyOverride /t REG_SZ /d "" /f
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v AutoConfigURL /t REG_SZ /d "" /f
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v AutoDetect /t REG_DWORD /d 1 /f

:: === Clear Machine-Level Proxy ===
reg add "HKLM\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyEnable /t REG_DWORD /d 0 /f
reg add "HKLM\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyServer /t REG_SZ /d "" /f
reg add "HKLM\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyOverride /t REG_SZ /d "" /f

:: === Clear Policies (GPO Proxy) ===
reg delete "HKCU\Software\Policies\Microsoft\Windows\CurrentVersion\Internet Settings" /f 2>nul
reg delete "HKLM\Software\Policies\Microsoft\Windows\CurrentVersion\Internet Settings" /f 2>nul
reg delete "HKCU\Software\Policies\Microsoft\Internet Explorer\Control Panel" /f 2>nul
reg delete "HKLM\Software\Policies\Microsoft\Internet Explorer\Control Panel" /f 2>nul

:: === Clear WinHTTP Proxy ===
netsh winhttp reset proxy

:: === Clear Environment Variables ===
setx HTTP_PROXY ""
setx HTTPS_PROXY ""
setx ALL_PROXY ""
setx NO_PROXY ""

reg delete "HKCU\Environment" /v HTTP_PROXY /f 2>nul
reg delete "HKCU\Environment" /v HTTPS_PROXY /f 2>nul
reg delete "HKCU\Environment" /v ALL_PROXY /f 2>nul
reg delete "HKCU\Environment" /v NO_PROXY /f 2>nul

reg delete "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v HTTP_PROXY /f 2>nul
reg delete "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v HTTPS_PROXY /f 2>nul
reg delete "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v ALL_PROXY /f 2>nul
reg delete "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v NO_PROXY /f 2>nul

:: === Refresh Policy ===
gpupdate /force

:: === Done ===
echo ========================================
echo Proxy cleared. Please RESTART your PC.
echo ========================================

endlocal
exit /b 0
