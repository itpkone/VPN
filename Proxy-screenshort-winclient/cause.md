# Root Cause — "ต้องปิดเปิด Win_client เอง เน็ตไม่ออก"

Analyzed from: `sing-box.log` (True WiFi home user, 2026-04-21, 1.5 ชม.)

---

## 🎯 Root Cause

**sing-box resolve VLESS server hostname ไม่ผ่าน เพราะ Windows system DNS (ของ True ISP) ห่วย**

- Tunnel **ไม่เคย connect ได้ตั้งแต่แรก** (ไม่ใช่ tunnel ตายระหว่างใช้งาน)
- User DNS query ทุกตัว fail เพราะ vless-out dead

---

## หลักฐานจาก Log

### VLESS dial ล่มเพราะ hostname resolve ไม่สำเร็จ

```
connection: open connection to 35.190.80.1:443 using outbound/vless[vless-out]:
  lookup xray-th-api.route-node.com: exchange4: context deadline exceeded
```

- sing-box จะ dial VLESS server
- ต้อง resolve `xray-th-api.route-node.com` ก่อน
- ใช้ `default_domain_resolver: local` → ส่ง query ไป Windows DNS
- **True DNS ตอบไม่ทัน 10 วินาที** → timeout

### True IPv6 DNS ไม่ทำงาน

```
dns: exchange failed for 88okpay.club. IN A:
  88okpay.club.: dial udp [2405:9800:a:2::26]:53: i/o timeout
```

- `2405:9800:` = **True IPv6 DNS server**
- IPv6 route ของเครื่อง user broken → query ค้าง
- Windows prefer IPv6 DNS ก่อน → ติดทุกครั้ง

---

## ลำดับเวลา (จาก log)

User พยายาม restart ด้วยการปิด-เปิด 5 ครั้งใน 1.5 ชม:

```
14:53 start → ล่มทันที → user restart (ใช้ได้ 10 นาที)
15:03 start → ล่ม 32 นาที → user restart
15:36 start → ล่ม 30 นาที → user restart
16:07 start → ล่ม 9 นาที → user restart
16:19 start → ล่ม 2 นาที → user restart
16:21 ยอมแพ้
```

**= อาการ "ต้องปิดเปิดเอง" ที่ user complain ตั้งแต่แรก**

---

## ปัญหาใน Config

ไฟล์: `Win_client/MyProxyApp.Gui/Services/SingBoxConfig.cs`

```csharp
["default_domain_resolver"] = "local",  // ← ใช้ Windows DNS = True DNS = ล่ม
```

- `local` = ใช้ระบบ resolver ของ Windows
- Windows ใช้ DNS ที่ DHCP ได้จาก ISP → True DNS
- ถ้า ISP DNS ห่วย/ล่ม/IPv6 broken → **ทุกอย่างพัง**

---

## FIX ที่ต้องทำ

### เพิ่ม `bootstrap` DNS server — UDP ตรงไป 1.1.1.1 ผ่าน physical NIC

```csharp
["servers"] = new JArray {
    // NEW: bootstrap — direct UDP to 1.1.1.1 via physical NIC (no detour)
    new JObject {
        ["type"] = "udp",
        ["tag"] = "bootstrap",
        ["server"] = "1.1.1.1",
        ["server_port"] = 53,
    },
    new JObject {
        ["type"] = "udp",
        ["tag"] = "remote",
        ["server"] = "1.1.1.1",
        ["detour"] = "vless-out",
    },
    new JObject { ["type"] = "local", ["tag"] = "local" },
}
```

และเปลี่ยน:

```csharp
["default_domain_resolver"] = "bootstrap",   // จาก "local"
```

---

## ผลที่จะได้หลัง FIX

| ขั้น | ก่อน | หลัง |
|------|------|------|
| Resolve VLESS server hostname | Windows → True DNS (ห่วย) → timeout | UDP → 1.1.1.1 ตรง → < 50ms |
| VLESS tunnel | **ขึ้นไม่ได้** | ✅ up |
| User DNS via vless-out | Fail ทั้งหมด | ✅ OK |
| User ต้องปิดเปิดเอง | ทุก 10-30 นาที | ❌ ไม่ต้อง |

---

## ที่ FIX นี้แก้ได้

- ✅ User True ISP (DNS ห่วย)
- ✅ User 3BB / AIS Fibre / TOT (ISP DNS ไม่เสถียร)
- ✅ User Mobile hotspot (CGNAT DNS แปลก)
- ✅ User corporate network (internal DNS slow)
- ✅ ทุก user ที่ ISP DNS ไม่ตอบใน 10 วินาที

## ที่ FIX นี้ **ไม่** แก้

- ❌ User ที่ block UDP port 53 ออกนอกเครือข่าย (rare)
- ❌ User ที่ block Cloudflare 1.1.1.1 specifically (rare)

สำหรับ edge case ข้างบน — เพิ่ม fallback bootstrap เป็น `8.8.8.8` ได้

---

## ความเสี่ยง / Side effect

- ❌ ไม่มี — bootstrap server ใช้เฉพาะ resolve VLESS server hostname เท่านั้น
- User DNS query ยังไปที่ `remote` (1.1.1.1 via vless-out) เหมือนเดิม
- ไม่กระทบ BE_XRAY_CLIENT / BE_PROXY
- ไม่ต้อง upgrade sing-box

---

## Priority

**🔴 CRITICAL** — ตัวนี้คือ root cause ของ symptom "ต้องปิดเปิดเอง" ที่ complain ตั้งแต่แรก
ไม่ใช่ CGNAT, ไม่ใช่ MTU, ไม่ใช่ tunnel ตาย — ตัวนี้ตัวเดียว
