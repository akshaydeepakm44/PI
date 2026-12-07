# 04 — Builder Fields Complete Inventory

> **Sources of truth:** [BuilderPage.tsx](file:///d:/Ref-Prop/apps/web/src/pages/seller/BuilderPage.tsx), [builderSchema.json](file:///d:/Ref-Prop/apps/web/src/config/builderSchema.json), [builderFieldRegistry.ts](file:///d:/Ref-Prop/apps/web/src/config/builderFieldRegistry.ts), [fields_catalogue.yaml](file:///d:/Ref-Prop/apps/api/app/config/fields_catalogue.yaml) (69 fields across 16 groups), and [models.py](file:///d:/Ref-Prop/apps/api/app/models.py) (`Property` + normalized tables).
> **Architectural Note:** `properties.py` writes builder submissions into `Property` columns and the `Property.modules_data` JSON blob — **never** into the normalized tables (`PropertyPhase`, `Block`, `UnitType`, `Offer`, `CommutePlace`, `Amenity`, `SustainabilityFeature`, `SafetyFeature`, `Media`).

---

## 1. Project & Location (`project`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| project | Project Name | `name` (`projectName`) | string | yes | non-empty string | `Property.name` | `PropertyDetailPage` (Hero) | `all` (`packet_builder`, `advisor_pipeline`, `ai_analyst`) |
| project | Builder / Developer Name | `seller_name` (`builderName`) | string | yes | non-empty string | `Property.seller_name` | `PropertyDetailPage` (Header/Contact) | `record_source` (via `advisor_pipeline`) |
| project | RERA Registration No | `rera_number` (`reraNo`) | string | yes | `rera_id_format` | `Property.rera_number` | `PropertyDetailPage` | `advisor_pipeline`, `record_source` |
| project | Project Type | `property_type` (`projectType`) | select | yes | `Apartments (APT)`, `Villas`, `Plots`, etc. | `Property.property_type` | `PropertyDetailPage`, `DirectoryPage` | `standout_engine`, `peer_engine` |
| project | Project USP | `usp` (`projectUSP`) | text | no | free text | `Property.usp` | `PropertyDetailPage` (Overview) | None |
| project | Project Overview | `overview` (`projectOverview`) | text | no | free text | `Property.overview` | `PropertyDetailPage` (Overview) | `ai_analyst` |
| project | City | `city` | string | yes | non-empty string | `Property.city` | `PropertyDetailPage`, `DirectoryPage` | `standout_engine`, `peer_engine`, `advisor_pipeline`, `air_quality` |
| project | Locality / Area | `locality` (`area`) | string | yes | non-empty string | `Property.locality` & `Property.area` | `PropertyDetailPage`, `DirectoryPage` | `peer_engine`, `ai_analyst` |
| project | Site Address | `address` | string | no | free text | `Property.address` | `PropertyDetailPage` | `ai_analyst` |
| project | Latitude | `latitude` | number | yes | valid lat | `Property.latitude` | `PropertyMap` | `neighbourhood`, `liveability`, `commute`, `master_plan` (solar), `advisor_pipeline` |
| project | Longitude | `longitude` | number | yes | valid lon | `Property.longitude` | `PropertyMap` | `neighbourhood`, `liveability`, `commute`, `master_plan` (solar), `advisor_pipeline` |
| project | Contact Name | `contact.name` | string | no | free text | `modules_data.contact.name` | `PropertyDetailPage` (Enquiry/Contact) | None |
| project | Contact Phone | `contact.phone` | string | no | phone string | `modules_data.contact.phone` | `PropertyDetailPage` (Call CTA) | None |
| project | Contact Email | `contact.email` | string | no | email string | `modules_data.contact.email` | Not shown publicly | None |

---

## 2. Scale & Density (`scale_density`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| scale_density | Project Size (Acres) | `acreage` (`projectSizeAcres`) | number | yes | positive number | `Property.acreage` & `modules_data.master_plan.acreage` | `PropertyDetailPage` (Master Plan) | `master_plan`, `standout_engine`, `peer_engine` |
| scale_density | Total No. of Units | `unit_count` (`noOfUnits`) | integer | yes | positive integer | `Property.unit_count` | `PropertyDetailPage` (Master Plan) | `master_plan` (`spatial_engine.consistency`), `amenities`, `standout_engine`, `peer_engine` |
| scale_density | Approach Road Width | `approachRoadWidth` | number/string | no | free text | **NOT PERSISTED** (state only, omitted from `buildPayload()`; `Property.road_access_m` stays null) | No | None (would feed `RoadConnectivityCard`) |

---

## 3. Project Status & Ownership (`status_ownership`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| status_ownership | Construction Status | `constructionStatus` | select | yes | `Under Construction`, `Ready to Move`, `New Launch` | `Property.construction_status` & `modules_data.status_ownership.constructionStatus` | `PropertyDetailPage`, `DirectoryPage` | `standout_engine`, `peer_engine`, `record_source` |
| status_ownership | Ownership Type | `ownershipType` | select | no | `Freehold`, `Leasehold`, etc. | `modules_data.status_ownership.ownershipType` | No (`builder_private` in `builderFieldRegistry.ts`) | None |
| status_ownership | Possession Date | `possessionDate` | string | yes | date/quarter string | `Property.possession_date` & `modules_data.status_ownership.possessionDate` | `PropertyDetailPage` | `advisor_pipeline` (`possession_match`), `record_source` |
| status_ownership | RERA Registration Date | `reraRegistrationDate` | string | no | date string | `modules_data.status_ownership.reraRegistrationDate` | Not directly shown | `record_source` |
| status_ownership | Land Title Status | `landTitleStatus` | string | no | free text | `modules_data.status_ownership.landTitleStatus` | No (`builder_private`) | None |
| status_ownership | Approving Authority | `approvingAuthority` | string | no | free text | `modules_data.status_ownership.approvingAuthority` | Not directly shown | None |
| status_ownership | Status Notes | `status_ownership.notes` | text | no | free text | `modules_data.status_ownership.notes` | Not directly shown | None |
| status_ownership | Legal/RERA Documents | `status_ownership.documents` | array | no | PDF <= 20MB | `modules_data.status_ownership.documents` (plus `/uploads/document` + `Document` table) | No (`builder_private` for private docs) | `document_pipeline` -> `ExtractedFact` (if uploaded to `/properties/{id}/documents`) |
| status_ownership | Documents LLM Consent | `documentsLlmConsent` | boolean | no | checkbox | **NOT PERSISTED** as standalone column (attached locally only) | No | Gates doc ingestion if wired |

---

## 4. Phases & Blocks (`phases`, `blocks`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| phases | Project Phases | `phases[]` (`name`, `status`, `completionDate`, `units`) | array | no | list of phase objects | `modules_data.phases` (`PropertyPhase` table unused) | `PropertyDetailPage` (Master Plan) | None |
| blocks | Towers / Blocks | `towers[]` (`name`, `floors`, `unitsPerFloor`, `totalUnits`, `lifts`, `status`) | array | yes | list of tower objects | `modules_data.towers` (`Block` table unused) | `PropertyDetailPage` (Towers & Blocks) | `master_plan`, `towers` (`spatial_engine`, `solar_engine`), `advisor_pipeline`, `standout_engine`, `peer_engine` |

---

## 5. Pricing & Offers (`pricing`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| pricing | Pricing Basis | `pricing_basis` | select | no | `Super Built-up Area`, `Carpet Area` | `modules_data.pricing_basis` & `pricing_breakdown.pricing_basis` | `PropertyDetailPage` (Units & Pricing) | `pricing` (`pricing_engine`) |
| pricing | Base Rate (per sq ft) | `base_rate` | number | yes | positive number | `Property.asking_price` & `modules_data.pricing_breakdown.base_rate` | `PropertyDetailPage`, `DirectoryPage` | `pricing`, `standout_engine`, `peer_engine`, `compare` |
| pricing | Floor Rise Premium | `floor_rise` | number/string | no | numeric/text | `modules_data.pricing_breakdown.floor_rise` | `PropertyDetailPage` | `pricing` (`check_floor_rise_conflict`), `peer_engine` |
| pricing | Facing Premium Direction | `facing_premium_dir` | select | no | `East`, `North`, etc. | `modules_data.pricing_breakdown.facing_premium_dir` | `PropertyDetailPage` | `pricing`, `solar_engine.calculate_price_orientation_delta` |
| pricing | Facing Premium Price | `facing_premium_price` | number | no | numeric | `modules_data.pricing_breakdown.facing_premium_price` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | View Premium Type | `view_premium_type` | string | no | free text | `modules_data.pricing_breakdown.view_premium_type` | `PropertyDetailPage` | `pricing` |
| pricing | View Premium Price | `view_premium_price` | number | no | numeric | `modules_data.pricing_breakdown.view_premium_price` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | Car Parking Type | `car_parking_type` | string | no | Covered / Open / Stilt | `modules_data.pricing_breakdown.car_parking_type` | `PropertyDetailPage` | `pricing` |
| pricing | Car Parking Price | `car_parking_price` | number | no | numeric | `modules_data.pricing_breakdown.car_parking_price` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | Corpus Fund Basis | `corpus_fund_basis` | select | no | `lumpsum`, `persft` | `modules_data.pricing_breakdown.corpus_fund_basis` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | Corpus Fund Amount | `corpus_fund_amount` | number | no | numeric | `modules_data.pricing_breakdown.corpus_fund_amount` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | FSI Used | `fsi_used` | number | no | numeric | `modules_data.pricing_breakdown.fsi_used` | Not directly shown | `master_plan` (if read) |
| pricing | Maintenance Deposit | `maintenance_deposit` | number | no | numeric | `modules_data.pricing_breakdown.maintenance_deposit` | `PropertyDetailPage` | `pricing` (`true_cheque`) |
| pricing | Special Offer Title | `offers[].title` (`specialOfferText`) | string | no | free text | `modules_data.offers[0].title` (`Offer` table unused) | `PropertyDetailPage` | `pricing` (`offer_skew`) |
| pricing | Offer Valid Till | `offers[].valid_till` (`specialOfferEndDate`) | string | no | date string | `modules_data.offers[0].valid_till` | `PropertyDetailPage` | `pricing` (`offer_skew`) |
| pricing | Offer Description | `offers[].description` (`specialOfferDesc`) | text | no | free text | `modules_data.offers[0].description` | `PropertyDetailPage` | `pricing` |

---

## 6. Media (`media`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| media | Project Photos | `photos` | array | yes | `.jpg/.jpeg/.png/.webp` <= 10MB | `Property.photos` (`Media` table unused) | `PropertyDetailPage` (Gallery) | None |
| media | Offer Images | `media_slots.offer_images` | array | no | image <= 10MB | `modules_data.media_slots.offer_images` | `PropertyDetailPage` | None |
| media | Master Plan Images | `media_slots.master_plan_images` | array | yes | image <= 10MB | `modules_data.media_slots.master_plan_images` & `Property.site_plan_url` | `PropertyDetailPage` (Master Plan) | None |
| media | Open Space Images | `media_slots.open_space_images` | array | no | image <= 10MB | `modules_data.media_slots.open_space_images` | `PropertyDetailPage` | None |
| media | Tower Site Images | `media_slots.tower_site_images` | array | no | image <= 10MB | `modules_data.media_slots.tower_site_images` | `PropertyDetailPage` (Towers) | None |
| media | Amenity Images | `media_slots.amenity_images` | array | no | image <= 10MB | `modules_data.media_slots.amenity_images` | `PropertyDetailPage` (Amenities) | None |

---

## 7. Neighbourhood & Walkability (`neighborhood`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| neighborhood | Custom Points List | `neighborhood_points[]` (`name`, `type`, `category`, `latitude`, `longitude`, `note`, `isPublic`) | array | no | `type`: `neighbourhood \| liveability \| commute` | `modules_data.neighborhood_points` (`CommutePlace` table unused) | `PropertyDetailPage` (`Neighbourhood`, `Liveability`, `Commute`) | `neighbourhood`, `liveability`, `commute` |

---

## 8. Open Space & Master Plan Areas (`open_space`, `master_plan_areas`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| open_space | Landscaped Green Area | `landscapedGreenArea` | string/number | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | About Green Area | `aboutGreenArea` | text | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | Green Area Image Desc | `greenAreaImageDesc` | string | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | Green Area Email | `greenAreaEmail` | string | no | email | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | Green Area Select | `greenAreaSelect` | string | no | select | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | Green Area Date | `greenAreaDate` | string | no | date | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| open_space | Green Area Stairs | `greenAreaStairs` | select | no | `yes \| no` | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| master_plan_areas | Total Built-up Area | `totalBuiltUpArea` | number/string | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| master_plan_areas | Total Setback Area | `totalSetbackArea` | number/string | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |
| master_plan_areas | Driveways Area | `drivewaysArea` | number/string | no | free text | **NOT PERSISTED** (dropped in `buildPayload()`) | No | None |

---

## 9. Indoor & Outdoor Amenities, Cycling (`indoor_amenities`, `outdoor_amenities`, `cycling`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| indoor_amenities | Multipurpose Hall / Indoor Gym / Games Room / Co-Working (`{available, desc, floor}`) | `indoor_amenities.<key>` | object | no | boolean + desc + floor | `modules_data.indoor_amenities` (`Amenity` table unused) | `PropertyDetailPage` (Amenities) | `amenities` (`packet_builder`) |
| outdoor_amenities | Central Green Area | `outdoor_amenities.centralGreenArea` | number/string | no | sq ft / acres | `modules_data.outdoor_amenities.centralGreenArea` | `PropertyDetailPage` | `master_plan` (`central_green_shade`), `amenities` |
| outdoor_amenities | Jogging Track (m) | `outdoor_amenities.joggingTrackMeters` | number | no | meters | `modules_data.outdoor_amenities.joggingTrackMeters` | `PropertyDetailPage` | `amenities` |
| outdoor_amenities | Clubhouse Size (sq ft) | `outdoor_amenities.clubhouseSqFt` | number | no | sq ft | `modules_data.outdoor_amenities.clubhouseSqFt` | `PropertyDetailPage` | `amenities` (`sqft_per_home`, `clubhouse_allocation`), `peer_engine` |
| outdoor_amenities | Swimming Pool / Sports Courts / Children's Play / Amphitheatre / Senior Zone / Pet Park / Notes | `outdoor_amenities.*` | bool/string | no | toggles + text | `modules_data.outdoor_amenities.*` | `PropertyDetailPage` | `amenities` |
| cycling | Track Length, Width, Surface, Separated Track, Bicycle Bays, E-Bike Charging, External Link, Notes | `cycling_infrastructure.*` | mixed | no | meters/bool/text | `modules_data.cycling_infrastructure` | `PropertyDetailPage` | None (rarely read by `packet_builder` except presence) |

---

## 10. Sustainability & Safety (`sustainability`, `safety_security`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| sustainability | Solar Power | `sustainability.solarPower` | string | no | free text | `modules_data.sustainability.solarPower` (`SustainabilityFeature` table unused) | `PropertyDetailPage` (Sustainability) | `sustainability` |
| sustainability | Rainwater Harvesting | `sustainability.rainwater` | string | no | free text | `modules_data.sustainability.rainwater` | `PropertyDetailPage` | `sustainability` |
| sustainability | Sewage Treatment Plant (STP) | `sustainability.stp` | string | no | free text | `modules_data.sustainability.stp` | `PropertyDetailPage` | `sustainability` |
| sustainability | EV Charging | `sustainability.evCharging` | string | no | free text | `modules_data.sustainability.evCharging` | `PropertyDetailPage` | `sustainability` |
| safety_security | 24x7 Manned Security | `safety.mannedSecurity24x7` | boolean | no | toggle | `modules_data.safety.mannedSecurity24x7` (`SafetyFeature` table unused) | `PropertyDetailPage` (Safety) | `sustainability` (shared `safety` module) |
| safety_security | CCTV Coverage | `safety.cctvCoverage` | string | no | free text | `modules_data.safety.cctvCoverage` | `PropertyDetailPage` | `sustainability` |
| safety_security | Access Control | `safety.accessControl` | string | no | free text | `modules_data.safety.accessControl` | `PropertyDetailPage` | `sustainability` |
| safety_security | Fire NOC Status | `safety.fireNocStatus` | string | no | free text | `modules_data.safety.fireNocStatus` | `PropertyDetailPage` | `sustainability` (`certification_audit`) |
| safety_security | Seismic Zone | `safety.seismicZone` | string | no | free text | `modules_data.safety.seismicZone` | `PropertyDetailPage` | `sustainability` |
| safety_security | Power Backup | `safety.powerBackup` | string | no | free text | `modules_data.safety.powerBackup` | `PropertyDetailPage` | `sustainability` |
| safety_security | Balcony Railing Height (m) | `safety.balconyRailingHeightM` | number | no | meters | `modules_data.safety.balconyRailingHeightM` | `PropertyDetailPage` | `sustainability` |
| safety_security | Safety Notes | `safety.notes` | text | no | free text | `modules_data.safety.notes` | `PropertyDetailPage` | None |

---

## 11. Unit Level Info (`unit_configuration`)

| section | field label | field key | type | required? | validation/options | where stored | shown to buyer? | consumed by which AI feature(s) |
|---|---|---|---|---|---|---|---|---|
| unit_configuration | Unit Configurations | `unit_configurations[]` (`bhk`, `label`, `carpet_sqft`, `sbu_sqft`, `balcony_sqft`, `common_area_sqft`, `facing`, `price`, `units_count`) | array | yes | `carpet <= sbu` validated | `modules_data.unit_configurations` (`UnitType` table unused) | `PropertyDetailPage` (Unit Plans & Pricing) | `pricing` (`carpet_efficiency_pct`, `usable_foot`, `marginal_cost`), `standout_engine`, `peer_engine`, `solar_engine` (`facing`) |
| unit_configuration | Selected Floor (UI preview) | `selectedFloor` | integer | no | 1..N | **NOT PERSISTED** (UI preview state only) | No | None |
| unit_configuration | Selected Room Archetypes | `selectedArchetypes` | array | no | `Living`, `Dining`, `Kitchen`, etc. | **NOT PERSISTED** (UI preview state only) | No | None |

---

## 12. The Four Field-Gap Lists

### A. Collected in Builder UI (`BuilderPage.tsx`) but NOT Persisted (`buildPayload()` drops them)
1. `landscapedGreenArea` (`BuilderPage.tsx:L163`)
2. `aboutGreenArea` (`L164`)
3. `greenAreaImageDesc` (`L165`)
4. `greenAreaEmail` (`L166`)
5. `greenAreaSelect` (`L167`)
6. `greenAreaDate` (`L168`)
7. `greenAreaStairs` (`L169`)
8. `totalBuiltUpArea` (`L180`)
9. `totalSetbackArea` (`L181`)
10. `drivewaysArea` (`L182`)
11. `approachRoadWidth` (`L103` — `Property.road_access_m` exists in DB but is never populated by `BuilderPage`)
12. `documentsLlmConsent` (`L134` — not sent as a payload field)
13. `selectedFloor` & `selectedArchetypes` (`L240-241` — unit preview only)

### B. Persisted in DB (`Property` / `modules_data`) but NEVER Shown to Buyers (`PropertyDetailPage.tsx`)
1. `modules_data.status_ownership.ownershipType` (marked `builder_private` in `builderFieldRegistry.ts`)
2. `modules_data.status_ownership.landTitleStatus` (marked `builder_private`)
3. `modules_data.status_ownership.documents` (private legal docs)
4. `modules_data.status_ownership.reraRegistrationDate`
5. `modules_data.status_ownership.approvingAuthority`
6. `modules_data.status_ownership.notes`
7. `modules_data.pricing_breakdown.fsi_used`
8. `modules_data.contact.email`
9. `Property.plan_measurements`, `Property.plan_description`, `Property.plan_image_description`, `Property.plan_email`, `Property.plan_date`, `Property.plan_status` (legacy columns on `Property`, unused by `PropertyDetailPage`)

### C. Shown / Persisted but NEVER Passed to Any AI Feature (Wasted Signal)
1. `Property.usp` (`projectUSP`)
2. `Property.photos` & all `modules_data.media_slots.*` (`offer_images`, `master_plan_images`, `open_space_images`, `tower_site_images`, `amenity_images`)
3. `modules_data.phases` (phase names, completion dates, phase unit counts)
4. `modules_data.contact.*` (`name`, `phone`, `email`)
5. `modules_data.cycling_infrastructure.*` (track length, width, surface, separated flag, e-bike bays)
6. `modules_data.safety.notes` & `modules_data.outdoor_amenities.notes`
7. `modules_data.status_ownership.approvingAuthority` & `landTitleStatus`

### D. Fields AI Features Need (`packet_builder.py` / `engines/*` / `fields_catalogue.yaml`) but Builder Form Does NOT Collect
1. **Tower footprints & coordinates (`tower_footprints` with `x`, `y`, `tower_number`)** — needed by `spatial_engine` & `solar_engine.calculate_tower_shadows`, not collected in `BuilderPage`.
2. **Master plan north bearing (`plan_north_bearing`)** — needed by `solar_engine` / `packet_builder.py` for true sun orientation; not collected.
3. **Tower entrances & clubhouse coordinates (`tower_entrances`, `clubhouse_coords`)** — needed by `spatial_engine.straight_line_distances`; not collected.
4. **Window direction per room / unit floor-plan orientation** — needed for per-room sunlight/facade analysis; only unit-level `facing` string is collected.
5. **Basement footprint & parking count (`basement_footprint`, `total_parking_slots`)** — needed by `spatial_engine.basement_footprint` & `standout_engine.cars_per_home`; not collected.
6. **Floor-rise start floor (`floor_rise_start_floor`)** — `packet_builder.py` looks for `floor_rise_start_floor`, but `BuilderPage` only collects a single `floorRisePremium` string/number.
7. **Green certification stage (`green_certification_stage`), Fire NOC type & date (`fire_noc_type`, `fire_noc_date`)** — `Property` has these columns and `packet_builder.py` reads them for `certification_audit`, but `BuilderPage` does not expose dedicated inputs for them.
8. **Builder track record (`years_in_business`, `completed_projects_count`, `past_delivery_delays`)** — in `fields_catalogue.yaml`, not in `BuilderPage`.
9. **Water source & power backup kVA (`water_source`, `power_backup_kva`)** — in `fields_catalogue.yaml`, not structured in `BuilderPage`.
10. **Ceiling height (ft) & construction technology (`ceiling_height_ft`, `construction_tech`)** — in `fields_catalogue.yaml`, not in `BuilderPage`.
11. **RERA validity date & launch date (`rera_valid_till`, `launch_date`)** — in `fields_catalogue.yaml`, not in `BuilderPage`.
12. **Commencement Certificate (CC), Occupancy Certificate (OC) & approved banks (`commencement_certificate`, `occupancy_certificate`, `bank_approvals`)** — in `fields_catalogue.yaml`, not in `BuilderPage`.
