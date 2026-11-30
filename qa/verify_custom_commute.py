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

def verify_added():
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
            time.sleep(2)

        # Switch to Streets basemap
        streets_btn = commute_sec.locator("button:has-text('Streets')")
        if streets_btn.is_visible():
            streets_btn.click()
            time.sleep(1)

        # Open modal
        add_btn = commute_sec.locator("button:has-text('Add a commute destination')")
        if add_btn.is_visible():
            print("Opening Add Commute Destination modal...")
            add_btn.click()
            time.sleep(1)

            search_input = page.locator("input[placeholder*='Type city']")
            search_input.fill("HITEC City")
            time.sleep(2)

            # Click top suggestion
            suggestion = page.locator("div:has-text('HITEC City')").last
            if suggestion.is_visible():
                print("Clicking HITEC City suggestion...")
                suggestion.click()
                time.sleep(2.5)

            # Click Add Destination button
            submit_btn = page.locator("button:has-text('Add Destination')")
            if submit_btn.is_visible():
                print("Clicking Add Destination...")
                submit_btn.click()
                time.sleep(3)

            p71 = os.path.join(SCREENSHOT_DIR, "71-hitec-city-added-map.png")
            commute_sec.screenshot(path=p71)
            copy_to_artifacts(p71)
            print("Captured 71-hitec-city-added-map.png successfully!")

        browser.close()

if __name__ == "__main__":
    verify_added()
