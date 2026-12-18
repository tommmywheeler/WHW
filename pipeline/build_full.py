"""Whole-route build: OS Terrain 50 terrain tiles, route profile, stages, corridor mask.

The terrain only needs to frame the route, so it is one consistent source (OS Terrain 50)
around a corridor, and everything outside the corridor is masked on the map.

Inputs ($WHW_DATA): t50 zip (terr50_gagg_gb.zip), whw_route_raw.geojson, towns.json
Outputs (../public): terrain/{z}/{x}/{y}.webp, data/route.json, data/mask.geojson, data/towns.json
"""
import io, json, math, os, zipfile
import numpy as np
import cv2
from pyproj import Transformer
from shapely.geometry import LineString, mapping, box
from shapely.ops import transform as stransform
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")

to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
to_ll = Transformer.from_crs(27700, 4326, always_xy=True)
mer2bng = Transformer.from_crs(3857, 27700, always_xy=True)

# ---------------- route ----------------
stages = json.load(open(f"{DATA}/whw_route_raw.geojson"))["features"]
coords, breaks = [], []
for f in stages:
    c = f["geometry"]["coordinates"]
    if coords and coords[-1] == c[0]:
        c = c[1:]
    coords += c
    breaks.append(len(coords) - 1)
xy = np.array([to_bng.transform(*p) for p in coords])
seg = np.hypot(*np.diff(xy, axis=0).T)
cum = np.concatenate([[0], np.cumsum(seg)])
L = cum[-1]
stage_end_m = [cum[b] for b in breaks]

