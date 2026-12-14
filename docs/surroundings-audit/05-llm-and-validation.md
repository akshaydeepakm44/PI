# 05 — LLM Prompts, Packet Facts & Validator Rules

This document records the exact prompts sent to DeepSeek, what facts the LLM receives, what `finding_validator.py` rejects, and where hallucinations can still occur.

---

## 1. Verbatim Prompts

### Step 1 System Prompt (`apps/api/app/services/prompts/feature_master_prompt.md`)
Loaded by `get_master_prompt()` in `apps/api/app/services/ai_feature_analyst.py:21-26`:
- Instructs the model: *"You are a senior property advisor with decades of experience... You do not repeat what the builder entered. Facts derived only from builder data are supporting detail, never the headline."*
- Module-specific instructions (`feature_master_prompt.md:47-49`):
  - **Neighbourhood**: *"listed distance vs road distance and time, with detour factor; what is reachable in 10 and 15 minutes on foot; categories with nothing within 1 km and nearest distance; direction spread of services; terrain position (relative to surrounding 1 km)."*
  - **Liveability**: *"measured air profile vs listed AQI (cleanest and worst windows); noise sources within 300 m; park area within 1 km; distance to nearest official monitor; terrain low point nearby."*
  - **My Commute**: *"for each user place, road distance, time, annual hours; walk, cycle and car comparison; detour factor; builder-listed places checked against the map."*

### Step 1 User Prompt (`apps/api/app/services/ai_feature_analyst.py:642-650`)
```text
Here is the calculation packet for module '{module}':

```json
{packet_str}
```

Generate 2 to 3 feature intelligence findings meeting all standards in the master prompt. Every finding must follow the four moves, cite only verified or calculated figures from this packet, and provide a clear flip_condition. CRITICAL: Never mention internal terms like 'packet', 'calculation packet', or internal variable names in your text. Write strictly for the home buyer. Respond ONLY with a valid JSON object matching the requested schema.
```

### Step 2 Briefing User Prompt (`apps/api/app/services/ai_feature_analyst.py:498-509`)
System prompt: `"You are a quantitative real-estate intelligence system. Output strictly structured JSON."`
```text
You are a neutral real-estate intelligence analyst. Write a concise executive briefing and up to 4 builder questions for module '{module}'.

Validated findings:
{findings_summary}

Packet calculation results:
{results_summary}

Strict Requirements:
1. 'briefing': at most 80 words in plain language. Use first-person plural 'we' or neutral tone. Absolutely NO purchase advice ('you should', 'we recommend', 'must buy'). Highlight numbers.
2. 'key_numbers': array of up to 3 objects with {value, label, sublabel, assumption}. Values must match packet or findings.
3. 'questions': at most 4 concise, factual questions for the builder to verify or clarify data gaps or assumptions.
4. DO NOT use benchmark or norm words ('industry standard', 'mandatory', 'superior', 'optimal', 'bad', 'poor').
5. Every number MUST be traceable to the findings or packet numbers.
Respond strictly with a JSON object matching the briefing schema.
```

---

## 2. What Facts the LLM Actually Receives

Before sending `packet` to DeepSeek (`ai_feature_analyst.py:635-639`), `hourly_24h_medians` and `hourly_records` are popped. The LLM receives:
- **`neighbourhood`**:
  - `map_engine_analysis` (`pois_count: 0`, `categories_missing_within_1km` with hardcoded `"Raidurg Metro Station"` / `6.8 km`, `noise_sources_within_300m: []`)
  - `nearby_osm_pois` (top 3 POIs per Overpass category with `distance_km` and `estimated_road_km = distance_km * 1.28`)
  - `terrain_elevation_analysis` (synthetic `site_elevation_m`, `nearest_low_point`, `flow_accumulation_path_distance_m`)
- **`liveability`**:
  - `air_quality_metrics` (Open-Meteo 7-day stats: `median_pm2_5`, `p90_pm2_5`, `cleanest_3h_window`, `worst_3h_window`, `nearest_official_monitor`)
  - `data_gaps`: always includes `liveability_details` (due to `filter_by_allow_list` stripping builder liveability fields)
- **`commute`**:
  - `implied_speed_*` and `annual_commute_hours_*` (only if legacy `commute_hubs` / `transit_routes` exist; otherwise `results: []` and `data_gaps: [commute_hubs]`, which causes `ai_feature_analyst.py:628` to skip the LLM and return `build_fallback_intelligence()`).

---

## 3. What `finding_validator.py` Rejects

`validate_finding()` (`apps/api/app/services/finding_validator.py:322-700`) rejects:
1. Empty `flip_condition`, generic flip phrasing (`"assumption differs"`), or missing word-count bounds (`claim <= 25`, `why <= 70`, `what <= 40` words).
2. `BANNED_WORDS` (`best`, `worst`, `you should buy`, `guaranteed`, etc.), `IMPERATIVE_WORDS` (`must`, `should`, `visit`, `inspect`), `AIR_SUN_BANNED_WORDS` (`healthy`, `safe`, `clean`, `bright`, `hot`, `comfortable`, `good light`), `SUPERLATIVE_WORDS` (unless rank 1 among >= 5 peers), `NORM_WORDS` (`typical`, `standard`, `industry`, `mandatory`, etc.), `OTHER_PROJECT_NAMES`.
3. **Number Grounding (`lines 656-699`)**: Every number in `claim + why + what + flip` (except dates/ordinals 1–31 and `60, 40, 24, 365, 7`) must match a number extracted from `packet` within 0.5% relative tolerance and significant-digit rounding (`matches_number()`).
4. **Derived-Result Gate (`lines 637-654`)**: Rejects any non-gap finding unless `packet["results"]` has an entry whose `id` starts with one of:
   `marginal_cost`, `offer_skew`, `usable_foot`, `true_cheque`, `density_per_floor`, `consistency`, `basement_footprint`, `annual_commute`, `implied_speed`, `straight_line_distances`, `clubhouse_allocation`, `claim_ledger`, `solar_shadow`.
   - **Critical Bug**: `map_engine_analysis`, `nearby_osm_pois`, `terrain_elevation_analysis`, and `air_quality_metrics` are **NOT** in that prefix list! Therefore, for `neighbourhood` and `liveability`, `validate_finding()` **rejects every non-gap finding** with `"Finding only restates a raw field with no derived calculation"`, causing 2 retries and fallback to `build_fallback_intelligence()` (unless the LLM emits only `kind: "data_gap"` findings).

---

## 4. Where the Model Can Still Invent a Place, Distance, or Number

1. **Place names & categories are NOT validated**: `finding_validator.py` checks `OTHER_PROJECT_NAMES` (7 hardcoded Hyderabad project names), **not** POI names, station names, or road names. DeepSeek can invent or misname a school/metro/road as long as it reuses a number from the packet.
2. **Hardcoded/synthetic packet numbers pass validation**: `"Raidurg Metro Station"` (`6.8 km`), synthetic `552.4 m` elevation (`420 m SE`), and Hyderabad `TSPCB` monitor distances are in `packet`, so the validator treats them as grounded facts.
3. **Common small integers / dates / ordinals**: `is_date_or_ordinal()` exempts `1–31` near words like `floor`, `tower`, `block`, `phase`, `bhk`, and `60, 40, 24, 365, 7` near time units.
4. **In `SectionAIAnalysis.tsx` (`commute` fallback)**: Lines 216–232 multiply single-duration `one_way_minutes` by `1.35` (`08:30`) and `1.3` (`18:30`) in the browser to fabricate peak-hour traffic times.
