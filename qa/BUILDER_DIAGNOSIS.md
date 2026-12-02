# Builder Dashboard Diagnosis (`qa/BUILDER_DIAGNOSIS.md`)

**Date:** 2026-12-02  
**Scope:** Problems 1–7 in `BuilderPage.tsx`, `PropertyDetailPage.tsx`, `properties.py`, `schemas.py`, `uploads.py`.

---

## Problem 1: Clicking "Save" sends the project to published / drafts appear on landing page
- **Backend public listing leak (`backend/app/routers/properties.py` line 28):**
  - `list_published_properties` queries `db.query(models.Property).filter(models.Property.status != "suspended")` instead of `models.Property.status == "published"`. As a result, `draft` listings appear on the landing page and directory immediately after saving.
- **Backend detail leak (`backend/app/routers/properties.py` lines 88–91):**
  - `get_property_detail` only blocks `prop.status == "suspended"`, allowing public access to `draft` properties.
- **Schema default (`backend/app/schemas.py` line 86):**
  - `PropertyBase.status: str = "published"` defaults new properties to `"published"` instead of `"draft"`.
- **Frontend Save/Publish (`frontend/src/pages/seller/BuilderPage.tsx` lines 253–254, 288, 396–410):**
  - `handleSave(true)` sets `status: 'published'` with **zero** completeness validation across required sections (`Save & Publish` button at line 405 is always enabled).
  - No autosave, no `version` optimistic locking, no `unpublish` action, and no published-snapshot / unpublished-changes handling.

## Problem 2 & 5: Hardcoded/fixed images in Builder and Buyer screens
- **Special Offer Image (`BuilderPage.tsx` lines 1697–1716):** Hardcoded `<img src="/design/master-plan.jpeg" alt="Offer preview" />`, non-functional `✕` button, no `<input type="file">`, no upload state.
- **Open Space & Landscaping (`BuilderPage.tsx` line 1869):** Hardcoded `<img src="/design/garden.jpeg" alt="" />`, no upload slot.
- **Master Plan Areas (`BuilderPage.tsx` line 2188):** Hardcoded `<img src="/design/master-plan.jpeg" alt="" />`, no upload slot.
- **Unit Configuration media (`BuilderPage.tsx` lines 2316–2342):** `Images (0/5)` and `Plan Images (0/5)` `Upload` buttons have no `onClick`, no `<input type="file">`, and no upload state.
- **Buyer screen (`frontend/src/pages/buyer/PropertyDetailPage.tsx` lines 560, 565, 570, 818, 887, 946):** Hardcoded `/design/icon-podium.png`, `/design/icon-security-story.png`, `/design/icon-sun-story.png`, `/design/icon-${item.icon}.png`, plus line 426 `'Property sample data'`.
- **Upload endpoint (`backend/app/routers/uploads.py` lines 1–53):** No magic-byte validation, no PIL decode/re-encode, no EXIF/GPS stripping, no file size limit, no thumbnail generation, no ownership check, no delete endpoint, and documents are stored in the public uploads folder.

## Problem 3: Latitude/longitude input fields, hardcoded coordinates, and Neighbourhood points
- **Manual lat/lng inputs (`BuilderPage.tsx` lines 858–888):** Renders explicit `<input placeholder="e.g., 17.385000" value={latitude} />` and `<input placeholder="e.g., 78.486700" value={longitude} />` fields.
- **Silent coordinate fallback (`BuilderPage.tsx` lines 269–270):** `latitude: parseFloat(latitude) || 17.4325`, `longitude: parseFloat(longitude) || 78.3412` silently injects hardcoded Hyderabad coordinates.
- **Neighbourhood/Walkability (`BuilderPage.tsx` lines 1735–1799):** Uses uncontrolled `defaultValue` inputs (edits are lost), hardcodes `coords: '17.4480, 78.3900'` at line 1752 with a dead `📍` button at line 1787, has no `<LocationPicker>`, no autocomplete suggestions, no auto-locate, and no backend road-routing distance/time calculation.

## Problem 4 & 7: Incomplete summary & missing review page
- **`BuilderPage.tsx` lines 2705–2745 (`activeSubItem === 'summary'`):**
  - Renders only 2 small cards (`Project Identity` with 5 fields and `Towers & Infrastructure` with 4 fields).
  - Hardcodes `Base Rate: ₹8,600 / sq ft` at **line 2727** and `<Link to="/properties/1">` at **line 2737**.
  - Omits Scale & Density, Status & Ownership, Phases details, Blocks table, Unit Configurations, Pricing & Offers, Media, Amenities, Master-plan areas, Sustainability, Safety, Neighbourhood points, Documents, and Contact.
  - No `/builder/properties/{id}/review` route and no Field Registry.

