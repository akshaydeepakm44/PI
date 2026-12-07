#!/usr/bin/env sh
set -eu

BACKUP_ROOT="${BACKUP_ROOT:-/backups}"
PGHOST="${PGHOST:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-pi_db}"
POSTGRES_USER="${POSTGRES_USER:-hi_in_user}"
SCRATCH_DB="${SCRATCH_RESTORE_DB:-hi_in_restore_test}"

if [ -z "${SCRATCH_DB}" ] || [ "${SCRATCH_DB}" = "${POSTGRES_DB}" ]; then
  echo "ERROR: SCRATCH_RESTORE_DB (${SCRATCH_DB}) must not equal live POSTGRES_DB (${POSTGRES_DB})." >&2
  exit 1
fi

LATEST_DUMP="$(ls -1t "${BACKUP_ROOT}/daily"/db_*.dump 2>/dev/null | head -n 1 || true)"
if [ -z "${LATEST_DUMP}" ]; then
  echo "ERROR: No db_*.dump found in ${BACKUP_ROOT}/daily" >&2
  exit 1
fi

echo "[restore_test] Verifying restore of $(basename "${LATEST_DUMP}") into scratch DB '${SCRATCH_DB}'..."
psql -h "${PGHOST}" -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\";"
psql -h "${PGHOST}" -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${SCRATCH_DB}\";"

pg_restore -h "${PGHOST}" -U "${POSTGRES_USER}" -d "${SCRATCH_DB}" --no-owner --no-privileges "${LATEST_DUMP}"

psql -h "${PGHOST}" -U "${POSTGRES_USER}" -d "${SCRATCH_DB}" -v ON_ERROR_STOP=1 -c "
SELECT 'users' AS tbl, COUNT(*) FROM users
UNION ALL SELECT 'properties', COUNT(*) FROM properties
UNION ALL SELECT 'documents', COUNT(*) FROM documents
UNION ALL SELECT 'uploaded_files', COUNT(*) FROM uploaded_files
UNION ALL SELECT 'alembic_version', COUNT(*) FROM alembic_version;
"

psql -h "${PGHOST}" -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\";"
echo "[restore_test] PASSED and cleaned up scratch DB '${SCRATCH_DB}'."
