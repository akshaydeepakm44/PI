"""
CI Check: Fail if demo fixtures or 'Sample analysis' appear in a production Vite bundle.
"""
import glob
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_ASSETS = os.path.join(ROOT, "apps", "web", "dist", "assets", "*.js")

FORBIDDEN_IN_PROD = [
    "Sample analysis",
    "Lakeview Residency (Sample)",
    "Northfield Builders (Sample)",
    "Homefront Portal (Sample)",
    "Simulated demonstration",
    "SAMPLE_STANDOUT",
    "SAMPLE_ADVISOR_READ_GENERAL",
]


def main():
    files = glob.glob(DIST_ASSETS)
    if not files:
        print("ERROR: No production JS bundles found in apps/web/dist/assets/. Run vite build first.", file=sys.stderr)
        sys.exit(1)

    hits = []
    for fp in files:
        text = open(fp, "r", encoding="utf-8", errors="ignore").read()
        for token in FORBIDDEN_IN_PROD:
            if token in text:
                hits.append(f"{os.path.basename(fp)}: found forbidden demo token '{token}'")

    if hits:
        print("PRODUCTION BUNDLE CHECK FAILED:")
        for h in hits:
            print("  -", h)
        sys.exit(1)
    print(f"PRODUCTION BUNDLE CHECK PASSED: {len(files)} bundle(s) clean of demo strings.")


if __name__ == "__main__":
    main()
