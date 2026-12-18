"""Build a blended DEM (LiDAR Phase 1 DTM 1 m + OS Terrain 50 fill) in EPSG:27700.

Outputs (in data/dem/):
  t50.npy        OS Terrain 50 mosaic, 50 m grid (+ t50.json georef)
  lidar2m.npy    LiDAR DTM resampled to 2 m, NaN where no data (+ lidar2m.json)
  blend2m.npy    LiDAR feathered into Terrain 50 at 2 m (+ weight mask)
  lidar_mask.geojson  outline of where LiDAR is used (WGS84), for the map
"""
import glob, json, os
import numpy as np
import cv2
import rasterio
from rasterio.enums import Resampling
import os as _os
DATA = _os.environ.get("WHW_DATA", _os.path.join(_os.path.dirname(__file__), "data"))

ROOT = DATA + ""
OUT = f"{ROOT}/dem"
os.makedirs(OUT, exist_ok=True)

# ---------- OS Terrain 50 mosaic (E 170-260 km, N 720-800 km) ----------
E0, E1, N0, N1 = 170000, 260000, 720000, 800000
res50 = 50
t50 = np.full(((N1 - N0) // res50, (E1 - E0) // res50), np.nan, np.float32)
for f in glob.glob(f"{ROOT}/t50/z/*.asc"):
    with open(f) as fh:
        hdr = {}
        for _ in range(5):
            k, v = fh.readline().split()
            hdr[k.lower()] = float(v)
        a = np.loadtxt(fh, dtype=np.float32)
    # ASCII grid corner is lower-left of the cell; Terrain 50 cells are 50 m posts
    x0, y0, n = hdr["xllcorner"], hdr["yllcorner"], int(hdr["nrows"])
    c0 = int(round((x0 - E0) / res50))
    r0 = int(round((N1 - (y0 + n * res50)) / res50))
    t50[r0:r0 + n, c0:c0 + a.shape[1]] = a
print("t50 nan:", np.isnan(t50).sum())
t50 = np.nan_to_num(t50, nan=0.0)
np.save(f"{OUT}/t50.npy", t50)
json.dump({"x0": E0, "y1": N1, "res": res50, "shape": t50.shape}, open(f"{OUT}/t50.json", "w"))

# ---------- LiDAR mosaic at 2 m over E 210-230 km, N 750-764 km ----------
LE0, LE1, LN0, LN1 = 210000, 230000, 750000, 764000
res = 2
H, W = (LN1 - LN0) // res, (LE1 - LE0) // res
lid = np.full((H, W), np.nan, np.float32)
for t in ["NN15", "NN16", "NN25", "NN26"]:
    with rasterio.open(f"{ROOT}/lidar/{t}.tif") as d:
        b = d.bounds
        c0 = int(round((b.left - LE0) / res)); c1 = int(round((b.right - LE0) / res))
        r0 = int(round((LN1 - b.top) / res)); r1 = int(round((LN1 - b.bottom) / res))
        a = d.read(1, out_shape=(r1 - r0, c1 - c0), resampling=Resampling.average)
        a = np.where(a < -1000, np.nan, a).astype(np.float32)
        # average resampling smears nodata at edges; mask by nearest too
        m = d.read_masks(1, out_shape=(r1 - r0, c1 - c0), resampling=Resampling.nearest)
        m = cv2.erode(m, np.ones((3, 3), np.uint8))
        a[m == 0] = np.nan
        sub = lid[r0:r1, c0:c1]
        lid[r0:r1, c0:c1] = np.where(np.isnan(sub), a, sub)
valid = ~np.isnan(lid)
print("lidar valid %.1f%%" % (100 * valid.mean()))

# remove tiny islands / speckle of valid data (< ~0.04 km2)
n, lab, stats, _ = cv2.connectedComponentsWithStats(valid.astype(np.uint8), connectivity=8)
small = np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] < 10000])
valid &= ~small
lid[~valid] = np.nan
np.save(f"{OUT}/lidar2m.npy", lid)
json.dump({"x0": LE0, "y1": LN1, "res": res, "shape": lid.shape}, open(f"{OUT}/lidar2m.json", "w"))
json.dump({"x0": LE0, "y1": LN1, "res": res, "shape": lid.shape}, open(f"{OUT}/blend2m.json", "w"))

