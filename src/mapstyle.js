// Black-and-white terrain: LiDAR hillshade + faint contours, water and the main road for
// orientation, nothing else. The route (yellow) and walker places are the only colour/text.

export const C = {
  ink: '#111111',
  route: '#F3C623',
};

export const TERRAIN_BOUNDS = [-5.35, 56.52, -4.5, 56.88];

export function buildStyle({ base }) {
  const dem = {
    type: 'raster-dem',
    tiles: [`${base}terrain/{z}/{x}/{y}.webp`],
    tileSize: 512,
    encoding: 'mapbox',
    minzoom: 8,
    maxzoom: 15,
    bounds: TERRAIN_BOUNDS,
  };
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      terrain: { ...dem },
      hillshade: { ...dem },
    },
    sky: {
      'sky-color': '#FFFFFF',
      'horizon-color': '#F2F2F2',
      'fog-color': '#F2F2F2',
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.88,
      'atmosphere-blend': 0,
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#F3F3F1' } },
      {
        id: 'hillshade', type: 'hillshade', source: 'hillshade',
        paint: {
          'hillshade-exaggeration': 0.5,
          'hillshade-shadow-color': '#4A4A4A',
          'hillshade-highlight-color': '#FFFFFF',
          'hillshade-accent-color': '#8C8C8C',
          'hillshade-illumination-anchor': 'map',
        },
      },
      {
        id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
        paint: { 'fill-color': '#D6D8D9' },
      },
      {
        id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway',
        filter: ['==', ['get', 'class'], 'river'],
        paint: { 'line-color': '#C4C7C9', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 2.5] },
      },
      // contours are inserted here at runtime
      {
        id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14,
        paint: { 'fill-color': '#CFCFCF' },
      },
      {
        id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'primary', 'secondary', 'tertiary', 'minor']]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-opacity': 0.85,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'class'], ['trunk', 'primary'], 1.4, 0.4], 16, ['match', ['get', 'class'], ['trunk', 'primary'], 6, 2.5]],
        },
      },
    ],
  };
}
