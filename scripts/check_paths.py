"""
Guard against stale pre-monorepo repo layout path references (`backend/` or `frontend/`).

Scans git-tracked files (excluding historical audit docs under `qa/`, `docs/inventory/`,
pre-move deploy/audit docs, and this script) and fails with exit code 1 if any file
still contains `backend/` or `frontend/` as a repository path prefix.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

EXCLUDED_PREFIXES = (
    "qa/",
    "docs/inventory/",
)
EXCLUDED_FILES = {
    "scripts/check_paths.py",
    "docs/ops/DEPLOY_1B2A.md",
    "docs/ops/DEPLOY_1B2B.md",
}

STALE_PATH_RE = re.compile(r"(?<![A-Za-z0-9_.-])(?:backend|frontend)/")


def get_tracked_files() -> list[str]:
    out = subprocess.check_output(
        ["git", "ls-files"],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return [line.strip() for line in out.splitlines() if line.strip()]


def is_excluded(rel_path: str) -> bool:
    norm = rel_path.replace("\\", "/")
    if norm in EXCLUDED_FILES:
        return True
    return any(norm.startswith(prefix) for prefix in EXCLUDED_PREFIXES)


def main() -> None:
    violations: list[tuple[str, int, str]] = []
    for rel_path in get_tracked_files():
        if is_excluded(rel_path):
            continue
        full = os.path.join(ROOT, rel_path)
        if not os.path.isfile(full):
            continue
        try:
            with open(full, "r", encoding="utf-8") as fh:
                for lineno, line in enumerate(fh, 1):
                    if STALE_PATH_RE.search(line):
                        violations.append((rel_path, lineno, line.rstrip()))
        except UnicodeDecodeError:
            continue

    if violations:
        print(f"PATH CHECK FAILED: {len(violations)} stale 'backend/' or 'frontend/' reference(s) found:")
        for rel_path, lineno, line in violations:
            print(f"  {rel_path}:{lineno}: {line}")
        sys.exit(1)

    print("PATH CHECK PASSED: 0 stale 'backend/' or 'frontend/' references found.")


if __name__ == "__main__":
    main()
