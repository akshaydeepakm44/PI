"""
Explicit developer seed script.
- Never runs automatically at startup.
- Requires --i-understand-this-is-fake flag.
- Refuses to run when APP_ENV is staging or production.
- Marks every created row is_test=True and never modifies existing rows.
"""
import argparse
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "apps", "api"))

from app.config import settings
from app.database import SessionLocal
from app import models
from app.auth import hash_password


def main():
    parser = argparse.ArgumentParser(description="Explicit fake dev seed (non-production only).")
    parser.add_argument(
        "--i-understand-this-is-fake",
        action="store_true",
        help="Required acknowledgment that seeded rows are synthetic test data.",
    )
    args = parser.parse_args()

    if not args.i_understand_this_is_fake:
        print("Refused: pass --i-understand-this-is-fake to run dev_seed.py.", file=sys.stderr)
        sys.exit(1)

    env = (os.getenv("APP_ENV") or settings.APP_ENV or "dev").lower()
    if env in ("production", "prod", "staging"):
        print(f"Refused: dev_seed.py cannot run in APP_ENV={env}.", file=sys.stderr)
        sys.exit(1)

    db = SessionLocal()
    try:
        seller = db.query(models.User).filter(models.User.email == "dev-seller@test.local").first()
        if not seller:
            seller = models.User(
                email="dev-seller@test.local",
                hashed_password=hash_password("dev-test-only"),
                full_name="Northfield Builders (Test)",
                role="seller",
                is_test=True,
            )
            db.add(seller)
            db.flush()

        existing = db.query(models.Property).filter(
            models.Property.name == "Lakeview Residency (Test)",
            models.Property.is_test.is_(True),
        ).first()
        if not existing:
            prop = models.Property(
                seller_id=seller.id,
                name="Lakeview Residency (Test)",
                property_type="apartment",
                state="Sample State",
                district="Sample District",
                city="Sample City",
                locality="Sample Nagar",
                address="Plot 1, Sample Nagar",
                latitude=17.4401,
                longitude=78.3489,
                area=1500.0,
                area_unit="sq ft",
                asking_price="95 L",
                total_price=9500000.0,
                description="Synthetic test property created by scripts/dev_seed.py.",
                seller_name="Northfield Builders (Test)",
                seller_contact="N/A",
                status="published",
                is_demo=True,
                is_test=True,
            )
            db.add(prop)

        db.commit()
        print("Dev test seed completed (is_test=True). Existing rows untouched.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
