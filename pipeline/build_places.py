"""Build places.json for the Kingshouse–Kinlochleven prototype.

Primary source: official West Highland Way listings (westhighlandway.org GeoDirectory API).
Secondary: a few OpenStreetMap features (bus stops, taps, a supermarket), always flagged as
"not on the official listings".
"""
import json, math, html, re
from bs4 import BeautifulSoup
import os as _os
DATA = _os.environ.get("WHW_DATA", _os.path.join(_os.path.dirname(__file__), "data"))

RAW = DATA + "/raw"
route = json.load(open("../public/data/route.json"))
line, dist = route["line"], route["dist"]
CHECKED = "2026-12-18"


def dkm(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(la), (a[1] - b[1]) * 110.57)


def nearest(ll):
    best = min(range(0, len(line), 2), key=lambda i: dkm(ll, line[i]))
    return best, dkm(ll, line[best])


GROUPS = {
    "transport": {"Transport"},
    "food": {"Food & drink", "Shops & provisions"},
    "stay": {"B&B/Guest house", "Bunkhouse/hostel", "Campsite", "Hotels", "Inn", "Self catering"},
    "water": {"Top-up Taps"},
}

places = []
for p in json.load(open(f"{RAW}/places1.json")):
    try:
        ll = [float(p["longitude"]), float(p["latitude"])]
    except (TypeError, ValueError):
        continue
    i, off = nearest(ll)
    if off > 3.0:
        continue
    cats = [html.unescape(c["name"]) for c in p["post_category"]]
    groups = [g for g, s in GROUPS.items() if s & set(cats)]
    flag = lambda k: (p.get(k) or {}).get("raw") == "1"
    if flag("top_up_taps") and "water" not in groups:
        groups.append("water")
    if not groups:
        continue
    desc = BeautifulSoup(p["content"]["rendered"], "html.parser").get_text(" ", strip=True)
    desc = re.sub(r"\s+", " ", desc)
    # drop prices (they change) from the blurb; keep it short
    desc = re.sub(r"(Price[s]?\s*(from)?[^.]*?£[^.–]*[.–]?\s*)", "", desc, flags=re.I)
    desc = re.sub(r"^[^A-Za-z]+", "", desc)
    cut = desc[:220].rsplit(" ", 1)[0] + "…" if len(desc) > 220 else desc
    web = p.get("website") or ""
    if "airbnb." in web:  # tracking-laden booking link — point people at the official listing instead
        web = ""
    places.append({
        "id": f"whw-{p['id']}",
        "name": html.unescape(p["title"]["rendered"]),
        "lon": round(ll[0], 6), "lat": round(ll[1], 6),
        "groups": groups,
        "categories": cats,
        "summary": cut,
        "address": ", ".join(x for x in [p.get("street"), p.get("city") if p.get("city") not in (p.get("street") or "") else None, p.get("zip")] if x),
        "phone": (p.get("phone") or "").strip(),
        "website": web,
        "source": "official",
        "source_url": p["link"],
        "features": {
            "Top-up tap (listed)": flag("top_up_taps"),
            "Toilet / shower": flag("toilet__shower"),
            "Dogs welcome": flag("pet_friendly"),
            "Passport stamp": flag("passport_point"),
            "Baggage transfer point": flag("baggage_transfer_point"),
        },
        "route_km": round(dist[i] / 1000, 1),
        "off_route_m": int(round(off * 1000, -1)),
    })

