# Scaling OK-Proxy → 1000+ users / 50+ nodes

**Status:** planning · **Approach:** incremental, grounded in the current codebase (no rewrite).

> **Hard rule:** do **not** touch the VPN data plane — sing-box client config
> (`Win_client/.../Services/SingBoxConfig.cs`, `SingBoxService.cs`) or xray-core.
> It is stable and, at this scale, is **not** the bottleneck.

---

## TL;DR

- **xray nodes:** 1000 ÷ 50 = **~20 users/node** → trivial. xray-core handles
  thousands/node. No data-plane change needed.
- **User add/remove** already applies live via xray gRPC **without restart**
  ([`BE_XRAY_CLIENT/src/services/xray.service.ts:262-310`](BE_XRAY_CLIENT/src/services/xray.service.ts#L262-L310)).
- **The bottleneck is the control plane:** a single BE_PROXY Node process
  ([`BE_PROXY/src/server.ts:14`](BE_PROXY/src/server.ts#L14)) that also absorbs the
  **screenshot upload firehose**.

---

## Load math @ 1000 users / 50 nodes

| Path | Rate | Where it lands |
|------|------|----------------|
| Screenshot upload (every 10 s) | ~**100 uploads/s** (multipart JPEGs, ≤10 MB each) | single BE_PROXY process → R2 PUT + Mongo insert |
| `/users/check-user` polls | 1× per client per poll | each poll triggers `syncUserToXray` fan-out to a node |
| xray VLESS data | ~20 sessions/node | xray-core (fine) |

---

## Bottlenecks (ranked)

### 1. 🔴 Screenshot firehose — the real killer
100 uploads/s of images through one Node process; each buffered up to 10 MB in
memory, then R2 PUT + Mongo insert.
- Client interval is server-controlled via `/setting/getsetting`
  ([`ScreenshotService.cs:23`](Win_client/MyProxyApp.Gui/Services/ScreenshotService.cs#L23),
  refreshed every 10 min).
- Mongo TTL is **45 days** ([`userScreen.model.ts:59`](BE_PROXY/src/models/userScreen.model.ts#L59))
  → at 100 inserts/s ≈ **~389 M docs**.

### 2. 🔴 BE_PROXY is a single process
One Fastify instance, PM2 runs one process → uses **1 CPU core**.
`logger: true` ([`server.ts:14`](BE_PROXY/src/server.ts#L14)) logs every request.

### 3. 🔴 `check-user` re-syncs xray on every poll
[`user.controller.ts:350`](BE_PROXY/src/controllers/user.controller.ts#L350) calls
`syncUserToXray` (config.json write + gRPC) on every poll, re-adding an
already-present user → redundant fan-out across 50 nodes.

### 4. 🟠 MongoDB single instance
Local single `mongod` ([`How-to-deploy`](How-to-deploy)) carries screenshot writes
+ operational data. Indexes are fine
([`userScreen.model.ts`](BE_PROXY/src/models/userScreen.model.ts): `username`,
`{username,createdAt}`, TTL).

### 5. 🟠 Static per-group server assignment + IP rate-limit
user → group → `group.server` ([`user.controller.ts:299`](BE_PROXY/src/controllers/user.controller.ts#L299));
no auto load-balancing → uneven node load if groups are lumpy.
Rate limit is **300/min per IP** ([`server.ts:42`](BE_PROXY/src/server.ts#L42)),
in-memory ([`middlewares/rateLimit.ts:6`](BE_PROXY/src/middlewares/rateLimit.ts#L6))
→ many users behind one office NAT can collectively throttle.

---

## Plan (cheapest → biggest)

| # | Action | Risk | Payoff |
|---|--------|------|--------|
| 1 | Bump screenshot interval 10 → 30–60 s (via `/setting`); shorten UserScreen TTL 45 → 14 days; set prod log level to `warn` | 🟢 config only | 3–6× less load, immediately |
| 2 | Skip redundant `syncUserToXray` on `check-user` (cache "user X synced on node Y"); rate-limit by user/token, not just IP | 🟢 small code | Cuts cross-service fan-out |
| 3 | PM2 cluster (`-i max`) **or** nginx-LB'd BE_PROXY instances + **Redis**-backed rate limit; MongoDB **replica set** | 🟠 infra | True horizontal scale |
| 4 | Screenshot upload → **presigned direct-to-R2** (client → R2; BE stores only metadata) | 🔵 larger | Removes image bytes from BE_PROXY entirely |

---

## What NOT to touch
- sing-box client config / routing / MTU / bootstrap DNS.
- xray-core data plane. 20 users/node is trivial.

## Definition of done (per step)
- **#1:** BE_PROXY CPU + Mongo write rate drop measurably at same user count.
- **#2:** node gRPC call volume no longer scales with poll frequency.
- **#3:** BE_PROXY survives instance loss; rate limit shared across instances.
- **#4:** BE_PROXY memory flat regardless of screenshot volume.
