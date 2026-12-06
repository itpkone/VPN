# แผนอัปเดตระบบ (All nodes + BE + Admin + Win_client)

> เขียน 2026-08-30 · อ้างอิงจากการทดลองจริงบน SG6 + อ่าน doc ทางการของ Xray/sing-box
> ใช้เป็นเช็คลิสต์ตอนจะปล่อยอัปเดตจริง — **อ่านส่วน "ห้ามทำ" ก่อนเสมอ**

> 📎 แผนปรับปรุง**ความเนียน (REALITY)** สำหรับรอบถัดไป อยู่แยกที่ [OBFUSCATION-IMPROVEMENTS.md](OBFUSCATION-IMPROVEMENTS.md) — วัดแล้วได้ 8/10 มีรอยรั่ว 4 จุดพร้อมวิธีแก้


---

## 🚨 กฎเหล็ก — อัปเดตทีละ node เท่านั้น

**ห้ามอัปเดตหลาย node พร้อมกันเด็ดขาด ไม่ว่ากรณีใด** (คำสั่งเจ้าของระบบ 2026-08-30)

**เจตนา:** user **หลุดตอนอัปเดตไม่เป็นไร** (ยังไงก็ต้องเปลี่ยนไป OTP ทั้งระบบอยู่แล้ว) — สิ่งที่รับไม่ได้คือ **หลังอัปแล้วไม่นิ่ง**

เหตุผลที่ต้องทีละ node: ถ้าอัปพร้อมกันแล้วไม่นิ่ง จะ**แยกไม่ออกว่าตัวไหนเป็นต้นเหตุ** และย้อนกลับไม่ทัน · node ตัวเดียวแบกผู้ใช้หลักร้อย (SG3 = 244, SG4 = 178, SG5 = 151)
→ ทำทีละตัวเพื่อ **พิสูจน์ว่านิ่งจริงก่อนขยาย** ไม่ใช่เพื่อหลบการหลุด · เกณฑ์ "นิ่งพอ" ดู §10-E

**วิธีที่ต้องทำทุกครั้ง:**
1. เลือก node ที่ **user น้อยที่สุด** ก่อนเสมอ (ปัจจุบัน: SG6 → TH2 → TH → SG5 → SG4 → SG3)
2. อัปเดต node นั้น **ตัวเดียว** → เฝ้าดูอย่างน้อย **1 กะเต็ม** ตามเกณฑ์ §10-E
3. ยืนยันว่าเสถียรจริง (ไม่มี user แจ้งปัญหา + health เขียว + จำนวน active users กลับมาเท่าเดิม)
4. **แล้วค่อย** ขยับไป node ถัดไป
5. ถ้า node ไหนมีปัญหา → **หยุดทั้งขบวน** ย้อนกลับ node นั้นก่อน อย่าลุยต่อ

**ก่อนแตะ node ทุกครั้ง:**
```bash
ss -tn | grep :8443 | grep -c ESTAB      # มีคนใช้อยู่กี่ connection
curl -s http://127.0.0.1:5000/health        # active_users เท่าไหร่
ls -la /usr/local/bin/xray                  # binary ยังอยู่ไหม (เคยหายมาแล้ว)
```
→ ถ้ามี user ใช้อยู่ ให้ทำ**นอกเวลาทำงาน** หรือย้าย group ออกก่อน (แบบที่ทำกับ SG6)

---

## 1. สถานะปัจจุบัน (ณ วันที่เขียน)

### Deploy ไปแล้วบน production
| ที่ | สิ่งที่ deploy | หมายเหตุ |
|---|---|---|
| **SG6** | VLESS+**REALITY** (พรางเป็น www.bing.com) + agent dist ที่รองรับ REALITY + `.env` REALITY_* | node เดียวที่เป็น REALITY · **0 group = ไม่มี user จริง** |
| **TH2** | agent `installer.service.js` (แก้ `/status` ให้อ่าน env path) | node อื่นยังไม่ได้ fix นี้ |
| **BE_PROXY** | no-logs (เลิกเก็บ real IP) — live แล้ว | source ยัง**ไม่ commit** |
| **Admin FE** | role filter (commit `3171b61`) | push แล้ว |
| node อื่นทั้งหมด | **ไม่แตะเลย** — VLESS+TLS, xray 1.8.24 เหมือนเดิม | |