# ---------- Terrain 50 upsampled to the 2 m LiDAR grid ----------
xs = LE0 + (np.arange(W) + 0.5) * res
ys = LN1 - (np.arange(H) + 0.5) * res
# Terrain 50 values are posts at cell centres of the 50 m grid
mx = ((xs - E0) / res50 - 0.5).astype(np.float32)
my = ((N1 - ys) / res50 - 0.5).astype(np.float32)
MX, MY = np.meshgrid(mx, my)
del_later = None
t50up = cv2.remap(t50, MX, MY, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
# remove the 50 m post 'waffle' that hillshading exposes
t50up = cv2.GaussianBlur(t50up, (0, 0), 14)
del MX, MY

# ---------- Feathered blend: LiDAR weight ramps 0->1 over 80 m inside its edge ----------
dist = cv2.distanceTransform(valid.astype(np.uint8), cv2.DIST_L2, 5) * res
w = np.clip(dist / 80.0, 0, 1).astype(np.float32)
# also fade to zero at the edge of the LiDAR working extent so tiles outside it match
ex = np.minimum(np.arange(W), W - 1 - np.arange(W)).astype(np.float32) * res
ey = np.minimum(np.arange(H), H - 1 - np.arange(H)).astype(np.float32) * res
edge = np.minimum(ex[None, :], ey[:, None])
w = np.minimum(w, np.clip(edge / 80.0, 0, 1))
w = w * w * (3 - 2 * w)  # smoothstep
blend = np.where(valid, lid, t50up)
# Full LiDAR blend: used for route heights (most accurate profile)
full = (w * np.nan_to_num(blend) + (1 - w) * t50up).astype(np.float32)
np.save(f"{OUT}/blendfull2m.npy", full)
np.save(f"{OUT}/weightfull2m.npy", w)
del full

# Display blend: LiDAR only inside the towns, OS Terrain 50 everywhere else, so the
# mountains read as one consistent surface (LiDAR covers the hills only in patches).
from pyproj import Transformer as _T
_tr = _T.from_crs(4326, 27700, always_xy=True)
TOWNS = [("Kinlochleven", -4.9645, 56.7140, 1400), ("Kingshouse", -4.8407, 56.6511, 700)]
FEATHER = 300.0
tw = np.zeros((H, W), np.float32)
for name, lon, lat, r in TOWNS:
    tx, ty = _tr.transform(lon, lat)
    d = np.hypot(xs[None, :] - tx, ys[:, None] - ty).astype(np.float32)
    t = np.clip((r - d) / FEATHER, 0, 1)
    tw = np.maximum(tw, t * t * (3 - 2 * t))
    del d, t
json.dump([{"name": n, "lon": lo, "lat": la, "r": r} for n, lo, la, r in TOWNS], open(f"{OUT}/towns.json", "w"))
w = (w * tw).astype(np.float32)
del tw
blend = (w * np.nan_to_num(blend) + (1 - w) * t50up).astype(np.float32)
np.save(f"{OUT}/blend2m.npy", blend)
np.save(f"{OUT}/weight2m.npy", w)
diff = (lid - t50up)[valid]
print("LiDAR - T50: median %.2f m, p5 %.1f, p95 %.1f" % (np.median(diff), *np.percentile(diff, [5, 95])))

# ---------- LiDAR coverage outline (WGS84) ----------
from pyproj import Transformer
tr = Transformer.from_crs(27700, 4326, always_xy=True)
small_mask = cv2.resize((w > 0.5).astype(np.uint8), (W // 10, H // 10), interpolation=cv2.INTER_NEAREST)
small_mask = cv2.morphologyEx(small_mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
cnts, hier = cv2.findContours(small_mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
polys = []
for i, c in enumerate(cnts):
    if hier[0][i][3] != -1 or cv2.contourArea(c) < 50:
        continue
    c = cv2.approxPolyDP(c, 1.5, True)
    ring = [list(tr.transform(LE0 + (p[0][0] + 0.5) * 20, LN1 - (p[0][1] + 0.5) * 20)) for p in c]
    ring.append(ring[0])
    holes = []
    j = hier[0][i][2]
    while j != -1:
        h = cv2.approxPolyDP(cnts[j], 1.5, True)
        if cv2.contourArea(cnts[j]) > 50:
            hr = [list(tr.transform(LE0 + (p[0][0] + 0.5) * 20, LN1 - (p[0][1] + 0.5) * 20)) for p in h]
            hr.append(hr[0]); holes.append(hr)
        j = hier[0][j][0]
    polys.append([ring] + holes)
gj = {"type": "Feature", "properties": {"source": "LiDAR for Scotland Phase 1 DTM (1 m), shown in towns"},
      "geometry": {"type": "MultiPolygon", "coordinates": [[[[round(v, 5) for v in pt] for pt in r] for r in p] for p in polys]}}
json.dump(gj, open(f"{OUT}/lidar_mask.geojson", "w"))
print("mask polygons", len(polys))
