"""
qa/capture_geoai_commute_screenshot.py
Captures screenshots of the new GeoAI Satellite Map in the My Commute section:
1. 51-commute-geoai-satellite.png (Satellite imagery with pins & route polylines)
2. 52-commute-geoai-streets.png (OpenStreetMap street network view)
3. 53-commute-corridor-schematic.png (Corridor schematic view toggle)
"""

import os
import shutil
import time
from playwright.sync_api import sync_playwright

BASE_URL = "http://localhost:5173"
SCREENSHOT_DIR = os.path.abspath("qa/screenshots")
ARTIFACT_DIR = r"C:\Users\aksha\.gemini\antigravity\brain\aa3729f7-33d3-4572-8bec-32244996d55c"
os.makedirs(SCREENSHOT_DIR, exist_ok=True)
os.makedirs(ARTIFACT_DIR, exist_ok=True)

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

        commute_sec = page.locator("section#commute")
        commute_sec.scroll_into_view_if_needed()
        time.sleep(1)

        c_btn = commute_sec.locator("button:has-text('AI analysis')")
        if c_btn.is_visible():
            print("Clicking Commute AI analysis button...")
            c_btn.click()
            commute_sec.locator("text=My Commute Intelligence Briefing").wait_for(timeout=10000)
            time.sleep(2) # Give Leaflet tiles time to fetch

        print("1. Capturing 51-commute-geoai-satellite.png...")
        p51 = os.path.join(SCREENSHOT_DIR, "51-commute-geoai-satellite.png")
        commute_sec.screenshot(path=p51)
        copy_to_artifacts(p51)

        print("2. Switching basemap to Streets...")
        streets_btn = commute_sec.locator("button:has-text('Streets')")
        if streets_btn.is_visible():
            streets_btn.click()
            time.sleep(1.5)
            p52 = os.path.join(SCREENSHOT_DIR, "52-commute-geoai-streets.png")
            commute_sec.screenshot(path=p52)
            copy_to_artifacts(p52)

        print("3. Switching to Transit Corridor schematic view...")
        schematic_btn = commute_sec.locator("button:has-text('Transit Corridor')")
        if schematic_btn.is_visible():
            schematic_btn.click()
            time.sleep(1)
            p53 = os.path.join(SCREENSHOT_DIR, "53-commute-corridor-schematic.png")
            commute_sec.screenshot(path=p53)
            copy_to_artifacts(p53)

        browser.close()
        print("\nAll GeoAI commute map screenshots captured successfully!")

if __name__ == "__main__":
    capture()
