"""Cut terrain-RGB (Mapbox encoding) 512 px WebP tiles in Web Mercator from the blended DEM.

Inside the LiDAR working extent the blended 2 m DEM is used; elsewhere OS Terrain 50 (smoothed).
Output: site/public/terrain/{z}/{x}/{y}.webp and site/public/terrain/meta.json
"""
import json, math, os, sys
import numpy as np
import cv2
from pyproj import Transformer
import os as _os
DATA = _os.environ.get("WHW_DATA", _os.path.join(_os.path.dirname(__file__), "data"))

DEM = DATA + "/dem"
OUT = sys.argv[1] if len(sys.argv) > 1 else "../public/terrain"
ZMIN, ZMAX, TS = 8, 14, 512
# extents (WGS84): wide Terrain 50 context at low zooms, LiDAR core at full detail
EXT = {z: (-5.35, 56.52, -4.50, 56.88) for z in range(8, 13)}
EXT[13] = (-5.25, 56.56, -4.60, 56.84)
EXT[14] = (-5.13, 56.60, -4.72, 56.78)
W_, S_, E_, N_ = EXT[8]

t50 = np.load(f"{DEM}/t50.npy"); t50m = json.load(open(f"{DEM}/t50.json"))
t50s = cv2.GaussianBlur(t50, (0, 0), 0.6)
blend = np.load(f"{DEM}/blend2m.npy"); bm = json.load(open(f"{DEM}/blend2m.json")) if os.path.exists(f"{DEM}/blend2m.json") else json.load(open(f"{DEM}/lidar2m.json"))
# pyramid of the blended grid: 2, 8, 32 m
levels = [(2, blend)]
for f in (4, 16):
    a = cv2.resize(blend, (blend.shape[1] // f, blend.shape[0] // f), interpolation=cv2.INTER_AREA)
    levels.append((2 * f, a))

tr = Transformer.from_crs(3857, 27700, always_xy=True)
R = 6378137.0
C = 2 * math.pi * R


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def sample(grid, x0, y1, res, X, Y, post_centre=True):
    off = 0.5 if post_centre else 0.0
    mx = ((X - x0) / res - off).astype(np.float32)
    my = ((y1 - Y) / res - off).astype(np.float32)
    return cv2.remap(grid, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def encode(h):
    v = np.round((h + 10000.0) * 10.0).astype(np.int64)
    v = np.clip(v, 0, 2 ** 24 - 1)
    rgb = np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], -1).astype(np.uint8)
    return rgb[..., ::-1]  # BGR for OpenCV


count = 0; total = 0
for z in range(ZMIN, ZMAX + 1):
    w_, s_, e_, n_ = EXT[z]
    x0f, y0f = lonlat_to_tile(w_, n_, z); x1f, y1f = lonlat_to_tile(e_, s_, z)
    ground = C / (TS * 2 ** z) * math.cos(math.radians(56.7))  # m per pixel
    lvl = [l for l in levels if l[0] <= max(ground, 2)][-1]
    for tx in range(int(x0f), int(x1f) + 1):
        for ty in range(int(y0f), int(y1f) + 1):
            i = np.arange(TS) + 0.5
            mxs = ((tx * TS + i) / (TS * 2 ** z) - 0.5) * C
            mys = (0.5 - (ty * TS + i) / (TS * 2 ** z)) * C
            MX, MY = np.meshgrid(mxs, mys)
            X, Y = tr.transform(MX, MY)
            h = sample(t50s, t50m["x0"], t50m["y1"], t50m["res"], X, Y)
            inside = (X >= bm["x0"]) & (X < bm["x0"] + bm["shape"][1] * 2) & (Y <= bm["y1"]) & (Y > bm["y1"] - bm["shape"][0] * 2)
            if inside.any():
                res, g = lvl
                hb = sample(g, bm["x0"], bm["y1"], res, X, Y)
                h = np.where(inside, hb, h)
            os.makedirs(f"{OUT}/{z}/{tx}", exist_ok=True)
            fn = f"{OUT}/{z}/{tx}/{ty}.webp"
            cv2.imwrite(fn, encode(h.astype(np.float64)), [cv2.IMWRITE_WEBP_QUALITY, 101])
            count += 1; total += os.path.getsize(fn)
    print(f"z{z}: {ground:.1f} m/px, level {lvl[0]} m, tiles so far {count}, {total/1e6:.1f} MB", flush=True)

json.dump({"bounds": [W_, S_, E_, N_], "core": EXT[14], "minzoom": ZMIN, "maxzoom": ZMAX, "tileSize": TS, "encoding": "mapbox"},
          open(f"{OUT}/meta.json", "w"))
