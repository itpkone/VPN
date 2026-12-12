# Win_client — OKProxy Desktop Client

Windows Desktop App (C# .NET 10 WPF) — **Sing-box TUN VLESS client**
จับ traffic ที่ L3 ผ่าน TUN (wintun driver) → ส่งผ่าน VLESS+TLS ไป Xray server ตามที่ login

> **ประวัติ:**
> - เดิมเป็น Xray client + Windows system proxy → มี IP leak (Discord/เกม/Telegram)
> - เดิมมี FRPC tunnel feature → ถอดออกทั้งหมด
> - เดิมมี Janitor (Task Scheduler clean stale proxy registry) → ไม่ต้องการแล้ว (TUN ไม่ใช้ registry)
> - ปัจจุบัน: Sing-box TUN เท่านั้น — 0 IP leak

---

## Project Structure

    Win_client/
    ├── MyProxyApp.sln              # Gui project only
    ├── run.bat                     # Self-elevating launcher (dotnet clean+build+run)
    ├── build.bat                   # Production publish (win-x64, self-contained)
    ├── core/                       # Binaries ที่ถูก deploy ไปกับ exe
    │   ├── sing-box.exe            # Sing-box 1.13.x engine
    │   ├── wintun.dll              # TUN driver (L3 adapter)
    │   └── libcronet.dll           # Bundled กับ sing-box
    └── MyProxyApp.Gui/
        ├── App.xaml.cs             # OnStartup: UI + stale TUN cleanup + shutdown handlers
        ├── appsettings.json        # BeProxyUrl
        ├── MainWindow.xaml.cs      # UI หลัก (connect/disconnect, watchdog, hours poller)
        ├── AppSelectorWindow.xaml  # Split tunneling (process_name picker)
        └── Services/
            ├── AppConfig.cs        # Static loader for appsettings.json
            ├── ApiService.cs       # BE_PROXY /users/check-user
            ├── AutoStartService.cs # Task Scheduler ONLOGON — auto-launch at logon
            ├── ScreenshotService.cs
            ├── SingBoxConfig.cs    # Build sing-box runtime JSON
            ├── SingBoxService.cs   # Spawn/stop sing-box.exe + stale TUN cleanup
            ├── UserSession.cs
            └── LanguageManager.cs

---

## Backend

| BE | URL (prod) | หน้าที่ |
|---|---|---|
| **BE_PROXY** | `https://ok-proxy-v2-n.route-node.com` | ตรวจ user, ดึง VLESS URL, รับ screenshot |

`appsettings.json`:
```json
{
  "BeProxyUrl": "https://ok-proxy-v2-n.route-node.com"
}
```

---

## Sing-box Client Flow

### 1. User กด Power + กรอก username
- `GET BeProxy/users/check-user?username=...`
- BE_PROXY ตรวจ status + working hours → ดึง VLESS proxy URL จาก BE_XRAY_CLIENT
- ถ้าไม่ผ่าน → แสดง error, ไม่ connect

### 2. Generate Sing-box config (`sing-box-runtime.json`)
- **Inbound:** TUN (`OKProxy-TUN`, `172.19.0.1/30`, MTU 1500, `auto_route`, `strict_route`)
- **Outbounds:** `vless-out` (VLESS+TLS), `direct`
- **DNS:** remote (`1.1.1.1` via `vless-out`) + local (system resolver for private)
- **Route:**
  - `action:sniff` → protocol detection
  - `action:hijack-dns` → capture DNS queries
  - `ip_is_private` → direct (LAN bypass)
  - `domain_suffix: be-proxy-domain` → direct (screenshot upload bypass)
  - Split mode: `process_name` rule → `vless-out`
  - `final: vless-out` (full tunnel) หรือ `direct` (split mode)
  - `default_domain_resolver: local`

### 3. Stale TUN Cleanup + Start sing-box
- `RemoveStaleWintunAdapter()`:
  - Kill lingering `sing-box.exe` processes
  - `pnputil /remove-device` — ลบ wintun PnP device เก่า (ถ้ามี)
- Spawn `core/sing-box.exe run -c sing-box-runtime.json --disable-color`
- รอ TUN interface up สูงสุด 20s + diagnostic message ถ้า timeout

### 4. Split Tunneling
- User must select at least 1 browser/app before Connect.
- เฉพาะ `process_name` ที่เลือก → `vless-out`, ที่เหลือ → `direct`
- Empty selection is blocked in the UI and service layer.
- BE_PROXY domain → `direct` เสมอ (กัน screenshot upload loop)

### 5. Screenshot Monitoring (เฉพาะตอน connected)
- Start หลัง sing-box ขึ้น, Stop เมื่อ disconnect/hours-end/app close
- Interval จาก `GET BeProxy/setting/getsetting` (cache 10 min)
- Capture ทุก monitor → JPEG quality 75
- **Idle skip:** ไม่ capture ถ้า idle > 5 นาที
- **Dedup:** SHA1 hash per monitor → skip upload ถ้า frame ไม่เปลี่ยน
- **Force keepalive** ทุก 5 นาที
- **Exponential backoff on upload failure** — 2/4/8/.../120s
- `POST BeProxy/user/upload/:username` (multipart)
- Upload ออก `direct` ผ่าน BE_PROXY bypass rule

### 6. Watchdog (auto recovery)
- เช็คทุก 3s: process alive + `OKProxy-TUN` interface up
- Dead → stop + restart ด้วย config เดิม
- ล้มซ้ำหลายรอบ → teardown: stop sing-box + cleanup TUN (wintun ถอดเอง)

### 7. Working Hours Poller (local only)
- เช็คทุก 15 นาที **ในเครื่อง** — ไม่ polling BE
- ใช้ `status + start_time + end_time` ที่เก็บตอน connect
- หมดเวลา → auto-disconnect

### 8. Speed Counter
- Sample ethernet NIC (ไม่นับ TUN) ทุก 1s
- `BytesReceived` = download, `BytesSent` = upload

### 9. Disconnect
- Stop watchdog + hours poller + screenshot + sing-box → wintun driver ถอด TUN เอง
- ลบ `sing-box-runtime.json` (มี uuid + server name)

### 10. App Exit / Shutdown / Logoff
- `EmergencyStop` → stop sing-box + pnputil cleanup adapter (ทุกกรณี exit: clean/logoff/shutdown/crash)

---

## Stale TUN Cleanup (เคสโปรเซสตาย / ไฟดับ)

**ปัญหา:** ถ้า sing-box ถูกฆ่า unclean — wintun adapter `OKProxy-TUN` + system routes อาจค้าง → apps ออกเน็ตไม่ได้

**แก้สองชั้น:**
1. `App.OnStartup` เรียก `SingBoxService.CleanupStaleTun()` ก่อน user กด Connect
2. ก่อน `StartAsync()` เรียก `RemoveStaleWintunAdapter()` อีกครั้ง

**กลไก** (`RemoveStaleWintunAdapter`):
- Kill `sing-box.exe` ที่ค้าง
- PowerShell + `pnputil /remove-device` — ลบ wintun PnP device ที่ match hardware ID "Wintun" หรือ friendly name "OKProxy-TUN"

---

## Key Endpoints

### BE_PROXY
| Method | Path | ใช้ |
|---|---|---|
| GET | `/users/check-user?username=` | ตรวจ user + ดึง VLESS URL |
| GET | `/setting/getsetting` | screenshot interval |
| POST | `/user/upload/:username` | upload screenshot |

---

## Logging
- `%APPDATA%\OKProxy\app.log` — App lifecycle events (auto-wipe > 2 MB)
- `%APPDATA%\OKProxy\session.json` — persisted username + selected apps
- `%APPDATA%\OKProxy\frpc-migration.done` — (legacy marker ถ้ายังมี)
- `%APPDATA%\OKProxy\janitor-removed.done` — marker บอกลบ task scheduler เก่าแล้ว

---

## Tech Stack
- Language: C# .NET 10
- UI: WPF
- Proxy engine: Sing-box 1.13.x (VLESS+TLS over TUN)
- TUN driver: wintun (WireGuard-made)
- Storage: Cloudflare R2 (ผ่าน BE_PROXY)
- Backend: BE_PROXY (Fastify + Mongo)
