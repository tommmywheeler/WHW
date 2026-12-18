// Quiet monochrome terrain that only frames the route: soft hillshade, light contours,
// pale water. No basemap labels; town names and places are drawn as HTML on top.

export const C = {
  ground: '#F4F4F1',
  ink: '#141414',
};

export function buildStyle({ base, bounds }) {
  const dem = {
    type: 'raster-dem',
    tiles: [`${base}terrain/{z}/{x}/{y}.webp`],
    tileSize: 512,
    encoding: 'mapbox',
    minzoom: 7,
    maxzoom: 12,
    bounds,
  };
  return {
    version: 8,
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      terrain: { ...dem },
      hillshade: { ...dem },
      mask: { type: 'geojson', data: `${base}data/mask.geojson` },
    },
    sky: {
      'sky-color': C.ground,
      'horizon-color': C.ground,
      'fog-color': C.ground,
      'sky-horizon-blend': 1,
      'horizon-fog-blend': 0.9,
      'fog-ground-blend': 0.75,
      'atmosphere-blend': 0,
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': C.ground } },
      {
        id: 'hillshade', type: 'hillshade', source: 'hillshade',
        paint: {
          'hillshade-exaggeration': 0.45,
          'hillshade-shadow-color': '#6B6B66',
          'hillshade-highlight-color': '#FFFFFF',
          'hillshade-accent-color': '#9A9A94',
          'hillshade-illumination-anchor': 'map',
        },
      },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#DCE2E6' } },
      {
        id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway',
        filter: ['==', ['get', 'class'], 'river'],
        paint: { 'line-color': '#DCE2E6', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 15, 3] },
      },
      // contours inserted here at runtime
      {
        id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 10,
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'primary', 'secondary']]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 4] },
      },
      {
        id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13.5,
        paint: { 'fill-color': '#DADAD5' },
      },
      // soft fade outside the route corridor (three rings, increasingly opaque)
      {
        id: 'mask', type: 'fill', source: 'mask',
        paint: { 'fill-color': C.ground, 'fill-opacity': ['get', 'opacity'], 'fill-antialias': false },
      },
    ],
  };
}