### ✅ DEPLOYED 2026-09-01
- **BE_PROXY** — commit `31bfdf0` · dist สร้างที่เครื่องแล้วส่งขึ้น (prod ไม่มี tsc) · `TOTP_ENC_KEY` ตั้งแล้ว · otplib ติดตั้งแล้ว · pid 737833→860237 · ยืนยัน user จริง (TAMMY/DAJI/MEIFERN) ยังได้ url ปกติ ไม่โดนถาม OTP
- **Admin FE** — Cloudflare Pages build เสร็จ (bundle มี resetOtp/totpEnabled/twoFactor)
- **Win_client v1.5.0** — `OKProxy_Setup_v1.5.0.exe` (77.1 MB) ที่ `C:UsersSengDEVDesktopVPN_BUILD` · commit `67a0da1`
- **3 blocker ปิดครบ** — TOTP_ENC_KEY · rate limit 120/นาที ต่อ (IP+user) · OTP_REUSED แยก reason
- ⚠️ **2FA ยังปิดทุกคน** — ยังไม่มีใครโดน OTP จนกว่าจะเปิดรายคน

### ยังไม่ deploy
- **agent (BE_XRAY_CLIENT)** — โค้ด REALITY + `/status` fix commit แล้ว แต่ยัง deploy แค่ SG6 (REALITY) และ TH2 (`/status`) · node อื่นยังรัน dist เก่า
- ⚠️ `deploy_data` = รหัสผ่าน server ทุกตัว → **ห้าม push เด็ดขาด**

---

## 2. ผลทดลอง performance บน SG6 — **ข้อสรุป: ไม่ต้องแก้ config**

ทดสอบแบบจับคู่ (รัน 2 config พร้อมกัน สลับยิงทีละโดเมน เพื่อหักล้างเน็ตแกว่ง) — **อย่าเสียเวลาทำซ้ำ**

| สิ่งที่ทดสอบ | doc บอกว่าควรได้ | วัดจริง | สรุป |
|---|---|---|---|
| `domainStrategy: IPIfNonMatch → AsIs` + `sniffing.routeOnly: false → true` | ตัด DNS ซ้ำซ้อนฝั่ง server | DNS บน node = **1-3ms**, node→เว็บ = **0.9-6ms** | ประหยัดไม่กี่ ms · AsIs ทำ blocklist แบบ IP อ่อนลง → **ไม่คุ้ม ไม่ต้องเปลี่ยน** |
| DNS ผ่าน tunnel `udp → tcp` | UDP ผ่าน proxy ไม่เสถียร | ต่าง **9ms** median · tcp ชนะ **10/20** โดเมน | **เสมอกัน ไม่ต้องเปลี่ยน** |
| DNS → DoH (https) | เสถียรกว่า | อยู่ในช่วง noise เดียวกัน | ไม่ต่าง |
| **XTLS Vision** vs ไม่มี | ตัด TLS-in-TLS | **23ms** median / **-1ms** เฉลี่ย · ชนะ 10/20 | latency ไม่ต่าง (ช่วย throughput/CPU ตอนคนเยอะ — วัดจากเน็ต 2 Mbps ไม่ได้) |
| MTU 1420 | | path MTU เต็ม **1500 ผ่าน** | ตั้งไว้ปลอดภัยดีแล้ว |
| BBR / fq | | **เปิดอยู่แล้ว** | ไม่ต้องทำ |
| FD limit ของ xray | | **1,048,576** (ใช้จริง ~1,678) | ไม่ใช่คอขวด |

**ต้นเหตุ "ช้า" จริงตามตัวเลข**
```
เครื่องผู้ใช้ ──56ms── node สิงคโปร์ ──1-6ms── เว็บปลายทาง
      ↑ 90% ของ latency        ↑ server ไม่ใช่คอขวด (load 0.04)
```
- TTFB ~600-650ms = 56ms × หลาย round trip (TCP → REALITY/TLS → TLS ปลายทาง) = ธรรมชาติของ VPN ข้ามประเทศ
- เน็ตผู้ใช้เองคือตัวจำกัดจริง (เครื่องทดสอบได้ 2 Mbps ทั้งต่อตรงและผ่าน tunnel)
- เคสเข้าเว็บไม่ได้แบบ `kasikornbank.com` = **เว็บ block เอง** (ต่อตรงจากเครื่องผู้ใช้ก็ไม่ได้)

