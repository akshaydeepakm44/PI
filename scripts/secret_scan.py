"""
Phase 5 Security Check: Scan working tree and git history for accidental secrets.
Reports found / not found ONLY — never prints secret values.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SECRET_PATTERNS = [
    re.compile(r"sk-[A-Za-z0-9]{20,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"AIza[0-9A-Za-z\-_]{30,}"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
]


def scan_working_tree() -> bool:
    for dirpath, _, filenames in os.walk(ROOT):
        norm = dirpath.replace("\\", "/")
        if "/.git" in norm or "/node_modules" in norm or "/.venv" in norm or "/dist" in norm:
            continue
        for fn in filenames:
            if fn.endswith((".png", ".jpg", ".jpeg", ".pdf", ".db", ".woff2", ".ttf")):
                continue
            fp = os.path.join(dirpath, fn)
            try:
                text = open(fp, "r", encoding="utf-8", errors="ignore").read()
                for pat in SECRET_PATTERNS:
                    if pat.search(text):
                        return True
            except Exception:
                pass
    return False


def scan_git_history() -> bool:
    for pat_str in ["sk-", "ghp_", "AIza", "BEGIN PRIVATE KEY"]:
        res = subprocess.run(
            ["git", "-C", ROOT, "log", "-S", pat_str, "--oneline"],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0 and res.stdout.strip():
            return True
    return False


def main():
    wt_found = scan_working_tree()
    git_found = scan_git_history()
    print(f"Working tree secret scan: {'found' if wt_found else 'not found'}")
    print(f"Git history secret scan: {'found' if git_found else 'not found'}")


if __name__ == "__main__":
    main()
