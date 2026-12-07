#!/usr/bin/env sh
set -eu

BACKUP_ROOT="${BACKUP_ROOT:-/backups}"
PGHOST="${PGHOST:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-pi_db}"
POSTGRES_USER="${POSTGRES_USER:-hi_in_user}"
STORAGE_BACKEND="${STORAGE_BACKEND:-local}"
UPLOADS_DIR="${UPLOADS_DIR:-/uploads}"
RETENTION_DAILY="${BACKUP_RETENTION_DAILY:-7}"
RETENTION_WEEKLY="${BACKUP_RETENTION_WEEKLY:-4}"

TS="$(date -u +%Y%m%dT%H%M%SZ)"
DOW="$(date -u +%u)" # 7 = Sunday
DAILY_DIR="${BACKUP_ROOT}/daily"
WEEKLY_DIR="${BACKUP_ROOT}/weekly"
mkdir -p "${DAILY_DIR}" "${WEEKLY_DIR}"

DB_DUMP="${DAILY_DIR}/db_${TS}.dump"
UPLOADS_TAR="${DAILY_DIR}/uploads_${TS}.tar.gz"
SUM_FILE="${DAILY_DIR}/checksums_${TS}.sha256"

# Custom format compressed pg_dump (reads PGPASSWORD from env, never printed)
pg_dump -h "${PGHOST}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -Fc -Z 6 -f "${DB_DUMP}"

if [ "${STORAGE_BACKEND}" = "s3" ]; then
  echo "[backup] STORAGE_BACKEND=s3: bucket backup must be synced via rclone/mc mirror in offsite.sh" > "${DAILY_DIR}/uploads_${TS}.note"
  (cd "${DAILY_DIR}" && sha256sum "db_${TS}.dump" "uploads_${TS}.note" > "${SUM_FILE}")
else
  tar -C "${UPLOADS_DIR}" -czf "${UPLOADS_TAR}" .
  (cd "${DAILY_DIR}" && sha256sum "db_${TS}.dump" "uploads_${TS}.tar.gz" > "${SUM_FILE}")
fi

# Weekly copy on Sunday
if [ "${DOW}" = "7" ]; then
  cp "${DB_DUMP}" "${WEEKLY_DIR}/"
  [ -f "${UPLOADS_TAR}" ] && cp "${UPLOADS_TAR}" "${WEEKLY_DIR}/"
  cp "${SUM_FILE}" "${WEEKLY_DIR}/"
fi

# Retention pruning
find "${DAILY_DIR}" -maxdepth 1 -type f -mtime +"${RETENTION_DAILY}" -delete
find "${WEEKLY_DIR}" -maxdepth 1 -type f -mtime +"$((RETENTION_WEEKLY * 7))" -delete

echo "[backup] Completed ${TS} (daily=${RETENTION_DAILY}d, weekly=${RETENTION_WEEKLY}w)."