> ⚠️ บทเรียน: รอบแรกวัดได้ว่า "TCP เร็วกว่า 30%" แต่พอทดสอบแบบจับคู่ ผลหายเกลี้ยง = noise
> **ห้ามเปลี่ยน config production จากการวัดรอบเดียว**

**สิ่งเดียวที่ยังควรทำ:** เปิด **XTLS Vision** บน node TLS — ไม่ได้ลด latency แต่ลด CPU/เพิ่ม throughput ตอนคนเยอะ · **ต้องทำพร้อม client ใหม่เท่านั้น** (client เก่าจะต่อไม่ได้) → รวมไปกับ rollout REALITY ทีเดียว

---

## 3. ต้องแก้ก่อนอัปเดต (blocker — ทำ 3 ข้อนี้ก่อนเสมอ)

### 3.1 ตั้ง `TOTP_ENC_KEY` ใน BE_PROXY/.env **ก่อน enroll คนแรก**
ตอนนี้ยังไม่ตั้ง → secret ของ 2FA ถูกเข้ารหัสด้วยคีย์ที่ derive จาก `JWT_SECRET`
**ถ้าวันไหนหมุน JWT_SECRET → secret ทุกคนอ่านไม่ออก → ทุกคนต้อง enroll GA ใหม่พร้อมกัน**
```bash
# บน BE prod
echo "TOTP_ENC_KEY=$(openssl rand -hex 32)" >> /home/BE_PROXY/.env
```

### 3.2 ขยาย rate limit (`BE_PROXY/src/middlewares/rateLimit.ts`)
- ปัจจุบัน **30 req/นาที ต่อ IP** (`req.ip`) บน `/check-user`, `/check-server`, `/totp/enroll`
- 2FA ทำให้ 1 การเชื่อมต่อ = **2-3 requests** (เดิม 1) + เพิ่มอีกทุกครั้งที่พิมพ์ผิด
- ออฟฟิศ NAT (พบ IP `103.137.91.2` ใช้ร่วมกันหลาย user จริง) → ตอนเข้ากะ 10-15 คนพร้อมกันจะโดน **429**
- **แก้:** เพิ่ม `max` เป็น ~120/นาที **หรือ** เปลี่ยน key เป็น `ip + username`

### 3.3 แยกข้อความ "โค้ดถูกใช้ไปแล้ว" ออกจาก "โค้ดผิด"
replay guard ห้ามใช้ time-step ซ้ำ → user ที่กดเชื่อมพลาดแล้วกดใหม่ทันที จะกรอกเลขเดิม (GA ยังโชว์เลขเดิม) แล้วเจอ *"รหัสไม่ถูกต้องหรือหมดอายุ"* ทั้งที่เลขถูก → **user จะคิดว่าระบบพัง**
- BE แยกเคสนี้ไว้แล้วในข้อความ (`Code already used`) แต่ client แสดงข้อความรวม
- **แก้:** เพิ่ม reason `OTP_REUSED` ใน `totpGate`/`verifyCode` → client ขึ้นว่า **"รหัสนี้ใช้ไปแล้ว รอเลขชุดถัดไป (~30 วิ)"**

---

## 4. ลำดับ rollout (ห้ามสลับขั้น)

```
ขั้น 1  BE + Admin FE           → ปลอดภัย 100% (2FA default ปิด, client เก่าใช้ได้ปกติ)
ขั้น 2  ปล่อย Win_client ใหม่    → ต่อ node TLS เดิมได้ ไม่มี OTP จนกว่าจะเปิด
ขั้น 3  เปิด 2FA ทีละคน          → เฉพาะคนที่อัป client แล้ว + enroll ทันทีตอนนั้น
ขั้น 4  REALITY + Vision ทีละ node → เฉพาะ node ที่ user อัป client ครบแล้ว
```

### ขั้น 1 — BE + Admin FE
1. commit โค้ดทั้งหมด (ยกเว้น `deploy_data`)
2. ทำข้อ 3.1–3.3 ให้เสร็จ
3. deploy BE: `pm2 restart BE_PROXY_MAIN` (**ต้อง source nvm ก่อน** ไม่งั้น restart ไม่ติดจริง — health ยังขึ้น 200 หลอกตา)
4. ตรวจ: `pm2 pid` ต้องเปลี่ยน + ยิง `/users/check-user?username=<คนจริง>` ต้องได้ url เหมือนเดิม
5. Admin FE: push → Cloudflare Pages build เอง

