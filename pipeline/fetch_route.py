"""Fetch the full West Highland Way from OpenStreetMap (superroute 16287, eight stage
relations) and chain each stage's ways into one line, in walking order.
Output: $WHW_DATA/whw_route_raw.geojson (FeatureCollection, one LineString per stage)
"""
import json, math, os, subprocess
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))
API = "https://api.openstreetmap.org/api/0.6"


def get(path):
    out = subprocess.run(["curl", "-sS", "-m", "180", f"{API}/{path}"], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def dist(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(la), (a[1] - b[1]) * 110570)


def chain(ways):
    """Greedy chaining of way node-lists into one line, flipping as needed."""
    line = list(ways[0])
    rest = [list(w) for w in ways[1:]]
    # orient the first way towards the second
    if rest and min(dist(line[0], rest[0][0]), dist(line[0], rest[0][-1])) < min(dist(line[-1], rest[0][0]), dist(line[-1], rest[0][-1])):
        line.reverse()
    gaps = []
    for w in rest:
        if dist(line[-1], w[0]) <= dist(line[-1], w[-1]):
            d = dist(line[-1], w[0]); seg = w
        else:
            d = dist(line[-1], w[-1]); seg = w[::-1]
        if d > 1:
            gaps.append(round(d))
        line += seg[1:] if d <= 1 else seg
    return line, gaps


def way_lists(rel_id):
    """Way coordinate lists of a route relation, in member order, following child relations."""
    full = get(f"relation/{rel_id}/full.json")["elements"]
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in full if e["type"] == "node"}
    ways = {e["id"]: e for e in full if e["type"] == "way"}
    rel = next(e for e in full if e["type"] == "relation" and e["id"] == rel_id)
    out = []
    for x in rel["members"]:
        if x["type"] == "way" and x.get("role", "") in ("", "main", "forward", "backward"):
            out.append([(n, nodes[n]) for n in ways[x["ref"]]["nodes"]])
        elif x["type"] == "relation" and x.get("role", "") in ("", "main"):
            out += way_lists(x["ref"])[0]
    return out, rel


sup = get("relation/16287.json")["elements"][0]
features = []
for m in sup["members"]:
    wl, rel = way_lists(m["ref"])
    line, gaps = chain([[p for _, p in w] for w in wl])
    L = sum(dist(line[i], line[i + 1]) for i in range(len(line) - 1))
    t = rel["tags"]
    print(f"{t.get('from')} -> {t.get('to')}: {len(wl)} ways, {L/1000:.1f} km (official {t.get('distance')}), gaps >1 m: {gaps[:8]}{'…' if len(gaps) > 8 else ''}")
    features.append({"type": "Feature", "properties": {"from": t.get("from"), "to": t.get("to"), "osm_relation": m["ref"],
                     "official_km": t.get("distance"), "website": t.get("website"), "gaps": gaps, "_ways": wl},
                     "geometry": {"type": "LineString", "coordinates": line}})

# Re-route any stage whose ways don't chain cleanly: shortest path through its ways
# between the neighbouring stages' endpoints (drops spurs and out-of-order members).
import networkx as nx
for k, f in enumerate(features):
    if not f["properties"]["gaps"]:
        continue
    G = nx.Graph()
    for w in f["properties"].pop("_ways"):
        for (a, pa), (b, pb) in zip(w, w[1:]):
            G.add_edge(a, b, weight=dist(pa, pb)); G.nodes[a]["p"] = pa; G.nodes[b]["p"] = pb
    near = lambda p: min(G.nodes, key=lambda n: dist(G.nodes[n]["p"], p))
    prev_end = features[k - 1]["geometry"]["coordinates"][-1]
    nxt = features[k + 1]["geometry"]["coordinates"]
    s0, s1 = near(prev_end), near(nxt[0] if dist(nxt[0], prev_end) > dist(nxt[-1], prev_end) else nxt[-1])
    path = nx.shortest_path(G, s0, s1, weight="weight")
    f["geometry"]["coordinates"] = [G.nodes[n]["p"] for n in path]
    L = sum(dist(a, b) for a, b in zip(f["geometry"]["coordinates"], f["geometry"]["coordinates"][1:]))
    print(f"re-routed {f['properties']['from']} -> {f['properties']['to']}: {L/1000:.1f} km (official {f['properties']['official_km']})")
for f in features:
    f["properties"].pop("_ways", None); f["properties"].pop("gaps", None)

# make consecutive stages join end-to-start
for a, b in zip(features, features[1:]):
    la, lb = a["geometry"]["coordinates"], b["geometry"]["coordinates"]
    if dist(la[-1], lb[0]) > dist(la[-1], lb[-1]):
        lb.reverse()
    print(f"join {a['properties']['to']}: {dist(la[-1], lb[0]):.0f} m")
json.dump({"type": "FeatureCollection", "features": features}, open(f"{DATA}/whw_route_raw.geojson", "w"))
