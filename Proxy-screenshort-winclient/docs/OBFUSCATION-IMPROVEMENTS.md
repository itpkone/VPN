# แผนปรับปรุงความเนียน (REALITY) — รอบถัดไป

> เขียน 2026-08-30 · วัดจริงบน SG6 (node REALITY, 0 user) · ใช้คู่กับ [UPDATE-PLAN.md](UPDATE-PLAN.md)
> เอกสารนี้พูดถึง **เฉพาะระบบใหม่ (REALITY)** เท่านั้น — ไม่เกี่ยวกับ node TLS เดิม

---

## 1. ระดับความเนียนปัจจุบัน: **8/10**

### สิ่งที่ทำได้ดีแล้ว (ทดสอบยืนยันแล้ว)
ยิง probe เข้า SG6 แบบที่ระบบตรวจจับจะทำ:
```bash
curl --resolve www.bing.com:8443:217.216.108.168 https://www.bing.com:8443/
# → HTTP 200, 63,150 bytes, เนื้อหาเป็นหน้า Bing จริง

openssl s_client -connect 217.216.108.168:8443 -servername www.bing.com </dev/null \
  | openssl x509 -noout -subject -issuer
# → subject = CN = r.bing.com
#   issuer  = Microsoft TLS G2 ECC CA OCSP 06     ← ใบรับรอง Microsoft ของจริง
```
**คนมาสุ่มยิงเช็กจะเห็นเซิร์ฟเวอร์ Bing ที่ทำงานได้จริง** ไม่ใช่ VPN ✓
(เทียบ bing ตัวจริง = 83,515 bytes ต่างกันเพราะภาษา/ตำแหน่งที่ตั้ง ไม่ใช่ความผิดปกติ)

---

## 2. รอยรั่วที่เหลือ (เรียงตามความรุนแรง)

### 🔴 R1. ตัวตนของเครื่องฟ้องเอง ← รุนแรงสุด แต่ไม่มีใครนับ
```
port 443  → https://sg6-vpn.route-node.com/  →  HTTP 401
             {"error":"Invalid or missing API key"}
port 8443 → "www.bing.com" (REALITY)
```
- ชื่อโดเมนมีคำว่า **vpn** ตรงๆ
- ตอบเป็น **API ของระบบ proxy** ทันทีที่มีคนเปิด
- คนสแกน IP เดียวเห็นทั้ง "เซิร์ฟเวอร์ชื่อ vpn ที่มี API" **และ** "bing บนพอร์ตแปลก" พร้อมกัน → **ขัดแย้งกันเอง พังทั้งการพราง**

**หลุดในระบบสาธารณะด้วย:** ค้น Certificate Transparency เจอ `sg5-vpn.route-node.com` (2 ใบ)
→ ใครก็เปิด crt.sh ค้น `route-node.com` แล้วไล่รายชื่อ node ได้

### 🟠 R2. port 8443 ไม่ใช่ 443
"bing.com" ที่รันบนพอร์ต 8443 = ผิดธรรมชาติตั้งแต่แรกเห็น
**สาเหตุ:** nginx ยึด 443 อยู่ (`server_name sg6-vpn.route-node.com` → `proxy_pass http://127.0.0.1:5000`)

### 🟠 R3. IP เป็นของ Contabo ไม่ใช่ Microsoft
ระบบที่เทียบ "SNI บอก bing แต่ IP เป็นของ hosting" จะจับได้
~~เป็นข้อจำกัดพื้นฐานของ REALITY แก้ไม่ได้~~ ← **ผิด แก้ได้ ดู F2**

### 🟡 R4. pattern การใช้งาน
- ต่อ "bing.com" ยาว 8 ชม. โหลดเป็นกิกะไบต์ = ผิดปกติถ้ามีคนวิเคราะห์ระยะยาว
- client ตั้ง `tcp_keep_alive = 25s` **คงที่เป๊ะ** → เต้นเป็นจังหวะทุก 25 วินาที เป็นลายเซ็นได้

---

## 3. วิธีแก้

### F1 — ย้าย REALITY ไป port 443 + ซ่อน agent API  `[แก้ R1 + R2]`
| ขั้นตอน | ผล |
|---|---|
| ย้าย xray REALITY → **443** | "bing" อยู่บนพอร์ตปกติ |
| ย้าย nginx/agent API → พอร์ตสูง (เช่น 15443) | |
| **firewall ให้เข้าได้เฉพาะ IP ของ BE_PROXY** (23.111.14.63) | API หายจากสายตาคนสแกนทั้งหมด |
| แก้ `server.url` ใน master DB ให้มีพอร์ตใหม่ | BE ยังคุย agent ได้เหมือนเดิม |

**ความเสี่ยง: ต่ำ** (ทำบน node ที่ไม่มี user ก่อน) · **ผลตอบแทน: สูง**

### F2 — เลิกยืมหน้า bing ใช้เว็บ decoy ของตัวเอง  `[แก้ R3 ถอนรากถอนโคน]`
```
เดิม:  SNI = www.bing.com  → DNS ชี้ Microsoft  แต่ IP เป็น Contabo   ← ขัดกัน
ใหม่:  SNI = โดเมนเราเอง   → DNS ชี้ IP เครื่องนี้เป๊ะ                 ← ไม่มีอะไรขัดกัน
```
```jsonc
"realitySettings": {
  "dest": "127.0.0.1:443",                 // nginx ที่เสิร์ฟเว็บ decoy จริงบนเครื่องเดียวกัน
  "serverNames": ["<โดเมนกลางๆ ของเรา>"],   // ห้ามมีคำว่า vpn / xray / proxy
  "privateKey": "...", "shortIds": ["..."]
}
```
| | ยืม bing (ตอนนี้) | ใช้เว็บตัวเอง |
|---|---|---|
| DNS ↔ IP | ❌ ขัดกัน | ✅ ตรงเป๊ะ |
| cert | ของ Microsoft (ยืมมา) | ของเราเอง ถูกต้องตามชื่อ |
| probe แล้วเจอ | Bing แต่ IP ผิดที่ | เว็บเล็กๆ บน VPS = **เรื่องปกติมาก** |
| เรื่องที่คนตรวจเห็น | "Contabo แอบอ้างเป็น Microsoft" 🚩 | "คนเช่า VPS ทำเว็บของตัวเอง" ✓ |

