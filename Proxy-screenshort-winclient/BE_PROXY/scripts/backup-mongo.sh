#!/bin/bash
# ────────────────────────────────────────────────────────────────
# MongoDB backup → Cloudflare R2 (uses rclone or aws cli)
#
# Usage: ./backup-mongo.sh
# Run via systemd timer or crontab (2 AM daily recommended):
#   0 2 * * * /home/BE_PROXY/scripts/backup-mongo.sh >> /var/log/mongo-backup.log 2>&1
#
# Requires env vars:
#   MONGO_URL          — connection string (from BE_PROXY .env)
#   R2_BUCKET_BACKUPS  — R2 bucket name (create separately from screenshots bucket)
#   R2_ACCESS_KEY, R2_SECRET_KEY, R2_ACCOUNT_ID
# ────────────────────────────────────────────────────────────────

set -euo pipefail

# ── Load env ───────────────────────────────────────────────────
ENV_FILE="${ENV_FILE:-/home/BE_PROXY/.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a; . "$ENV_FILE"; set +a
fi

: "${MONGO_URL:?MONGO_URL required}"
: "${R2_ACCOUNT_ID:?R2_ACCOUNT_ID required}"
: "${R2_ACCESS_KEY:?R2_ACCESS_KEY required}"
: "${R2_SECRET_KEY:?R2_SECRET_KEY required}"
: "${R2_BUCKET_BACKUPS:=ok-proxy-backups}"

RETENTION_DAYS="${RETENTION_DAYS:-30}"
WORK_DIR="${WORK_DIR:-/tmp/mongo-backup}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE="$WORK_DIR/ok_proxy_${STAMP}.archive.gz"

mkdir -p "$WORK_DIR"

echo "[$(date -Iseconds)] Starting backup → $ARCHIVE"

# ── 1. Dump to compressed archive ──────────────────────────────
# --archive + --gzip: single-file streamable backup, ~10x smaller than --out dir
mongodump \
  --uri="$MONGO_URL" \
  --archive="$ARCHIVE" \
  --gzip \
  --quiet

SIZE=$(du -h "$ARCHIVE" | cut -f1)
echo "[$(date -Iseconds)] Dump complete: $SIZE"

# ── 2. Upload to R2 via aws cli (S3-compatible) ────────────────
R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$R2_SECRET_KEY" \
aws s3 cp "$ARCHIVE" \
  "s3://${R2_BUCKET_BACKUPS}/mongo/$(basename "$ARCHIVE")" \
  --endpoint-url "$R2_ENDPOINT" \
  --only-show-errors

echo "[$(date -Iseconds)] Uploaded to R2"

# ── 3. Retention — delete local + remote backups older than N days ──
find "$WORK_DIR" -name "ok_proxy_*.archive.gz" -mtime "+${RETENTION_DAYS}" -delete || true

AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$R2_SECRET_KEY" \
aws s3 ls "s3://${R2_BUCKET_BACKUPS}/mongo/" \
  --endpoint-url "$R2_ENDPOINT" | while read -r line; do
    filedate=$(echo "$line" | awk '{print $1}')
    filename=$(echo "$line" | awk '{print $4}')
    if [[ -n "$filename" && -n "$filedate" ]]; then
      filetime=$(date -d "$filedate" +%s 2>/dev/null || echo 0)
      cutoff=$(date -d "${RETENTION_DAYS} days ago" +%s)
      if (( filetime < cutoff )); then
        AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY" \
        AWS_SECRET_ACCESS_KEY="$R2_SECRET_KEY" \
        aws s3 rm "s3://${R2_BUCKET_BACKUPS}/mongo/${filename}" \
          --endpoint-url "$R2_ENDPOINT" --only-show-errors
        echo "[$(date -Iseconds)] Deleted old backup: $filename"
      fi
    fi
done

echo "[$(date -Iseconds)] Backup complete"
