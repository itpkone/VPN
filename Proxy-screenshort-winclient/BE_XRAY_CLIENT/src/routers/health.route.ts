import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { execSync } from "child_process";
import fs from "fs";
import mongoose from "mongoose";
import net from "net";
import { getServerPort } from "../utils/runtime-config";
import { XRAY_CERT_FILE as CERT_FILE, XRAY_SERVICE_NAME, XRAY_LISTEN } from "../utils/xray-paths";

function runOut(cmd: string, timeoutMs = 2000): string | null {
  try {
    return execSync(cmd, { stdio: "pipe", timeout: timeoutMs }).toString().trim();
  } catch {
    return null;
  }
}

/** Check if TCP port accepts connection (used to verify xray listen) */
function tcpPing(host: string, port: number, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    const done = (ok: boolean) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false));
    sock.once("error", () => done(false));
    sock.connect(port, host);
  });
}

/** Parse PEM cert expiry using openssl (falls back to null) */
function certExpiryDays(): number | null {
  if (!fs.existsSync(CERT_FILE)) return null;
  const out = runOut(`openssl x509 -enddate -noout -in ${CERT_FILE}`);
  if (!out) return null;
  const m = out.match(/notAfter=(.+)$/);
  if (!m) return null;
  const exp = new Date(m[1]).getTime();
  if (isNaN(exp)) return null;
  return Math.floor((exp - Date.now()) / (1000 * 60 * 60 * 24));
}

/** Disk usage of / (percent used) */
function diskUsedPct(): number | null {
  const out = runOut("df -P / | awk 'NR==2 {print $5}'");
  if (!out) return null;
  const n = parseInt(out.replace("%", ""), 10);
  return isNaN(n) ? null : n;
}

/**
 * RAM info from /proc/meminfo (kB → MB).
 *  used = total - available  (treats cache/buffers as free, like `free -h`)
 */
function ramInfo(): { used_mb: number; total_mb: number; pct: number } | null {
  try {
    const txt = fs.readFileSync("/proc/meminfo", "utf8");
    const total = parseInt(txt.match(/MemTotal:\s+(\d+)/)?.[1] ?? "0", 10);
    const avail = parseInt(txt.match(/MemAvailable:\s+(\d+)/)?.[1] ?? "0", 10);
    if (!total) return null;
    const used = total - avail;
    return {
      used_mb: Math.round(used / 1024),
      total_mb: Math.round(total / 1024),
      pct: Math.round((used / total) * 100),
    };
  } catch {
    return null;
  }
}

/**
 * CPU usage from /proc/stat (aggregate).
 * `cpu  user nice system idle iowait irq softirq steal ...`
 * usage% = 1 - (idle+iowait delta) / (total delta)
 *
 * Stateful: we keep the previous snapshot in module scope so each /health
 * call returns the avg utilization since the last call. First call returns
 * null (no baseline).
 */
let prevCpu: { idle: number; total: number } | null = null;
function cpuUsedPct(): number | null {
  try {
    const line = fs.readFileSync("/proc/stat", "utf8").split("\n")[0]; // "cpu  ..."
    const cols = line.trim().split(/\s+/).slice(1).map((n) => parseInt(n, 10));
    const idle = (cols[3] || 0) + (cols[4] || 0); // idle + iowait
    const total = cols.reduce((a, b) => a + (b || 0), 0);
    let pct: number | null = null;
    if (prevCpu) {
      const dIdle = idle - prevCpu.idle;
      const dTotal = total - prevCpu.total;
      if (dTotal > 0) pct = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
    }
    prevCpu = { idle, total };
    return pct;
  } catch {
    return null;
  }
}

/**
 * Network throughput from /proc/net/dev — sums RX/TX bytes across all
 * non-loopback, non-virtual interfaces, then computes bytes/sec since last
 * call (stateful, same pattern as cpuUsedPct).
 *
 * Returns rate in bytes per second; FE converts to Mbps for display.
 */
let prevNet: { rx: number; tx: number; ts: number } | null = null;
function netRate(): { rx_bps: number; tx_bps: number } | null {
  try {
    const lines = fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2);
    let rx = 0, tx = 0;
    for (const ln of lines) {
      const m = ln.trim().match(/^([^\s:]+):\s*(.+)$/);
      if (!m) continue;
      const iface = m[1];
      // Skip loopback + common virtual ifaces; keep eth*/ens*/eno*/wl*/etc.
      if (iface === "lo" || /^(docker|veth|br-|virbr|tun|tap|wg)/.test(iface)) continue;
      const fields = m[2].trim().split(/\s+/).map((n) => parseInt(n, 10));
      rx += fields[0] || 0; // bytes received
      tx += fields[8] || 0; // bytes transmitted
    }
    const now = Date.now();
    let result: { rx_bps: number; tx_bps: number } | null = null;
    if (prevNet) {
      const dt = (now - prevNet.ts) / 1000;
      if (dt > 0) {
        result = {
          rx_bps: Math.max(0, Math.round((rx - prevNet.rx) / dt)),
          tx_bps: Math.max(0, Math.round((tx - prevNet.tx) / dt)),
        };
      }
    }
    prevNet = { rx, tx, ts: now };
    return result;
  } catch {
    return null;
  }
}

