// Basemap style: OpenFreeMap (OpenMapTiles schema) drawn in muted moorland colours,
// with LiDAR/Terrain 50 hillshade and contours from our own terrain tiles.

export const C = {
  ink: '#1E2B25',
  lichen: '#E9EDE6',
  moor: '#DFE3D4',
  grass: '#D6DEC6',
  wood: '#BFCDB3',
  rock: '#D9D6CF',
  wet: '#D3DBCF',
  loch: '#8FAAB6',
  lochDeep: '#5E7F8E',
  road: '#FBFAF6',
  roadCase: '#A9AE9F',
  trunk: '#F4E7C2',
  path: '#7C6A55',
  route: '#F3C623',
  heather: '#7B5A78',
};

const FONT = ['Noto Sans Regular'];
const FONT_B = ['Noto Sans Bold'];
const FONT_I = ['Noto Sans Italic'];

export function buildStyle({ base }) {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      terrain: {
        type: 'raster-dem',
        tiles: [`${base}terrain/{z}/{x}/{y}.webp`],
        tileSize: 512,
        encoding: 'mapbox',
        minzoom: 8,
        maxzoom: 14,
        bounds: [-5.35, 56.52, -4.5, 56.88],
      },
      hillshade: {
        type: 'raster-dem',
        tiles: [`${base}terrain/{z}/{x}/{y}.webp`],
        tileSize: 512,
        encoding: 'mapbox',
        minzoom: 8,
        maxzoom: 14,
        bounds: [-5.35, 56.52, -4.5, 56.88],
      },
    },
    sky: {
      'sky-color': '#C9D6DA',
      'horizon-color': '#E9EDE6',
      'fog-color': '#E1E6DF',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85,
      'atmosphere-blend': 0.4,
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': C.moor } },
      {
        id: 'landcover-wood', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'wood'],
        paint: { 'fill-color': C.wood, 'fill-opacity': 0.9 },
      },
      {
        id: 'landcover-grass', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['grass', 'farmland']]],
        paint: { 'fill-color': C.grass, 'fill-opacity': 0.7 },
      },
      {
        id: 'landcover-wet', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'wetland'],
        paint: { 'fill-color': C.wet, 'fill-opacity': 0.8 },
      },
      {
        id: 'landcover-rock', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['rock', 'sand', 'ice']]],
        paint: { 'fill-color': C.rock, 'fill-opacity': 0.9 },
      },
      {
        id: 'landuse-town', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial']]],
        paint: { 'fill-color': '#E4E2DA', 'fill-opacity': 0.8 },
      },
      {
        id: 'hillshade', type: 'hillshade', source: 'hillshade',
        paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-shadow-color': '#2F3D33',
          'hillshade-highlight-color': '#FFFFFF',
          'hillshade-accent-color': '#59664F',
          'hillshade-illumination-anchor': 'map',
        },
      },
      {
        id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
        paint: { 'fill-color': C.loch },
      },
      {
        id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway',
        paint: {
          'line-color': C.loch,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'class'], 'river', 1.2, 0.4], 15, ['match', ['get', 'class'], 'river', 3, 1.2]],
        },
      },
      // contours (added at runtime via maplibre-contour, inserted before 'roads-case')
      {
        id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13,
        paint: { 'fill-color': '#BDB7AA', 'fill-outline-color': '#9C9688' },
      },
      {
        id: 'paths', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
        paint: {
          'line-color': C.path,
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1.6],
          'line-dasharray': [3, 2],
          'line-opacity': 0.75,
        },
      },
      {
        id: 'roads-case', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': C.roadCase,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'class'], ['trunk', 'primary'], 2.2, 0.8], 16, ['match', ['get', 'class'], ['trunk', 'primary'], 9, 5]],
        },
      },
      {
        id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['match', ['get', 'class'], ['trunk', 'primary'], C.trunk, C.road],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'class'], ['trunk', 'primary'], 1.4, 0.4], 16, ['match', ['get', 'class'], ['trunk', 'primary'], 7, 3.5]],
        },
      },
      {
        id: 'water-label', type: 'symbol', source: 'omt', 'source-layer': 'water_name',
        layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': FONT_I, 'text-size': 12, 'text-max-width': 8 },
        paint: { 'text-color': '#3F6170', 'text-halo-color': 'rgba(233,237,230,0.8)', 'text-halo-width': 1.2 },
      },
      {
        id: 'road-label', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 11,
        filter: ['has', 'ref'],
        layout: { 'text-field': ['get', 'ref'], 'text-font': FONT_B, 'text-size': 10, 'symbol-placement': 'line', 'symbol-spacing': 400 },
        paint: { 'text-color': '#5D5A4E', 'text-halo-color': C.trunk, 'text-halo-width': 2 },
      },
      {
        id: 'peaks', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', minzoom: 11,
        filter: ['==', ['get', 'class'], 'peak'],
        layout: {
          'text-field': ['format', ['coalesce', ['get', 'name:en'], ['get', 'name']], { 'font-scale': 1 }, '\n', {}, ['concat', ['to-string', ['get', 'ele']], ' m'], { 'font-scale': 0.85 }],
          'text-font': FONT_B, 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.5],
          'icon-allow-overlap': false, 'text-max-width': 9,
        },
        paint: { 'text-color': '#3A3328', 'text-halo-color': 'rgba(240,242,236,0.9)', 'text-halo-width': 1.4 },
      },
      {
        id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place',
        filter: ['all', ['in', ['get', 'class'], ['literal', ['town', 'village', 'hamlet', 'locality']]], ['!', ['in', ['get', 'name'], ['literal', ['Kinlochleven', 'Kingshouse']]]]],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['match', ['get', 'class'], ['town', 'village'], ['literal', FONT_B], ['literal', FONT]],
          'text-size': ['match', ['get', 'class'], 'town', 15, 'village', 14, 12],
          'text-max-width': 8,
        },
        paint: { 'text-color': C.ink, 'text-halo-color': 'rgba(240,242,236,0.92)', 'text-halo-width': 1.6 },
      },
    ],
  };
}
