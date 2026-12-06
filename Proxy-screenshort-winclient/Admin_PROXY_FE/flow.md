# Admin_PROXY_FE — Admin Dashboard

React 19 + TypeScript + Vite + MUI — Admin panel สำหรับจัดการระบบ OKProxy ทั้งหมด

---

## Project Structure

    Admin_PROXY_FE/
    ├── src/
    │   ├── api/axios.ts              # Axios instance + interceptors (auth + error)
    │   ├── configs/url.config.ts     # Endpoint (localhost:3070 / production)
    │   ├── routes/AppRoutes.tsx      # React Router routes + ProtectedRoute
    │   ├── pages/
    │   │   ├── Login.tsx             # Admin login
    │   │   ├── UserManagement.tsx    # จัดการ users หลัก
    │   │   ├── GroupManagement.tsx   # จัดการ groups
    │   │   ├── ServerManagement.tsx  # จัดการ Xray servers
    │   │   ├── ServerDetail.tsx      # รายละเอียด server + Xray control
    │   │   ├── AdminManagement.tsx   # จัดการ admin accounts (dev only)
    │   │   ├── DomainManagement.tsx  # Blocklist domains
    │   │   └── SettingManagement.tsx # Screenshot interval (dev only)
    │   ├── components/
    │   │   ├── Sidebar.tsx           # Navigation sidebar
    │   │   ├── ProtectedRoute.tsx    # Guard by role (admin/dev)
    │   │   ├── UserFormModel.tsx     # Create/Edit user form
    │   │   ├── GroupFormModal.tsx    # Create/Edit group form
    │   │   ├── AdminFormModel.tsx    # Create/Edit admin form
    │   │   ├── SettingFormModel.tsx  # Edit screenshot interval
    │   │   ├── UserScreenDialog.tsx  # ดู screenshot ของ user (list/grid)
    │   │   └── Sitefilter.tsx        # Filter by site
    │   ├── service/                  # API calls
    │   │   ├── auth.ts               # login, logout
    │   │   ├── user.ts               # CRUD users → BE_PROXY /users
    │   │   ├── group.ts              # CRUD groups → BE_PROXY /groups
    │   │   ├── server.ts             # CRUD servers → BE_PROXY /server
    │   │   ├── xray.ts               # Direct calls → BE_XRAY_CLIENT (per server URL)
    │   │   ├── staff.ts              # getScreenByName → BE_PROXY /user/getscreenbyname
    │   │   ├── setting.ts            # CRUD settings → BE_PROXY /setting
    │   │   ├── blacklist.ts          # Blocklist → BE_PROXY /blocklist
    │   │   └── website.ts            # Websites
    │   ├── types/
    │   │   ├── types.ts              # User, Server, Website, Screen types
    │   │   └── group.ts              # Group type
    │   ├── locales/                  # i18n (EN, TH, ID, ZH)
    │   └── utils/
    │       ├── functions.ts
    │       └── time.ts               # Bangkok timezone helpers

---

## Routes & Access Control

| Path | Page | Role |
|------|------|------|
| `/login` | Login | public |
| `/` | UserManagement | admin, dev |
| `/groups` | GroupManagement | admin, dev |
| `/servers` | ServerManagement | dev only |
| `/servers/:id` | ServerDetail | dev only |
| `/admins` | AdminManagement | dev only |
| `/blocks` | DomainManagement | admin, dev |
| `/settings` | SettingManagement | dev only |

Token เก็บใน `localStorage` ส่งทุก request ผ่าน `Authorization: Bearer <token>`

---

## API Connections

### → BE_PROXY (localhost:3070)

| Service | Endpoint |
|---------|----------|
| `auth.ts` | `POST /auth/login` |
| `user.ts` | `GET/POST/PATCH/DELETE /users` |
| `group.ts` | `GET/POST/PUT/DELETE /groups` |
| `server.ts` | `GET/POST/PUT/DELETE /server` |
| `staff.ts` | `GET /user/getscreenbyname/:username` |
| `setting.ts` | `GET/POST/PATCH/DELETE /setting` |
| `blacklist.ts` | `GET/POST/DELETE /blocklist` |
| `website.ts` | `GET/POST/PATCH/DELETE /websites` |

