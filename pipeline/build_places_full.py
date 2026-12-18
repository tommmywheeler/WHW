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
    # official hours come as a list like ["Mo 08:00-22:30", ...]; turn into an opening_hours string
    hours = ""
    raw = (p.get("business_hours") or {}).get("raw") or ""
    m = re.match(r"\s*(\[[^\]]*\])", raw)
    if m:
        try:
            hours = "; ".join(json.loads(m.group(1)))
        except ValueError:
            hours = ""
    places.append({
        "id": f"whw-{p['id']}", "name": html.unescape(p["title"]["rendered"]),
        "lon": round(ll[0], 6), "lat": round(ll[1], 6), "groups": groups,
        "type": ", ".join(c for c in cats if c not in ("Passport Points", "Whole Route", "Booking services", "Baggage transfer")),
        "tap": tap, "official_tap": "Top-up Taps" in cats,
        "phone": (p.get("phone") or "").strip(), "website": web, "source_url": p["link"],
        "route_km": round(dist[i] / 1000, 1), "off_route_m": int(round(off * 1000, -1)),
        "hours": hours,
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
        "hours": o.get("hours", ""), "seasonal": o.get("seasonal", ""),
    })
    added += 1
print(f"OpenStreetMap: {added} added, {dup} duplicates of listed places skipped")
# merge OSM entries with the same name a few metres apart (e.g. a hotel and its restaurant)
merged = []
for p in places:
    twin = next((q for q in merged if q["source"] == "osm" and p["source"] == "osm" and q["name"] == p["name"]
                 and dkm([q["lon"], q["lat"]], [p["lon"], p["lat"]]) < 0.15), None)
    if twin:
        for g in p["groups"]:
            if g not in twin["groups"]: twin["groups"].append(g)
        if "stay" in p["groups"] and "stay" not in twin["groups"][:1]:
            twin["id"], twin["type"], twin["source_url"] = p["id"], f"{p['type']}, {twin['type']}", p["source_url"]
        elif p["type"] not in twin["type"]:
            twin["type"] += f", {p['type']}"
        twin["website"] = twin["website"] or p["website"]; twin["phone"] = twin["phone"] or p["phone"]
        twin["hours"] = twin.get("hours") or p.get("hours", "")
    else:
        merged.append(p)
print(f"merged {len(places) - len(merged)} same-name OSM duplicates")
places = merged
places.sort(key=lambda p: p["route_km"])

# ---- seasonal opening from the accommodation research (one JSON per route section) ----
import glob
RES = os.environ.get("WHW_RESEARCH", "/home/claude/research_notes/West Highland Way accommodation seasons")
season = {}
for f in glob.glob(f"{RES}/*.json"):
    for r in json.load(open(f)):
        season[r["id"]] = {k: r.get(k, "") for k in ("status", "season", "note", "source_url", "source_checked", "confidence")}
# website corrections found during the research
WEB_FIX = {"whw-33764": "https://60mileinn.co.uk/", "osm-way-1119048632": "https://tyndrumlodges.co.uk/", "osm-way-209014040": "https://www.inveroran.com/"}
n_season = 0
for p in places:
    if p["id"] in season:
        p["season"] = season[p["id"]]
        n_season += season[p["id"]]["status"] != "unknown"
    if p["id"] in WEB_FIX:
        p["website"] = WEB_FIX[p["id"]]
# Simplify each season into opens / closes dates for plain wording in the app
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
DATE = re.compile(r"(?:(\d{1,2})\s+)?(" + "|".join(MONTHS) + r")", re.I)
def dates(text):
    return [{"day": int(d) if d else None, "month": MONTHS.index(m.lower()) + 1} for d, m in DATE.findall(text)]
def simplify(r):
    t = r.get("season") or ""
    out = {"kind": r["status"], "old": "2022" in t}
    if r["status"] == "all_year" or not t:
        return out
    if t.lower().startswith("permit"):
        ds = dates(t)
        out.update(kind="permit", start=ds[0] if ds else None, end=ds[1] if len(ds) > 1 else None)
        return out
    low = t.lower(); ds = dates(t)
    if r["status"] == "seasonal":
        out.update(kind="season", open=ds[0] if ds else None, close=ds[1] if len(ds) > 1 else None)
    else:  # closed_winter
        k = max(low.find("reopen"), low.find("again"))
        if k >= 0:
            before, after = dates(t[:k]), dates(t[k:])
            out.update(kind="season", close=before[0] if before else None, open=after[0] if after else None)
        elif re.search(r"closed\b.*\bto\b", low) and len(ds) >= 2:
            out.update(kind="season", close=ds[0], open=ds[1])
        else:
            out.update(kind="season", close=ds[0] if ds else None, open=None)
    return out
for p in places:
    if p.get("season") and p["season"]["status"] != "unknown":
        p["season"]["simple"] = simplify(p["season"])
print(f"seasons: {n_season} places with a sourced season, {len(season)} researched")

# photos (Geograph, CC BY-SA) found by fetch_photos.py
if os.path.exists(f"{DATA}/photos.json"):
    photos = json.load(open(f"{DATA}/photos.json"))
    for p in places:
        if p["id"] in photos:
            p["photo"] = photos[p["id"]]
    print("photos:", sum(1 for p in places if p.get("photo")))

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
