"""Official West Highland Way listings along the whole route -> ../public/data/places.json"""
import html, json, math, os, re
from bs4 import BeautifulSoup
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
CHECKED = "2026-12-18"
MAX_OFF_KM = 2.5

route = json.load(open(f"{PUB}/data/route.json"))
line, dist = route["line"], route["dist"]


def dkm(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(la), (a[1] - b[1]) * 110.57)


GROUPS = {
    "water": {"Top-up Taps"},
    "food": {"Food & drink", "Shops & provisions"},
    "stay": {"B&B/Guest house", "Bunkhouse/hostel", "Campsite", "Hotels", "Inn", "Self catering"},
    "transport": {"Transport"},
}
places = []
for p in json.load(open(f"{DATA}/raw/places1.json")):
    try:
        ll = [float(p["longitude"]), float(p["latitude"])]
    except (TypeError, ValueError):
        continue
    i = min(range(0, len(line), 4), key=lambda j: dkm(ll, line[j]))
    off = dkm(ll, line[i])
    if off > MAX_OFF_KM:
        continue
    cats = [html.unescape(c["name"]) for c in p["post_category"]]
    groups = [g for g, s in GROUPS.items() if s & set(cats)]
    tap = (p.get("top_up_taps") or {}).get("raw") == "1"
    if tap and "water" not in groups:
        groups.append("water")
    if not groups:
        continue
    web = p.get("website") or ""
    if "airbnb." in web:
        web = ""
    places.append({
        "id": f"whw-{p['id']}", "name": html.unescape(p["title"]["rendered"]),
        "lon": round(ll[0], 6), "lat": round(ll[1], 6), "groups": groups,
        "type": ", ".join(c for c in cats if c not in ("Passport Points", "Whole Route", "Booking services", "Baggage transfer")),
        "tap": tap, "official_tap": "Top-up Taps" in cats,
        "phone": (p.get("phone") or "").strip(), "website": web, "source_url": p["link"],
        "route_km": round(dist[i] / 1000, 1), "off_route_m": int(round(off * 1000, -1)),
    })
for p in places:
    p["source"] = "official"

# ---- OpenStreetMap: everything the official list doesn't have ----
STOP = {"the", "hotel", "inn", "cafe", "café", "bar", "and", "&", "b&b", "guest", "house", "lodge", "campsite", "hostel", "bunkhouse", "tea", "room", "rooms", "restaurant", "of"}
TOWNWORDS = {w for t in json.load(open(f"{PUB}/data/towns.json")) for w in t["name"].lower().split()} | {"loch", "lomond", "glen", "ben", "highland", "way", "west", "scottish", "water"}
def words(n):
    return {w.strip(".,'’()") for w in n.lower().replace("-", " ").split()} - STOP - TOWNWORDS - {""}
osm = json.load(open(f"{DATA}/osm_places.json"))
added, dup = 0, 0
for o in osm:
    ll = [o["lon"], o["lat"]]
    i = min(range(0, len(line), 4), key=lambda j: dkm(ll, line[j]))
    off = dkm(ll, line[i])
    limit = {"water": 0.5, "transport": 0.3}.get(o["group"], 1.0)
    if off > limit:
        continue
    # duplicate of an official listing (or of an OSM place already kept)?
    is_dup = False
    for p in places:
        d = dkm(ll, [p["lon"], p["lat"]])
        if d < 0.25 and (words(o["name"]) & words(p["name"])) or (d < 0.06 and o["group"] in p["groups"]):
            is_dup = True; break
        if o["group"] == "transport" and p["source"] == "osm" and "transport" in p["groups"] and p["name"] == o["name"] and d < 0.4:
            is_dup = True; break
    if is_dup:
        dup += 1; continue
    places.append({
        "id": "osm-" + o["osm"].replace("/", "-"), "name": o["name"], "lon": o["lon"], "lat": o["lat"],
        "groups": [o["group"]], "type": o["type"], "tap": o["group"] == "water", "official_tap": False,
        "phone": o["phone"], "website": o["website"], "source": "osm",
        "source_url": f"https://www.openstreetmap.org/{o['osm']}",
        "route_km": round(dist[i] / 1000, 1), "off_route_m": int(round(off * 1000, -1)),
    })
    added += 1
print(f"OpenStreetMap: {added} added, {dup} duplicates of listed places skipped")
places.sort(key=lambda p: p["route_km"])

# notices: latest from the official notices feed (closures, diversions, guidance), newest first
SKIP = re.compile(r"events|thank you|in memory|passport", re.I)
posts = json.load(open(f"{DATA}/raw/posts.json"))
notices = [{"date": p["date"][:10], "title": html.unescape(BeautifulSoup(p["title"]["rendered"], "html.parser").get_text()),
            "url": p["link"]} for p in posts if p["date"] >= "2026-01-01" and not SKIP.search(p["title"]["rendered"])][:6]

json.dump({"checked": CHECKED, "places": places, "notices": notices,
           "links": {
               "notices": "https://www.westhighlandway.org/notices/",
               "taps": "https://www.westhighlandway.org/places/category/top-up-taps/",
               "transport": "https://www.westhighlandway.org/getting-started/getting-to-from-the-route/",
               "camping": "https://www.westhighlandway.org/wild-camping/",
               "listings": "https://www.westhighlandway.org/location/",
               "traveline": "https://www.travelinescotland.com/"}},
          open(f"{PUB}/data/places.json", "w"), ensure_ascii=False, indent=1)
from collections import Counter
print(len(places), "places", Counter(g for p in places for g in p["groups"]), Counter(p["source"] for p in places))
print("official taps:", [p["name"] + f" @{p['route_km']}" for p in places if p["official_tap"]])
print("notices:", [n["title"] for n in notices])
