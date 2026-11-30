import requests
import json

origin = '78.3582,17.4474'
routes_data = {}

def get_osrm(coords):
    url = f'http://router.project-osrm.org/route/v1/driving/{coords}?overview=full&geometries=geojson'
    res = requests.get(url, timeout=15).json()
    r = res['routes'][0]
    pts = [[round(p[1], 5), round(p[0], 5)] for p in r['geometry']['coordinates']]
    dist_km = round(r['distance'] / 1000.0, 1)
    dur_min = round(r['duration'] / 60.0)
    return pts, dist_km, dur_min

# 1. DLF Cyber City:
# Primary: North via Botanical Garden Road
pts, d1, t1 = get_osrm(f'{origin};78.3637,17.4580;78.3774,17.4580')
routes_data['dlf_primary'] = pts

# Alternate: South via Gachibowli Junction / Telecom Nagar
pts, d2, t2 = get_osrm(f'{origin};78.3670,17.4410;78.3730,17.4500;78.3774,17.4580')
routes_data['dlf_nearest'] = pts
print(f'DLF: P={d1}km ({len(routes_data["dlf_primary"])} pts), Alt={d2}km ({len(routes_data["dlf_nearest"])} pts)')

# 2. Oakridge International School (78.3639, 17.4201):
# Primary: West via Old Bombay Road -> ORR Service Road straight south
pts, d1, t1 = get_osrm(f'{origin};78.3639,17.4201')
routes_data['oak_primary'] = pts

# Alternate: East via Telecom Nagar / Khajaguda Road (78.3710, 17.4320 -> 78.3639, 17.4201)
pts, d2, t2 = get_osrm(f'{origin};78.3710,17.4320;78.3639,17.4201')
routes_data['oak_nearest'] = pts
print(f'Oakridge: P={d1}km ({len(routes_data["oak_primary"])} pts), Alt={d2}km ({len(routes_data["oak_nearest"])} pts)')

# 3. Gachibowli Stadium (78.3486, 17.4402):
# Primary: Direct West via Old Bombay Road
pts, d1, t1 = get_osrm(f'{origin};78.3486,17.4402')
routes_data['stadium_primary'] = pts

# Alternate: Via Research Street & ISB Road
pts, d2, t2 = get_osrm(f'{origin};78.3510,17.4450;78.3486,17.4402')
routes_data['stadium_nearest'] = pts
print(f'Stadium: P={d1}km ({len(routes_data["stadium_primary"])} pts), Alt={d2}km ({len(routes_data["stadium_nearest"])} pts)')

# 4. Indian School of Business (ISB) (78.3588, 17.4258):
# Primary: West Corridor via ISB Road (straight south)
pts, d1, t1 = get_osrm(f'{origin};78.3588,17.4258')
routes_data['isb_primary'] = pts

# Alternate: East Corridor via Telecom Nagar / Road No. 12 (78.3690, 17.4330 -> 78.3588, 17.4258)
pts, d2, t2 = get_osrm(f'{origin};78.3690,17.4330;78.3588,17.4258')
routes_data['isb_nearest'] = pts
print(f'ISB: P={d1}km ({len(routes_data["isb_primary"])} pts), Alt={d2}km ({len(routes_data["isb_nearest"])} pts)')

# 5. Rajiv Gandhi International Airport (78.4294, 17.2403):
# Primary: Direct via Nehru ORR Expressway South
pts, d1, t1 = get_osrm(f'{origin};78.4294,17.2403')
routes_data['rgia_primary'] = pts

# Alternate: Via Mehdipatnam / PVNR Elevated Expressway / NH44
pts, d2, t2 = get_osrm(f'{origin};78.4350,17.3920;78.4310,17.3100;78.4294,17.2403')
routes_data['rgia_nearest'] = pts
print(f'RGIA: P={d1}km ({len(routes_data["rgia_primary"])} pts), Alt={d2}km ({len(routes_data["rgia_nearest"])} pts)')

# Write updated routes
content = '// Authentic OpenStreetMap road network geometries matching Google Maps dual routes\n'
content += 'export const precomputedRoutes: Record<string, [number, number][]> = '
content += json.dumps(routes_data) + ';\n'

with open('frontend/src/components/intelligence/precomputedRoutes.ts', 'w') as f:
    f.write(content)

print('Updated precomputedRoutes.ts with distinctly separated corridor routes!')
