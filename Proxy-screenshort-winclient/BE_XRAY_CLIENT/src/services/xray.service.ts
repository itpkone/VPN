import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { IUser, UserModel } from "../models/user.model";
import { BlocklistModel } from "../models/blocklist.model";
import { getServerPort } from "../utils/runtime-config";
import { logger } from "../utils/logger";
import {
  XRAY_CONFIG_PATH,
  XRAY_CERT_FILE,
  XRAY_KEY_FILE,
  XRAY_API_ADDR,
  XRAY_API_PORT,
  XRAY_SERVICE_NAME,
  XRAY_LISTEN,
  XRAY_SENDTHROUGH,
  REALITY_ENABLE,
  REALITY_PRIVATE_KEY,
  REALITY_SHORT_ID,
  REALITY_DEST,
  REALITY_SNI,
  REALITY_FLOW,
} from "../utils/xray-paths";

const XRAY_BIN = "/usr/local/bin/xray";
const XRAY_CONFIG = XRAY_CONFIG_PATH;
const XRAY_DIR = path.dirname(XRAY_CONFIG_PATH);
const CERT_FILE = XRAY_CERT_FILE;
const KEY_FILE = XRAY_KEY_FILE;
const INBOUND_TAG = "vless-in";
const API_TAG = "api";
const API_INBOUND_TAG = "api-in";
const API_SERVER = XRAY_API_ADDR;

// Serialize all write operations to avoid concurrent config writes / API calls racing.
let writeLock: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeLock.then(fn, fn);
  writeLock = run.catch(() => {}); // swallow in chain to prevent poisoning
  return run;
}

interface XrayClient {
  id: string;
  email: string;
  flow?: string;
}

/**
 * Build Xray config.json from current DB state:
 * - VLESS + TCP + TLS inbound on :<port>
 * - Clients populated from UserModel (uuid + email=user)
 * - Routing rules block domains from BlocklistModel
 */