# ---------------- Terrain 50 mosaic ----------------
pad = 120000  # very wide, low-detail backdrop (only coarse zooms are cut this far out)
E0 = int((xy[:, 0].min() - pad) // 10000 * 10000); E1 = int(math.ceil((xy[:, 0].max() + pad) / 10000) * 10000)
N0 = int((xy[:, 1].min() - pad) // 10000 * 10000); N1 = int(math.ceil((xy[:, 1].max() + pad) / 10000) * 10000)
LET = {(1, 5): "nw", (2, 5): "nx", (3, 5): "ny", (1, 6): "nr", (2, 6): "ns", (3, 6): "nt",
       (1, 7): "nm", (2, 7): "nn", (3, 7): "no", (1, 8): "ng", (2, 8): "nh", (3, 8): "nj"}
res = 50
t50 = np.zeros(((N1 - N0) // res, (E1 - E0) // res), np.float32)
zf = zipfile.ZipFile(f"{DATA}/t50/terr50_gagg_gb.zip")
names = {n.split("/")[-1][:4].lower(): n for n in zf.namelist() if n.endswith(".zip") and n.startswith("data/")}
found = 0
for e in range(E0, E1, 10000):
    for n in range(N0, N1, 10000):
        sq = LET.get((e // 100000, n // 100000))
        if sq is None:
            continue
        key = f"{sq}{(e % 100000) // 10000}{(n % 100000) // 10000}"
        if key not in names:
            continue  # all-sea tile
        inner = zipfile.ZipFile(io.BytesIO(zf.read(names[key])))
        asc = next(x for x in inner.namelist() if x.lower().endswith(".asc"))
        with inner.open(asc) as fh:
            txt = io.TextIOWrapper(fh)
            hdr = {}
            for _ in range(5):
                k, v = txt.readline().split(); hdr[k.lower()] = float(v)
            a = np.loadtxt(txt, dtype=np.float32)
        c0 = int(round((hdr["xllcorner"] - E0) / res)); r0 = int(round((N1 - hdr["yllcorner"] - a.shape[0] * res) / res))
        t50[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
        found += 1
print(f"Terrain 50: {found} tiles, extent E {E0}-{E1} N {N0}-{N1}")
t50s = cv2.GaussianBlur(t50, (0, 0), 0.7)


def sample(X, Y):
    mx = ((X - E0) / res - 0.5).astype(np.float32); my = ((N1 - Y) / res - 0.5).astype(np.float32)
    return cv2.remap(t50s, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ---------------- profile ----------------
d = np.arange(0, L, 25.0); d = np.append(d, L)
X = np.interp(d, cum, xy[:, 0]); Y = np.interp(d, cum, xy[:, 1])
ele = sample(X[None, :], Y[None, :])[0].astype(float)
k = 3
ele = np.convolve(np.pad(ele, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")


def gain_loss(e, thr=3.0):
    g = l = 0.0; ref = e[0]
    for v in e[1:]:
        if v - ref >= thr: g += v - ref; ref = v
        elif ref - v >= thr: l += ref - v; ref = v
    return g, l


lon, lat = to_ll.transform(X, Y)
sections = []
start = 0.0
for f, end in zip(stages, stage_end_m):
    i0 = int(np.searchsorted(d, start)); i1 = int(min(len(d) - 1, np.searchsorted(d, end)))
    g, l = gain_loss(ele[i0:i1 + 1])
    sections.append({"from": f["properties"]["from"], "to": f["properties"]["to"], "i0": i0, "i1": i1,
                     "start_m": round(start), "end_m": round(end), "km": round((end - start) / 1000, 1),
                     "official_km": f["properties"]["official_km"], "gain": round(g), "loss": round(l),
                     "url": f["properties"]["website"], "osm_relation": f["properties"]["osm_relation"]})
    start = end
G, Lo = gain_loss(ele)
os.makedirs(f"{PUB}/data", exist_ok=True)
json.dump({
    "name": "West Highland Way", "length_m": round(L), "gain": round(G), "loss": round(Lo),
    "max": round(ele.max()), "min": round(ele.min()),
    "line": [[round(a, 5), round(b, 5)] for a, b in zip(lon, lat)],
    "dist": [round(v) for v in d], "ele": [round(v, 1) for v in ele],
    "sections": sections, "osm_relation": 16287,
}, open(f"{PUB}/data/route.json", "w"), separators=(",", ":"))
print(f"route {L/1000:.1f} km, climb {G:.0f} m, descent {Lo:.0f} m, max {ele.max():.0f} m @ {d[int(np.argmax(ele))]/1000:.1f} km")
for s in sections: print("  ", s["from"], "->", s["to"], s["km"], "km", f"+{s['gain']} -{s['loss']}")

# ---------------- towns (label positions + where they are along the Way) ----------------
towns = json.load(open(f"{DATA}/towns.json"))
for t in towns:
    tx, ty = to_bng.transform(t["lon"], t["lat"])
    i = int(np.argmin(np.hypot(X - tx, Y - ty)))
    t["route_km"] = round(d[i] / 1000, 1)
    t["off_m"] = round(float(np.hypot(X[i] - tx, Y[i] - ty)))
json.dump([{k: t[k] for k in ("name", "lon", "lat", "route_km", "off_m")} for t in towns], open(f"{PUB}/data/towns.json", "w"), indent=1)

# ---------------- corridor mask (soft edge: three rings) ----------------
line_bng = LineString(xy)
proj = lambda g: stransform(lambda x, y, z=None: to_ll.transform(x, y), g)  # noqa
world = box(-25.0, 45.0, 15.0, 70.0)
rings = []
# Non-overlapping bands: the corridor stays clear, the surroundings are a faded,
# low-detail backdrop, and the far edge of the terrain fades out completely.
# corridor clear; everything else a uniformly faded backdrop all the way to the horizon
BANDS = [(4000, 5500, 0.033), (5500, 7000, 0.067), (7000, None, 0.1)]
for r0, r1, op in BANDS:
    inner = line_bng.buffer(r0, resolution=16).simplify(150)
    outer = line_bng.buffer(r1, resolution=16).simplify(150) if r1 else None
    g = proj(outer.difference(inner)) if outer is not None else world.difference(proj(inner))
    rings.append({"type": "Feature", "properties": {"opacity": op}, "geometry": mapping(g)})
json.dump({"type": "FeatureCollection", "features": rings}, open(f"{PUB}/data/mask.geojson", "w"))
core = line_bng.buffer(9500)
mid = line_bng.buffer(30000)

# ---------------- terrain-RGB tiles ----------------
OUT = f"{PUB}/terrain"
TS = 512
C = 2 * math.pi * 6378137.0
lonmin, latmin = to_ll.transform(E0 + 2000, N0 + 2000); lonmax, latmax = to_ll.transform(E1 - 2000, N1 - 2000)


def tile_xy(lo, la, z):
    n = 2 ** z
    return (lo + 180) / 360 * n, (1 - math.log(math.tan(math.radians(la)) + 1 / math.cos(math.radians(la))) / math.pi) / 2 * n


def encode(h):
    v = np.clip(np.round((h + 10000.0) * 10.0).astype(np.int64), 0, 2 ** 24 - 1)
    return np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], -1).astype(np.uint8)[..., ::-1]


count = size = 0
ii = np.arange(TS) + 0.5
for z in range(7, 13):
    x0, y0 = tile_xy(lonmin, latmax, z); x1, y1 = tile_xy(lonmax, latmin, z)
    for tx in range(int(x0), int(x1) + 1):
        for ty in range(int(y0), int(y1) + 1):
            # tile bounds in BNG (corners) to test against the corridor
            mxs = ((tx * TS + ii) / (TS * 2 ** z) - 0.5) * C
            mys = (0.5 - (ty * TS + ii) / (TS * 2 ** z)) * C
            # z7-9 everywhere, z10 within 30 km of the route, z11-12 in the corridor
            if z >= 10:
                cx, cy = mer2bng.transform([mxs[0], mxs[-1], mxs[0], mxs[-1]], [mys[0], mys[0], mys[-1], mys[-1]])
                if not box(min(cx), min(cy), max(cx), max(cy)).intersects(core if z >= 11 else mid):
                    continue
            MX, MY = np.meshgrid(mxs, mys)
            Xb, Yb = mer2bng.transform(MX, MY)
            h = sample(Xb.astype(np.float64), Yb.astype(np.float64))
            os.makedirs(f"{OUT}/{z}/{tx}", exist_ok=True)
            fn = f"{OUT}/{z}/{tx}/{ty}.webp"
            cv2.imwrite(fn, encode(h.astype(np.float64)), [cv2.IMWRITE_WEBP_QUALITY, 101])
            count += 1; size += os.path.getsize(fn)
    print(f"z{z}: {count} tiles, {size/1e6:.1f} MB")
bl, bb = to_ll.transform(xy[:, 0].min() - 6000, xy[:, 1].min() - 6000)
br, bt = to_ll.transform(xy[:, 0].max() + 6000, xy[:, 1].max() + 6000)
json.dump({"tile_bounds": [lonmin, latmin, lonmax, latmax], "view_bounds": [bl, bb, br, bt], "maxzoom": 12},
          open(f"{OUT}/meta.json", "w"))
