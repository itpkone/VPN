# Programs that break Win_client

เฉพาะที่ **แน่นอน** ว่าทำให้ sing-box TUN ของ Win_client ทำงานไม่ได้

---

## [RED] VPN/Tunnel อื่น — TUN/TAP ทับ route ของ sing-box

```
1. Cloudflare WARP
2. Hola VPN
3. Hotspot Shield
4. Psiphon
5. NordVPN
6. ExpressVPN
7. ProtonVPN
8. Windscribe
9. TunnelBear
10. Mullvad VPN
11. OpenVPN (standalone)
12. WireGuard (standalone app)
13. SoftEther VPN Client
```

## [RED] Virtual Network — Virtual adapter conflict

```
14. ZeroTier One
15. Tailscale
```

## [RED] Proxy Engine คู่แข่ง — มี TUN/local proxy ทับกัน

```
16. V2rayN
17. V2rayNG
18. Clash
19. Clash for Windows
20. Qv2ray
21. Shadowsocks (sing-tun mode)
```

## [RED] Force-Proxy Tools — บังคับทุก TCP ผ่าน SOCKS/HTTP

```
22. Proxifier
23. SocksCap64
24. ProxyCap
```

## [RED] Antivirus ที่ทำ TLS Inspection — break VLESS handshake

```
25. Kaspersky Internet Security
26. ESET Smart Security
27. Bitdefender Total Security
28. Comodo Internet Security
```

## [RED] WFP Filter AV — drop VLESS packet สุ่ม

```
29. RAV Endpoint Protection
30. 360 Total Security
31. Baidu Antivirus / PC Faster
32. Tencent PC Manager
33. Segurazo / SAntivirus
```

---

## Priority ลำดับถอน (ถ้าเจอหลายตัว)

1. Cloudflare WARP
2. Tailscale / ZeroTier / WireGuard (standalone)
3. V2rayN / Clash / Shadowsocks
4. Kaspersky / ESET / Bitdefender (TLS inspection)
5. RAV Endpoint / 360 Total Security
6. Proxifier / SocksCap64

---

## Command ตรวจเร็ว (PowerShell Admin)

### ดู TUN/TAP/Virtual adapter ที่ขัดกับ OKProxy-TUN

```powershell
Get-NetAdapter | Where-Object {
  $_.InterfaceDescription -match "TAP|TUN|Wintun|WireGuard|Virtual|ProtonVPN|NordLynx|ExpressVPN|Cloudflare|Tailscale|ZeroTier"
  -and $_.Name -ne "OKProxy-TUN"
} | Format-Table Name,InterfaceDescription,Status
```

### ดู WFP filter drivers (AV ที่ hook network)

```powershell
Get-WindowsDriver -Online | Where-Object {
  $_.ProviderName -match "Reason|Qihoo|360|Kaspersky|ESET|Bitdefender|Comodo"
} | Format-Table OriginalFileName,ProviderName
```

### ดู process ที่ listen port แบบน่าสงสัย (SOCKS 1080, HTTP proxy 8080/7890/10809)

```powershell
Get-NetTCPConnection -State Listen -LocalPort 1080,7890,8080,8118,10808,10809 -ErrorAction SilentlyContinue |
  Select LocalPort,OwningProcess,@{N="Process";E={(Get-Process -Id $_.OwningProcess -EA 0).ProcessName}}
```
