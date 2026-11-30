import time
from playwright.sync_api import sync_playwright

def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1280, 'height': 1100})
        page = context.new_page()

        page.goto("http://localhost:5173/properties/1", wait_until="networkidle")
        time.sleep(1.5)

        # Click AI Analysis
        ai_btn = page.locator("#neighbourhood button:has-text('AI analysis')")
        if ai_btn.count() > 0:
            ai_btn.click()
            time.sleep(2)

        # Scroll to Road Analysis Summary
        summary_elem = page.locator("text=Road Analysis Summary:")
        if summary_elem.count() > 0:
            summary_elem.scroll_into_view_if_needed()
            time.sleep(1)

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/92-neighbourhood-summary-detail.png")
        print("Captured 92-neighbourhood-summary-detail.png")

        # Click Metro and capture updated summary
        metro_chip = page.locator("button:has-text('Jubilee Hills Checkpost')")
        if metro_chip.count() > 0:
            metro_chip.first.click()
            time.sleep(1)

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/93-neighbourhood-metro-summary-detail.png")
        print("Captured 93-neighbourhood-metro-summary-detail.png")

        # Switch to Map view and capture map + summary together
        map_btn = page.locator("#neighbourhood button:has-text('GeoAI Road Map')")
        if map_btn.count() > 0:
            map_btn.click()
            time.sleep(2)

        page.screenshot(path="C:/Users/aksha/.gemini/antigravity/brain/aa3729f7-33d3-4572-8bec-32244996d55c/94-neighbourhood-map-plus-summary.png")
        print("Captured 94-neighbourhood-map-plus-summary.png")

        browser.close()

if __name__ == '__main__':
    run()
