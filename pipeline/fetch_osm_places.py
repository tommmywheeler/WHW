"""Cafés, pubs, shops, accommodation, water taps and transport stops within ~1.2 km of the
route, from OpenStreetMap (map API in small boxes along the line).
Output: $WHW_DATA/osm_places.json
"""
import json, math, os, subprocess, time
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
API = "https://api.openstreetmap.org/api/0.6/map.json"

route = json.load(open(f"{PUB}/data/route.json"))
line = route["line"]


def dist(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(la), (a[1] - b[1]) * 110570)


# box centres every ~2 km along the route
centres, acc = [line[0]], 0.0
for a, b in zip(line, line[1:]):
    acc += dist(a, b)
    if acc >= 2000:
        centres.append(b); acc = 0.0
centres.append(line[-1])

GROUP = {
    ("amenity", "cafe"): "food", ("amenity", "restaurant"): "food", ("amenity", "pub"): "food",
    ("amenity", "bar"): "food", ("amenity", "fast_food"): "food",
    ("shop", "convenience"): "food", ("shop", "supermarket"): "food", ("shop", "general"): "food",
    ("shop", "bakery"): "food", ("shop", "outdoor"): "food", ("shop", "farm"): "food", ("shop", "butcher"): "food",
    ("tourism", "hotel"): "stay", ("tourism", "guest_house"): "stay", ("tourism", "hostel"): "stay",
    ("tourism", "camp_site"): "stay", ("tourism", "alpine_hut"): "stay", ("tourism", "chalet"): "stay",
    ("tourism", "apartment"): "stay", ("tourism", "wilderness_hut"): "stay",
    ("amenity", "drinking_water"): "water", ("man_made", "water_tap"): "water",
    ("railway", "station"): "transport", ("railway", "halt"): "transport", ("amenity", "ferry_terminal"): "transport",
    ("highway", "bus_stop"): "transport",
}
LABEL = {
    "cafe": "Café", "restaurant": "Restaurant", "pub": "Pub", "bar": "Bar", "fast_food": "Takeaway",
    "convenience": "Shop", "supermarket": "Supermarket", "general": "Shop", "bakery": "Bakery", "outdoor": "Outdoor shop",
    "farm": "Farm shop", "butcher": "Butcher", "hotel": "Hotel", "guest_house": "Guest house", "hostel": "Hostel",
    "camp_site": "Campsite", "alpine_hut": "Hut", "chalet": "Chalet", "apartment": "Self catering",
    "wilderness_hut": "Bothy", "drinking_water": "Drinking water", "water_tap": "Water tap", "station": "Railway station",
    "halt": "Railway station", "ferry_terminal": "Ferry", "bus_stop": "Bus stop",
}

found = {}
for k, c in enumerate(centres):
    d = 0.011
    box = f"{c[0]-d/0.56:.5f},{c[1]-d:.5f},{c[0]+d/0.56:.5f},{c[1]+d:.5f}"
    for attempt in range(3):
        r = subprocess.run(["curl", "-sS", "-m", "120", f"{API}?bbox={box}"], capture_output=True, text=True)
        try:
            els = json.loads(r.stdout)["elements"]; break
        except Exception:
            time.sleep(2)
    else:
        print("skip box", k, r.stdout[:80]); continue
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in els if e["type"] == "node"}
    for e in els:
        t = e.get("tags") or {}
        hit = next(((kk, t[kk]) for kk in ("amenity", "shop", "tourism", "man_made", "railway", "highway") if (kk, t.get(kk)) in GROUP), None)
        if not hit:
            continue
        if hit == ("highway", "bus_stop") and not t.get("name"):
            continue
        if e["type"] == "node":
            ll = (e["lon"], e["lat"])
        elif e["type"] == "way":
            pts = [nodes[n] for n in e.get("nodes", []) if n in nodes]
            if not pts: continue
            ll = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        else:
            continue
        key = f"{e['type']}/{e['id']}"
        if key in found:
            continue
        name = t.get("name") or LABEL[hit[1]]
        found[key] = {"osm": key, "name": name, "lon": round(ll[0], 6), "lat": round(ll[1], 6),
                      "group": GROUP[hit], "type": LABEL[hit[1]], "website": t.get("website") or t.get("contact:website") or "",
                      "phone": t.get("phone") or t.get("contact:phone") or "", "named": "name" in t,
                      "hours": t.get("opening_hours", ""), "seasonal": t.get("seasonal", "")}
    if k % 10 == 0:
        print(f"box {k+1}/{len(centres)}: {len(found)} places so far", flush=True)
json.dump(list(found.values()), open(f"{DATA}/osm_places.json", "w"), indent=1)
print(len(found), "OSM places")
