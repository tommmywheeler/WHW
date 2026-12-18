"""Densify the OSM route, sample the blended DEM, build profile + sections.

Output: whw/public/data/route.json
  line: [[lon,lat], ...] (10 m spacing)
  dist: [m ...], ele: [m ...], src: [1=LiDAR,0=Terrain 50 ...]
  sections: [{name, from, to, start_m, end_m, km, gain, loss, min, max}]
"""
import json, math
import numpy as np
import cv2
from pyproj import Transformer
import os as _os
DATA = _os.environ.get("WHW_DATA", _os.path.join(_os.path.dirname(__file__), "data"))

DEM = DATA + "/dem"
line = json.load(open(DATA + "/k2k_route_raw.geojson"))["geometry"]["coordinates"]
to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
to_ll = Transformer.from_crs(27700, 4326, always_xy=True)
xy = np.array([to_bng.transform(*p) for p in line])

# densify at 10 m along the line (in BNG metres)
seg = np.hypot(*np.diff(xy, axis=0).T)
cum = np.concatenate([[0], np.cumsum(seg)])
L = cum[-1]
d = np.arange(0, L, 10.0); d = np.append(d, L)
X = np.interp(d, cum, xy[:, 0]); Y = np.interp(d, cum, xy[:, 1])

blend = np.load(f"{DEM}/blendfull2m.npy"); bm = json.load(open(f"{DEM}/blend2m.json"))
w = np.load(f"{DEM}/weightfull2m.npy")
mx = ((X - bm["x0"]) / bm["res"] - 0.5).astype(np.float32)[None, :]
my = ((bm["y1"] - Y) / bm["res"] - 0.5).astype(np.float32)[None, :]
# small window mean (5x5 = 10 m) to suppress 1 m LiDAR noise / bridge dips
bsm = cv2.blur(blend, (5, 5))
ele = cv2.remap(bsm, mx, my, cv2.INTER_LINEAR)[0].astype(float)
wt = cv2.remap(w, mx, my, cv2.INTER_LINEAR)[0]
src = (wt > 0.5).astype(int)
# light along-track smoothing (~50 m) for a clean profile; keep raw for extremes
k = 5
ele_s = np.convolve(np.pad(ele, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")

def gain_loss(e, thr=3.0):
    """Hysteresis gain/loss to avoid counting noise."""
    g = l = 0.0; ref = e[0]
    for v in e[1:]:
        if v - ref >= thr: g += v - ref; ref = v
        elif ref - v >= thr: l += ref - v; ref = v
    return g, l

lon, lat = to_ll.transform(X, Y)
ll = np.stack([lon, lat], 1)

# Section breaks (from the official stage description):
#  Altnafeadh = where the Way turns sharply right (north) for the Devil's Staircase
#  Devil's Staircase top = highest point of the Way (cairn, ~550 m)
i_top = int(np.argmax(ele_s))
# Altnafeadh: foot of the climb — last point before the summit within 15 m of the
# lowest height in the 3 km leading up to it (the Way leaves the old road here)
w0 = max(0, i_top - 300)
lo = ele_s[w0:i_top].min()
i_alt = w0 + int(np.where(ele_s[w0:i_top] <= lo + 15)[0].max())
breaks = [
    ("Kingshouse", "Altnafeadh", 0, i_alt),
    ("Altnafeadh", "Devil's Staircase top", i_alt, i_top),
    ("Devil's Staircase top", "Kinlochleven", i_top, len(d) - 1),
]
sections = []
for a, b, i0, i1 in breaks:
    e = ele_s[i0:i1 + 1]
    g, l = gain_loss(e)
    sections.append({"from": a, "to": b, "i0": i0, "i1": i1, "start_m": round(d[i0]), "end_m": round(d[i1]),
                     "km": round((d[i1] - d[i0]) / 1000, 1), "gain": round(g), "loss": round(l),
                     "min": round(e.min()), "max": round(e.max()),
                     "lidar_pct": round(100 * src[i0:i1 + 1].mean())})
G, Lo = gain_loss(ele_s)
out = {
    "name": "Kingshouse to Kinlochleven",
    "source": "Route line: OpenStreetMap relation 19772655 (ODbL). Heights: LiDAR for Scotland Phase 1 DTM 1 m, gaps filled with OS Terrain 50.",
    "osm_relation": 19772655,
    "length_m": round(L),
    "gain": round(G), "loss": round(Lo),
    "min": round(ele_s.min()), "max": round(ele_s.max()),
    "lidar_pct": round(100 * src.mean()),
    "line": [[round(a, 6), round(b, 6)] for a, b in ll],
    "dist": [round(v, 1) for v in d],
    "ele": [round(v, 1) for v in ele_s],
    "src": src.tolist(),
    "sections": sections,
    "landmarks": [
        {"name": "Altnafeadh", "i": i_alt, "note": "The Way turns sharply right here for the Devil's Staircase."},
        {"name": "Devil's Staircase (top)", "i": i_top, "note": "Highest point of the West Highland Way, marked by a cairn."},
    ],
}
import os
os.makedirs("../public/data", exist_ok=True)
json.dump(out, open("../public/data/route.json", "w"), separators=(",", ":"))
print("length %.2f km  gain %d  loss %d  start %.0f  max %.0f @ %.2f km  end %.0f  lidar %d%%" % (
    L / 1000, G, Lo, ele_s[0], ele_s.max(), d[i_top] / 1000, ele_s[-1], out["lidar_pct"]))
print("Altnafeadh at %.2f km  %s" % (d[i_alt] / 1000, ll[i_alt]))
print("Top at %s" % ll[i_top])
for s in sections: print(s)
