"""
Static scan for prohibited anti-bot bypasses and HTML search scraping:
- Proxy rotation / unblocker services
- User-agent spoofing
- Stealth browsers
- Direct HTML search-engine scraping (DuckDuckGo HTML, Google/Bing HTML)
"""
import os
import re
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCAN_DIRS = [
    os.path.join(ROOT, "apps", "api", "app"),
    os.path.join(ROOT, "apps", "web", "src"),
]

PATTERNS = [
    ("proxy_rotation", re.compile(r"(rotating_proxy|proxy_pool|brightdata|oxylabs|scraperapi|zenrows|smartproxy)", re.I)),
    ("ua_spoofing", re.compile(r"(fake_useragent|UserAgent\(\)|random\.choice\([^)]*user_agent)", re.I)),
    ("stealth_browser", re.compile(r"(playwright_stealth|undetected_chromedriver|puppeteer-extra-plugin-stealth)", re.I)),
    ("html_search_scraping", re.compile(r"(html\.duckduckgo\.com|google\.com/search\?|bing\.com/search\?)", re.I)),
]


def scan_directory(dirs):
    violations = []
    for base in dirs:
        if not os.path.exists(base):
            continue
        for dirpath, _, filenames in os.walk(base):
            for fn in filenames:
                if not fn.endswith((".py", ".ts", ".tsx", ".js", ".jsx")):
                    continue
                p = os.path.join(dirpath, fn)
                with open(p, encoding="utf-8", errors="ignore") as f:
                    for lineno, line in enumerate(f, 1):
                        for label, rx in PATTERNS:
                            if rx.search(line):
                                violations.append(f"{p}:{lineno}: [{label}] {line.strip()[:120]}")
    return violations


def verify_planted_failure():
    with tempfile.TemporaryDirectory() as tmp:
        planted = os.path.join(tmp, "planted_bypass.py")
        with open(planted, "w", encoding="utf-8") as f:
            f.write('URL = "https://html.duckduckgo.com/html/"\nPROXY = "rotating_proxy"\n')
        hits = scan_directory([tmp])
        assert len(hits) >= 2, f"Expected planted scan to fail, got: {hits}"


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        verify_planted_failure()
        print("PLANTED VIOLATION TEST PASSED: scanner detected planted bypasses.")
        sys.exit(0)

    found = scan_directory(SCAN_DIRS)
    if found:
        print("ANTI-BYPASS SCAN FAILED:")
        for v in found:
            print(" ", v)
        sys.exit(1)
    print("ANTI-BYPASS SCAN PASSED: 0 violations found.")