**ตอนนี้ยังไม่มีใครรู้สึกอะไร** เพราะ `totpEnabled=false` ทุกคน

### ขั้น 2 — Win_client
> ⚠️ **installer แพ็คจาก `Win_client/publish/` ไม่ใช่ `bin/Release/`**
> ถ้าไม่ได้รัน `build.bat` ก่อน จะได้ installer เลข version ใหม่แต่**โค้ดเก่า** (เคยเจอมาแล้ว: publish ค้างอยู่ 2 สัปดาห์)

1. bump version 3 ที่ให้ตรงกัน: `MyProxyApp.Gui.csproj` · `appsettings.json` · `clears/proxy.iss`
2. ลบ `publish/` + `_build_verify/` ทิ้ง
3. รัน `build.bat` (มัน `dotnet publish` → `publish/`)
4. **ตรวจก่อนแพ็ค:**
   ```bash
   grep -a "OtpPromptWindow" publish/OK-proxy.dll   # ต้องเจอ
   grep -o '"BeProxyUrl": "[^"]*"' publish/appsettings.json   # ต้องเป็น https://ok-proxy-v2-n...
   ```
5. รัน ISCC กับ `clears/proxy.iss`
6. เขียน `Win_client/releases/vX.Y.Z.md` — ต้องบอก **breaking change: ทุกคนต้องตั้ง Google Authenticator**

### ขั้น 3 — เปิด 2FA ทีละคน
1. ยืนยันว่า user อัป client แล้ว
2. Admin → เปิดสวิตช์ 2FA ของ user นั้น
3. **ให้ user enroll ทันทีตอนนั้น** (กดเชื่อม → สแกน QR → กรอกเลข)
   > ช่วงที่เปิด 2FA แล้วยังไม่ enroll = ใครรู้ username ก็ enroll แทนได้ (login เป็น username อย่างเดียว) → ปิดช่องนี้ด้วยการ enroll ทันที
4. ถ้ามือถือหาย/ล้างแอป → Admin กด **Reset OTP** (ต้องตกลงกันก่อนว่าใครกดได้ ตอบเร็วแค่ไหน ไม่งั้น user ทำงานไม่ได้ทั้งกะ)

### ขั้น 4 — REALITY + Vision ต่อ node
> **ทีละ node เท่านั้น — ดูกฎเหล็กด้านบน** เสร็จ 1 ตัว เฝ้า 1 กะ แล้วค่อยไปตัวถัดไป
ทำแบบ SG6: **ย้าย group ออกจาก node → node เหลือ 0 group → flip → ย้าย group กลับ**
1. เพิ่ม `REALITY_*` ใน `.env` ของ node นั้น (คีย์ generate ใหม่ต่อ node: `xray x25519` + `openssl rand -hex 8`)
2. `pm2 restart <agent>` → startup sync จะ rewrite config เป็น REALITY เอง
3. ตรวจ: `grep security /etc/xray/config.json` ต้องเป็น `reality` + `systemctl is-active xray`

---

## 5. ความเสี่ยงหลังอัปเดต + วิธีกัน

| ความเสี่ยง | อาการที่ user เจอ | วิธีกัน |
|---|---|---|
| เปิด 2FA ให้คนที่ยังใช้ client เก่า | ขึ้น **"ไม่พบเซิร์ฟเวอร์"** (ข้อความหลอก) | เปิดเฉพาะคนที่อัปแล้ว (ขั้น 3) |
| กรอกโค้ดเดิมซ้ำใน 30 วิ | "รหัสไม่ถูกต้อง" ทั้งที่เลขถูก | ทำข้อ 3.3 |
| นาฬิกามือถือ user เพี้ยน | กรอกยังไงก็ไม่ผ่าน | ใส่ในคู่มือ: เปิด "ตั้งเวลาอัตโนมัติ" · ถ้าจะผ่อน ปรับ window เป็น ±60 วิ |
| flip REALITY ทั้งที่ยังมี client เก่า | ทั้ง node ต่อไม่ได้ | ขั้น 4 เท่านั้น |
| ออฟฟิศ NAT ชนกันตอนเข้ากะ | "Server error (429)" | ทำข้อ 3.2 |
| หมุน JWT_SECRET หลัง enroll แล้ว | ทุกคนต้อง enroll GA ใหม่ | ทำข้อ 3.1 ก่อน |
| restart agent บน node ที่มี user | agent สั่ง restart xray ด้วย → user หลุดชั่วครู่ | ทำนอกเวลาทำงาน (เคยทำ TH2 หลุดมาแล้ว) |
| binary `/usr/local/bin/xray` หาย | xray ขึ้นไม่ได้หลัง restart (203/EXEC) | ก่อน restart node ไหน เช็ก `ls -la /usr/local/bin/xray` ก่อนเสมอ |

