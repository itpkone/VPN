# BE_XRAY_CLIENT — Xray Proxy Manager

Fastify + TypeScript — รันบน Linux server แต่ละตัว
ทำหน้าที่เป็น API wrapper สำหรับควบคุม Xray-core process + sync users + blocklist

Protocol: **VLESS + TCP + TLS** (ไม่ใช้ Reality เพื่อ reuse certbot cert เดิม)

---

## Project Structure

    BE_XRAY_CLIENT/
    ├── src/
    │   ├── server.ts                    # Entry point
    │   ├── app.ts                       # Fastify setup + register routes
    │   ├── controllers/
    │   │   ├── user.controller.ts       # CRUD users + sync Xray
    │   │   ├── install.controller.ts    # Install/uninstall Xray
    │   │   └── blocklist.controller.ts  # Manage domain blocklist
    │   ├── services/
    │   │   ├── xray.service.ts          # Build config.json + restart xray
    │   │   └── installer.service.ts     # Install Xray binary + TLS + systemd + kernel tuning
    │   ├── models/
    │   │   ├── user.model.ts            # { user, uuid }
    │   │   └── blocklist.model.ts       # { domains[] }
    │   ├── routers/
    │   │   ├── user.route.ts
    │   │   ├── install.route.ts
    │   │   ├── blocklist.route.ts
    │   │   └── health.route.ts
    │   └── plugins/
    │       ├── mongo.ts
    │       └── swagger.ts
    └── .env

---

## ENV Variables

| Key | Description |
|-----|-------------|
| `PORT` | API port (default 3000) |
| `HOST` | 0.0.0.0 |
| `MONGO_URI` | MongoDB connection string |
| `SERVER_DOMAIN` | **Public domain** (required — ต้องตรงกับ TLS cert SAN) |
| `SERVER_IP` | Fallback if no domain (TLS cert verify จะ fail) |
| `SERVER_PORT` | Default proxy listen port (override จาก `/install`) |
| `API_KEY` | Header `x-api-key` สำหรับ protect admin endpoints |

---

## API Routes

### Users — `/users`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/users` | List all users (paginated) พร้อม serverIp, serverPort |
| POST | `/users` | Add user (auto-gen UUID ถ้าไม่ส่งมา) → rewrite config + restart |
| PUT | `/users` | Rotate UUID ของ user → rewrite config + restart |
| DELETE | `/users/:user` | Remove user → rewrite config + restart |
| POST | `/users/:user` | **Get or create user** — return VLESS share URL |

**`POST /users/:user` request body:**
```json
{ "user": "username", "uuid": "optional-existing-uuid" }
```
**Response:**
```json
{
  "user": "username",
  "uuid": "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx",
  "url": "vless://<uuid>@domain.com:8443?encryption=none&security=tls&type=tcp&sni=domain.com#username"
}
```
> BE_PROXY เรียก endpoint นี้ตอน `check-user` / `check-server` เพื่อ sync user และรับ VLESS URL

---

### Install — `/install`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/install` | ติดตั้ง Xray + TLS + kernel tuning + start service |
| GET | `/install/status` | เช็คสถานะ Xray ปัจจุบัน |
| GET | `/status` | alias |
| DELETE | `/delete` | ถอนการติดตั้ง Xray ทั้งหมด + ลบ users จาก DB |

**`POST /install` body:**
```json
{ "domain": "proxy.example.com", "email": "admin@example.com", "port": 8443 }
```
- `port` มาจาก admin input (ไม่ hardcode) — default `8443` ถ้าไม่ส่ง

---

### Blocklist — `/blocklist`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/blocklist` | ดู domain ที่ block อยู่ทั้งหมด |
| POST | `/blocklist` | เพิ่ม domains → rewrite config + restart |
| PUT | `/blocklist` | Replace blocklist ทั้งหมด → rewrite config + restart |
| DELETE | `/blocklist` | ลบ domains ที่ระบุ → rewrite config + restart |
| DELETE | `/blocklist/all` | Clear blocklist ทั้งหมด → rewrite config + restart |

---

### Health — `/health`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | เช็ค API + xray systemd status |

---

## Core Flow

### 1. Install Xray (ครั้งแรก)
```
POST /install { domain, email?, port? }
  → ตรวจว่า Xray installed + running + TLS cert อยู่หรือยัง
  → ถ้าครบแล้ว → return status (wasAlreadyInstalled: true)
  → ถ้ายัง:
      [1] Download Xray-core binary จาก GitHub (linux 64/arm64-v8a)
      [2] Setup TLS — symlink certbot certs หรือออก cert ใหม่
      [3] Apply kernel tuning (BBR + fastopen + rmem/wmem + somaxconn)
      [4] เขียน /etc/xray/config.json (VLESS + TLS, inbound port จาก input)
      [5] สร้าง systemd unit → daemon-reload → enable → restart
      [6] เปิด firewall port (ufw หรือ iptables)
```

