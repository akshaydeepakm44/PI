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
            print("Clicking Commute AI analysis button...")
            c_btn.click()
            commute_sec.locator("text=My Commute Intelligence Briefing").wait_for(timeout=10000)
            time.sleep(3)

        # Switch to Streets basemap for clearest road view
        streets_btn = commute_sec.locator("button:has-text('Streets')")
        if streets_btn.is_visible():
            streets_btn.click()
            time.sleep(2)

        # 1. Full commute view with DLF Cyber City active
        p67 = os.path.join(SCREENSHOT_DIR, "67-dlf-real-roads-full.png")
        commute_sec.screenshot(path=p67)
        copy_to_artifacts(p67)
        print("Captured 67-dlf-real-roads-full.png")

        # 2. Zoom in onto the map container to inspect street-level road alignment
        zoom_in_btn = commute_sec.locator(".leaflet-control-zoom-in")
        if zoom_in_btn.is_visible():
            print("Zooming in to street level...")
            zoom_in_btn.click()
            time.sleep(0.5)
            zoom_in_btn.click()
            time.sleep(0.5)
            zoom_in_btn.click()
            time.sleep(2)

        map_container = commute_sec.locator(".leaflet-container")
        p68 = os.path.join(SCREENSHOT_DIR, "68-dlf-street-zoom-roads.png")
        map_container.screenshot(path=p68)
        copy_to_artifacts(p68)
        print("Captured 68-dlf-street-zoom-roads.png (Street level zoom)")

        # 3. Select Oakridge International
        print("Selecting Oakridge International...")
        oak_card = commute_sec.locator("text=Oakridge International").first
        oak_card.click()
        time.sleep(2)

        p69 = os.path.join(SCREENSHOT_DIR, "69-oakridge-real-roads.png")
        commute_sec.screenshot(path=p69)
        copy_to_artifacts(p69)
        print("Captured 69-oakridge-real-roads.png")

        # 4. Add a commute destination: "HITEC City"
        print("Testing Add a commute destination with live geocode & routing...")
        add_btn = commute_sec.locator("button:has-text('Add a commute destination')")
        if add_btn.is_visible():
            add_btn.click()
            time.sleep(1)

            search_input = page.locator("input[placeholder*='Search any place']")
            search_input.fill("HITEC City")
            time.sleep(1.5)

            # Click top suggestion
            suggestion = page.locator("div:has-text('HITEC City')").first
            suggestion.click()
            time.sleep(3) # Wait for live OSRM routing

            # Submit modal
            submit_modal_btn = page.locator("button:has-text('Add to Commute Analysis')")
            submit_modal_btn.click()
            time.sleep(3)

            p70 = os.path.join(SCREENSHOT_DIR, "70-hitec-city-real-roads.png")
            commute_sec.screenshot(path=p70)
            copy_to_artifacts(p70)
            print("Captured 70-hitec-city-real-roads.png")

        browser.close()
        print("\nAll verification screenshots captured successfully!")

if __name__ == "__main__":
    verify()
