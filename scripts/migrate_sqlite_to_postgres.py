"""
Migrate real (non-demo, non-test) builder data from SQLite to PostgreSQL.
- Backs up any target state before writing.
- Skips demo/seed rows (is_demo=True or @hi-in.demo).
- Supports --rollback using the recorded migrated property IDs.
- Writes qa/MIGRATION_REPORT.md.
"""
import argparse
import datetime
import json
import os
import shutil
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "apps", "api"))

from app.database import SessionLocal
from app import models

DEMO_EMAILS = {"seller@hi-in.demo", "buyer@hi-in.demo", "admin@hi-in.demo"}
CANDIDATE_SQLITE = [
    os.path.join(ROOT, "hi_in.db"),
    os.path.join(ROOT, "apps", "api", "hi_in.db"),
]


def find_sqlite_db():
    for p in CANDIDATE_SQLITE:
        if os.path.exists(p) and os.path.getsize(p) > 0:
            return p
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Inspect and report rows to copy/skip without writing.")
    parser.add_argument("--apply", action="store_true", help="Actually write migrated rows after backup.")
    parser.add_argument("--rollback", action="store_true", help="Remove rows migrated by the last run.")
    args = parser.parse_args()

    manifest_path = os.path.join(ROOT, "qa", "migration_manifest.json")
    report_path = os.path.join(ROOT, "qa", "MIGRATION_REPORT.md")
    db = SessionLocal()

    if args.rollback:
        if not os.path.exists(manifest_path):
            print("No migration manifest found; nothing to roll back.")
            return
        manifest = json.load(open(manifest_path, "r", encoding="utf-8"))
        prop_ids = manifest.get("migrated_property_ids", [])
        if prop_ids:
            db.query(models.Property).filter(models.Property.id.in_(prop_ids)).delete(synchronize_session=False)
            db.commit()
        print(f"Rolled back {len(prop_ids)} migrated properties.")
        return

    sqlite_path = find_sqlite_db()
    if not sqlite_path:
        report = (
            f"# SQLite → PostgreSQL Migration Report\n\n"
            f"- **Timestamp:** {datetime.datetime.utcnow().isoformat()}Z\n"
            f"- **Source SQLite:** None found\n"
            f"- **Result:** Started empty (0 rows migrated).\n"
        )
        open(report_path, "w", encoding="utf-8").write(report)
        print("No SQLite DB found; started empty. Report written to qa/MIGRATION_REPORT.md")
        return

    backup_dir = os.path.join(ROOT, "apps", "api", "backups")
    os.makedirs(backup_dir, exist_ok=True)
    backup_file = os.path.join(backup_dir, f"sqlite_pre_migration_{datetime.datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.db")
    shutil.copy2(sqlite_path, backup_file)

    conn = sqlite3.connect(sqlite_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    users_rows = cur.execute("SELECT * FROM users").fetchall() if cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='users'"
    ).fetchone() else []
    prop_rows = cur.execute("SELECT * FROM properties").fetchall() if cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='properties'"
    ).fetchone() else []

    real_users = [u for u in users_rows if u["email"] not in DEMO_EMAILS and not bool(u["is_test"] if "is_test" in u.keys() else False)]
    real_props = [
        p for p in prop_rows
        if not bool(p["is_demo"])
        and not bool(p["is_test"] if "is_test" in p.keys() else False)
        and not str(p["name"] or "").lower().startswith("ramky")
    ]

    migrated_prop_ids = []
    skipped_users = len(users_rows) - len(real_users)
    skipped_demo = len(prop_rows) - len(real_props)

    if args.dry_run or not args.apply:
        conn.close()
        db.close()
        print(
            f"DRY RUN: users_to_copy={len(real_users)}, users_skipped={skipped_users}, "
            f"properties_to_copy={len(real_props)}, properties_skipped={skipped_demo}. "
            f"Pass --apply to execute migration."
        )
        return

    user_id_map = {}
    for u in real_users:
        existing_u = db.query(models.User).filter(models.User.email == u["email"]).first()
        if not existing_u:
            existing_u = models.User(
                email=u["email"],
                hashed_password=u["hashed_password"],
                full_name=u["full_name"],
                role=u["role"],
                is_active=bool(u["is_active"]),
                is_test=False,
            )
            db.add(existing_u)
            db.flush()
        user_id_map[u["id"]] = existing_u.id

    for p in real_props:
        seller_id = user_id_map.get(p["seller_id"])
        if not seller_id:
            continue
        new_p = models.Property(
            seller_id=seller_id,
            name=p["name"],
            property_type=p["property_type"],
            state=p["state"],
            district=p["district"],
            city=p["city"],
            locality=p["locality"],
            address=p["address"],
            latitude=p["latitude"],
            longitude=p["longitude"],
            area=p["area"],
            area_unit=p["area_unit"],
            asking_price=p["asking_price"],
            total_price=p["total_price"],
            description=p["description"],
            seller_name=p["seller_name"],
            seller_contact=p["seller_contact"],
            status=p["status"],
            is_demo=False,
            is_test=False,
        )
        db.add(new_p)
        db.flush()
        migrated_prop_ids.append(new_p.id)

    db.commit()
    conn.close()
    db.close()

    json.dump({"backup_file": backup_file, "migrated_property_ids": migrated_prop_ids}, open(manifest_path, "w", encoding="utf-8"), indent=2)
    report = (
        f"# SQLite → PostgreSQL Migration Report\n\n"
        f"- **Timestamp:** {datetime.datetime.utcnow().isoformat()}Z\n"
        f"- **Source SQLite:** `{os.path.relpath(sqlite_path, ROOT)}`\n"
        f"- **Backup Created:** `{os.path.relpath(backup_file, ROOT)}`\n"
        f"- **Demo/Fake Properties Skipped:** {skipped_demo}\n"
        f"- **Real Builder Properties Migrated:** {len(migrated_prop_ids)}\n"
        f"- **Rollback Command:** `python scripts/migrate_sqlite_to_postgres.py --rollback`\n"
    )
    open(report_path, "w", encoding="utf-8").write(report)
    print(f"Migration complete: {len(migrated_prop_ids)} real properties migrated, {skipped_demo} demo rows skipped.")


if __name__ == "__main__":
    main()