### 2. Sync Users → Xray
```
ทุกครั้งที่ add/update/delete user:
  → โหลด users ทั้งหมดจาก MongoDB
  → build config.json ใหม่ (clients array = [{id:uuid, email:user}, ...])
  → write /etc/xray/config.json
  → systemctl restart xray (downtime 1-2s — Xray client auto-reconnect)
```

### 3. BE_PROXY เรียก check-user / check-server
```
BE_PROXY
  → POST {XRAY_API_URL}/users/{username} { user, uuid? }
  → BE_XRAY_CLIENT ตรวจ user ใน MongoDB
      → ถ้าไม่มี: สร้างใหม่ (auto-gen uuid) + apply config
      → ถ้ามีแต่ uuid ส่งมาและต่างจากเดิม: rotate + apply config
  → return { user, uuid, url: "vless://..." }
  → BE_PROXY ส่ง url กลับไปให้ Win_client import เข้า Xray outbound
```

### 4. Sync Blocklist → Xray
```
POST/PUT/DELETE /blocklist
  → อัปเดต domains ใน MongoDB
  → rewrite config.json (routing.rules เพิ่ม rule type:field → outboundTag:blocked → domain:...)
  → systemctl restart xray
  → Xray block outbound ไป domain เหล่านั้นผ่าน blackhole outbound
```

### 5. Uninstall Xray
```
DELETE /delete
  → systemctl stop xray + disable
  → ลบ /etc/systemd/system/xray.service
  → ลบ /usr/local/bin/xray
  → ลบ /etc/xray/ (config + TLS symlinks)
  → ลบ /etc/sysctl.d/99-xray-proxy.conf
  → ลบ users ทั้งหมดจาก MongoDB
```

---

## Xray Config (auto-generated)

```json
{
  "log": { "loglevel": "warning" },
  "inbounds": [
    {
      "tag": "vless-in",
      "listen": "0.0.0.0",
      "port": 8443,
      "protocol": "vless",
      "settings": {
        "clients": [
          { "id": "<uuid>", "email": "user1", "flow": "" }
        ],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "tcp",
        "security": "tls",
        "tlsSettings": {
          "alpn": ["h2", "http/1.1"],
          "certificates": [
            { "certificateFile": "/etc/xray/cert.pem", "keyFile": "/etc/xray/private.key" }
          ]
        }
      }
    }
  ],
  "outbounds": [
    { "tag": "direct", "protocol": "freedom" },
    { "tag": "blocked", "protocol": "blackhole" }
  ],
  "routing": {
    "domainStrategy": "AsIs",
    "rules": [
      { "type": "field", "outboundTag": "blocked", "domain": ["domain:facebook.com"] }
    ]
  }
}
```

---

## Kernel Tuning (applied by installer)

เขียนที่ `/etc/sysctl.d/99-xray-proxy.conf`:
```
net.core.default_qdisc=fq
net.ipv4.tcp_congestion_control=bbr
net.ipv4.tcp_fastopen=3
net.core.rmem_max=67108864
net.core.wmem_max=67108864
net.ipv4.tcp_rmem=4096 87380 67108864
net.ipv4.tcp_wmem=4096 65536 67108864
net.ipv4.tcp_mtu_probing=1
net.core.somaxconn=4096
```
- **BBR** เพิ่ม throughput 2-5× สำหรับ long-distance connection
- **tcp_fastopen=3** ลด RTT ต่อ TCP handshake 1 rounds
- **rmem/wmem** เพิ่ม socket buffer → throughput สูงขึ้นกับ high-BDP link

---

## Deployment

- รันบน **Linux server** แต่ละตัวที่เป็น proxy server
- BE_PROXY รู้จัก URL ของ BE_XRAY_CLIENT ผ่าน `Server.url` ใน MongoDB
- 1 server = 1 BE_XRAY_CLIENT instance = 1 Xray process

```
[BE_PROXY] → POST {server.url}/users/{username}  → [BE_XRAY_CLIENT]
                                                   → rewrite config → restart xray
                                                   ← return VLESS URL
[Win_client] ←── VLESS URL ──────────────────────────────────────────
[Win_client Xray] → VLESS+TLS → [Xray :8443] → internet
```

---

## Tech Stack

- Runtime: Node.js
- Framework: Fastify
- Database: MongoDB (Mongoose)
- Process control: systemd (Linux)
- TLS: Let's Encrypt (certbot)
- Proxy engine: Xray-core v1.8.24 (VLESS+TLS)
- UUID: uuid v4 (`uuid` npm package)