**ต้องเตรียม:** โดเมนชื่อกลางๆ + เว็บ decoy ที่ดูมีชีวิต (ไม่ใช่หน้าว่าง/หน้า default nginx) + cert LE

### F3 — ลด pattern  `[แก้ R4]`
- ถ้าทำ F2 แล้ว → เลือก decoy เป็นเว็บประเภทที่ **ต่อยาว/โหลดหนักเป็นเรื่องปกติ** (สตรีมวิดีโอ · คลาวด์เก็บไฟล์ · เว็บแอป WebSocket) → 8 ชม. + หลายกิกะกลายเป็นพฤติกรรมสมเหตุสมผล
- **สุ่มค่า keepalive** ใน `SingBoxConfig.cs` (ปัจจุบัน fix 25s) → สุ่มช่วง 20-40 วิ ต่อ session
- Vision ที่ใช้อยู่มี padding กลบขนาดแพ็กเก็ตให้แล้ว ✓ (ไม่ต้องทำเพิ่ม)

### F4 — ชื่อโดเมน + Certificate Transparency  `[แก้ R1 ส่วนที่หลุดสาธารณะ]`
- node ใหม่: เลิกใช้ชื่อที่มี `vpn` / `xray` / `proxy`
- ออก cert เป็น **wildcard `*.domain.com`** แทนชื่อเฉพาะ → ชื่อ node แต่ละตัวไม่โผล่ใน CT log
  (ตรวจแล้ว: `*.route-node.com` มี wildcard อยู่ในระบบ แต่ node ยังใช้ cert ชื่อเฉพาะกันอยู่ เช่น SG6 = `DNS:sg6-vpn.route-node.com`)

---

## 4. ผลที่จะได้

| | ตอนนี้ | +F1 | +F1+F2 | +ทั้งหมด |
|---|---|---|---|---|
| ระดับความเนียน | **8/10** | 8.5/10 | **9.5/10** | 9.5/10 + ทนการวิเคราะห์ระยะยาว |

**ลำดับที่แนะนำ:** F1 → F4 (ทำได้เลย ไม่ต้องเตรียมอะไร) → F2 (ต้องเตรียมโดเมน+เว็บ decoy) → F3

---

## 5. วิธีวัดผลซ้ำ (ใช้ตรวจหลังแก้ทุกครั้ง)

```bash
# 1) probe แบบคนสงสัย — ต้องได้เว็บจริงกลับมา ไม่ใช่ความเงียบ
curl --resolve <SNI>:443:<NODE_IP> https://<SNI>:443/ -o /tmp/p.html -w "%{http_code} %{size_download}\n"

# 2) cert ที่โชว์ — ต้องสมเหตุสมผลกับ SNI
openssl s_client -connect <NODE_IP>:443 -servername <SNI> </dev/null \
  | openssl x509 -noout -subject -issuer

# 3) เครื่องมีอะไรโผล่ให้เห็นบ้าง (ต้องไม่มี API/ชื่อ vpn)
curl -sk -o /dev/null -w "%{http_code}\n" https://<NODE_DOMAIN>/

# 4) ชื่อ node หลุด CT log ไหม
curl -s "https://crt.sh/?q=<domain>&output=json" | node -e '...'

# 5) dest ยังเป็น ECDSA อยู่ไหม (ถ้าเปลี่ยนเป็น RSA ใหญ่ = REALITY พัง)
openssl s_client -connect <DEST>:443 -servername <DEST> -tls1_3 </dev/null \
  | openssl x509 -noout -text | grep "Signature Algorithm"
```

---

## 6. ข้อควรระวัง

- **ทำทีละ node เสมอ** (กฎเหล็กใน [UPDATE-PLAN.md](UPDATE-PLAN.md)) — เริ่มที่ SG6 ซึ่งไม่มี user
- **F1 เปลี่ยนพอร์ต = ต้องแก้ `server.url` ใน master DB ด้วย** ไม่งั้น BE คุย agent ไม่ได้ → user ทั้ง node ต่อไม่ได้
- **F2 เปลี่ยน `serverNames` = client ต้องส่ง SNI ใหม่** → URL ที่ agent ออกให้ต้องเปลี่ยนตาม (`REALITY_SNI` ใน `.env`) และ client เก่าที่ถือ URL เดิมจะต่อไม่ได้จนกว่าจะ refresh
- **dest ต้องเป็น cert ECDSA เท่านั้น** — ถ้าเปลี่ยนไปใช้ dest ที่เป็น RSA cert ใหญ่ REALITY จะพังทันที (สาเหตุเดิมที่ www.microsoft.com ใช้ไม่ได้) · dest สำรองที่ตรวจแล้วใช้ได้: `www.cloudflare.com` · `gateway.icloud.com`
- อย่าลืมว่า **การพรางไม่ช่วยเรื่องยึดเครื่อง** — นั่นต้องใช้ multi-hop (item #4 ของแผน privacy)
