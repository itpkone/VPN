import { execSync } from "child_process";
import fs from "fs";
import { applyXrayConfig, writeXrayConfig } from "./xray.service";
import { seedBlocklistFromMaster } from "./blocklist.service";
import { setServerPort, setServerHost } from "../utils/runtime-config";
import { UserModel } from "../models/user.model";
import { logger } from "../utils/logger";
import {
  XRAY_CONFIG_PATH,
  XRAY_CERT_FILE,
  XRAY_KEY_FILE,
  XRAY_SERVICE_NAME,
} from "../utils/xray-paths";

const XRAY_BIN = "/usr/local/bin/xray";
const XRAY_DIR = "/etc/xray";
const XRAY_CONFIG = `${XRAY_DIR}/config.json`;
const XRAY_VERSION = "1.8.24";

function run(cmd: string): string {
  return execSync(cmd, { stdio: "pipe", timeout: 120_000 }).toString().trim();
}

function runNoFail(cmd: string): string | null {
  try {
    return run(cmd);
  } catch {
    return null;
  }
}

export interface InstallOptions {
  domain: string;
  email?: string;
  port?: number;
}

export interface InstallResult {
  installed: boolean;
  wasAlreadyInstalled: boolean;
  xrayVersion: string;
  tlsCert: boolean;
  serviceRunning: boolean;
  proxyAddr: string;
  protocol: string;
}

export function getXrayStatus() {
  const binaryExists = fs.existsSync(XRAY_BIN);
  let version: string | null = null;
  let serviceActive = false;

  if (binaryExists) {
    const out = runNoFail(`${XRAY_BIN} version`);
    if (out) {
      const m = out.match(/Xray\s+([\d.]+)/i);
      version = m ? m[1] : out.split("\n")[0];
    }
  }

  // Use env-driven paths (xray-paths.ts) so a 2nd agent instance on the same box
  // (e.g. TH2 beside TH, SG4 beside SG2) reports ITS OWN xray — not the primary
  // "xray" service / /etc/xray cert. Without this, /status checks the default
  // service + cert dir and a 2nd node shows a false "Service Inactive / TLS
  // Missing" whenever the primary is down (e.g. being decommissioned), even
  // though the 2nd node is healthy. /health already uses these same env paths.
  serviceActive = runNoFail(`systemctl is-active ${XRAY_SERVICE_NAME}`) === "active";

  const certExists =
    fs.existsSync(XRAY_CERT_FILE) || fs.existsSync(XRAY_KEY_FILE);

  return {
    installed: binaryExists,
    version,
    serviceActive,
    tlsCert: certExists,
    configExists: fs.existsSync(XRAY_CONFIG_PATH),
  };
}

