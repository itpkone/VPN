import { FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes, timingSafeEqual } from 'crypto';
import ServerModel from '../models/server.model';
import { GroupModel } from '../models/group.model';
import { ServerRepository } from '../repositories/server.repository';
import { ServerService } from '../services/server.service';
import { CreateServerInput, UpdateServerInput } from '../contracts/server.contracts';
import { env } from '../env';

const INSTALL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h

function registrationOrigin(value: string, domain?: string): string | null {
    const hostname = domain?.trim().toLowerCase();
    // The configured public DNS name is the allowlist; disallow IPs and local names.
    if (!hostname || hostname.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname) ||
        /(?:^|\.)(?:localhost|local|internal|lan|home|arpa)$/.test(hostname)) return null;
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:' || parsed.hostname !== hostname || parsed.port ||
            parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
        return parsed.origin;
    } catch { return null; }
}

function safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
}

const serverRepo = new ServerRepository();
const serverService = new ServerService();

export class ServerController {
    async list(request: FastifyRequest, reply: FastifyReply) {
        try {
            const list = await serverRepo.findAll();
            reply.success(list);
        } catch (err) {
            reply.error('Failed to get Server List', 500, err);
        }
    }

    async add(
        request: FastifyRequest<{ Body: CreateServerInput }>,
        reply: FastifyReply
    ) {
        try {
            const entry = await serverService.create(request.body);
            // Issue a single-use install token tied to this server.
            // The install script must present it as ?token=... to fetch the bash
            // payload, and the /register callback consumes it.
            const token = randomBytes(32).toString('hex');
            await ServerModel.updateOne(
                { _id: (entry as any)._id },
                {
                    installToken: token,
                    installTokenExpiresAt: new Date(Date.now() + INSTALL_TOKEN_TTL_MS),
                    installedAt: null,
                }
            );
            reply.success({ ...(entry as any).toObject?.() ?? entry, installToken: token }, 'Server created', {}, 201);
        } catch (err) {
            reply.error('Failed to create server', 500, err);
        }
    }

    // ─── Rotate install token (for re-install after expiry) ───
    async rotateInstallToken(
        request: FastifyRequest<{ Params: { id: string } }>,
        reply: FastifyReply
    ) {
        try {
            const { id } = request.params;
            const token = randomBytes(32).toString('hex');
            const updated = await ServerModel.findByIdAndUpdate(
                id,
                {
                    installToken: token,
                    installTokenExpiresAt: new Date(Date.now() + INSTALL_TOKEN_TTL_MS),
                    installedAt: null,
                },
                { new: true }
            );
            if (!updated) return reply.error('Server not found', 404);
            reply.success({ installToken: token }, 'Install token rotated');
        } catch (err) {
            reply.error('Failed to rotate install token', 500, err);
        }
    }

    async update(
        request: FastifyRequest<{ Params: { id: string }; Body: UpdateServerInput }>,
        reply: FastifyReply
    ) {
        try {
            const { id } = request.params;
            const updated = await serverService.update(id, request.body);

            if (!updated) {
                return reply.error('Server entry not found', 404);
            }

            reply.success(updated, 'Server updated');
        } catch (err) {
            reply.error('Failed to update server', 500, err);
        }
    }

    async remove(
        request: FastifyRequest<{ Params: { id: string } }>,
        reply: FastifyReply
    ) {
        try {
            const { id } = request.params;
            const existing = await serverRepo.findById(id);

            if (!existing) {
                return reply.error('Server entry not found', 404);
            }

            if (await GroupModel.exists({ server: id })) {
                return reply.error('Server is referenced by groups', 409);
            }
            await serverService.delete(id);
            reply.success(null, 'Server deleted');
        } catch (err) {
            reply.error('Failed to delete server', 500, err);
        }
    }

