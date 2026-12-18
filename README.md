# West Highland Way 3D map: prototype

An interactive 3D map of the West Highland Way built on Scottish LiDAR terrain, designed so it could later sit inside [westhighlandway.org](https://www.westhighlandway.org/).

This first build covers one section end to end: **Kingshouse to Kinlochleven** (14.4 km, highest point 550 m at the top of the Devil's Staircase).

## What it does

- **3D terrain:** black-and-white LiDAR bare-earth DTM, with hillshading and contours drawn from the same data, built with [MapLibre GL JS](https://maplibre.org/). No basemap labels: the only text on the map is the route, its landmarks and walker places.
- **Route:** a high-contrast line draped over the terrain, split into three sections (Kingshouse to Altnafeadh, the Devil's Staircase, the top to Kinlochleven), each with its distance, climb and descent.
- **Elevation profile:** water points, food and places to stay sit along its top edge at their distance along the Way. It's linked both ways. Hovering, dragging or using the keyboard on the profile moves a marker along the route, and hovering or clicking the route moves the profile. Heights that come from Terrain 50 rather than LiDAR are hatched.
- **Walker information:** filters for transport, water, food and shops, and places to stay. Each place has a detail card linking back to its source. Notices, water guidance, getting there, and wild camping guidance come from the official site.
- **Controls:** zoom, 3D/flat, face north, your location, and reset view. Everything works by keyboard and touch, and on mobile the panel becomes a bottom sheet.

## Data

| What | Source | Licence | Resolution |
| --- | --- | --- | --- |
| Terrain (towns, route profile) | LiDAR for Scotland Phase 1 DTM, tiles NN15/16/25/26 (flown 2011–12), [Scottish Remote Sensing Portal](https://remotesensingdata.gov.scot/) | OGL v3. Crown copyright Scottish Government, SEPA and Scottish Water (2012) | 1 m source. Shown in Kinlochleven and Kingshouse (to 1.3 m/px); used for all route heights where it exists |
| Terrain (hills, moor and context) | OS Terrain 50 (2026 release) | OGL v3. Contains OS data © Crown copyright and database right 2026 | 50 m |
| Route line | OpenStreetMap relation [19772655](https://www.openstreetmap.org/relation/19772655) | ODbL | — |
| Places, notices, guidance | westhighlandway.org listings API, notices, route pages (checked 18 Dec 2026) | Official site content, linked back | — |
| A few extra places (bus stops, taps, a supermarket) | OpenStreetMap, shown with a dashed outline and marked as not on the official listings | ODbL | — |
| Basemap | OpenFreeMap / OpenMapTiles | © OpenMapTiles, © OpenStreetMap contributors | — |

Notes:
- Phase 1 LiDAR only covers the high ground in patches (29–46% above 300 m), which made the mountains look inconsistent. The map therefore shows Terrain 50 for all hills and moor, and LiDAR only in the towns, where coverage is complete; they're feathered together over 300 m. The elevation profile still uses LiDAR for the 86% of the route it covers. Where the two overlap, they agree to a median of 0.4 m.
- Stage figures against the official page: start 245 m (official 244), highest 550 m (official 551), finish 11 m (official 5), length 14.4 km (official 14.5).
- Nothing is invented. There are no official Top-up Taps on this section, and the map says so. Taps are shown only where a listing says it has one or OpenStreetMap maps one, and those are labelled as unverified. Opening hours, prices and timetables aren't copied: each place links to its own source.

## Run it

```bash
npm install
npm run dev      # local dev server
npm run build    # static site in dist/
```

The terrain tiles (`public/terrain`, about 51 MB of lossless WebP terrain-RGB) and data (`public/data`) are pre-built and committed, so the site is fully static.

## Rebuild the data

The `pipeline/` scripts regenerate everything from the raw downloads. Set `WHW_DATA` to a working folder holding the LiDAR GeoTIFFs (`lidar/NN15.tif` …), the Terrain 50 ASCII grids (`t50/z/*.asc`), the OSM route (`k2k_route_raw.geojson`) and the raw API responses (`raw/`).

```bash
cd pipeline
python3 build_dem.py      # blend LiDAR + Terrain 50
python3 build_tiles.py    # terrain-RGB tiles z8–14 -> ../public/terrain
python3 build_corridor.py # full-detail z15 tiles for the towns
python3 build_route.py    # profile + sections -> ../public/data/route.json
python3 build_places.py   # places, notices, guidance -> ../public/data/places.json
```

Requires Python with `numpy`, `opencv-python`, `rasterio`, `pyproj` and `beautifulsoup4`.

## Next steps

- Extend the terrain and route to the remaining sections, checking LiDAR coverage for each one (other phases and the National LiDAR Programme may cover areas Phase 1 misses).
- Replace the snapshot of listings and notices with a live feed from the site's API once it's integrated.
- Bring in public transport stops and timetables from Traveline or NaPTAN.

Not for navigation.