### → BE_XRAY_CLIENT (per server URL — direct)

| Service | Endpoint |
|---------|----------|
| `xray.ts` | `GET /health` |
| `xray.ts` | `GET /install/status` |
| `xray.ts` | `POST /install` |
| `xray.ts` | `DELETE /delete` |
| `xray.ts` | `GET/POST/PUT/DELETE /users` |
| `xray.ts` | `PUT /blocklist` |

> BE_XRAY_CLIENT URL ดึงมาจาก `Server.url` ใน BE_PROXY แล้วเรียกตรง ไม่ผ่าน BE_PROXY
> Auth: `x-api-key` header (shared secret with BE_XRAY_CLIENT)

---

## Page Flows

### Login
```
กรอก username + password
→ POST /auth/login
→ เก็บ { token, role } ใน localStorage
→ redirect → /
```

### UserManagement (หน้าหลัก)
```
โหลด users, groups, websites
→ แสดงตาราง user + status, group, working hours
→ actions:
    - Create/Edit/Delete user
    - Toggle status (enable/disable)
    - Filter by site / group / search
    - เลือก multiple users → Connect to server (emit socket)
    - กด 👁 → เปิด UserScreenDialog ดู screenshot
```

### UserScreenDialog
```
GET /user/getscreenbyname/:username?page=&limit=&startDate=&endDate=
→ แสดงภาพ 2 mode: List (table) หรือ Grid (gallery)
→ filter วันที่ (Bangkok timezone)
→ pagination
→ คลิกภาพ → เปิด full size
```

### GroupManagement
```
โหลด groups (ชื่อ, server, working hours)
→ Create/Edit/Delete group
→ Assign users เข้า group
```

### ServerManagement
```
โหลด Xray servers (name, url, ip)
→ Create/Edit/Delete server
→ คลิก server → ServerDetail
```

### ServerDetail (dev only)
```
โหลดข้อมูล server จาก BE_PROXY
→ เรียก BE_XRAY_CLIENT โดยตรง:
    - แสดง Xray status (installed, version, TLS, API reachable)
    - Install Xray (กรอก domain, port)
    - Uninstall Xray
    - จัดการ Xray users (list, add, edit, delete) — UUID ถูก auto-gen ที่ BE
    - แสดง VLESS share URL: vless://uuid@host:port?security=tls&sni=host#user
```

### DomainManagement
```
GET /blocklist/list → แสดง domains ที่ block
→ Add domain → POST /blocklist/add
→ Delete domain → DELETE /blocklist/remove/:domain
→ Sync blocklist ไปทุก server ผ่าน `PUT /blocklist` (BE_XRAY_CLIENT)
```

### SettingManagement (dev only)
```
GET /setting/getsetting → แสดง screenshot interval (วินาที)
→ Create/Edit/Delete interval setting
→ Win_client ดึงค่านี้เพื่อกำหนดความถี่ capture
```

---

## Auth & Error Handling

- **401** → clear localStorage → redirect `/login`
- **503** → session หมดอายุ → popup → redirect `/login`
- **silentError** → บาง request (เช่น getScreenByName) จัดการ error เอง ไม่ popup
- ทุก error อื่น → SweetAlert2 popup

---

## i18n

รองรับ 4 ภาษา: `EN`, `TH`, `ID`, `ZH`
ตรวจจาก browser language อัตโนมัติ

---

## Tech Stack

- Framework: React 19 + Vite
- UI: MUI v7 (Material UI)
- HTTP: Axios
- Routing: React Router v7
- i18n: i18next
- Charts: MUI X Charts
- Image viewer: react-image-gallery
- Alerts: SweetAlert2
- Build: TypeScript + Vite