# ---- OpenStreetMap supplements (flagged) ----
osm = json.load(open(f"{RAW}/corridor.json"))["elements"]
by_id = {e["id"]: e for e in osm if e["type"] == "node"}
OSM_PICK = {
    562711904: ("transport", "Bus stop: Post Office", "Bus stop mapped in OpenStreetMap. Check routes and times on Traveline Scotland."),
    562715642: ("transport", "Bus stop: Lochaber Road", "Bus stop mapped in OpenStreetMap. Check routes and times on Traveline Scotland."),
    562715641: ("transport", "Bus stop: Heather Lea", "Bus stop mapped in OpenStreetMap. Check routes and times on Traveline Scotland."),
    12830442399: ("water", "Top Up Tap (Scottish Water)", "Mapped in OpenStreetMap as a Scottish Water top-up tap. It is not on the official Top-up Taps list, so check before relying on it."),
    11131394515: ("water", "Water tap, Kingshouse Hotel", "Mapped in OpenStreetMap as a drinking-water tap run by the Kingshouse Hotel. Not on the official Top-up Taps list, so check before relying on it."),
    905998547: ("food", "Co-op Food", "Supermarket mapped in OpenStreetMap. Not on the official listings. Check opening hours before relying on it."),
}
for nid, (g, name, note) in OSM_PICK.items():
    e = by_id[nid]
    ll = [e["lon"], e["lat"]]
    i, off = nearest(ll)
    t = e.get("tags", {})
    places.append({
        "id": f"osm-{nid}", "name": name, "lon": round(ll[0], 6), "lat": round(ll[1], 6),
        "groups": [g], "categories": [], "summary": note,
        "address": "", "phone": "", "website": "",
        "atco": t.get("naptan:AtcoCode", ""),
        "source": "osm", "source_url": f"https://www.openstreetmap.org/node/{nid}",
        "features": {}, "route_km": round(dist[i] / 1000, 1), "off_route_m": int(round(off * 1000, -1)),
    })

places.sort(key=lambda p: (p["route_km"], p["name"]))

notices = {
    "checked": CHECKED,
    "section": {
        "status": "No closures or diversions are listed for this section.",
        "detail": "The official Kingshouse to Kinlochleven page shows ‘Be aware: No updates at the moment’.",
        "url": "https://www.westhighlandway.org/the-route/kingshouse-to-kinlochleven/",
    },
    "items": [
        {"date": "2026-11-03", "title": "Storm Boelo – post-storm checks", "scope": "Whole route",
         "summary": "Trees are down in various places and rangers are still assessing the damage. Report storm damage to the West Highland Way team.",
         "url": "https://www.westhighlandway.org/storm-boelo-post-storm-checks/"},
        {"date": "2026-05-20", "title": "Water consumption – guidance", "scope": "Whole route",
         "summary": "Use known drinking-water sources first. Treat stream water before drinking, because filtering alone may not make it safe.",
         "url": "https://www.westhighlandway.org/water-consumption-guidance/"},
        {"date": "2026-05-11", "title": "Wild fire risk", "scope": "Whole route",
         "summary": "Use a camping stove. Never light open fires, BBQs or fire bowls during dry periods.",
         "url": "https://www.westhighlandway.org/wild-fire-risk/"},
    ],
    "all_url": "https://www.westhighlandway.org/notices/",
}

guidance = {
    "camping": {
        "title": "Wild camping",
        "summary": "The official guidance points to the Scottish Outdoor Access Code: keep groups small, camp well away from buildings and roads, leave no trace, and use a stove rather than an open fire.",
        "url": "https://www.westhighlandway.org/wild-camping/",
        "source": "westhighlandway.org (6 Sep 2024)",
    },
    "water": {
        "title": "Drinking water on this section",
        "summary": "There are no Scottish Water Top-up Taps on the official list between Kingshouse and Kinlochleven. The nearest official taps are at Tyndrum and at the finish in Fort William. Several Kinlochleven listings say they offer a top-up tap.",
        "url": "https://www.westhighlandway.org/places/category/top-up-taps/",
    },
    "transport": {
        "title": "Getting to and from the Way",
        "points": [
            "Milngavie, at the start of the Way, has regular trains and buses from Glasgow.",
            "Trains run from Fort William back to Glasgow.",
            "The Citylink coach from Glasgow to Fort William stops along the route, including at Glen Coe.",
            "Ember runs an electric bus from Fort William to Edinburgh.",
        ],
        "url": "https://www.westhighlandway.org/getting-started/getting-to-from-the-route/",
        "planner": "https://www.travelinescotland.com/",
    },
}

json.dump({"checked": CHECKED, "places": places, "notices": notices, "guidance": guidance},
          open("../public/data/places.json", "w"), ensure_ascii=False, indent=1)
for p in places:
    print(p["route_km"], p["off_route_m"], p["source"], p["groups"], p["name"])