    // ─── Generate install script ───
    // Requires a valid single-use install token (query ?token=... or x-install-token header).
    // Without a token the endpoint refuses — prevents anonymous bash/creds download.
    async installScript(
        request: FastifyRequest<{ Params: { id: string }; Querystring: { token?: string } }>,
        reply: FastifyReply
    ) {
        try {
            const { id } = request.params;
            const provided = (request.query?.token
                ?? (request.headers['x-install-token'] as string | undefined)
                ?? '').trim();

            if (!provided) {
                return reply.error('Install token required', 401);
            }

            const server = await ServerModel.findById(id);
            if (!server) return reply.error('Server not found', 404);
            if (!server.domain || !server.ip) {
                return reply.error('Server missing domain or IP', 400);
            }

            if (!server.installToken || !server.installTokenExpiresAt) {
                return reply.error('No install token issued for this server', 401);
            }
            if (server.installTokenExpiresAt.getTime() < Date.now()) {
                return reply.error('Install token expired', 401);
            }
            if (!safeEqual(server.installToken, provided)) {
                return reply.error('Invalid install token', 401);
            }

            if (!env.XRAY_API_KEY) {
                return reply.error('XRAY_API_KEY not configured on BE_PROXY', 500);
            }

            // Pick BE_PROXY's public URL that the target VPS can reach:
            //  1. BE_PUBLIC_URL env var (explicit override — use in dev when admin
            //     runs on localhost but the script must run on a remote VPS)
            //  2. X-Forwarded-* headers (nginx/cloudflare)
            //  3. Fastify request.protocol + Host header (direct access)
            //
            // If none of these yield a publicly reachable URL (e.g. dev boots
            // with admin opened via http://localhost:5173), the install script
            // will embed localhost URLs and break on the remote VPS. Set
            // BE_PUBLIC_URL=https://... in .env to force a known-good value.
            let beProxyBase: string;
            if (env.BE_PUBLIC_URL) {
                beProxyBase = env.BE_PUBLIC_URL.replace(/\/$/, '');
            } else {
                const proto = (request.headers['x-forwarded-proto'] as string) || request.protocol || 'http';
                const host = (request.headers['x-forwarded-host'] as string) || request.headers.host || `localhost:${process.env.PORT || 3070}`;
                beProxyBase = `${proto}://${host}`;
            }

            // Warn if the generated URL is localhost — it'll never work on a remote VPS.
            if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/)/i.test(beProxyBase)) {
                console.warn(
                    `[installScript] Generated localhost URL "${beProxyBase}". ` +
                    `The install script will fail on a remote VPS. ` +
                    `Set BE_PUBLIC_URL in BE_PROXY .env to a publicly reachable URL.`
                );
            }

            const script = generateInstallScript(server, provided, beProxyBase);
            reply.type('text/plain').send(script);
        } catch (err) {
            reply.error('Failed to generate script', 500, err);
        }
    }

    // ─── Register callback (called by install script) ───
    async register(
        request: FastifyRequest<{ Body: { serverId: string; url: string; status?: string; installToken?: string } }>,
        reply: FastifyReply
    ) {
        try {
            const { serverId, url, status, installToken } = request.body;
            const provided = (installToken
                ?? (request.headers['x-install-token'] as string | undefined)
                ?? '').trim();

            const server = await ServerModel.findById(serverId);
            if (!server) return reply.error('Server not found', 404);

            if (!provided) return reply.error('Install token required', 401);
            if (!server.installToken) return reply.error('No install token issued', 401);
            if (!server.installTokenExpiresAt || server.installTokenExpiresAt.getTime() <= Date.now()) {
                return reply.error('Install token expired', 401);
            }
            if (!safeEqual(server.installToken, provided)) return reply.error('Invalid install token', 401);

            const origin = registrationOrigin(url, server.domain);
            if (!origin) return reply.error('URL must be the configured public HTTPS domain', 400);

            const nextStatus = (status === 'online' || status === 'offline') ? status : 'online';
            const now = new Date();
            // Compare and consume in one write: concurrent callbacks cannot reuse a token.
            const updated = await ServerModel.findOneAndUpdate({
                _id: serverId, domain: server.domain, installToken: provided,
                installTokenExpiresAt: { $gt: now },
            }, { $set: {
                url: origin, status: nextStatus, installToken: null,
                installTokenExpiresAt: null, installedAt: now,
            } }, { new: true });
            if (!updated) return reply.error('Install token expired or already consumed', 401);
            reply.success({
                _id: updated._id, name: updated.name, domain: updated.domain,
                url: updated.url, port: updated.port, status: updated.status, installedAt: updated.installedAt,
            }, 'Server registered');
        } catch (err) {
            reply.error('Failed to register server', 500, err);
        }
    }
}