## Problem 6: Unit-level configuration is filled but not saved (Full Payload Trace)
1. **Form state (`BuilderPage.tsx` lines 196–199, 2272–2395):**
   - Only `selectedFloor` and `selectedArchetypes` exist in React state. There are no form fields/state for per-unit-configuration attributes (`label`, `bhk`, `facing`, `area`, `area_type`, `carpet_area`, `balcony_area`, `common_area_share`, `land_share`, `base_rate`, `price`, `floor_rise_rate`, `floor_rise_start_floor`, `facing_premium`, `view_premium`, `parking`, `corpus`, `maintenance_deposit`, `fsi`, `blocks_available`, `comments`, `floor_plan_image`).
2. **Save request (`BuilderPage.tsx` lines 261–301):**
   - `handleSave` builds `payload.modules_data` with only `{ pricing_breakdown, towers, master_plan, offers, outdoor_amenities, cycling_infrastructure, safety, status_ownership }`. **`unit_configurations` is completely omitted from `payload` and `modules_data`.**
   - Additionally, `phases`, `pricing` fields (`pricingBasis`, `facingPremiumDir`, `facingPremiumPrice`, `viewPremiumType`, `viewPremiumPrice`, `carParkingType`, `carParkingPrice`, `corpusFundAmount`, `fsiUsed`, `maintenanceDeposit`), `indoor_amenities`, `sustainability`, `open_space`, `master_plan_areas`, and `neighborhood` points are omitted from `payload.modules_data` (and many inputs use uncontrolled `defaultValue`).
3. **Load (`handleSelectProperty`, `BuilderPage.tsx` lines 325–352):**
   - Restores only `towers`, `outdoor_amenities`, `cycling_infrastructure`, `safety`, and `status_ownership`; drops `phases`, `unit_configurations`, `pricing`, `offers`, `media`, `indoor_amenities`, `sustainability`, and `neighborhood` points.
4. **Schema & Backend (`schemas.py` lines 83, 121; `properties.py` lines 125–279):**
   - `modules_data` is an untyped `Optional[Dict[str, Any]] = None` with no validation of `unit_configurations`, returning `200`/`201` silently when nested data is missing or invalid.

---

## Hardcoded / Sample Values Found in Builder & Buyer Screens
- `BuilderPage.tsx`:
  - Lines 106–119: `metroStations` (`Peddamma Gudi`, `17.4320, 78.4010`), `busStops` (`Gopanapally X Roads`, `Nallagandla Bus Stop`), `parksNearby` (`Gopi Cheruvu Lake Park`), `footpathCondition` (`Nallagandla Main Road`).
  - Lines 124–125: `landscapedGreenArea = '44500'`, `aboutGreenArea = 'Central green promenade with Japanese Zen garden...'`.
  - Lines 129–134: `indoorAmenities` prefilled descriptions (`40,000 sq ft clubhouse...`).
  - Lines 137–139: `totalBuiltUpArea = '165000'`, `totalSetbackArea = '12.5 meters...'`, `drivewaysArea = 'Two-lane peripheral...'`.
  - Lines 142–147: `sustainability` prefilled strings (`120 kWp rooftop solar...`, `14 recharge pits...`).
  - Lines 269–270: fallback `17.4325`, `78.3412`.
  - Line 1701 & 2188: `"/design/master-plan.jpeg"`.
  - Line 1752: `'Madhapur'`, `'3.9'`, `'17.4480, 78.3900'`.
  - Line 1869: `"/design/garden.jpeg"`.
  - Lines 1912, 1923, 1938, 2052, 2223: `defaultValue="Central promenade with shade trees"`, `defaultValue="builder@yopmail.com"`, `defaultValue="2026-07-28"`, `defaultValue="Air-conditioned party hall..."`, `defaultValue="balcony"`.
  - Lines 2727, 2737: `Base Rate: ₹8,600 / sq ft`, `to="/properties/1"`.
- `PropertyDetailPage.tsx`:
  - Line 426: `'Property sample data'`.
  - Lines 560, 565, 570, 818, 887, 946: `/design/icon-*.png`.
