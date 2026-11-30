import time
from playwright.sync_api import sync_playwright

def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1280, 'height': 900})
        page = context.new_page()

        print("Navigating to property 1...")
        page.goto("http://localhost:5173/properties/1", wait_until="networkidle")
        time.sleep(2)

        # Scroll to Neighbourhood section
        neighbourhood = page.locator("#neighbourhood")
        if neighbourhood.count() > 0:
            neighbourhood.scroll_into_view_if_needed()
            time.sleep(1)

        # Click AI Analysis button in neighbourhood section
        ai_btn = page.locator("#neighbourhood button:has-text('AI analysis')")
        if ai_btn.count() > 0:
            print("Clicking AI analysis button in neighbourhood section...")
            ai_btn.click()
            time.sleep(2.5) # allow demo analysis animation

        # Screenshot 1: Comparison Bars view with active Ratnadeep Road Analysis Summary
        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/88-neighbourhood-bars-summary.png", full_page=False)
        print("Captured 88-neighbourhood-bars-summary.png")

        # Select Jubilee Hills Checkpost (metro)
        metro_chip = page.locator("button:has-text('Jubilee Hills Checkpost')")
        if metro_chip.count() > 0:
            print("Clicking Jubilee Hills Checkpost chip...")
            metro_chip.first.click()
            time.sleep(1)

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/89-neighbourhood-metro-summary.png", full_page=False)
        print("Captured 89-neighbourhood-metro-summary.png")

        # Switch to GeoAI Road Map view
        map_btn = page.locator("#neighbourhood button:has-text('GeoAI Road Map')")
        if map_btn.count() > 0:
            print("Clicking GeoAI Road Map button...")
            map_btn.click()
            time.sleep(2) # Leaflet tile loading

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/90-neighbourhood-geoai-map.png", full_page=False)
        print("Captured 90-neighbourhood-geoai-map.png")

        # Select Oakridge International in map view
        oak_chip = page.locator("button:has-text('Oakridge International')")
        if oak_chip.count() > 0:
            print("Clicking Oakridge International chip in map view...")
            oak_chip.first.click()
            time.sleep(1.5)

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/91-neighbourhood-oakridge-map.png", full_page=False)
        print("Captured 91-neighbourhood-oakridge-map.png")

        browser.close()

if __name__ == '__main__':
    run()