export async function installXray(opts: InstallOptions): Promise<InstallResult> {
  const { domain, port = 8443 } = opts;
  const email = opts.email || `admin@${domain}`;

  const status = getXrayStatus();

  if (status.installed && status.serviceActive && status.tlsCert) {
    setServerPort(port);
    setServerHost(domain);
    return {
      installed: true,
      wasAlreadyInstalled: true,
      xrayVersion: status.version || "unknown",
      tlsCert: true,
      serviceRunning: true,
      proxyAddr: `${domain}:${port}`,
      protocol: "vless+tls",
    };
  }

  // Step 1: Install Xray binary
  if (!status.installed) {
    logger.info("[1/6] Installing Xray-core binary...");

    const arch = run("uname -m");
    const xrayArch =
      arch === "x86_64" ? "64" :
      arch === "aarch64" ? "arm64-v8a" :
      null;
    if (!xrayArch) throw new Error(`Unsupported architecture: ${arch}`);

    const zipName = `Xray-linux-${xrayArch}.zip`;
    const url = `https://github.com/XTLS/Xray-core/releases/download/v${XRAY_VERSION}/${zipName}`;

    runNoFail("apt-get install -y unzip");
    run(
      `cd /tmp && curl -fsSL "${url}" -o xray.zip && unzip -o xray.zip -d xray-extract && mv xray-extract/xray ${XRAY_BIN} && chmod +x ${XRAY_BIN} && rm -rf xray.zip xray-extract`
    );
    logger.info("Xray binary installed.");
  }

  // Step 2: Create config dir
  if (!fs.existsSync(XRAY_DIR)) {
    fs.mkdirSync(XRAY_DIR, { recursive: true });
  }

  // Step 3: TLS — reuse certbot certs
  if (!status.tlsCert) {
    logger.info("[2/6] Setting up TLS certificates...");

    const certbotLive = `/etc/letsencrypt/live/${domain}`;
    const certbotCert = `${certbotLive}/fullchain.pem`;
    const certbotKey = `${certbotLive}/privkey.pem`;

    if (fs.existsSync(certbotCert) && fs.existsSync(certbotKey)) {
      run(`ln -sf ${certbotCert} ${XRAY_DIR}/cert.pem`);
      run(`ln -sf ${certbotKey} ${XRAY_DIR}/private.key`);
      logger.info("TLS: symlinked existing certbot certs.");
    } else {
      run(`certbot --nginx -d ${domain} --non-interactive --agree-tos -m ${email}`);
      run(`ln -sf ${certbotCert} ${XRAY_DIR}/cert.pem`);
      run(`ln -sf ${certbotKey} ${XRAY_DIR}/private.key`);
      logger.info("TLS: issued new cert via certbot.");
    }

    run(`chmod -R 755 ${XRAY_DIR}`);
  }

  // Step 4: Kernel tuning — BBR + fast-open are free performance
  logger.info("[3/6] Applying kernel tuning (BBR, fastopen)...");
  applyKernelTuning();

  // Step 5: Save port + host + seed blocklist + write config file
  //
  // Blocklist bootstrap runs BEFORE writeXrayConfig so routing.rules are
  // populated on the very first config write. Without this, a fresh server
  // would start up with an empty blocklist and need a manual "Update
  // Blocklist" click before it would enforce anything. Non-fatal on failure:
  // seedBlocklistFromMaster catches errors internally and leaves an empty
  // list — the admin can always re-run resync from the UI.
  setServerPort(port);
  setServerHost(domain);
  try {
    const count = await seedBlocklistFromMaster();
    logger.info({ count }, "[install] blocklist bootstrap complete");
  } catch (err) {
    logger.warn({ err: (err as any)?.message }, "[install] blocklist bootstrap failed, continuing");
  }
  await writeXrayConfig();

  // Step 6: systemd service (must exist before we can `systemctl restart`)
  logger.info("[4/6] Creating systemd service...");
  const serviceFile = `[Unit]
Description=Xray Service
After=network.target nss-lookup.target

[Service]
Type=simple
ExecStart=${XRAY_BIN} run -c ${XRAY_CONFIG}
Restart=on-failure
RestartSec=5
LimitNOFILE=1048576
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
`;

  // Clean up any drop-in overrides from third-party installers (e.g. Fhs-install-xray.sh)
  // that would override our ExecStart and point to /usr/local/etc/xray/config.json
  runNoFail("rm -rf /etc/systemd/system/xray.service.d");
  runNoFail("rm -rf /etc/systemd/system/xray@.service.d");
  runNoFail("rm -f /etc/systemd/system/xray@.service");
  runNoFail("rm -rf /usr/local/etc/xray");

  fs.writeFileSync("/etc/systemd/system/xray.service", serviceFile, "utf8");
  run("systemctl daemon-reload");

  // Wait for systemd to register the new unit (race: daemon-reload returns before unit is queryable)
  for (let i = 0; i < 10; i++) {
    const status = runNoFail("systemctl list-unit-files xray.service --no-legend");
    if (status && status.includes("xray.service")) break;
    await new Promise((r) => setTimeout(r, 500));
  }

  run("systemctl enable xray");

  // Retry restart up to 3 times in case unit isn't fully ready yet
  let restarted = false;
  for (let i = 0; i < 3; i++) {
    try {
      run("systemctl restart xray");
      restarted = true;
      break;
    } catch (e) {
      if (i < 2) await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!restarted) run("systemctl restart xray");

  // Step 7: Firewall
  logger.info("[5/6] Opening firewall port...");
  if (runNoFail("which ufw")) {
    runNoFail(`ufw allow ${port}/tcp`);
  } else {
    runNoFail(`iptables -A INPUT -p tcp --dport ${port} -j ACCEPT`);
  }

  const xrayVersion =
    runNoFail(`${XRAY_BIN} version`)?.match(/Xray\s+([\d.]+)/i)?.[1] || "unknown";

  logger.info(`[6/6] Xray running on :${port} (VLESS + TLS)`);

  return {
    installed: true,
    wasAlreadyInstalled: false,
    xrayVersion,
    tlsCert: true,
    serviceRunning: true,
    proxyAddr: `${domain}:${port}`,
    protocol: "vless+tls",
  };
}

/** Sysctl knobs that matter for a TLS proxy. Idempotent via dedicated file. */
function applyKernelTuning() {
  const sysctl = `# Written by BE_XRAY_CLIENT installer
net.core.default_qdisc=fq
net.ipv4.tcp_congestion_control=bbr
net.ipv4.tcp_fastopen=3
net.core.rmem_max=67108864
net.core.wmem_max=67108864
net.ipv4.tcp_rmem=4096 87380 67108864
net.ipv4.tcp_wmem=4096 65536 67108864
net.ipv4.tcp_mtu_probing=1
net.core.somaxconn=4096
`;

  try {
    fs.writeFileSync("/etc/sysctl.d/99-xray-proxy.conf", sysctl, "utf8");
    runNoFail("sysctl --system");
    const cc = runNoFail("sysctl -n net.ipv4.tcp_congestion_control");
    logger.info(`Kernel tuned. tcp_congestion_control=${cc || "unknown"}`);
  } catch (err: any) {
    logger.warn("Kernel tuning skipped:", err?.message || err);
  }
}

export async function uninstallXray() {
  runNoFail("systemctl stop xray");
  runNoFail("systemctl disable xray");

  runNoFail("rm -f /etc/systemd/system/xray.service");
  runNoFail("rm -rf /etc/systemd/system/xray.service.d");
  runNoFail("rm -rf /etc/systemd/system/xray@.service.d");
  runNoFail("rm -f /etc/systemd/system/xray@.service");
  runNoFail("systemctl daemon-reload");

  runNoFail(`rm -f ${XRAY_BIN}`);
  runNoFail(`rm -rf ${XRAY_DIR}`);
  runNoFail("rm -rf /usr/local/etc/xray");
  runNoFail("rm -f /etc/sysctl.d/99-xray-proxy.conf");

  const { deletedCount } = await UserModel.deleteMany({});
  logger.info(`Xray uninstalled. Removed ${deletedCount} users from DB.`);
}
