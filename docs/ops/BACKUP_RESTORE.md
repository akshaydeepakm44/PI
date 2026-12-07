# Backup & Restore Runbook

## 1. Architecture & Targets
- **Scheduler choice:** The `backup` service in `docker-compose.prod.yml` (`--profile backup`) replaces the crude `staging-backup` plaintext SQL loop (`pg_dump -Fc -Z 6`, upload tarballs, SHA-256 checksums, 7-day daily / 4-week weekly retention). A host cron/systemd timer then invokes `infra/backup/offsite.sh` (`rclone sync` to an encrypted `rclone crypt` remote).
- **Why this scheduler:** Keeps `pg_dump` version matched to `postgres:16-alpine` inside the Compose network without exposing Postgres to the host, while `offsite.sh` runs on the host where cloud/rclone credentials live.
- **RPO (Recovery Point Objective):** 24 hours (daily dump + offsite sync).
- **RTO (Recovery Time Objective):** ~15–30 minutes (provision host, restore `.dump` via `pg_restore`, restore uploads tarball / S3-compatible bucket).

> **Important:** A backup stored only on the same server disk (`backend_backups` volume) is **not** a real backup. Configure `RCLONE_REMOTE` (with `rclone crypt`) and schedule `infra/backup/offsite.sh` on the host before relying on backups.
> **Note:** `infra/backup/backup.sh` and `infra/backup/restore_test.sh` are container-oriented scripts (they default to `BACKUP_ROOT=/backups`, `UPLOADS_DIR=/uploads`, `PGHOST=postgres`). Run them inside the `backup` container via `docker compose run` or `docker compose exec`, not directly on the host without overriding those env vars.

## 2. Manual Backup, Volume Discovery & Offsite Sync
```bash
# Discover the Compose-prefixed uploads volume name (for inspection or volume operations)
docker compose -f docker-compose.yml -f docker-compose.prod.yml config --volumes
docker volume ls --filter name=uploads -q

# Run on-demand backup via a one-off backup container (does not require backup service to already be running)
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup run --rm --no-deps backup /infra/backup/backup.sh

# Or exec into the already-running backup container
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup exec backup /infra/backup/backup.sh

# Sync backups off-server (run on host)
RCLONE_REMOTE=hiin-crypt:hi-in-backups bash infra/backup/offsite.sh
```

## 3. Automated Scratch Restore Drill & Checksum Verification (Safe — Never Touches Live DB)
`infra/backup/restore_test.sh` refuses to run if `SCRATCH_RESTORE_DB` equals `POSTGRES_DB`:
```bash
# 1. Verify latest SHA-256 checksums in /backups/daily
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup run --rm --no-deps backup \
  sh -c 'cd /backups/daily && sha256sum -c "$(ls -1t checksums_*.sha256 | head -n 1)"'

# 2. Run scratch-DB restore drill
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup run --rm --no-deps backup \
  /infra/backup/restore_test.sh
```

## 4. Restore Drill Checklist
- [ ] Verify latest `checksums_*.sha256` with `sha256sum -c` in `/backups/daily`.
- [ ] Run `restore_test.sh` and confirm row counts for `users`, `properties`, `documents`, `uploaded_files`, and `alembic_version`.
- [ ] Confirm `offsite.sh` synced the latest dump to the `rclone crypt` remote (`rclone ls $RCLONE_REMOTE`).
- [ ] Confirm `rclone crypt` password + salt2 are stored offline in your password manager (not on the server).
