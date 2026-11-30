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
        page.goto(f"{BASE_URL}/properties/1", wait_until="networkidle", timeout=15000)
        time.sleep(2)

        commute_sec = page.locator("section#commute")
        commute_sec.scroll_into_view_if_needed()
        time.sleep(1)

        # 1. Capture Top Commute Cards (fixed layout, no overlap)
        p81 = os.path.join(SCREENSHOT_DIR, "81-top-commute-cards-fixed.png")
        commute_sec.screenshot(path=p81)
        copy_to_artifacts(p81)
        print("Captured 81-top-commute-cards-fixed.png")

        # Open AI Analysis in Commute section
        c_btn = commute_sec.locator("button:has-text('AI analysis')")
        if c_btn.is_visible():
            print("Clicking AI analysis button...")
            c_btn.click()
            page.wait_for_timeout(3000)

        # Switch to Streets basemap for clearest Google Maps view
        streets_btn = commute_sec.locator("button:has-text('Streets')")
        if streets_btn.is_visible():
            streets_btn.click()
            time.sleep(1.5)

        # 2. Capture All Destinations Synced (DLF Active)
        p82 = os.path.join(SCREENSHOT_DIR, "82-all-destinations-synced.png")
        commute_sec.screenshot(path=p82)
        copy_to_artifacts(p82)
        print("Captured 82-all-destinations-synced.png")

        # 3. Select Oakridge International
        print("Selecting Oakridge International in list...")
        oak_card = commute_sec.locator(".lg\\:col-span-5 div").filter(has_text="Oakridge International").first
        oak_card.click()
        time.sleep(2.5)

        p83 = os.path.join(SCREENSHOT_DIR, "83-oakridge-authentic-route.png")
        commute_sec.screenshot(path=p83)
        copy_to_artifacts(p83)
        print("Captured 83-oakridge-authentic-route.png")

        # 4. Select Indian School of Business
        print("Selecting Indian School of Business in list...")
        isb_card = commute_sec.locator(".lg\\:col-span-5 div").filter(has_text="Indian School of Business").first
        isb_card.click()
        time.sleep(2.5)

        p84 = os.path.join(SCREENSHOT_DIR, "84-isb-authentic-route.png")
        commute_sec.screenshot(path=p84)
        copy_to_artifacts(p84)
        print("Captured 84-isb-authentic-route.png")

        # 4b. Toggle Alternate Route for ISB
        print("Toggling Alternate Route for ISB...")
        alt_card = commute_sec.locator("text=Alternate Route (Street Network)").first
        if alt_card.is_visible():
            alt_card.click()
            time.sleep(2)
            p87 = os.path.join(SCREENSHOT_DIR, "87-isb-alternate-active.png")
            commute_sec.screenshot(path=p87)
            copy_to_artifacts(p87)
            print("Captured 87-isb-alternate-active.png")
            # switch back to primary
            prim_card = commute_sec.locator("text=Primary Route (Fastest Arterial)").first
            if prim_card.is_visible():
                prim_card.click()
                time.sleep(1)

        # 5. Select Gachibowli Stadium
        print("Selecting Gachibowli Stadium in list...")
        stadium_card = commute_sec.locator(".lg\\:col-span-5 div").filter(has_text="Gachibowli Stadium").first
        stadium_card.click()
        time.sleep(2.5)

        p85 = os.path.join(SCREENSHOT_DIR, "85-gachibowli-stadium-route.png")
        commute_sec.screenshot(path=p85)
        copy_to_artifacts(p85)
        print("Captured 85-gachibowli-stadium-route.png")

        # 6. Select Rajiv Gandhi Intl Airport
        print("Selecting Rajiv Gandhi Intl Airport in list...")
        rgia_card = commute_sec.locator(".lg\\:col-span-5 div").filter(has_text="Rajiv Gandhi Intl Airport").first
        rgia_card.click()
        time.sleep(2.5)

        p86 = os.path.join(SCREENSHOT_DIR, "86-rgia-airport-route.png")
        commute_sec.screenshot(path=p86)
        copy_to_artifacts(p86)
        print("Captured 86-rgia-airport-route.png")

        browser.close()
        print("All screenshots successfully captured!")

if __name__ == "__main__":
    verify()
