/**
 * Central, env-driven Xray instance paths / addresses.
 *
 * Every default here reproduces the original single-instance behaviour exactly,
 * so an existing deploy that sets none of these env vars behaves identically to
 * before. A SECOND agent instance on the same machine (e.g. SG4 running beside
 * SG2) overrides them so it drives its OWN xray (own config, cert, gRPC API,
 * systemd unit, listen address, egress IP) without ever touching the first.
 *
 *   XRAY_CONFIG_PATH   /etc/xray/config.json        → e.g. /etc/xray-sg4/config.json
 *   XRAY_CERT_FILE     /etc/xray/cert.pem           → e.g. /etc/xray-sg4/cert.pem
 *   XRAY_KEY_FILE      /etc/xray/private.key        → e.g. /etc/xray-sg4/private.key
 *   XRAY_API_ADDR      127.0.0.1:10085              → e.g. 127.0.0.1:10086
 *   XRAY_API_PORT      (derived from XRAY_API_ADDR) → e.g. 10086
 *   XRAY_SERVICE_NAME  xray                         → e.g. xray-sg4
 *   XRAY_LISTEN        0.0.0.0                       → e.g. 217.216.108.107 (bind 2nd IP only)
 *   XRAY_SENDTHROUGH   (unset = OS default source)  → e.g. 217.216.108.107 (egress via 2nd IP)
 */

export const XRAY_CONFIG_PATH =
  process.env.XRAY_CONFIG_PATH || "/etc/xray/config.json";

export const XRAY_CERT_FILE =
  process.env.XRAY_CERT_FILE || "/etc/xray/cert.pem";

export const XRAY_KEY_FILE =
  process.env.XRAY_KEY_FILE || "/etc/xray/private.key";

export const XRAY_API_ADDR =
  process.env.XRAY_API_ADDR || "127.0.0.1:10085";

export const XRAY_API_PORT = Number(
  process.env.XRAY_API_PORT || XRAY_API_ADDR.split(":")[1] || "10085"
);

export const XRAY_SERVICE_NAME =
  process.env.XRAY_SERVICE_NAME || "xray";

export const XRAY_LISTEN =
  process.env.XRAY_LISTEN || "0.0.0.0";

// "" means: do not set sendThrough (xray uses the OS default source IP).
export const XRAY_SENDTHROUGH = process.env.XRAY_SENDTHROUGH || "";

/**
 * VLESS+REALITY (obfuscation). When REALITY_ENABLE is set this node's inbound
 * uses `security: "reality"` instead of TLS — the handshake mimics a real visit
 * to REALITY_SNI (e.g. www.bing.com) so ISP/DPI can't fingerprint it as a VPN.
 * The share URL switches to security=reality with pbk/sid/fp/flow accordingly.
 *
 * Unset on every normal node → identical VLESS+TLS behaviour as before. Only a
 * node whose .env sets these runs REALITY (currently SG6, the pilot).
 *
 *   REALITY_ENABLE       "1"/"true" to turn REALITY on for this node
 *   REALITY_PRIVATE_KEY  xray x25519 private key (server side — inbound only)
 *   REALITY_PUBLIC_KEY   matching public key (client side — goes in the URL)
 *   REALITY_SHORT_ID     shortId (openssl rand -hex 8); same value client+server
 *   REALITY_DEST         steal-handshake target, host:443 (ECDSA cert! e.g. www.bing.com:443)
 *   REALITY_SNI          serverName the client sends (must match DEST's cert)
 *   REALITY_FINGERPRINT  uTLS fingerprint (default chrome)
 *   REALITY_FLOW         VLESS flow (default xtls-rprx-vision)
 */
export const REALITY_ENABLE =
  ["1", "true", "yes"].includes((process.env.REALITY_ENABLE || "").toLowerCase());

export const REALITY_PRIVATE_KEY = process.env.REALITY_PRIVATE_KEY || "";
export const REALITY_PUBLIC_KEY = process.env.REALITY_PUBLIC_KEY || "";
export const REALITY_SHORT_ID = process.env.REALITY_SHORT_ID || "";
export const REALITY_DEST = process.env.REALITY_DEST || "www.bing.com:443";
export const REALITY_SNI = process.env.REALITY_SNI || "www.bing.com";
export const REALITY_FINGERPRINT = process.env.REALITY_FINGERPRINT || "chrome";
export const REALITY_FLOW = process.env.REALITY_FLOW || "xtls-rprx-vision";