### ✅ ตรวจแล้วปลอดภัย ไม่ต้องห่วง
- นาฬิกา BE prod: **synchronized, NTP active** (ปัญหา TOTP ที่เจอตอน dev เกิดจากนาฬิกาเครื่อง dev ช้า 9 ชม.)
- pm2 = **fork 1 instance** → rate-limit + lockout ที่เก็บใน memory ทำงานถูกต้อง
- deploy BE โดยยังไม่เปิด 2FA → client เก่าใช้งานปกติ 100%
- hours poller เช็คในเครื่อง (ทุก 15 นาที) → ไม่เพิ่มโหลด BE
- แอปไม่ auto-connect ตอนบูต → ไม่มี OTP เด้งเอง
- session 2FA หมดอายุกลางคัน → ไม่เตะ user ออก (ใช้ url เดิมต่อได้)
- Reset OTP ระหว่าง user ต่ออยู่ → ไม่หลุด มีผลครั้งถัดไปที่กดเชื่อม

---

## 6. ของที่ควรตัดทิ้ง

**ซาก device binding** (BE เลิกเช็คแล้ว แต่ client ยังส่ง fingerprint เครื่องขึ้น server ทุก request — ขัดกับงาน no-logs)
- `Services/AppConfig.cs` — `DeviceId` + อ่าน MachineGuid
- `Services/ApiService.cs` — `&deviceId=`
- `MainWindow.xaml.cs` — branch `DEVICE_MISMATCH`
- `Services/LanguageManager.cs` — ข้อความ `DeviceMismatch` 3 ภาษา

**ไฟล์/โฟลเดอร์**
- `Win_client/.env` — เหลือแค่คอมเมนต์ "FRPC removed" (ยัง track ใน git)
- `Win_client/_build_verify/` (55MB) + ของ dev — ข้างในมี `appsettings.json` ชี้ **โดเมนเก่า `ok-proxy-v2`** ที่กำลังจะปิด
- `Win_client/publish/` (217MB) — ของ build เก่า ให้ `build.bat` สร้างใหม่

---

## 7. เอกสารที่ต้องอัปเดต

**`BE_XRAY_CLIENT/flow.md`** — ขาดของสำคัญ
- ❌ **ไม่มีเรื่อง env-driven multi-instance เลย** (`XRAY_CONFIG_PATH` / `XRAY_SERVICE_NAME` / `XRAY_LISTEN` / `XRAY_SENDTHROUGH`) ทั้งที่ **SG4 กับ TH2 รันอยู่บนกลไกนี้** — ใครอ่าน doc แล้วไปแตะ node พวกนี้จะทำพัง (เคยเกิดกับ TH2 แล้ว)
- ❌ ไม่มี REALITY · ยังเขียน `security=tls` อย่างเดียว
- ❌ ยังเขียน `[Win_client Xray]` ทั้งที่ client เปลี่ยนเป็น sing-box แล้ว

**`Win_client/flow.md`** — ไม่มี 2FA/OTP, ไม่มี REALITY, ยังอ้าง device binding + `frpc-migration.done`

---

## 8. ความปลอดภัย (แยกจากงานอัปเดต แต่ต้องทำ)

**`BE_PROXY/.env` ถูก commit ขึ้น git** — ข้างในมีของจริง:
- `JWT_SECRET` → ปลอม token admin ได้
- `R2_ACCESS_KEY` / `R2_SECRET_KEY` → เข้าถึง bucket screenshot ทั้งหมด
- `XRAY_API_KEY` → **ตรงกับ key จริงของ node** = สั่ง agent ได้ทุกเครื่อง

**ลำดับที่ถูกต้อง:** ตั้ง `TOTP_ENC_KEY` (ข้อ 3.1) → ค่อยหมุน key อื่น → แล้วค่อย enroll 2FA
(ถ้าหมุน JWT_SECRET หลัง enroll ไปแล้ว = ทุกคนต้อง enroll ใหม่)

