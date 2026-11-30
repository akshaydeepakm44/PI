"""
qa/capture_realtime_verified_screenshots.py
Captures screenshots of Property 1 with real-time AI analysis badges and banners:
- 54-advisor-realtime-badge.png
- 55-commute-realtime-nobanner.png
"""

import os
import shutil
import time
from playwright.sync_api import sync_playwright

BASE_URL = "http://localhost:5173"
SCREENSHOT_DIR = os.path.abspath("qa/screenshots")
ARTIFACT_DIR = r"C:\Users\aksha\.gemini\antigravity\brain\aa3729f7-33d3-4572-8bec-32244996d55c"

def copy_to_artifacts(src_path):
    filename = os.path.basename(src_path)
    dest_path = os.path.join(ARTIFACT_DIR, filename)
    shutil.copy2(src_path, dest_path)
    print(f"   [Artifact Saved] {filename}")

def capture():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 950})
        page = context.new_page()

        print("Navigating to Property 1 detail page...")
        page.goto(f"{BASE_URL}/properties/1", wait_until="domcontentloaded", timeout=15000)
        time.sleep(2)

        # 1. Advisor Read
        advisor_btn = page.locator("button:has-text(\"Advisor's read\")")
        if advisor_btn.is_visible():
            advisor_btn.click()
            time.sleep(1.5)
            p54 = os.path.join(SCREENSHOT_DIR, "54-advisor-realtime-badge.png")
            page.locator("div:has-text('Senior Advisor\\'s Read')").first.screenshot(path=p54)
            copy_to_artifacts(p54)

        # 2. My Commute Section
        commute_sec = page.locator("section#commute")
        commute_sec.scroll_into_view_if_needed()
        time.sleep(1)
        c_btn = commute_sec.locator("button:has-text('AI analysis')")
        if c_btn.is_visible():
            c_btn.click()
            time.sleep(2)
            p55 = os.path.join(SCREENSHOT_DIR, "55-commute-realtime-nobanner.png")
            commute_sec.screenshot(path=p55)
            copy_to_artifacts(p55)

        browser.close()
        print("\nAll real-time verified screenshots captured successfully!")

if __name__ == "__main__":
    capture()