// ─── Script generator ───
function generateInstallScript(server: any, installToken: string, beProxyUrl: string): string {
    const {
        _id,
        domain,
        ip,
        port = 8443,
        mongoUser,
        mongoPass,
    } = server;

    if (!mongoUser || !mongoPass) {
        // Reject rather than fall back to "xray/xray123" — using default creds
        // on public VPS would be a ransomware trap. Admin must supply explicitly.
        throw new Error(
            'Server record missing mongoUser / mongoPass — fill in the Add/Edit Server form before generating an install script.'
        );
    }

    const downloadUrl = `${beProxyUrl}/assets/xray-be.zip`;
    const apiKey = env.XRAY_API_KEY;
    const installTokenEnv = installToken;

    return `#!/bin/bash
# ============================================
# Xray Server — Auto Install Script
# Generated for: ${domain} (${ip})
# ============================================
# Full installer: Node 20, MongoDB 7, nginx+TLS, BE_XRAY_CLIENT, Xray-core
# Idempotent — safe to rerun.
#
# HOW TO RUN:
#   Easy:        Paste this whole script into your SSH terminal.
#                Failures stay inside the install — your shell will not exit.
#                If SSH drops mid-install, install dies.
#
#   SSH-safe:    Save to file then run via systemd-run, so install survives
#                SSH disconnect:
#                  curl -fsSL "${beProxyUrl}/server/${_id}/install-script?token=${installTokenEnv}" -o /root/install.sh
#                  systemd-run --unit=xray-install --collect \\
#                    --setenv=HOME=/root --setenv=PM2_HOME=/root/.pm2 \\
#                    bash -c "bash /root/install.sh > /root/xray_install.log 2>&1"
#                  tail -f /root/xray_install.log
# ============================================

# Run install in a subshell so 'set -e' failures don't kill your interactive shell.
(
  set -e

  # Clear bash's command hash table. If pm2/node/etc were purged and re-installed
  # in the same shell session, 'command -v' will return the STALE cached path
  # (e.g. /usr/bin/pm2) even after the file is gone, tricking skip-if-exists
  # checks into thinking tools are installed when they aren't.
  hash -r 2>/dev/null || true

  # ── Non-interactive guards: stop apt/needrestart from breaking install ──
  export DEBIAN_FRONTEND=noninteractive
  export NEEDRESTART_MODE=a
  export NEEDRESTART_SUSPEND=1
  export APT_LISTCHANGES_FRONTEND=none
  # systemd starts with minimal env. pm2 needs HOME set to write to /root/.pm2.
  export HOME="\${HOME:-/root}"
  export PM2_HOME="\${PM2_HOME:-/root/.pm2}"

  INSTALL_TOKEN="${installTokenEnv}"

# ── 0b. Ensure swap (≥2G) on low-RAM boxes (npm install OOMs otherwise) ──
MEM_MB=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
SWAP_MB=$(awk '/SwapTotal/{print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 2048 ] && [ "$SWAP_MB" -lt 1024 ]; then
  echo "Low RAM ($MEM_MB MB) and no swap — creating 2G swapfile..."
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile 2>/dev/null || true
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "Swap active: $(free -m | awk '/Swap/{print $2}') MB"
else
  echo "RAM $MEM_MB MB, swap $SWAP_MB MB — sufficient, no swap added"
fi

DOMAIN="${domain}"
SERVER_IP="${ip}"
XRAY_PORT=${port}
MONGO_USER="${mongoUser}"
MONGO_PASS="${mongoPass}"
SERVER_ID="${_id}"
BE_PROXY_URL="${beProxyUrl}"
DOWNLOAD_URL="${downloadUrl}"
API_KEY="${apiKey}"
REMOTE_DIR="/home/xray_be"
DB_NAME="ok_proxy"
BE_PORT=5000

echo "=========================================="
echo " Xray Server Auto Installer"
echo " Domain: $DOMAIN"
echo " IP:     $SERVER_IP"
echo " Xray:   $DOMAIN:$XRAY_PORT (VLESS+TLS)"
echo "=========================================="

# ── 1. Update package lists ──
echo "[1/8] Updating package lists..."
apt-get update -y

# ── 2. Install Node.js 20 + PM2 (skip if installed binary is real & version OK) ──
# Use 'type -P' which only finds executable files in PATH (vs 'command -v' which
# may return cached/aliased names from bash's hash table).
# IMPORTANT: 'type -P' exits non-zero when not found. With 'set -e' the
# assignment NODE_BIN=$(type -P ...) would exit the subshell. Append ||true.
echo "[2/8] Checking Node.js 20..."
NODE_BIN=$(type -P node 2>/dev/null || true)
NODE_OK=0
if [ -n "$NODE_BIN" ] && [ -x "$NODE_BIN" ]; then
  NODE_MAJOR=$("$NODE_BIN" -v 2>/dev/null | sed -E 's/^v([0-9]+)\\..*/\\1/' || true)
  if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -ge 20 ] 2>/dev/null; then
    echo "Node already installed and new enough: $("$NODE_BIN" -v) — skip"
    NODE_OK=1
  else
    echo "Node $("$NODE_BIN" -v 2>/dev/null) is too old or unparseable (need >= 20) — reinstalling"
  fi
fi
if [ "$NODE_OK" != "1" ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
  hash -r 2>/dev/null || true
  echo "Node installed: $(node -v)"
fi

PM2_BIN=$(type -P pm2 2>/dev/null || true)
if [ -n "$PM2_BIN" ] && [ -x "$PM2_BIN" ]; then
  echo "PM2 already installed: $("$PM2_BIN" -v) — skip"
else
  npm install -g pm2
  hash -r 2>/dev/null || true
  echo "PM2 installed: $(pm2 -v)"
fi

# ── 3. Install MongoDB 7 (skip only if fully installed: binary + unit + version) ──
echo "[3/8] Checking MongoDB..."
echo "Using MongoDB user from Admin UI input: '$MONGO_USER'"

# Full-install check — all must be true:
#   1. mongod binary exists
#   2. mongosh client exists (needed for user setup below)
#   3. /lib/systemd/system/mongod.service installed (i.e. apt package complete)
#   4. major version is 7 (avoid mixed v6/v8 install from ad-hoc builds)
#   5. binary actually runs (not a stale symlink / broken install)
MONGO_OK=0
MONGO_REASONS=""
if ! command -v mongod &>/dev/null;        then MONGO_REASONS="$MONGO_REASONS [no mongod binary]"; fi
if ! command -v mongosh &>/dev/null;       then MONGO_REASONS="$MONGO_REASONS [no mongosh client]"; fi
if [ ! -f /lib/systemd/system/mongod.service ] && [ ! -f /etc/systemd/system/mongod.service ]; then
  MONGO_REASONS="$MONGO_REASONS [no systemd unit]"
fi
if command -v mongod &>/dev/null; then
  MONGO_VER_RAW=$(mongod --version 2>/dev/null | head -1)
  MONGO_MAJOR=$(echo "$MONGO_VER_RAW" | sed -n 's/.*v\\([0-9]\\+\\).*/\\1/p')
  if [ -z "$MONGO_MAJOR" ]; then
    MONGO_REASONS="$MONGO_REASONS [cannot parse version: $MONGO_VER_RAW]"
  elif [ "$MONGO_MAJOR" -ne 7 ] 2>/dev/null; then
    MONGO_REASONS="$MONGO_REASONS [version $MONGO_VER_RAW is not 7.x]"
  fi
fi

if [ -z "$MONGO_REASONS" ]; then
  MONGO_OK=1
  echo "MongoDB already installed: $(mongod --version | head -1) — skip install"
else
  echo "MongoDB install incomplete, will install/repair:$MONGO_REASONS"
fi

if [ "$MONGO_OK" != "1" ]; then
  curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb-server-7.0.gpg
  echo "deb [ signed-by=/usr/share/keyrings/mongodb-server-7.0.gpg ] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" > /etc/apt/sources.list.d/mongodb-org-7.0.list
  # Block any other mongodb-org repo (e.g. v8) to avoid version conflict
  rm -f /etc/apt/sources.list.d/mongodb-org-8.*.list /etc/apt/sources.list.d/mongodb-org-6.*.list 2>/dev/null || true
  apt-get update -y
  # Pin v7 via apt preferences (more reliable than version specs in apt-get install)
  cat > /etc/apt/preferences.d/mongodb-org-7 <<'PREFEOF'
Package: mongodb-org*
Pin: version 7.0.*
Pin-Priority: 1000
PREFEOF
  apt-get install -y mongodb-org
  systemctl daemon-reload
fi

# Ensure /etc/mongod.conf exists (apt purge can remove it; reinstall won't recreate)
if [ ! -f /etc/mongod.conf ]; then
  echo "Recreating /etc/mongod.conf..."
  cat > /etc/mongod.conf <<MONGOEOF
storage:
  dbPath: /var/lib/mongodb
systemLog:
  destination: file
  logAppend: true
  path: /var/log/mongodb/mongod.log
net:
  port: 27017
  bindIp: 127.0.0.1
processManagement:
  timeZoneInfo: /usr/share/zoneinfo
MONGOEOF
  mkdir -p /var/lib/mongodb /var/log/mongodb
  chown -R mongodb:mongodb /var/lib/mongodb /var/log/mongodb
  systemctl daemon-reload
fi

if systemctl is-active --quiet mongod; then
  echo "mongod service already running"
else
  systemctl enable mongod
  systemctl start mongod
  sleep 3
fi

echo "[3.1/8] Checking MongoDB user '$MONGO_USER' (password from Admin input)..."
# Try auth with admin-provided creds first. If it works → user + password both OK → skip creation.
AUTH_OK=$(mongosh "mongodb://$MONGO_USER:$MONGO_PASS@127.0.0.1:27017/admin?authSource=admin" --quiet --eval "print(db.runCommand({ping:1}).ok)" 2>/dev/null | tail -1)
if [ "$AUTH_OK" = "1" ]; then
  echo "MongoDB user '$MONGO_USER' authenticates with provided password — skip creation"
  USER_EXISTS="yes"
else
  # No auth yet (fresh mongod) OR user exists but password is different.
  # Check existence without auth:
  USER_EXISTS=$(mongosh admin --quiet --eval "print(db.getUser('$MONGO_USER') ? 'yes' : 'no')" 2>/dev/null | tail -1)
  if [ "$USER_EXISTS" = "yes" ]; then
    echo "WARNING: MongoDB user '$MONGO_USER' exists but password differs from input — updating"
    mongosh admin --quiet --eval "db.updateUser('$MONGO_USER', { pwd: '$MONGO_PASS' });" 2>/dev/null || \
      echo "updateUser failed — auth likely already enabled and we don't have old password. Recreate manually."
  fi
fi

if [ "$USER_EXISTS" = "yes" ]; then
  echo "MongoDB user '$MONGO_USER' ready"
else
  # If auth is already enabled but user missing, temporarily disable auth to bootstrap
  if grep -qE '^[[:space:]]*authorization:[[:space:]]*enabled' /etc/mongod.conf 2>/dev/null; then
    echo "Auth enabled but user missing — disabling auth temporarily..."
    # Remove entire security: block (from 'security:' to next top-level key or EOF)
    awk '
      /^security:/ { in_sec=1; next }
      in_sec && /^[a-zA-Z]/ { in_sec=0 }
      !in_sec { print }
    ' /etc/mongod.conf > /tmp/mongod.conf.new && mv /tmp/mongod.conf.new /etc/mongod.conf
    systemctl restart mongod
    sleep 3
  fi
  mongosh admin --quiet --eval "
    db.createUser({
      user: '$MONGO_USER',
      pwd: '$MONGO_PASS',
      roles: [
        { role: 'readWrite', db: '$DB_NAME' },
        { role: 'userAdminAnyDatabase', db: 'admin' }
      ]
    });
    print('MongoDB user created');
  " || echo "createUser failed (user may already exist)"
fi

# ── 3.2 Enable auth (idempotent) ──
echo "[3.2/8] Enabling MongoDB auth..."
if ! grep -qE '^[[:space:]]*authorization:[[:space:]]*enabled' /etc/mongod.conf; then
  # Strip any partial security: block first, then append a clean one
  awk '
    /^security:/ { in_sec=1; next }
    in_sec && /^[a-zA-Z]/ { in_sec=0 }
    !in_sec { print }
  ' /etc/mongod.conf > /tmp/mongod.conf.new && mv /tmp/mongod.conf.new /etc/mongod.conf
  {
    echo ""
    echo "security:"
    echo "  authorization: enabled"
  } >> /etc/mongod.conf
  systemctl restart mongod
  sleep 3
  echo "Auth enabled, mongod restarted"
else
  echo "Auth already enabled"
fi

# Verify auth works
if mongosh "mongodb://$MONGO_USER:$MONGO_PASS@127.0.0.1:27017/$DB_NAME?authSource=admin" --quiet --eval "print(db.runCommand({ping:1}).ok)" 2>/dev/null | tail -1 | grep -q 1; then
  echo "MongoDB auth verified ✓"
else
  echo "WARNING: MongoDB auth verification failed — BE may not connect"
fi

# ── 4. Install nginx + certbot + unzip (skip individually if present) ──
echo "[4/8] Checking nginx + certbot + unzip..."
NEED_APT=""
if command -v nginx   &>/dev/null; then echo "  nginx    — skip ($(nginx -v 2>&1))"; else NEED_APT="$NEED_APT nginx"; fi
if command -v certbot &>/dev/null; then echo "  certbot  — skip ($(certbot --version 2>&1 | head -1))"; else NEED_APT="$NEED_APT certbot python3-certbot-nginx"; fi
if command -v unzip   &>/dev/null; then echo "  unzip    — skip"; else NEED_APT="$NEED_APT unzip"; fi
if [ -n "$NEED_APT" ]; then
  echo "Installing:$NEED_APT"
  apt-get install -y $NEED_APT
else
  echo "All required packages already installed"
fi

# ── 5. Download & setup BE_XRAY_CLIENT ──
echo "[5/8] Downloading BE_XRAY_CLIENT..."
rm -rf "$REMOTE_DIR"
mkdir -p "$REMOTE_DIR"
cd "$REMOTE_DIR"

curl -fsSL "$DOWNLOAD_URL" -o xray-be.zip
# unzip exits 1 on warnings (e.g. backslash paths from Windows-built zip) — tolerate warnings, not errors
unzip -o xray-be.zip -d . || [ $? -eq 1 ]
rm -f xray-be.zip

npm install --omit=dev

cat > "$REMOTE_DIR/.env" <<ENVEOF
PORT=$BE_PORT
HOST=0.0.0.0
NODE_ENV=production
MONGO_URI=mongodb://$MONGO_USER:$MONGO_PASS@127.0.0.1:27017/$DB_NAME?authSource=admin
MAIN_SERVER=$BE_PROXY_URL
API_KEY=$API_KEY
SERVER_DOMAIN=$DOMAIN
SERVER_PORT=$XRAY_PORT
ENVEOF

echo ".env written"

# ── 6. Config nginx + TLS ──
echo "[6/8] Configuring nginx..."
cat > /etc/nginx/sites-available/$DOMAIN <<NGINXEOF
server {
    listen 80;
    server_name $DOMAIN;

    location / {
        proxy_pass http://127.0.0.1:$BE_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\$host;
        proxy_set_header X-Real-IP \\$remote_addr;
        proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\$scheme;
        proxy_set_header Upgrade \\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_read_timeout 300s;
    }
}
NGINXEOF

ln -sf /etc/nginx/sites-available/$DOMAIN /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "[6.1/8] Getting TLS certificate..."
if certbot certificates 2>/dev/null | grep -q "Certificate Name: $DOMAIN"; then
  echo "Certificate for $DOMAIN already exists, installing to nginx..."
  certbot install --nginx -d "$DOMAIN" --cert-name "$DOMAIN" --non-interactive --redirect || true
else
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" --redirect || echo "Certbot failed — check DNS points to $SERVER_IP"
fi

# ── 7. Start PM2 ──
echo "[7/8] Starting BE_XRAY_CLIENT with PM2..."
cd "$REMOTE_DIR"
pm2 delete xray_be 2>/dev/null || true
# 1) start — register process in dump
pm2 start dist/server.js --name xray_be --update-env
# 2) save — persist list + setup systemd unit
pm2 startup systemd -u root --hp /root 2>/dev/null || true
sleep 2
pm2 save --force
# 3) re-spawn under pm2-root.service so the daemon survives our cgroup dying.
#    After systemctl start pm2-root, the daemon resurrects xray_be from dump.pm2
#    automatically — don't try to 'pm2 start' again (that errors "Script already
#    launched"). Just reload env + save so future boots use the fresh env.
pm2 kill 2>/dev/null || true
systemctl start pm2-root.service
sleep 3
# Reload env into the already-resurrected process (no re-spawn needed)
pm2 reload xray_be --update-env 2>&1 || pm2 restart xray_be --update-env 2>&1 || true
pm2 save --force

# Open firewall (nginx + xray)
ufw allow 80/tcp 2>/dev/null || true
ufw allow 443/tcp 2>/dev/null || true
ufw allow $XRAY_PORT/tcp 2>/dev/null || true

# Wait for BE to be ready. Use /health/live (liveness) — /health is a full
# readiness check and returns 503 while xray isn't installed yet (which is
# expected at this stage; xray is installed in step 8 below).
echo "Waiting for BE_XRAY_CLIENT to be ready..."
for i in $(seq 1 15); do
  if curl -sf http://127.0.0.1:$BE_PORT/health/live >/dev/null 2>&1; then
    echo "BE ready."
    break
  fi
  sleep 1
done

# ── 7.5 Pre-check: port $XRAY_PORT must be free ──
PORT_HOLDER=$(ss -tlnp 2>/dev/null | awk -v p=":$XRAY_PORT" '$4 ~ p {print $NF; exit}')
if [ -n "$PORT_HOLDER" ]; then
  echo "WARNING: port $XRAY_PORT is in use by: $PORT_HOLDER"
  echo "Xray will fail to bind. Free the port (e.g. stop the holder) then re-run install via Admin UI."
fi

# ── 8. Install Xray via local BE /install (idempotent — skipped if already running) ──
echo "[8/8] Installing Xray-core via BE /install..."
INSTALL_HTTP=$(curl -sS -o /tmp/install_resp.json -w "%{http_code}" --max-time 240 \\
  -X POST "http://127.0.0.1:$BE_PORT/install" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: $API_KEY" \\
  -d "{\\"domain\\":\\"$DOMAIN\\",\\"port\\":$XRAY_PORT}" || echo "000")

echo "Install HTTP $INSTALL_HTTP"
cat /tmp/install_resp.json 2>/dev/null; echo
if [ "$INSTALL_HTTP" != "200" ] && [ "$INSTALL_HTTP" != "201" ]; then
  echo "Xray install failed — retry from Admin UI → ServerDetail → Install Xray"
fi

# Register back to BE_PROXY so Admin UI sees it online (+ save url for future calls)
echo "Registering server with BE_PROXY..."
curl -sf -X POST "$BE_PROXY_URL/server/register" \\
  -H "Content-Type: application/json" \\
  -H "X-Install-Token: $INSTALL_TOKEN" \\
  -d '{"serverId":"'"$SERVER_ID"'","url":"https://'"$DOMAIN"'","status":"online","installToken":"'"$INSTALL_TOKEN"'"}' || echo "Register callback failed"

  echo ""
  echo "=========================================="
  echo " Installation complete!"
  echo ""
  echo " BE API:     https://$DOMAIN"
  echo " Xray Proxy: $DOMAIN:$XRAY_PORT (VLESS+TLS)"
  echo " PM2:        pm2 list"
  echo "=========================================="
)
INSTALL_RC=$?
if [ "$INSTALL_RC" != "0" ]; then
  echo ""
  echo "=========================================="
  echo " ❌ Install FAILED (exit $INSTALL_RC)"
  echo "    Scroll up to see the error. Your shell is still alive."
  echo "    Re-run after fixing the issue."
  echo "=========================================="
fi
`;
}