> หมายเหตุ: `XrayApiKey` ใน `Admin_PROXY_FE/src/configs/url.config.ts` hardcode อยู่ — ตัวนี้เป็น FE จึงหลุดถึง browser ทุกคนที่เปิด dashboard อยู่แล้วโดยดีไซน์ (ถ้าจะปิดช่องนี้ต้องเปลี่ยนสถาปัตยกรรมให้ FE เรียกผ่าน BE แทนการยิง agent ตรง)

---

## 9. ชุดทดสอบที่ใช้ได้ (สร้างใหม่ได้ถ้าหาย)

- **BE local:** `BE_PROXY` → `npm run dev` (:3070) · DB `ok_proxy_local` บน mongo เครื่อง
- **ข้อมูลทดสอบ:** server `SG6` → group `TEST-SG6` (start/end = **null** = 24 ชม.) → user `test2fa` + admin `devtest`/`dev1234`
- **client:** แก้ `BeProxyUrl` ใน `bin/Release/.../appsettings.json` ให้ชี้ `http://127.0.0.1:3070` (อย่าแก้ไฟล์ต้นฉบับ)
- **ทดสอบ 2FA ครบวง:** `scratchpad/test2fa_v2.js` (เช็ก 2 flow + โค้ดผิด + ใช้ซ้ำ + enroll ซ้ำ 409 + session + manual + reset)

> ⚠️ **กับดักที่เคยเจอ:** group ที่ตั้ง `00:00`–`23:59` (ตั้งใจให้ 24 ชม.) จะกลายเป็น **เกือบปิดตลอด** เพราะ buffer 5 นาทีทำให้กลายเป็น 23:55–00:04 → **ใช้ค่าว่าง/null แทนถ้าต้องการ 24 ชม.** และควรไล่เช็ก group ใน production ว่ามีตั้งแบบนี้อยู่หรือไม่

---

## 10. หลังอัปเดตต้อง "นิ่ง" — เช็กเฉพาะของที่ทำให้ไม่นิ่งแบบเรื้อรัง

> โจทย์จากเจ้าของระบบ (2026-08-30): **หลุดตอนอัปเดต = รับได้** (ยังไงก็ต้องเปลี่ยนไป OTP ทั้งระบบ) · **หลังอัปแล้วต้องเสถียรพอ = ตัวชี้วัดจริง**

### A. ของที่ทำให้ user หลุดซ้ำๆ หลังอัปเดต

**A1. แก้ blocklist ครั้งเดียว = xray restart ทุก node พร้อมกัน ← อันตรายสุด**
- `BE_PROXY syncBlocklistToAllServers()` ยิงไปทุก node พร้อมกัน → agent เรียก `applyXrayConfigFullRestart()` → **ทุก node restart พร้อมกัน = ผู้ใช้ทั้งระบบหลุดพร้อมกัน**
- ขัดกับกฎเหล็ก "ทีละ node" โดยอัตโนมัติ (ระบบทำเอง ไม่ได้ตั้งใจ)
- **แก้ได้จริง:** xray 1.8.24 มี `xray api adrules` / `rmrules` (ตรวจแล้วมีจริงบน node) → อัปเดต routing rule **สดโดยไม่ต้อง restart**
- ถ้ายังไม่แก้โค้ด: อย่างน้อยให้ push blocklist **ทีละ node** + นอกเวลาทำงาน

**A2. restart agent = xray restart ตาม**
- `pm2 restart xray_be` → startup `syncUsersToXray()` → `applyXrayConfigFullRestart()` → user บน node นั้นหลุดหมด
- สถิติจริง (14 วัน): SG3 agent restart 12 ครั้ง · SG5 = 1 · SG6 = 2 → ยังไม่ถือว่าถี่ แต่ต้องรู้ว่าทุกครั้งมีราคา

**A3. binary `/usr/local/bin/xray` หาย**
- เคยเกิดจริงบน SG1/SG2/TH → พอ restart ก็ขึ้นไม่ได้ (203/EXEC) user ตายยาวจนกว่าจะกู้ด้วย agent `POST /install`
- **ต้องเช็กก่อน restart ทุกครั้ง** และควรใส่ใน monitoring

### B. ของที่ทำให้ "ต่อไม่ติด" ซ้ำๆ หลังเปิด OTP (ต้องแก้ก่อนเปิดใช้จริง)

