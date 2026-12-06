# BE_PROXY — Backend หลักของระบบ OKProxy

Fastify + TypeScript + MongoDB + Cloudflare R2

---

## Project Structure

    BE_PROXY/
    ├── src/
    │   ├── server.ts                   # Entry point
    │   ├── env.ts                      # ENV config
    │   ├── db/mongo.ts                 # MongoDB connection
    │   ├── routes/index.ts             # Register all routes
    │   ├── controllers/
    │   │   ├── auth.controller.ts
    │   │   ├── user.controller.ts
    │   │   ├── group.controller.ts
    │   │   ├── server.controller.ts
    │   │   ├── setting.controller.ts
    │   │   ├── userScreen.controller.ts
    │   │   └── website.controller.ts
    │   ├── models/
    │   │   ├── user.model.ts           # username, password, role, status, group_id
    │   │   ├── group.model.ts          # name, start_time, end_time, server
    │   │   ├── server.model.ts         # name, url (BE_XRAY_CLIENT API), ip
    │   │   ├── setting.model.ts        # interval (screenshot)
    │   │   ├── userScreen.model.ts     # username, files[], keys[] — TTL 45 วัน
    │   │   ├── website.model.ts
    │   │   └── Blocked.model.ts        # domain blacklist
    │   ├── middlewares/
    │   │   └── auth.ts                 # JWT verify + requireRole()
    │   ├── utils/
    │   │   ├── uploadToR2.ts           # Upload + thumbnail → Cloudflare R2
    │   │   ├── workingHours.ts         # ตรวจ working hours (Bangkok timezone)
    │   │   └── time.ts                 # toBangkokDate, getBangkokNow, cleanScreenshot
    │   ├── helpers/
    │   │   ├── createThumbnail.ts      # sharp resize thumbnail
    │   │   └── ensureDefaultAdmin.ts   # สร้าง admin default ถ้าไม่มี
    │   ├── cron/
    │   │   └── cleanScreenshot.cron.ts # ทุก 2 ชั่วโมง ลบภาพเก่า > 45 วัน
    │   └── plugins/
    │       └── apiResponse.ts          # reply.success() / reply.error()
    └── .env

---

## ENV Variables

| Key | ค่า |
|-----|-----|
| `PORT` | 3070 |
| `HOST` | 0.0.0.0 |
| `MONGO_URL` | mongodb://172.16.1.231:27017/ok_proxy |
| `JWT_SECRET` | secret key |
| `JWT_EXPIRES` | 7d |
| `NODE_ENV` | production |
| `R2_BUCKET` | userscreens |
| `R2_ACCOUNT_ID` | Cloudflare account ID |
| `R2_ACCESS_KEY` | R2 access key |
| `R2_SECRET_KEY` | R2 secret key |
| `R2_PUBLIC` | https://screen.f168word.com |

---

## API Routes

### Auth — `/auth`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/auth/login` | public | Admin login → JWT |
| POST | `/auth/vpn/login` | public | VPN user login → JWT |

---

### Users — `/users`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/users/` | dev/admin | List users |
| POST | `/users/` | dev/admin | Create user |
| POST | `/users/bulkCreate` | dev/admin | Bulk create/update users |
| PATCH | `/users/:id` | dev/admin | Update user |
| DELETE | `/users/:id` | dev/admin | Delete user |
| PATCH | `/users/:id/is-connected` | public | อัปเดต online/offline status |
| POST | `/users/connect` | public | ส่ง connect-request ผ่าน socket |
| GET | `/users/check-server` | public | ดึง VLESS proxy URL จาก BE_XRAY_CLIENT (ไม่เช็ค status) |
| GET | `/users/check-user` | public | ตรวจ status + working hours + ดึง proxy URL |

**`check-user` response:**
```json
{
  "status": "success",
  "data": {
    "status": true,
    "start_time": "08:00",
    "end_time": "20:00",
    "url": "user:pass@host:port",
    "server": "Server Name",
    "user": "username",
    "pass": "password"
  }
}
```

---

