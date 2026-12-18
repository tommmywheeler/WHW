# West Highland Way 3D map: prototype

An interactive 3D map of the whole West Highland Way, Milngavie to Fort William (154 km), designed so it could later sit inside [westhighlandway.org](https://www.westhighlandway.org/).

## What it does

- **Map:** quiet monochrome terrain. A corridor around the Way is shown in full; everything else, about 120 km in every direction, is a lightly faded (30%), lower-detail backdrop of the same terrain. You can't zoom out past the whole route, and the camera stays on the route, so you can't wander off. The map is always north-up (rotation is locked).
- **Places:** official listings plus OpenStreetMap places the official list doesn't have (it only includes member businesses), shown as coloured dots (blue water, orange food and shops, purple places to stay, grey transport). Zoom in and they become circles with icons. Select one for a small card with links to its source.
- **Text:** only the towns the Way passes through, with stage towns taking priority where names would collide.
- **Grouping, hours and seasons:** nearby places of the same category merge into a counted circle that splits as you zoom in. Cards show open now / closed now from the listing or OpenStreetMap hours, and a researched season for accommodation along the Way (see `docs/West Highland Way accommodation seasons.md`), with its source.
- **Elevation profile:** linked both ways with the map, with stage towns along the axis and water, food and places to stay in thin lanes above it.
- **Built with:** [MapLibre GL JS](https://maplibre.org/) and Inter.

## Data

| What | Source | Licence |
| --- | --- | --- |
| Terrain | OS Terrain 50 (50 m), one consistent source for the whole corridor | OGL v3. Contains OS data © Crown copyright and database right 2026 |
| Route | OpenStreetMap superroute [16287](https://www.openstreetmap.org/relation/16287) and its eight stage relations | ODbL |
| Town positions | OpenStreetMap place nodes | ODbL |
| Places, notices | westhighlandway.org listings API and notices (checked 18 Dec 2026) | Official site content, linked back |
| More places (cafés, pubs, shops, accommodation, taps, stops) | OpenStreetMap, within 1 km of the route (taps 500 m, stops 300 m), de-duplicated against the official list and labelled in each card | ODbL |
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
python3 fetch_osm_places.py    # OpenStreetMap places along the route
python3 build_places_full.py  # official + OSM places, notices
```

Requires Python with `numpy`, `opencv-python`, `pyproj`, `shapely`, `networkx` and `beautifulsoup4`.

Not for navigation.

## Photos

Places to stay show a photo where an openly licensed one exists. Photos come from
[Geograph Britain and Ireland](https://www.geograph.org.uk/) (CC BY-SA 2.0), matched by
name within 600 m, and each card credits the photographer. Photos from business websites
are not used. Refresh with `python3 pipeline/fetch_photos.py` before `build_places_full.py`.

## Wild camping (preview)

The tent button shows a visual preview of a community feature: walkers suggest wild camping
spots, vote on them and add photos. The spots are examples placed along the Way, labelled as
such on every card; voting works locally only, and suggesting or uploading is not built yet.
