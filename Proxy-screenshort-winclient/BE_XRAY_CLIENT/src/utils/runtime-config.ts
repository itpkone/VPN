import fs from "fs";
import { logger } from "./logger";
import { XRAY_CONFIG_PATH as XRAY_CONFIG, XRAY_CERT_FILE as XRAY_CERT } from "./xray-paths";

/**
 * Runtime config — values set during /install override .env defaults.
 * On server restart, reads port from Xray config file as fallback.
 */

let _serverPort: string | null = null;
let _serverHost: string | null = null;

/** Read port from existing Xray config (survives server restart) */
function readPortFromXrayConfig(): string | null {
  try {
    if (!fs.existsSync(XRAY_CONFIG)) return null;
    const doc = JSON.parse(fs.readFileSync(XRAY_CONFIG, "utf8"));
    const inbound = (doc?.inbounds || []).find((i: any) => i?.tag === "vless-in");
    if (inbound?.port) return String(inbound.port);
  } catch {}
  return null;
}

export function setServerPort(port: number | string) {
  _serverPort = String(port);
}

export function setServerHost(host: string) {
  _serverHost = host;
}

export function getServerPort(): string {
  if (_serverPort) return _serverPort;

  const fromConfig = readPortFromXrayConfig();
  if (fromConfig) {
    _serverPort = fromConfig;
    return _serverPort;
  }

  return process.env.SERVER_PORT || "8443";
}

/**
 * Public hostname clients use to connect — prefers domain over IP.
 * Domain is required because TLS cert SAN must match.
 */
/** Read domain from certbot symlink target (/etc/xray/cert.pem -> /etc/letsencrypt/live/<domain>/fullchain.pem) */
function readDomainFromCertSymlink(): string | null {
  try {
    if (!fs.existsSync(XRAY_CERT)) return null;
    const target = fs.readlinkSync(XRAY_CERT);
    const match = target.match(/letsencrypt\/live\/([^/]+)\//);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function getServerHost(): string {
  if (_serverHost) return _serverHost;

  const fromCert = readDomainFromCertSymlink();
  if (fromCert) {
    _serverHost = fromCert;
    return _serverHost;
  }

  return process.env.SERVER_DOMAIN || process.env.SERVER_IP || "";
}

export function validateConfig() {
  const host = getServerHost();
  if (!host) {
    logger.warn(
      "[config] SERVER_DOMAIN/SERVER_IP not set — expecting admin to call POST /install with domain+port. " +
      "Until then, user endpoints that build VLESS URLs will fail."
    );
  }
  if (!process.env.SERVER_DOMAIN && process.env.SERVER_IP) {
    logger.warn(
      `[config] SERVER_DOMAIN not set — clients will connect via IP "${process.env.SERVER_IP}" which will fail TLS cert verification. Set SERVER_DOMAIN for TLS.`
    );
  }
}