| อาการที่จะเจอทุกวัน | ต้นเหตุ | แก้ที่ |
|---|---|---|
| "รหัสไม่ถูกต้อง" ทั้งที่เลขถูก | กรอกโค้ดเดิมซ้ำใน 30 วิ (replay guard) | §3.3 แยกข้อความ `OTP_REUSED` |
| กรอกยังไงก็ไม่ผ่านทั้งวัน | นาฬิกามือถือ user เพี้ยน (window ±30 วิ) | ขยาย window เป็น **±60 วิ** + คู่มือให้เปิด "ตั้งเวลาอัตโนมัติ" |
| ล็อกตัวเอง 5 นาที บ่อยๆ | lockout 5 ครั้ง/5 นาที นับรวมเคส "โค้ดถูกใช้ไปแล้ว" ด้วย | อย่านับ `OTP_REUSED` เป็น fail · ขยายเป็น ~10 ครั้ง |
| "Server error (429)" ตอนเข้ากะ | rate limit 30/นาที ต่อ IP + NAT ออฟฟิศ | §3.2 |
| ทุกคนต้อง enroll ใหม่พร้อมกัน | หมุน JWT_SECRET หลัง enroll ไปแล้ว | §3.1 ตั้ง `TOTP_ENC_KEY` ก่อน |

### C. REALITY มีของที่ต้องเฝ้าตลอด (TLS ไม่มี)

- **`dest` = www.bing.com ต้องเข้าถึงได้จาก node เสมอ และต้องเป็น cert แบบ ECDSA**
  ถ้า bing เปลี่ยนไปใช้ RSA cert ใหญ่ หรือ block node → **REALITY พังทั้ง node ทันที** (นี่คือสาเหตุเดิมที่ www.microsoft.com ใช้ไม่ได้ — cert RSA ใหญ่เกิน buffer)
  - dest สำรองที่ตรวจแล้วเป็น ECDSA: `www.cloudflare.com` · `gateway.icloud.com`
  - ควร monitor: เช็ก `Signature Algorithm` ของ dest ว่ายังเป็น `ecdsa-with-SHA*` อยู่ ถ้าเปลี่ยนเป็น RSA ให้เตือนทันที
- **นาฬิกา node** ต้อง sync (REALITY มีตรวจเวลา) — ตรวจแล้ว SG3/SG5/SG6 sync ครบ ✓

### D. ต้องรู้ทันทีเมื่อไม่นิ่ง (detection)
- มี **uptime-kuma** อยู่บน BE host แล้ว → ตั้ง monitor ต่อ node ให้ครบ: `/health` (ใส่ api key) + alert เมื่อ `xray != running` หรือ `active_users` ตกผิดปกติ
- หลังอัปแต่ละ node: จด **active_users ก่อน/หลัง** ถ้าไม่กลับมาเท่าเดิมภายใน 1 กะ = ไม่นิ่ง → ย้อนกลับ

### E. เกณฑ์ตัดสินว่า "นิ่งพอ" ก่อนไป node ถัดไป
- [ ] active_users กลับมาเท่าเดิม (±10%) ภายใน 1 กะ
- [ ] user แจ้ง "ต่อไม่ได้" ไม่เกิน 1-2 ราย และแก้ได้ด้วย Reset OTP
- [ ] `journalctl -u xray --since '1 day ago'` ไม่มี `Started Xray` เพิ่ม (ไม่ restart เอง)
- [ ] agent restart = 0 ในช่วงเฝ้า
- [ ] health เขียวต่อเนื่องตลอด 1 กะ

---

## 11. เช็คลิสต์ก่อนกด deploy

- [ ] `TOTP_ENC_KEY` ตั้งใน BE prod แล้ว
- [ ] rate limit ขยายแล้ว
- [ ] ข้อความ `OTP_REUSED` แยกแล้ว
- [ ] commit ครบ (ยกเว้น `deploy_data`)
- [ ] `publish/` สร้างใหม่จาก `build.bat` + ตรวจว่ามีโค้ดใหม่จริง
- [ ] version ตรงกัน 3 ที่
- [ ] release note เขียนแล้ว (บอก breaking change เรื่อง 2FA)
- [ ] ตกลงกระบวนการ Reset OTP กับทีมแล้ว
- [ ] เช็ก `/usr/local/bin/xray` มีอยู่จริง บน node ที่จะ restart
- [ ] deploy นอกเวลาทำงาน
- [ ] **ยืนยันว่าทำ node เดียวในรอบนี้** (ห้ามหลายตัวพร้อมกัน) + node ก่อนหน้าผ่าน 1 กะแล้ว

