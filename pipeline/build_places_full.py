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
print(len(places), "places", Counter(g for p in places for g in p["groups"]))
print("official taps:", [p["name"] + f" @{p['route_km']}" for p in places if p["official_tap"]])
print("notices:", [n["title"] for n in notices])
