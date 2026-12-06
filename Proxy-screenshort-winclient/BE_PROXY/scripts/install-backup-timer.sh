#!/bin/bash
# Install systemd timer for MongoDB backup (runs daily at 02:00 UTC)
#
# Usage (run as root on BE_PROXY host):
#   sudo bash /home/BE_PROXY/scripts/install-backup-timer.sh

set -euo pipefail

INSTALL_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_SCRIPT="${INSTALL_DIR}/backup-mongo.sh"

if [[ ! -x "$BACKUP_SCRIPT" ]]; then
  chmod +x "$BACKUP_SCRIPT"
fi

# Install aws cli if missing (used to talk to R2)
if ! command -v aws >/dev/null 2>&1; then
  echo "Installing aws-cli..."
  apt-get update -qq
  apt-get install -y -qq awscli
fi

# Install mongodump if missing
if ! command -v mongodump >/dev/null 2>&1; then
  echo "Installing mongo-tools..."
  apt-get update -qq
  apt-get install -y -qq mongodb-database-tools || {
    # Fallback for older Ubuntu
    wget -qO- https://www.mongodb.org/static/pgp/server-7.0.asc | gpg --dearmor -o /usr/share/keyrings/mongo.gpg
    echo "deb [signed-by=/usr/share/keyrings/mongo.gpg] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" \
      > /etc/apt/sources.list.d/mongo.list
    apt-get update -qq
    apt-get install -y -qq mongodb-database-tools
  }
fi

cat > /etc/systemd/system/ok-proxy-backup.service <<EOF
[Unit]
Description=OK-Proxy MongoDB backup to R2
After=network-online.target

[Service]
Type=oneshot
EnvironmentFile=/home/BE_PROXY/.env
ExecStart=${BACKUP_SCRIPT}
StandardOutput=append:/var/log/mongo-backup.log
StandardError=append:/var/log/mongo-backup.log
EOF

cat > /etc/systemd/system/ok-proxy-backup.timer <<'EOF'
[Unit]
Description=Daily MongoDB backup to R2

[Timer]
OnCalendar=*-*-* 02:00:00 UTC
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now ok-proxy-backup.timer

echo ""
echo "✅ Backup timer installed."
echo ""
echo "Commands:"
echo "  systemctl list-timers ok-proxy-backup.timer   # next run time"
echo "  systemctl start ok-proxy-backup.service       # run now"
echo "  journalctl -u ok-proxy-backup.service --since today"
echo "  tail -f /var/log/mongo-backup.log"