export async function buildXrayConfig() {
  const users = await UserModel.find({}, { _id: 0, user: 1, uuid: 1 }).lean();
  const blocklistDoc = await BlocklistModel.findOne().lean();
  const blockedDomains = blocklistDoc?.domains || [];
  const port = Number(getServerPort());

  // Defensive case-insensitive dedup by `user`. Xray's VLESS inbound compares
  // the `email` field case-insensitively and refuses to start with
  //   "proxy/vless: User X already exists"
  // if the clients array contains e.g. both "Henry" and "henry". MongoDB's
  // unique index on `user` is case-sensitive, so both CAN coexist in the DB
  // (admin adding the same name in different cases, partial migrations, etc.).
  // We keep the first occurrence in find-order (oldest insert by default).
  const seen = new Set<string>();
  const dedupedUsers: typeof users = [];
  let droppedDupes = 0;
  for (const u of users) {
    const key = String(u.user).toLowerCase();
    if (seen.has(key)) {
      droppedDupes++;
      continue;
    }
    seen.add(key);
    dedupedUsers.push(u);
  }
  if (droppedDupes > 0) {
    logger.warn(
      { droppedDupes, totalBefore: users.length, totalAfter: dedupedUsers.length },
      "buildXrayConfig: dropped case-insensitive duplicate users to prevent Xray startup crash"
    );
  }

  // REALITY requires the VLESS flow (xtls-rprx-vision) on every client entry;
  // plain TLS leaves it empty. Must match the flow the client sends.
  const clientFlow = REALITY_ENABLE ? REALITY_FLOW : "";
  const clients: XrayClient[] = dedupedUsers.map((u) => ({
    id: String(u.uuid),
    email: String(u.user),
    flow: clientFlow,
  }));

  const routingRules: any[] = [];
  if (blockedDomains.length > 0) {
    routingRules.push({
      type: "field",
      outboundTag: "blocked",
      domain: blockedDomains.map((d) => `domain:${d}`),
    });
  }

  return {
    log: { loglevel: "warning" },
    // gRPC API for zero-downtime user/rule updates (HandlerService + RoutingService)
    api: {
      tag: API_TAG,
      services: ["HandlerService", "RoutingService", "LoggerService"],
    },
    inbounds: [
      // API inbound — localhost only, routed to "api" outbound via rule below
      {
        tag: API_INBOUND_TAG,
        listen: "127.0.0.1",
        port: XRAY_API_PORT,
        protocol: "dokodemo-door",
        settings: { address: "127.0.0.1" },
      },
      {
        tag: INBOUND_TAG,
        listen: XRAY_LISTEN,
        port,
        protocol: "vless",
        settings: {
          clients,
          decryption: "none",
        },
        // REALITY (obfuscation) when enabled for this node, else legacy VLESS+TLS.
        // REALITY steals the TLS handshake of REALITY_DEST so the connection looks
        // like a normal visit to REALITY_SNI (e.g. www.bing.com) — DEST must serve
        // a small ECDSA cert or the handshake relay overflows and fails.
        streamSettings: REALITY_ENABLE
          ? {
              network: "tcp",
              security: "reality",
              realitySettings: {
                show: false,
                dest: REALITY_DEST,
                xver: 0,
                serverNames: [REALITY_SNI],
                privateKey: REALITY_PRIVATE_KEY,
                shortIds: [REALITY_SHORT_ID],
              },
            }
          : {
              network: "tcp",
              security: "tls",
              tlsSettings: {
                alpn: ["h2", "http/1.1"],
                certificates: [
                  { certificateFile: CERT_FILE, keyFile: KEY_FILE },
                ],
              },
            },
        // Sniff incoming connections so domain-based routing rules work even
        // when the VLESS client (sing-box TUN) sends a raw IP as the destination.
        // Without this, Xray only sees `tcp:1.2.3.4:443` and cannot match
        // `domain:youtube.com` — blocklist would silently bypass for every
        // sing-box client. destOverride rewrites the connection destination
        // using the sniffed SNI/Host so routing and logs show the real hostname.
        sniffing: {
          enabled: true,
          destOverride: ["http", "tls", "quic"],
          routeOnly: false,
        },
      },
    ],
    outbounds: [
      // Direct outbound — controls how Xray resolves destination hostnames
      // when forwarding user traffic to the public internet.
      //
      // FREEDOM_DOMAIN_STRATEGY (env, optional):
      //   unset / AsIs  → let the OS decide (default; matches pre-env behavior)
      //   UseIPv4       → force IPv4-only egress
      //   UseIPv6       → force IPv6-only egress (fails for IPv4-only hosts)
      //   PreferIPv4    → prefer IPv4, fall back to IPv6
      //   PreferIPv6    → prefer IPv6, fall back to IPv4 (use on dual-stack VPS
      //                   when admin wants IPv6 egress for geo-tests or to
      //                   exercise the IPv6 path)
      //
      // Set per-server in /home/xray_be/.env; takes effect on next
      // buildXrayConfig call (any user add/remove, or manual restart).
      {
        tag: "direct",
        protocol: "freedom",
        // Egress source IP — set XRAY_SENDTHROUGH on multi-IP hosts so this
        // instance's user traffic exits via a specific address (e.g. the 2nd IP).
        ...(XRAY_SENDTHROUGH ? { sendThrough: XRAY_SENDTHROUGH } : {}),
        ...(process.env.FREEDOM_DOMAIN_STRATEGY
          ? { settings: { domainStrategy: process.env.FREEDOM_DOMAIN_STRATEGY } }
          : {}),
      },
      { tag: "blocked", protocol: "blackhole" },
    ],
    routing: {
      // IPIfNonMatch: after domain rules miss, fall back to resolving IP so
      // any domain rule can also catch by resolved IP. Works well with sniffing.
      domainStrategy: "IPIfNonMatch",
      rules: [
        // Route API inbound → API outbound (required for gRPC to work)
        { type: "field", inboundTag: [API_INBOUND_TAG], outboundTag: API_TAG },
        ...routingRules,
      ],
    },
  };
}

/** Write config.json only (no restart). Used during install before systemd unit exists. */
export async function writeXrayConfig() {
  if (!fs.existsSync(XRAY_DIR)) {
    fs.mkdirSync(XRAY_DIR, { recursive: true });
  }
  const cfg = await buildXrayConfig();
  const vlessInbound: any = cfg.inbounds.find((i: any) => i.tag === INBOUND_TAG);
  fs.writeFileSync(XRAY_CONFIG, JSON.stringify(cfg, null, 2), "utf8");
  return { cfg, userCount: vlessInbound?.settings?.clients?.length ?? 0 };
}