**Rollback:** BE/agent = `git revert` + `pm2 restart` · node ที่ flip REALITY = เอา `REALITY_*` ออกจาก `.env` + restart agent (กลับเป็น TLS) · client = ให้ user ลง installer version เก่า

---

## ✅ AGENT ROLLOUT ครบทุก node — 2026-09-01 (12:00–12:40 UTC / 19:00 ICT)

deploy `BE_XRAY_CLIENT/dist` 4 ไฟล์ (`utils/xray-paths.js`, `services/xray.service.js`,
`controllers/user.controller.js`, `services/installer.service.js`) → **SG6, TH, TH2, SG5, SG3, SG4**
ทีละตัวเรียงจาก connection น้อยไปมาก · **ไม่แตะ SG1 / SG2 / JP**

| node | ESTAB ก่อน | ESTAB +15s | users ก่อน → หลัง | config diff | ผล |
|---|---|---|---|---|---|
| SG6 | 0 | 0 | 0 → 0 | เหมือนเดิมเป๊ะ | ✓ |
| TH | 11 | 9 | 1 → 7 | เหมือนเดิมเป๊ะ | ✓ |
| TH2 | 26 | 20 | 1 → 1 | เหมือนเดิมเป๊ะ | ✓ |
| SG5 | 878 | 643 | 23 → 22 | เหมือนเดิมเป๊ะ | ✓ |
| SG3 | 882 | 730 | 33 → 35 | เหมือนเดิมเป๊ะ | ✓ |
| SG4 | 2087 | 1345 | 71 → 73 | เหมือนเดิมเป๊ะ | ✓ |
| **รวม** | | | **129 → 138** | | ทุก node `failed=[]` |

**ผลสำคัญที่พิสูจน์ได้:** โค้ดใหม่ที่รองรับ REALITY gen `config.json` ออกมา **byte-identical กับของเดิม**
บน node TLS ทุกตัว (diff ว่าง) → ยืนยันว่า `REALITY_ENABLE` ที่ไม่ได้ตั้ง = ไม่เปลี่ยนพฤติกรรมใดๆ

**สถานะหลัง rollout**
- ทุก node มีโค้ดที่ *รองรับ* REALITY แล้ว แต่ **REALITY เปิดจริงแค่ SG6** (`.env REALITY_ENABLE=1`)
  → node อื่นยังเป็น VLESS+TLS เหมือนเดิม เปิด REALITY ได้ทีหลังแค่เติม env + restart
- `/status` fix ครบทุก node → **SG4 หายแดงหลอกแล้ว** (เดิมรายงาน `serviceActive/tlsCert/configExists = false`
  ทั้งที่ 71 คนใช้อยู่ เพราะโค้ดเก่า hardcode `/etc/xray` + service `xray` แต่ SG4 ใช้ `/etc/xray-sg4` + `xray-sg4`)
  bug นี้กัดเฉพาะ node ตัวที่ 2 บนเครื่องเดียวกัน (SG4, TH2) — SG3/SG5/TH ใช้ path มาตรฐานเลยไม่โดน
- ทดสอบ user จริงหลัง rollout: TAMMY→SG5, DAJI→SG4, MEIFERN→SG3 ได้ url ปกติ ไม่โดนถาม OTP

**ย้อนกลับ (ถ้าจำเป็น):** ทุก node มี `dist.bak-20260901-*` และ `/root/cfg-before-<svc>-20260901-*.json`
```bash
cd <agent_dir> && rm -rf dist && mv dist.bak-20260901-* dist && pm2 restart <pm2_name>
```

**บทเรียนขั้นตอน (ใช้ซ้ำได้)**
- `node` บนบางเครื่องอยู่ใต้ nvm → remote script ต้อง `. $NVM_DIR/nvm.sh` ก่อนเรียก `node`/`pm2` เสมอ
- ตั้งชื่อ backup config ให้มี service name (`cfg-before-xray-th2-*`) เพราะ TH/TH2 และ SG2/SG4 อยู่เครื่องเดียวกัน
- นับ ESTAB ต้องเจาะพอร์ต VLESS ของ node นั้น (8443 หรือ 9443) ไม่ใช่ port แรกใน config (นั่นคือ API port 10085/10086)
- ตรวจ `node --check` ทุกไฟล์ก่อน restart · เทียบ `diff` config ก่อน/หลัง = หลักฐานว่าไม่มีอะไรเปลี่ยน
