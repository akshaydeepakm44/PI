import urllib.request
import json

def test_osrm(name, lon1, lat1, lon2, lat2):
    url = f"http://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=geojson&alternatives=true"
    req = urllib.request.Request(url, headers={"User-Agent": "HI-IN-Test/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            print(f"=== {name} ===")
            print("Status code:", data.get("code"))
            routes = data.get("routes", [])
            print("Found routes:", len(routes))
            for i, r in enumerate(routes):
                coords = r["geometry"]["coordinates"]
                print(f"Route {i}: {r['distance']/1000.0:.2f} km, {r['duration']/60.0:.1f} mins, {len(coords)} road waypoints")
            return routes
    except Exception as e:
        print("Error:", e)
        return []

dlf_routes = test_osrm("DLF Cyber City", 78.3582, 17.4474, 78.3780, 17.4580)
oak_routes = test_osrm("Oakridge International", 78.3582, 17.4474, 78.3580, 17.4190)

if dlf_routes:
    with open("qa/dlf_routes.json", "w") as f:
        json.dump(dlf_routes, f)
if oak_routes:
    with open("qa/oak_routes.json", "w") as f:
        json.dump(oak_routes, f)
print("Saved route caches to qa/ folder")