### Groups — `/groups`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/groups/` | dev/admin | List groups |
| GET | `/groups/:id` | public | Get group by ID |
| POST | `/groups/` | public | Create group |
| PUT | `/groups/:id` | public | Update group |
| DELETE | `/groups/:id` | public | Delete group |
| POST | `/groups/assign-users` | public | Assign users to group |
| GET | `/groups/unassigned-users` | public | Users ที่ยังไม่อยู่ group |
| GET | `/groups/getlist` | dev/admin | List groups (alias) |

---

### Servers — `/server`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/server/` | dev/admin | List Xray servers |
| POST | `/server/` | dev/admin | Add server |
| PUT | `/server/:id` | dev/admin | Update server |
| DELETE | `/server/:id` | dev/admin | Delete server |

---

### Screenshots — `/user`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/user/upload/:username` | public | รับ screenshot จาก Win_client → R2 |
| GET | `/user/getscreens` | dev/admin | ดู screenshot ทั้งหมด |
| GET | `/user/getscreenbyname/:username` | dev/admin | ดู screenshot รายคน + filter วันที่ |

**Upload body:** `multipart/form-data` — field `img`, `img2`, ... (JPEG)

**R2 path:** `screens/{username}/{timestamp}.jpg` + `screens/{username}/thumb_{timestamp}.jpg`

---

### Settings — `/setting`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/setting/getsetting` | public | ดึง screenshot interval (วินาที) |
| POST | `/setting/` | dev | สร้าง setting |
| PATCH | `/setting/:id` | dev | แก้ interval |
| DELETE | `/setting/:id` | dev | ลบ setting |

---

### Blocklist — `/blocklist`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/blocklist/list` | public | ดึง domain blacklist ทั้งหมด |
| POST | `/blocklist/add` | public | เพิ่ม domain |
| DELETE | `/blocklist/remove/:domain` | dev/admin | ลบ domain |

---

### Websites — `/websites`

จัดการ website ที่ user มีสิทธิ์เข้าถึง (ผูกกับ user model)

---

## Data Flow

### Win_client Connect Proxy
```
Win_client
  → GET /users/check-user?username=xxx
  → BE_PROXY ตรวจ user.status + working hours (Bangkok time)
  → ถ้าผ่าน: POST BE_XRAY_CLIENT/users/{username} เพื่อ sync + รับ VLESS URL
  → return { status, url, server, start_time, end_time }
  → Win_client รัน xray-core ด้วย proxy URL นั้น
```

### Win_client Screenshot Upload
```
Win_client (connected)
  → GET /setting/getsetting → ดึง interval
  → ทุก N วินาที: capture ทุก monitor → JPEG
  → POST /user/upload/:username (multipart, UseProxy=false)
  → BE_PROXY upload ไฟล์ + thumbnail → Cloudflare R2
  → บันทึก URL ลง MongoDB (TTL 45 วัน)
```

### Admin Connect Users
```
Admin_FE
  → POST /users/connect { userIds, serverId }
  → BE_PROXY ตรวจ working hours แต่ละ user
  → emit socket event "connect-request" ไปยัง Win_client ของแต่ละ user
```

### Cron — Clean Screenshots
```
ทุก 2 ชั่วโมง:
  → หา UserScreen ที่ createdAt < 45 วันที่แล้ว
  → ลบไฟล์จาก Cloudflare R2 (ทั้ง original + thumbnail)
  → ลบ document จาก MongoDB
```

---

## Auth Model

- **JWT** — `jsonwebtoken` verify ตรง (ไม่ใช้ @fastify/jwt)
- Roles: `user`, `admin`, `dev`
- dev > admin > user
- Token อยู่ใน header: `Authorization: Bearer <token>`

---

## CORS Whitelist

- `localhost` (any port)
- `https://ok-vpn.pages.dev`
- `https://ok-vpn1.pages.dev`
- `https://ok-vpn-indo.pages.dev`
- `https://okscreen.pages.dev`
- `https://okscreen-indo.pages.dev`

---

## Tech Stack

- Runtime: Node.js
- Framework: Fastify v5
- Database: MongoDB (Mongoose)
- Storage: Cloudflare R2 (via AWS S3 SDK)
- Image: sharp (thumbnail)
- Auth: jsonwebtoken
- Realtime: socket.io
- Cron: node-cron
