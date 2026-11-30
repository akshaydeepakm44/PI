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

def verify():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 1100})
        page = context.new_page()

        print("Navigating to Property 1 detail page...")
        page.goto(f"{BASE_URL}/properties/1", wait_until="domcontentloaded", timeout=15000)
        time.sleep(2)

        commute_sec = page.locator("section#commute")
        commute_sec.scroll_into_view_if_needed()
        time.sleep(1)

        c_btn = commute_sec.locator("button:has-text('AI analysis')")
        if c_btn.is_visible():
            c_btn.click()
            commute_sec.locator("text=My Commute Intelligence Briefing").wait_for(timeout=10000)
            time.sleep(2.5)

        # Switch to Streets basemap for clearest Google Maps view
        streets_btn = commute_sec.locator("button:has-text('Streets')")
        if streets_btn.is_visible():
            streets_btn.click()
            time.sleep(2)

        # 1. Capture DLF Cyber City (Google Maps dual routes + route pills)
        p72 = os.path.join(SCREENSHOT_DIR, "72-google-maps-dlf.png")
        commute_sec.screenshot(path=p72)
        copy_to_artifacts(p72)
        print("Captured 72-google-maps-dlf.png")

        # 2. Select Oakridge International (Google Maps dual routes + route pills)
        print("Selecting Oakridge International...")
        oak_card = commute_sec.locator("text=Oakridge International").first
        oak_card.click()
        time.sleep(2.5)

        p73 = os.path.join(SCREENSHOT_DIR, "73-google-maps-oakridge.png")
        commute_sec.screenshot(path=p73)
        copy_to_artifacts(p73)
        print("Captured 73-google-maps-oakridge.png")

        # 3. Zoom into map view of Oakridge to show the clean parallel dual route lines
        map_container = commute_sec.locator(".leaflet-container")
        p74 = os.path.join(SCREENSHOT_DIR, "74-oakridge-map-zoom.png")
        map_container.screenshot(path=p74)
        copy_to_artifacts(p74)
        print("Captured 74-oakridge-map-zoom.png")

        # 4. Click the Alternate Route card to toggle active route
        alt_card = commute_sec.locator("text=Alternate Route (Street Network)").first
        if alt_card.is_visible():
            print("Clicking Alternate Route card...")
            alt_card.click()
            time.sleep(2)
            p75 = os.path.join(SCREENSHOT_DIR, "75-oakridge-alternate-selected.png")
            commute_sec.screenshot(path=p75)
            copy_to_artifacts(p75)
            print("Captured 75-oakridge-alternate-selected.png")

        browser.close()
        print("\nAll Google Maps style route screenshots captured successfully!")

if __name__ == "__main__":
    verify()
