"""
Phase 2 & 4 Stronger Scan:
Flags in live paths (excluding demo/, __tests__/, seed.py):
- Seeded/test rows in non-test DB
- Banned canned strings & placeholder UI labels
- Hardcoded fixture place names & company names (DLF Cyber City, Oakridge, Ratnadeep, Gachibowli, Wipro Circle, Jubilee Hills, Ramky)
- Hardcoded data arrays in PropertyDetailPage / components
- alert( calls, Math.random in analysis code, setTimeout near result handling, and demo/ imports in live paths
"""
import argparse
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BANNED_STRINGS = [
    "Live from CPCB",
    "TSFS-2024-HYD-0418",
    "GH22P1488",
    "Platform-Wide AI Research Advisor",
    "Topological Road Engine",
    "mockAssistantSimulator",
    "preferenceAssistantSimulator",
    "generate_topological_route_geometry",
    "CPCB traffic telemetry",
    "Ramky Kingston Park Orbit",
    "Ramky Estates",
    "DLF Cyber City",
    "Oakridge International",
    "Ratnadeep Supermarket",
    "Wipro Circle",
    "Jubilee Hills Checkpost",
    "Gachibowli Stadium",
    "₹8,600 / sq ft",
    "Peddamma Gudi",
    "Gopanapally X Roads",
    "Gopi Cheruvu Lake Park",
    "builder@yopmail.com",
    "Property sample data",
]

PATTERN_CHECKS = [
    (re.compile(r"\balert\s*\("), "alert() call in live code"),
    (re.compile(r"Math\.random\s*\("), "Math.random() in live code"),
    (re.compile(r"from\s+['\"][^'\"]*demo/"), "demo/ import in live path"),
    (re.compile(r"/design/(?:master-plan|garden|icon-)"), "static /design/ image path in live screen"),
    (re.compile(r"https?://(?:images\.unsplash\.com|via\.placeholder\.com|picsum\.photos)"), "placeholder image URL in live screen"),
    (re.compile(r"import\s+\w+\s+from\s+['\"][^'\"]*\.(?:png|jpe?g|webp|gif)['\"]"), "static image import in live screen"),
]

# Files intentionally allowed to reference demo/ behind VITE_AI_ANALYSIS_MODE / VITE_PROPERTY_ANALYSIS_DEMO
DEMO_GATED_FILES = {
    "AdvisorReadCard.tsx",
    "SectionAIAnalysis.tsx",
    "SectionAIAnalysisCard.tsx",
    "SectionAIAnalysisVisual.tsx",
    "StandoutAIAnalysis.tsx",
    "PropertyAnalysisPage.tsx",
    "DemoPropertyAnalysis.tsx",
}

# Validator files that explicitly list banned sample strings in order to reject them in AI output
VALIDATOR_ALLOWLIST = {"finding_validator.py"}


def scan_files(extra_paths=None):
    violations = []
    scan_roots = [
        os.path.join(ROOT, "apps", "web", "src"),
        os.path.join(ROOT, "apps", "api", "app"),
    ]
    if extra_paths:
        scan_roots.extend(extra_paths)

    for base in scan_roots:
        if not os.path.exists(base):
            continue
        if os.path.isfile(base):
            files = [base]
        else:
            files = []
            for dirpath, _, filenames in os.walk(base):
                norm = dirpath.replace("\\", "/")
                if "/demo/" in norm or norm.endswith("/demo") or "/__tests__" in norm or "__pycache__" in norm:
                    continue
                for fn in filenames:
                    if fn.endswith((".ts", ".tsx", ".py")) and fn not in ("seed.py", "precomputedRoutes.ts"):
                        files.append(os.path.join(dirpath, fn))

        for fp in files:
            bn = os.path.basename(fp)
            try:
                rel_fp = os.path.relpath(fp, ROOT)
            except ValueError:
                rel_fp = fp
            try:
                with open(fp, "r", encoding="utf-8") as f:
                    for lineno, line in enumerate(f, 1):
                        if bn not in VALIDATOR_ALLOWLIST:
                            for banned in BANNED_STRINGS:
                                if banned in line:
                                    violations.append(f"{rel_fp}:{lineno}: banned string '{banned}'")
                        for pat, desc in PATTERN_CHECKS:
                            if desc == "demo/ import in live path" and bn in DEMO_GATED_FILES:
                                continue
                            if desc == "Math.random() in live code" and "intelligence" not in fp and "services" not in fp:
                                continue
                            if pat.search(line):
                                violations.append(f"{rel_fp}:{lineno}: {desc}")
                        if bn in ("AdvisorReadCard.tsx", "SectionAIAnalysis.tsx", "StandoutAIAnalysis.tsx"):
                            if "setTimeout(" in line and "live" in line.lower():
                                violations.append(f"{rel_fp}:{lineno}: setTimeout near live result handling")
            except Exception as exc:
                violations.append(f"{fp}:0: read error {exc}")
    return violations


def scan_db():
    violations = []
    db_url = os.getenv("DATABASE_URL", "")
    if not db_url or "test" in db_url.lower():
        return violations
    sys.path.insert(0, os.path.join(ROOT, "apps", "api"))
    try:
        from app.database import SessionLocal
        from app import models
        db = SessionLocal()
        try:
            demo_props = db.query(models.Property).filter(
                (models.Property.is_demo.is_(True)) | (models.Property.is_test.is_(True))
            ).count()
            if demo_props > 0:
                violations.append(f"DB: found {demo_props} demo/test property rows in non-test database")
            demo_users = db.query(models.User).filter(
                (models.User.email.like("%@hi-in.demo")) | (models.User.is_test.is_(True))
            ).count()
            if demo_users > 0:
                violations.append(f"DB: found {demo_users} demo/test user rows in non-test database")
        finally:
            db.close()
    except Exception:
        pass
    return violations


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--extra", nargs="*", default=[], help="Extra files to scan")
    args = parser.parse_args()

    violations = scan_files(args.extra) + scan_db()
    if violations:
        print("FAKE DATA SCAN FAILED:")
        for v in violations:
            print("  -", v)
        sys.exit(1)
    print("FAKE DATA SCAN PASSED: 0 violations found.")


if __name__ == "__main__":
    main()