/**
 * Active count from `ss`.
 *
 * `ss -Htn state established '( sport = :PORT )'` lines look like:
 *   0   0   [::ffff:1.2.3.4]:8443   [::ffff:5.6.7.8]:54321
 *   ^recvq ^sendq ^local           ^peer
 * (with -H state column is also dropped, so peer is column 4 / index 3)
 *
 * IPv6 is wrapped in brackets. IPv4 over dual-stack appears as ::ffff:A.B.C.D.
 *
 * Returns:
 *   - users: unique peer IPs (one real client = 1, even if it has 50 TCP sessions)
 *   - connections: raw TCP session count (kept for debugging)
 *
 * Why unique IP, not raw conns? Each VLESS client multiplexes many TCP
 * sessions (one per HTTP request its TUN proxies through), so counting raw
 * sockets hugely overstates "active users". One source IP ≈ one human.
 */
function activeXrayCounts(
  port: number
): { users: number | null; connections: number | null } {
  const raw = runOut(
    `ss -Htn state established '( sport = :${port} )' 2>/dev/null`
  );
  if (raw === null) return { users: null, connections: null };
  const lines = raw.split("\n").filter((l) => l.trim().length > 0);
  const ips = new Set<string>();
  for (const line of lines) {
    const cols = line.trim().split(/\s+/);
    // Peer is the LAST column; safer than fixed index in case ss adds columns.
    const peer = cols[cols.length - 1];
    if (!peer) continue;
    let ip: string;
    if (peer.startsWith("[")) {
      const close = peer.indexOf("]");
      ip = close > 0 ? peer.slice(1, close) : peer;
    } else {
      const lastColon = peer.lastIndexOf(":");
      ip = lastColon > 0 ? peer.slice(0, lastColon) : peer;
    }
    // Normalize IPv4-mapped IPv6 (::ffff:A.B.C.D) to plain IPv4
    const v4mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4mapped) ip = v4mapped[1];
    if (ip) ips.add(ip);
  }
  return { users: ips.size, connections: lines.length };
}

export default async function (app: FastifyInstance) {
  app.get("/health", async (_req: FastifyRequest, reply: FastifyReply) => {
    const port = Number(getServerPort());

    const [xrayService, xrayListen, mongoOk] = await Promise.all([
      Promise.resolve(runOut(`systemctl is-active ${XRAY_SERVICE_NAME}`) === "active"),
      // Ping the address xray actually binds to. When XRAY_LISTEN is a specific
      // IP (e.g. a 2nd IP on a multi-homed host) 127.0.0.1 would refuse.
      tcpPing(XRAY_LISTEN === "0.0.0.0" ? "127.0.0.1" : XRAY_LISTEN, port),
      Promise.resolve(mongoose.connection.readyState === 1),
    ]);

    const expiryDays = certExpiryDays();
    const disk = diskUsedPct();
    const { users: activeUsers, connections: activeConns } =
      activeXrayCounts(port);
    const cpuPct = cpuUsedPct();
    const ram = ramInfo();
    const net = netRate();

    // Determine overall status
    const checks = {
      api: true,
      xray_service: xrayService,
      xray_listen: xrayListen,
      mongodb: mongoOk,
      tls_cert: expiryDays === null ? null : expiryDays > 7,
      disk: disk === null ? null : disk < 90,
    };

    const failed = Object.entries(checks).filter(([_, v]) => v === false);
    const degraded = expiryDays !== null && expiryDays <= 30;

    const status =
      failed.length > 0 ? "unhealthy" : degraded ? "degraded" : "ok";

    const code = status === "unhealthy" ? 503 : 200;

    reply.code(code).send({
      status,
      // Backward-compat field for Admin FE (expects "xray": "running"|"stopped")
      xray: xrayService && xrayListen ? "running" : "stopped",
      // Unique client IPs currently connected = "users using this server now"
      active_users: activeUsers,
      // Raw TCP session count (each user opens many) — kept for debugging
      active_connections: activeConns,
      // System stats for Dashboard tile footer
      // cpu_pct: null on first call (no baseline yet); ram always present.
      // net rates are bytes/sec since the previous /health call from this process.
      cpu_pct: cpuPct,
      ram_used_mb: ram?.used_mb ?? null,
      ram_total_mb: ram?.total_mb ?? null,
      ram_pct: ram?.pct ?? null,
      net_rx_bps: net?.rx_bps ?? null,
      net_tx_bps: net?.tx_bps ?? null,
      checks,
      details: {
        xray_port: port,
        tls_cert_expires_in_days: expiryDays,
        disk_used_pct: disk,
        mongo_state: mongoose.connection.readyState,
        active_users: activeUsers,
        active_connections: activeConns,
        cpu_pct: cpuPct,
        ram,
        net,
      },
      failed: failed.map(([k]) => k),
    });
  });

  // Liveness only — for k8s/systemd
  app.get("/health/live", async (_req, reply) => {
    reply.send({ status: "ok" });
  });
}
