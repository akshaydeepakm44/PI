#!/usr/bin/env bash
set -euo pipefail

# Off-server encrypted backup sync using rclone (REQUIRED for real backups).
# Configure an rclone crypt remote (e.g., `hiin-crypt:`) on the host.
# KEY CUSTODY: Store the rclone crypt password & salt2 offline in a password manager,
# NEVER inside the repo or on the same backup bucket.

BACKUP_ROOT="${BACKUP_ROOT:-/var/lib/docker/volumes/ref-prop_backend_backups/_data}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"

if [ -z "${RCLONE_REMOTE}" ]; then
  echo "ERROR: RCLONE_REMOTE is not set (example: hiin-crypt:hi-in-backups)." >&2
  exit 1
fi

if ! command -v rclone >/dev/null 2>&1; then
  echo "ERROR: rclone is not installed on this host." >&2
  exit 1
fi

rclone sync "${BACKUP_ROOT}" "${RCLONE_REMOTE}" \
  --transfers 4 \
  --checkers 8 \
  --fast-list \
  --log-level INFO

echo "[offsite] Synced ${BACKUP_ROOT} -> ${RCLONE_REMOTE}"
