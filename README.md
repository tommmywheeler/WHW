# West Highland Way 3D map: prototype

An interactive 3D map of the whole West Highland Way, Milngavie to Fort William (154 km), designed so it could later sit inside [westhighlandway.org](https://www.westhighlandway.org/).

## What it does

- **Map:** quiet monochrome terrain. A corridor around the Way is shown in full; the surroundings are a faded, lower-detail backdrop that fades out completely about 22 km from the route, and the camera stays on the route, so you can't wander off. On wide screens the map is turned so the Way runs left to right, lining up with the profile. On phones it runs bottom to top.
- **Places:** official listings shown as coloured dots (blue water, orange food and shops, purple places to stay, grey transport). Zoom in and they become circles with icons. Select one for a small card with links to its source.
- **Text:** only the towns the Way passes through, with stage towns taking priority where names would collide.
- **Elevation profile:** linked both ways with the map, with stage towns along the axis and water, food and places to stay in thin lanes above it.
- **Built with:** [MapLibre GL JS](https://maplibre.org/) and Inter.

## Data

| What | Source | Licence |
| --- | --- | --- |
| Terrain | OS Terrain 50 (50 m), one consistent source for the whole corridor | OGL v3. Contains OS data © Crown copyright and database right 2026 |
| Route | OpenStreetMap superroute [16287](https://www.openstreetmap.org/relation/16287) and its eight stage relations | ODbL |
| Town positions | OpenStreetMap place nodes | ODbL |
| Places, notices | westhighlandway.org listings API and notices (checked 18 Dec 2026) | Official site content, linked back |
| Basemap (water, roads, buildings) | OpenFreeMap / OpenMapTiles | © OpenMapTiles, © OpenStreetMap contributors |

The route measures 153.6 km against the official 154 km. The climb comes out at about 3,016 m, and the highest point, 549 m, is at the Devil's Staircase. Nothing is invented: opening hours, prices and timetables aren't copied, and each place links to its own listing.

Scottish LiDAR (1 m) was tried for the Kingshouse–Kinlochleven section. It only covers the hills in patches and is missing for five of the thirteen towns, so the map uses Terrain 50 throughout to stay visually consistent.

## Run it

```bash
npm install
npm run dev
npm run build    # static site in dist/
```

Terrain tiles (`public/terrain`, about 26 MB of lossless WebP terrain-RGB) and data (`public/data`) are pre-built and committed. Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`, once Pages is set to use GitHub Actions in the repo settings.

## Rebuild the data

Set `WHW_DATA` to a working folder holding the OS Terrain 50 ASCII grid download (`t50/terr50_gagg_gb.zip`) and the raw westhighlandway.org API responses (`raw/places1.json`, `raw/posts.json`). Copy `pipeline/towns.json` there too.

```bash
cd pipeline
python3 fetch_route.py        # route from OpenStreetMap -> $WHW_DATA/whw_route_raw.geojson
python3 build_full.py         # terrain tiles, route profile, stages, corridor mask
python3 build_places_full.py  # official places and notices
```

Requires Python with `numpy`, `opencv-python`, `pyproj`, `shapely`, `networkx` and `beautifulsoup4`.

Not for navigation.
