"""
Idempotent migration script: copy existing files from local UPLOAD_DIR to an S3-compatible bucket
(Cloudflare R2, AWS S3, Backblaze B2, etc.).
Supports --dry-run, verifies size and MD5/ETag checksum, and never deletes source files.

Run from the host against the Compose `backend` container (mounts repo `./scripts` at `/scripts:ro`):
    docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm --no-deps \\
      -v "$PWD/scripts":/scripts:ro backend \\
      python /scripts/migrate_uploads_to_s3.py --dry-run
"""
import argparse
import hashlib
import os
import sys

# Support both host execution (<repo>/apps/api) and container bind-mount (/app in backend image).
_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
_REPO_BACKEND = os.path.join(os.path.dirname(_SCRIPT_DIR), "apps", "api")
for _candidate in (_REPO_BACKEND, "/app", os.getcwd()):
    if os.path.isdir(os.path.join(_candidate, "app")) and _candidate not in sys.path:
        sys.path.insert(0, _candidate)
        break

from app.config import settings
from app.services.storage import S3Storage


def md5_hex(data: bytes) -> str:
    return hashlib.md5(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description="Migrate local uploads to S3/MinIO bucket.")
    parser.add_argument("--dry-run", action="store_true", help="Report planned uploads without writing to S3.")
    args = parser.parse_args()

    upload_root = os.path.realpath(settings.UPLOAD_DIR)
    if not os.path.exists(upload_root):
        print(f"UPLOAD_DIR does not exist: {upload_root}")
        return

    s3 = None if args.dry_run else S3Storage()
    scanned = 0
    copied = 0
    skipped = 0
    verified = 0
    errors = 0

    for dirpath, _, filenames in os.walk(upload_root):
        for fname in sorted(filenames):
            if fname == ".gitkeep":
                continue
            full_path = os.path.join(dirpath, fname)
            rel_key = os.path.relpath(full_path, upload_root).replace("\\", "/")
            scanned += 1
            data = open(full_path, "rb").read()
            local_size = len(data)
            local_md5 = md5_hex(data)

            if args.dry_run:
                print(f"[DRY-RUN] would migrate {rel_key} ({local_size} bytes, md5={local_md5})")
                continue

            if s3.exists(rel_key) and s3.size(rel_key) == local_size:
                skipped += 1
                continue

            try:
                s3.save_bytes(rel_key, data)
                head = s3._client.head_object(Bucket=s3.bucket, Key=rel_key)
                remote_size = int(head.get("ContentLength", -1))
                remote_etag = str(head.get("ETag", "")).strip('"')
                if remote_size != local_size or (remote_etag and "-" not in remote_etag and remote_etag != local_md5):
                    raise ValueError(f"Checksum/size mismatch for {rel_key}")
                copied += 1
                verified += 1
            except Exception as exc:
                errors += 1
                print(f"ERROR migrating {rel_key}: {exc}", file=sys.stderr)

    print(
        f"Summary: scanned={scanned}, copied={copied}, skipped_existing={skipped}, "
        f"verified={verified}, errors={errors}, dry_run={args.dry_run}"
    )
    if errors > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
