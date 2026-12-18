"""Openly licensed photos (Geograph Britain and Ireland, CC BY-SA 2.0) of places to stay.

For each named hotel, inn, hostel, bunkhouse or campsite, search Geograph photos within
600 m and keep one only if its title names the place. Downloads a 480 px JPEG into
../public/photos/ and writes the credit to $WHW_DATA/photos.json.
"""
import io, json, os, re, subprocess, time, urllib.parse
from PIL import Image
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
UA = "WHW-map-prototype/0.1 (github.com/tommmywheeler/WHW)"
os.makedirs(f"{PUB}/photos", exist_ok=True)

places = json.load(open(f"{PUB}/data/places.json"))["places"]
towns = {w for t in json.load(open(f"{PUB}/data/towns.json")) for w in t["name"].lower().split()}
GENERIC = {"the", "hotel", "inn", "and", "&", "of", "b&b", "guest", "house", "campsite", "camping", "hostel", "bunkhouse",
           "youth", "lodge", "lodges", "site", "park", "holiday", "rooms", "room", "self", "catering", "cottage", "hut",
           "area", "permit", "wild", "west", "highland", "way", "loch", "lomond", "glen", "farm", "cabins", "pods", "a", "at", "in"}
STAY_WORDS = {"hotel", "inn", "hostel", "bunkhouse", "campsite", "camping", "lodge", "bothy", "hut", "camp"}


def words(s):
    return {w.strip(".,'’()-") for w in s.lower().replace("-", " ").split()} - {""}


def curl(url, binary=False):
    r = subprocess.run(["curl", "-sS", "-m", "60", "-A", UA, url], capture_output=True)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


targets = [p for p in places if "stay" in p["groups"] and words(p["name"]) - GENERIC - towns or
           ("stay" in p["groups"] and words(p["name"]) & STAY_WORDS and words(p["name"]) & towns)]
print(len(targets), "places to stay to look up")
out = {}
for k, p in enumerate(targets):
    name_w = words(p["name"])
    key_w = (name_w - GENERIC - towns) or (name_w - {"the", "and", "&", "of"})
    url = f"https://api.geograph.org.uk/syndicator.php?q={p['lat']},{p['lon']}&distance=0.6&format=JSON&perpage=60"
    try:
        items = json.loads(curl(url)).get("items", [])
    except ValueError:
        items = []
    best = None
    for it in items:
        title = re.sub(r"^[A-Z]{2}\d{4}\s*:\s*", "", it.get("title", ""))
        tw = words(title)
        # skip roads, tracks and other things that merely share the place's name
        if re.search(r"\b(road|track|a82|car park|footbridge|pine tree|approaching|lower reaches|ruin|taking shape|passing|leading|chairlift|church|bridge)\b|^west highland way,", title, re.I) and not re.search(r"bridge of orchy", title, re.I):
            continue
        # a place called "X House/Lodge/Farm/…" needs that word in the photo title too
        kinds = name_w & {"house", "lodge", "cottage", "farm", "bunkhouse", "hostel", "hotel", "inn", "campsite"}
        if kinds and not kinds & tw:
            continue
        # skip views from / near a place, and photos of features that just share a word
        if re.search(r"\b(from|view|views|towards|looking|near|crossing|above|below|beyond|signpost|sign|woodland|burn|river|north of|south of|east of|west of|behind|across)\b", title, re.I):
            continue
        # all distinctive words of the place name must appear in the photo title
        if key_w and key_w <= tw:
            d = float(re.search(r"Dist:([\d.]+)", it.get("description", "Dist:9")).group(1))
            # prefer a photo titled with the place's name itself, then the closest, then the newest
            lead = not title.lower().startswith(p["name"].lower().replace("the ", "", 1)[:12])
            score = (lead, len(tw - name_w - towns), d, -int(it.get("imageTaken", "0")[:4] or 0))
            if best is None or score < best[0]:
                best = (score, it, title)
    if best:
        _, it, title = best
        full = re.sub(r"_\d+x\d+\.jpg$", ".jpg", it["thumb"])
        img = curl(full, binary=True)
        try:
            im = Image.open(io.BytesIO(img)).convert("RGB")
            im.thumbnail((480, 360))
            fn = f"{p['id']}.jpg"
            im.save(f"{PUB}/photos/{fn}", quality=78)
            out[p["id"]] = {"file": f"photos/{fn}", "title": title, "author": it.get("author", ""),
                            "link": it["link"], "licence": "CC BY-SA 2.0", "taken": it.get("imageTaken", "")}
        except Exception as e:
            print("  image failed", p["name"], e)
    if k % 20 == 0:
        print(f"{k+1}/{len(targets)}: {len(out)} photos", flush=True)
    time.sleep(0.4)
json.dump(out, open(f"{DATA}/photos.json", "w"), indent=1)
print(f"{len(out)} photos for {len(targets)} places")