function systemdXrayExists(): boolean {
  try {
    execSync(`systemctl list-unit-files ${XRAY_SERVICE_NAME}.service --no-legend`, { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Full config rewrite + systemctl restart (causes 1-2s downtime — ALL clients reconnect).
 * Use only when structural changes are made (api block added, port changed, TLS rotated).
 */
export async function applyXrayConfigFullRestart() {
  const { userCount } = await writeXrayConfig();

  if (!systemdXrayExists()) {
    logger.info({ userCount }, "Xray config written — service not installed, skipping restart");
    return;
  }

  execSync(`systemctl restart ${XRAY_SERVICE_NAME}`, { stdio: "pipe", timeout: 15_000 });
  logger.info({ userCount, method: "full_restart" }, "Xray config applied");
}

/** Back-compat alias — prefer applyXrayConfigFullRestart() for clarity */
export const applyXrayConfig = applyXrayConfigFullRestart;

// ─── gRPC API operations (zero-downtime) ──────────────────────────────────

function xrayApi(args: string): void {
  execSync(`${XRAY_BIN} api ${args} --server=${API_SERVER}`, {
    stdio: "pipe",
    timeout: 10_000,
  });
}

/**
 * Add a VLESS user via Xray HandlerService gRPC API. No restart, no downtime.
 * Throws if API is unreachable or user already exists.
 */
export function addUserViaApi(user: { user: string; uuid: string }): void {
  const payload = JSON.stringify({
    tag: INBOUND_TAG,
    users: [
      {
        email: user.user,
        level: 0,
        account: {
          "@type": "type.googleapis.com/xray.proxy.vless.Account",
          id: user.uuid,
          flow: "",
        },
      },
    ],
  });
  xrayApi(`adu '${payload}'`);
}

/** Remove a VLESS user via gRPC API. No restart. */
export function removeUserViaApi(username: string): void {
  const payload = JSON.stringify({
    tag: INBOUND_TAG,
    email: username,
  });
  xrayApi(`rmu '${payload}'`);
}

/** Check if Xray API inbound is reachable (i.e. config supports gRPC) */
function apiReachable(): boolean {
  try {
    execSync(`${XRAY_BIN} api stats --server=${API_SERVER} -reset=false`, {
      stdio: "pipe",
      timeout: 3_000,
    });
    return true;
  } catch {
    return false;
  }
}

// ─── High-level sync — API first, fallback to restart ─────────────────────

/**
 * Rewrite persistent config.json (so next restart starts from truth)
 * AND apply the delta live via gRPC. Falls back to full restart if API fails.
 *
 * Throws on failure — caller must handle (e.g. rollback DB).
 */
async function applyUserDelta(op: {
  kind: "add" | "remove" | "rotate";
  user: string;
  uuid?: string;
  oldUuid?: string;
}) {
  // Always keep config.json current (source of truth on next restart)
  await writeXrayConfig();

  if (!systemdXrayExists()) {
    logger.info({ op }, "Xray not installed — config written only");
    return;
  }

  // Fast path: gRPC live update
  if (apiReachable()) {
    try {
      if (op.kind === "add") {
        addUserViaApi({ user: op.user, uuid: op.uuid! });
      } else if (op.kind === "remove") {
        removeUserViaApi(op.user);
      } else if (op.kind === "rotate") {
        // rotate = remove old + add new (one client drops, rest stay connected)
        removeUserViaApi(op.user);
        addUserViaApi({ user: op.user, uuid: op.uuid! });
      }
      logger.info({ op: op.kind, user: op.user, method: "grpc" }, "Xray delta applied (no downtime)");
      return;
    } catch (err: any) {
      logger.warn(
        { op: op.kind, user: op.user, err: err?.message || String(err) },
        "Xray gRPC failed — falling back to full restart"
      );
    }
  } else {
    logger.warn("Xray API not reachable — using full restart");
  }

  // Slow path: full restart (1-2s downtime for all clients)
  execSync(`systemctl restart ${XRAY_SERVICE_NAME}`, { stdio: "pipe", timeout: 15_000 });
  logger.info({ op: op.kind, user: op.user, method: "full_restart" }, "Xray applied via full restart");
}

/** Sync users — retained for install/boot paths that need full rebuild */
export async function syncUsersToXray() {
  await applyXrayConfigFullRestart();
}

/** Sync blocklist — routing rules can't be updated via HandlerService, need restart */
export async function syncBlocklistToXray() {
  await applyXrayConfigFullRestart();
}

export const xrayService = {
  async getAll(): Promise<Partial<IUser>[]> {
    return UserModel.find({}, { _id: 0, user: 1, uuid: 1 }).lean();
  },

  async add(user: Omit<IUser, "createdAt" | "updatedAt">) {
    return withLock(async () => {
      const created = await UserModel.create(user);
      try {
        await applyUserDelta({ kind: "add", user: user.user, uuid: user.uuid });
      } catch (err) {
        // Rollback DB so admin knows it failed
        await UserModel.deleteOne({ _id: created._id }).catch(() => {});
        throw err;
      }
    });
  },

  async update(payload: Partial<IUser> & { user: string }) {
    return withLock(async () => {
      const { user, ...updates } = payload;
      const prev = await UserModel.findOne({ user }).lean();
      if (!prev) throw new Error(`User not found: ${user}`);

      await UserModel.updateOne({ user }, { $set: updates });
      try {
        if (updates.uuid && updates.uuid !== prev.uuid) {
          await applyUserDelta({
            kind: "rotate",
            user,
            uuid: updates.uuid,
            oldUuid: prev.uuid,
          });
        }
      } catch (err) {
        // Rollback
        await UserModel.updateOne({ user }, { $set: { uuid: prev.uuid } }).catch(() => {});
        throw err;
      }
    });
  },

  async remove(username: string) {
    return withLock(async () => {
      const prev = await UserModel.findOne({ user: username }).lean();
      if (!prev) return;

      await UserModel.deleteOne({ user: username });
      try {
        await applyUserDelta({ kind: "remove", user: username });
      } catch (err) {
        // Rollback
        await UserModel.create(prev).catch(() => {});
        throw err;
      }
    });
  },
};
