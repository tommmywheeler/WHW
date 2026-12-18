"""Full-detail (z15, ~1.3 m/px) terrain tiles for the towns (LiDAR is only shown there).

Uses the LiDAR at its native 1 m grid, feathered into OS Terrain 50 exactly as build_dem.py
does, and only writes z15 tiles within CORRIDOR_M of the route. Elsewhere the map falls back
to the z14 tiles.
Output: ../public/terrain/15/{x}/{y}.webp
"""
import json, math, os, sys
import numpy as np
import cv2
import rasterio
from pyproj import Transformer
DATA = os.environ.get("WHW_DATA", os.path.join(os.path.dirname(__file__), "data"))

OUT = sys.argv[1] if len(sys.argv) > 1 else "../public/terrain"
ROUTE = sys.argv[2] if len(sys.argv) > 2 else "../public/data/route.json"
CORRIDOR_M = 1500
Z, TS = 15, 512

route = json.load(open(ROUTE))
TOWNS = json.load(open(f"{DATA}/dem/towns.json"))
to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
rx, ry = to_bng.transform(*np.array(route["line"]).T)

# working window: route bbox + corridor + blend margin, snapped to 1 km
pad = CORRIDOR_M + 1500
E0 = int((rx.min() - pad) // 1000 * 1000); E1 = int(math.ceil((rx.max() + pad) / 1000) * 1000)
N0 = int((ry.min() - pad) // 1000 * 1000); N1 = int(math.ceil((ry.max() + pad) / 1000) * 1000)
H, W = N1 - N0, E1 - E0
print("window", E0, E1, N0, N1, f"{W}x{H} @1 m")

# ---- blend in 2 km blocks (200 m overlap for the 80 m feather) ----
t50 = np.load(f"{DATA}/dem/t50.npy"); tm = json.load(open(f"{DATA}/dem/t50.json"))
srcs = [rasterio.open(f"{DATA}/lidar/{t}.tif") for t in ["NN15", "NN16", "NN25", "NN26"]]
dem = np.empty((H, W), np.float32)
B, OV = 2000, 200
for by in range(0, H, B):
    for bx in range(0, W, B):
        r0, c0 = max(0, by - OV), max(0, bx - OV)
        r1, c1 = min(H, by + B + OV), min(W, bx + B + OV)
        h, w_ = r1 - r0, c1 - c0
        e0, n1 = E0 + c0, N1 - r0
        lid = np.full((h, w_), np.nan, np.float32)
        for d in srcs:
            win = rasterio.windows.from_bounds(e0, n1 - h, e0 + w_, n1, d.transform).round_offsets().round_lengths()
            a = d.read(1, window=win, boundless=True, fill_value=-9999, out_shape=(h, w_)).astype(np.float32)
            a[a < -1000] = np.nan
            lid = np.where(np.isnan(lid), a, lid)
        valid = ~np.isnan(lid)
        n, lab, stats, _ = cv2.connectedComponentsWithStats(valid.astype(np.uint8), connectivity=8)
        valid &= ~np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] < 40000])
        xs = (e0 + np.arange(w_) + 0.5).astype(np.float64); ys = (n1 - np.arange(h) - 0.5)
        mx = ((xs - tm["x0"]) / tm["res"] - 0.5).astype(np.float32)
        my = ((tm["y1"] - ys) / tm["res"] - 0.5).astype(np.float32)
        MX = np.broadcast_to(mx[None, :], (h, w_)).copy(); MY = np.broadcast_to(my[:, None], (h, w_)).copy()
        t50up = cv2.remap(t50, MX, MY, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        del MX, MY
        t50up = cv2.GaussianBlur(t50up, (0, 0), 28)
        dist = cv2.distanceTransform(valid.astype(np.uint8), cv2.DIST_L2, 5)
        # fade at block edges that are also the window edge is not needed; inner edges overlap
        wt = np.clip(dist / 80.0, 0, 1); wt = wt * wt * (3 - 2 * wt)
        bx_ = (e0 + np.arange(w_) + 0.5); by_ = (n1 - np.arange(h) - 0.5)
        tw = np.zeros((h, w_), np.float32)
        for t_ in TOWNS:
            tx_, ty_ = to_bng.transform(t_["lon"], t_["lat"])
            d_ = np.hypot(bx_[None, :] - tx_, by_[:, None] - ty_)
            q = np.clip((t_["r"] - d_) / 300.0, 0, 1); tw = np.maximum(tw, q * q * (3 - 2 * q))
        wt = wt * tw
        blk = (wt * np.nan_to_num(lid) + (1 - wt) * t50up).astype(np.float32)
        ir0, ic0 = by - r0, bx - c0
        dem[by:min(H, by + B), bx:min(W, bx + B)] = blk[ir0:ir0 + min(B, H - by), ic0:ic0 + min(B, W - bx)]
print("blend done")

# ---- town mask on a 10 m grid (only write z15 where LiDAR is shown) ----
gx = E0 + (np.arange(W // 10 + 1) + 0.5) * 10; gy = N1 - (np.arange(H // 10 + 1) + 0.5) * 10
corr10 = np.zeros((len(gy), len(gx)), np.uint8)
for t_ in TOWNS:
    tx_, ty_ = to_bng.transform(t_["lon"], t_["lat"])
    corr10 |= (np.hypot(gx[None, :] - tx_, gy[:, None] - ty_) <= t_["r"]).astype(np.uint8)

# ---- tiles ----
tr = Transformer.from_crs(3857, 27700, always_xy=True)
C = 2 * math.pi * 6378137.0
to_ll = Transformer.from_crs(27700, 4326, always_xy=True)
lon0, lat1 = to_ll.transform(E0, N1); lon1, lat0 = to_ll.transform(E1, N0)
def tile_xy(lon, lat):
    n = 2 ** Z
    return (lon + 180) / 360 * n, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
tx0, ty0 = tile_xy(lon0, lat1); tx1, ty1 = tile_xy(lon1, lat0)

def encode(h):
    v = np.clip(np.round((h + 10000.0) * 10.0).astype(np.int64), 0, 2 ** 24 - 1)
    return np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], -1).astype(np.uint8)[..., ::-1]

count = size = 0
i = np.arange(TS) + 0.5
for tx in range(int(tx0), int(tx1) + 1):
    for ty in range(int(ty0), int(ty1) + 1):
        mxs = ((tx * TS + i) / (TS * 2 ** Z) - 0.5) * C
        mys = (0.5 - (ty * TS + i) / (TS * 2 ** Z)) * C
        MX, MY = np.meshgrid(mxs, mys)
        X, Y = tr.transform(MX, MY)
        px = (X - E0 - 0.5).astype(np.float32); py = (N1 - Y - 0.5).astype(np.float32)
        inside = (px >= 0) & (px < W - 1) & (py >= 0) & (py < H - 1)
        if not inside.all():
            continue
        cm = cv2.remap(corr10, px / 10, py / 10, cv2.INTER_NEAREST)
        if not cm.any():
            continue
        h = cv2.remap(dem, px, py, cv2.INTER_LINEAR)
        os.makedirs(f"{OUT}/{Z}/{tx}", exist_ok=True)
        fn = f"{OUT}/{Z}/{tx}/{ty}.webp"
        cv2.imwrite(fn, encode(h.astype(np.float64)), [cv2.IMWRITE_WEBP_QUALITY, 101])
        count += 1; size += os.path.getsize(fn)
print(f"z{Z}: {count} tiles, {size/1e6:.1f} MB, ~{C*math.cos(math.radians(56.68))/(TS*2**Z):.2f} m/px")
