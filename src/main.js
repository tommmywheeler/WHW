import './style.css';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import mlcontour from 'maplibre-contour';
import { buildStyle, C } from './mapstyle.js';
import { ICON } from './icons.js';
import { Profile } from './profile.js';

maplibregl.setWorkerUrl(workerUrl);

const BASE = new URL(import.meta.env.BASE_URL, location.href).href;
const $ = (s) => document.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const km = (m) => (m / 1000).toFixed(1);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const GROUPS = {
  transport: { label: 'Transport', color: 'var(--t-transport)' },
  water: { label: 'Water', color: 'var(--t-water)' },
  food: { label: 'Food & shops', color: 'var(--t-food)' },
  stay: { label: 'Places to stay', color: 'var(--t-stay)' },
};
const primaryGroup = (p) => (p.groups.includes('transport') ? 'transport'
  : p.groups.length === 1 ? p.groups[0]
  : p.groups.includes('stay') ? 'stay' : p.groups[0]);

let HOME = { center: [-4.905, 56.6795], zoom: 12.35, pitch: 60, bearing: -28 };

const [route, data, lidarMask] = await Promise.all([
  fetch(`${BASE}data/route.json`).then((r) => r.json()),
  fetch(`${BASE}data/places.json`).then((r) => r.json()),
  fetch(`${BASE}data/lidar_mask.geojson`).then((r) => r.json()),
]);
const places = data.places;
const N = route.line.length;

/* ---------------- Map ---------------- */
const demSource = new mlcontour.DemSource({
  url: `${BASE}terrain/{z}/{x}/{y}.webp`,
  encoding: 'mapbox',
  maxzoom: 14,
  minzoom: 8,
  sparse: true,
  worker: true,
});
demSource.setupMaplibre(maplibregl);

const map = new maplibregl.Map({
  container: 'map',
  style: buildStyle({ base: BASE }),
  ...HOME,
  maxPitch: 78,
  minZoom: 10,
  maxBounds: [[-5.22, 56.56], [-4.6, 56.83]],
  attributionControl: false,
  canvasContextAttributes: { antialias: true },
});
map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: [
    'Terrain: LiDAR for Scotland Phase 1 — Crown copyright Scottish Government, SEPA and Scottish Water (2012), OGL v3',
    'Contains OS data © Crown copyright and database right 2026 (OS Terrain 50)',
    '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
    'Route & some places © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    'Listings: <a href="https://www.westhighlandway.org/" target="_blank" rel="noopener">westhighlandway.org</a>',
  ],
}), 'bottom-right');
// Tiles outside the terrain area are expected to be missing; log other errors quietly.
map.on('error', (e) => console.warn('map:', e.sourceId || '', e.error?.message || e.error));

const attrib = document.querySelector('.maplibregl-ctrl-attrib');
const closeAttrib = () => { attrib?.classList.remove('maplibregl-compact-show'); attrib?.removeAttribute('open'); };
closeAttrib();
map.once('idle', closeAttrib);

/* route as one feature per section, plus point features for landmarks */
const sectionFeatures = route.sections.map((s, k) => ({
  type: 'Feature', id: k, properties: { k },
  geometry: { type: 'LineString', coordinates: route.line.slice(s.i0, s.i1 + 1) },
}));

const routeBounds = route.line.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(route.line[0], route.line[0]));
function frameRoute(duration = 0) {
  const cam = map.cameraForBounds(routeBounds, { padding: fitPadding(), bearing: -28, pitch: 60 });
  HOME = { center: cam.center, zoom: cam.zoom, bearing: -28, pitch: 60 };
  map.jumpTo(HOME);
}

map.on('load', () => {
  map.setTerrain({ source: 'terrain', exaggeration: 1 });
  frameRoute();

  map.addSource('contours', {
    type: 'vector',
    tiles: [demSource.contourProtocolUrl({
      thresholds: { 11: [100, 500], 12: [50, 250], 13: [20, 100], 14: [10, 50], 15: [10, 50] },
      contourLayer: 'contours', elevationKey: 'ele', levelKey: 'level', extent: 4096, buffer: 1,
    })],
    maxzoom: 15,
  });
  map.addLayer({
    id: 'contour-lines', type: 'line', source: 'contours', 'source-layer': 'contours',
    paint: {
      'line-color': '#8A6F4E',
      'line-opacity': ['match', ['get', 'level'], 1, 0.55, 0.3],
      'line-width': ['match', ['get', 'level'], 1, 1, 0.5],
    },
  }, 'building');
  map.addLayer({
    id: 'contour-labels', type: 'symbol', source: 'contours', 'source-layer': 'contours',
    filter: ['>', ['get', 'level'], 0], minzoom: 12.5,
    layout: {
      'symbol-placement': 'line', 'text-size': 10.5, 'text-font': ['Noto Sans Regular'],
      'text-field': ['concat', ['to-string', ['get', 'ele']], ''], 'symbol-spacing': 360,
    },
    paint: { 'text-color': '#7A6044', 'text-halo-color': 'rgba(233,237,230,0.9)', 'text-halo-width': 1.2 },
  }, 'water-label');

  map.addSource('lidar', { type: 'geojson', data: lidarMask });
  map.addLayer({
    id: 'lidar-fill', type: 'fill', source: 'lidar', layout: { visibility: 'none' },
    paint: { 'fill-color': '#2F7F8A', 'fill-opacity': 0.16 },
  }, 'water-label');
  map.addLayer({
    id: 'lidar-line', type: 'line', source: 'lidar', layout: { visibility: 'none' },
    paint: { 'line-color': '#2F7F8A', 'line-width': 1.5, 'line-dasharray': [2, 1.5] },
  }, 'water-label');

  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: sectionFeatures } });
  map.addLayer({
    id: 'route-case', type: 'line', source: 'route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': C.ink,
      'line-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.35, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5.5, 12, 7, 14, 10, 16, 14],
    },
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': C.route,
      'line-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.4, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 12, 4.2, 14, 6, 16, 9],
    },
  });
  map.addLayer({
    id: 'route-hit', type: 'line', source: 'route',
    paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 26 },
  });

  map.addSource('landmarks', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: route.landmarks.map((l) => ({ type: 'Feature', properties: { name: l.name }, geometry: { type: 'Point', coordinates: route.line[l.i] } })),
    },
  });
  map.addLayer({
    id: 'landmark-dot', type: 'circle', source: 'landmarks',
    paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': C.ink, 'circle-stroke-width': 2 },
  });
  map.addLayer({
    id: 'landmark-label', type: 'symbol', source: 'landmarks',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-max-width': 10 },
    paint: { 'text-color': C.ink, 'text-halo-color': '#FFF8DA', 'text-halo-width': 2 },
  });

  // route ends
  for (const [i, label] of [[0, 'Kingshouse'], [N - 1, 'Kinlochleven']]) {
    const el = document.createElement('div');
    el.className = 'end-mk'; el.textContent = label;
    endLabels.push(el);
    new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -10] }).setLngLat(route.line[i]).addTo(map);
  }

  bindRouteHover();
  renderMarkers();
});

const endLabels = [];

/* ---------------- Position marker linked to the profile ---------------- */
const posEl = document.createElement('div');
posEl.className = 'pos-mk';
const posMarker = new maplibregl.Marker({ element: posEl }).setLngLat(route.line[0]);
let posShown = false;

const profile = new Profile($('#profile-plot'), $('#profile-read'), route, {
  onScrub(i) { showPosition(i); },
  onCommit(i) { flyToIndex(i); },
});

function showPosition(i) {
  if (i == null) { posMarker.remove(); posShown = false; return; }
  posMarker.setLngLat(route.line[i]);
  if (!posShown) { posMarker.addTo(map); posShown = true; }
}
function flyToIndex(i) {
  map.easeTo({ center: route.line[i], zoom: Math.max(map.getZoom(), 14), duration: reduceMotion ? 0 : 900 });
}

function nearestIndex(lngLat) {
  const cos = Math.cos((lngLat.lat * Math.PI) / 180);
  let best = 0, bd = Infinity;
  for (let i = 0; i < N; i++) {
    const dx = (route.line[i][0] - lngLat.lng) * cos, dy = route.line[i][1] - lngLat.lat;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function bindRouteHover() {
  map.on('mousemove', 'route-hit', (e) => {
    map.getCanvas().style.cursor = 'pointer';
    const i = nearestIndex(e.lngLat);
    profile.setIndex(i, { fromMap: true });
    showPosition(i);
  });
  map.on('mouseleave', 'route-hit', () => {
    map.getCanvas().style.cursor = '';
    if (!profile.pinned) { profile.setIndex(null, { fromMap: true }); showPosition(null); }
  });
  map.on('click', 'route-hit', (e) => {
    const i = nearestIndex(e.lngLat);
    profile.pin(i);
    showPosition(i);
  });
}

/* ---------------- Panel: stats, notices, sections ---------------- */
$('#stats').innerHTML = [
  ['Distance', `${km(route.length_m)} km`],
  ['Climb', `${route.gain} m`],
  ['Descent', `${route.loss} m`],
  ['Highest', `${route.max} m`],
].map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('');

const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
{
  const n = data.notices;
  $('#notices').innerHTML = `
    <div class="notice-status">
      <span class="notice-dot" aria-hidden="true"></span>
      <div><strong>${esc(n.section.status)}</strong>
      <p>Checked ${fmtDate(n.checked)} on the <a href="${n.section.url}" target="_blank" rel="noopener">official section page</a>.</p></div>
    </div>
    <details class="more">
      <summary>Route-wide notices (${n.items.length})</summary>
      <ul class="notice-list">${n.items.map((x) => `
        <li><a href="${x.url}" target="_blank" rel="noopener">${esc(x.title)}</a> <time datetime="${x.date}">${fmtDate(x.date)}</time><br>${esc(x.summary)}</li>`).join('')}
      </ul>
      <p style="margin-top:10px;font-size:13.5px"><a href="${n.all_url}" target="_blank" rel="noopener">All notices on westhighlandway.org</a></p>
    </details>`;
}

let selectedSection = null;
$('#sections').innerHTML = route.sections.map((s, k) => `
  <li><button aria-pressed="false" data-k="${k}">
    <span class="sec-n" aria-hidden="true">${k + 1}</span>
    <span class="sec-name">${esc(s.from)} to ${esc(s.to)}</span>
    <span class="sec-km">${s.km.toFixed(1)} km</span>
    <span class="sec-meta">Climb ${s.gain} m, descent ${s.loss} m, ${s.min}–${s.max} m high</span>
  </button></li>`).join('');
$('#sections').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  selectSection(Number(b.dataset.k) === selectedSection ? null : Number(b.dataset.k));
});

function selectSection(k) {
  selectedSection = k;
  route.sections.forEach((_, j) => map.setFeatureState({ source: 'route', id: j }, { dim: k != null && j !== k }));
  document.querySelectorAll('#sections button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.k) === k)));
  profile.setSection(k);
  if (k == null) return;
  const coords = sectionFeatures[k].geometry.coordinates;
  const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
  map.fitBounds(b, { padding: fitPadding(), pitch: 55, bearing: map.getBearing(), duration: reduceMotion ? 0 : 1100, maxZoom: 15 });
}

function fitPadding() {
  const mobile = matchMedia('(max-width: 760px)').matches;
  if (mobile) return { top: 70, bottom: 330, left: 30, right: 70 };
  const pw = $('#panel').offsetWidth;
  return { top: 70, bottom: 200, left: pw + 70, right: 100 };
}

/* ---------------- Filters, list, markers ---------------- */
const active = new Set(Object.keys(GROUPS));
const markers = new Map();
let selectedPlace = null;

function renderChips() {
  $('#chips').innerHTML = Object.entries(GROUPS).map(([g, m]) => {
    const n = places.filter((p) => p.groups.includes(g)).length;
    return `<button class="chip" aria-pressed="${active.has(g)}" data-g="${g}">
      <span style="color:${m.color}">${ICON[g]}</span>${m.label} <span class="n">${n}</span></button>`;
  }).join('');
}
$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const g = b.dataset.g;
  active.has(g) ? active.delete(g) : active.add(g);
  b.setAttribute('aria-pressed', String(active.has(g)));
  renderList();
  updateMarkerVisibility();
});

const visible = (p) => p.groups.some((g) => active.has(g));
const typeLine = (p) => p.source === 'osm' ? 'Mapped in OpenStreetMap' : p.categories.filter((c) => c !== 'Passport Points').join(', ');
const where = (p) => p.route_km >= km(route.length_m) - 0.3 ? 'Kinlochleven' : p.route_km < 0.3 ? 'Kingshouse' : `${p.route_km} km`;

function renderList() {
  const list = places.filter(visible);
  $('#place-list').innerHTML = list.length ? list.map((p) => {
    const g = primaryGroup(p);
    return `<li><button class="place-row" data-id="${p.id}">
      <span class="pr-ico" style="background:${GROUPS[g].color}">${ICON[g]}</span>
      <span class="pr-name">${esc(p.name)}<span class="pr-sub">${esc(typeLine(p))}</span></span>
      <span class="pr-km">${where(p)}</span>
    </button></li>`;
  }).join('') : '<li class="empty">Choose a category above to show places on the map.</li>';
}
$('#place-list').addEventListener('click', (e) => {
  const b = e.target.closest('.place-row');
  if (b) openPlace(b.dataset.id, { fly: true });
});

function renderMarkers() {
  for (const p of places) {
    const g = primaryGroup(p);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `mk${p.source === 'osm' ? ' osm' : ''}`;
    el.style.background = GROUPS[g].color;
    el.innerHTML = ICON[g];
    el.setAttribute('aria-label', `${p.name}, ${GROUPS[g].label.toLowerCase()}${p.source === 'osm' ? ', not on the official listings' : ''}`);
    el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); openPlace(p.id, { fly: false }); });
    const m = new maplibregl.Marker({ element: el, opacityWhenCovered: '0.35' }).setLngLat([p.lon, p.lat]).addTo(map);
    markers.set(p.id, m);
  }
  updateMarkerVisibility();
}
// Below this zoom, places that sit together are grouped into one badge
const CLUSTER_Z = 13.2;
const clusters = [];
for (const p of places) {
  const near = clusters.find((c) => Math.hypot((c.lon - p.lon) * 0.55, c.lat - p.lat) * 111 < 2.5);
  if (near) near.items.push(p); else clusters.push({ lon: p.lon, lat: p.lat, items: [p] });
}
for (const c of clusters) {
  if (c.items.length < 2) continue;
  c.lon = c.items.reduce((a, p) => a + p.lon, 0) / c.items.length;
  c.lat = c.items.reduce((a, p) => a + p.lat, 0) / c.items.length;
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'cluster';
  el.addEventListener('click', () => map.easeTo({ center: [c.lon, c.lat], zoom: 15.2, duration: reduceMotion ? 0 : 900 }));
  c.el = el;
  c.marker = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 8] }).setLngLat([c.lon, c.lat]).addTo(map);
}
function updateMarkerVisibility() {
  const grouped = map.getZoom() < CLUSTER_Z;
  for (const c of clusters) {
    const vis = c.items.filter(visible);
    const groupedHere = grouped && c.items.length > 1;
    for (const p of c.items) {
      const el = markers.get(p.id)?.getElement();
      if (el) el.hidden = !visible(p) || (groupedHere && p.id !== selectedPlace);
    }
    for (const e of endLabels) e.hidden = !grouped;
    if (c.el) {
      c.el.hidden = !groupedHere || !vis.length;
      c.el.textContent = `${vis.length} places`;
      c.el.setAttribute('aria-label', `${vis.length} places here. Zoom in to see them.`);
    }
  }
}
map.on('zoomend', updateMarkerVisibility);

/* ---------------- Place card ---------------- */
function openPlace(id, { fly }) {
  const p = places.find((x) => x.id === id);
  if (!p) return;
  if (selectedPlace) markers.get(selectedPlace)?.getElement().setAttribute('aria-pressed', 'false');
  selectedPlace = id;
  markers.get(id)?.getElement().setAttribute('aria-pressed', 'true');
  const g = primaryGroup(p);
  const feats = Object.entries(p.features || {}).filter(([, v]) => v).map(([k]) => k);
  const iRoute = Math.min(N - 1, Math.round((p.route_km * 1000) / 10));
  const off = p.off_route_m <= 30 ? 'On the Way' : p.off_route_m >= 1000 ? `${(p.off_route_m / 1000).toFixed(1)} km off the Way` : `${p.off_route_m} m off the Way`;
  const links = [];
  if (p.website) links.push(`<li><a href="${esc(p.website)}" target="_blank" rel="noopener">Website</a> <span class="muted">for opening times and booking</span></li>`);
  if (p.phone) links.push(`<li><a href="tel:${esc(p.phone.replace(/\s/g, ''))}">Call ${esc(p.phone)}</a></li>`);
  if (p.groups.includes('transport')) links.push('<li><a href="https://www.travelinescotland.com/" target="_blank" rel="noopener">Plan a journey on Traveline Scotland</a></li>');
  const src = p.source === 'official'
    ? `<p class="src">From the official <a href="${p.source_url}" target="_blank" rel="noopener">West Highland Way listing</a>. Listings checked ${fmtDate(data.checked)}.</p>`
    : `<p class="src osm">Not on the official West Highland Way listings. Mapped by <a href="${p.source_url}" target="_blank" rel="noopener">OpenStreetMap contributors</a>, so check it before relying on it.</p>`;

  const card = $('#view-place');
  card.innerHTML = `
    <button class="back" id="back">${ICON.back}Back to the route</button>
    <div class="pc-head">
      <span class="pr-ico" style="background:${GROUPS[g].color}">${ICON[g]}</span>
      <div><h2 tabindex="-1" id="pc-title">${esc(p.name)}</h2><p class="pc-type">${esc(typeLine(p)) || GROUPS[g].label}</p></div>
    </div>
    <div class="pc-where">
      <div><b>${where(p) === `${p.route_km} km` ? `${p.route_km} km from Kingshouse` : `At ${where(p)}`}</b>, ${off.charAt(0).toLowerCase() + off.slice(1)}</div>
      ${p.address ? `<div>${esc(p.address)}</div>` : ''}
      <button class="link-btn" id="pc-profile">Show on the elevation profile</button>
    </div>
    ${p.summary ? `<p class="pc-summary">${esc(p.summary)}</p>` : ''}
    ${feats.length ? `<ul class="pc-feats" aria-label="Facilities listed">${feats.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${links.length ? `<ul class="pc-links">${links.join('')}</ul>` : ''}
    ${src}`;
  $('#view-overview').hidden = true;
  card.hidden = false;
  $('#panel-body').scrollTop = 0;
  setSheet('open');
  $('#pc-title').focus({ preventScroll: true });
  $('#back').addEventListener('click', closePlace);
  $('#pc-profile').addEventListener('click', () => { profile.pin(iRoute); showPosition(iRoute); });
  if (fly) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14.5), duration: reduceMotion ? 0 : 900, padding: fitPadding() });
}
function closePlace() {
  if (selectedPlace) {
    const el = markers.get(selectedPlace)?.getElement();
    el?.setAttribute('aria-pressed', 'false');
    const row = document.querySelector(`.place-row[data-id="${selectedPlace}"]`);
    selectedPlace = null;
    $('#view-place').hidden = true;
    $('#view-overview').hidden = false;
    (row || el)?.focus();
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && selectedPlace && !$('#about').open) closePlace();
});

/* ---------------- Guidance ---------------- */
{
  const gd = data.guidance;
  $('#guidance').innerHTML = `
    <div class="guide"><h3>${esc(gd.water.title)}</h3><p>${esc(gd.water.summary)}</p>
      <p><a href="${gd.water.url}" target="_blank" rel="noopener">Official Top-up Taps list</a></p></div>
    <div class="guide"><h3>${esc(gd.transport.title)}</h3>
      <ul>${gd.transport.points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <p><a href="${gd.transport.url}" target="_blank" rel="noopener">Getting to and from the route</a>. Check times on <a href="${gd.transport.planner}" target="_blank" rel="noopener">Traveline Scotland</a>.</p></div>
    <div class="guide"><h3>${esc(gd.camping.title)}</h3><p>${esc(gd.camping.summary)}</p>
      <p><a href="${gd.camping.url}" target="_blank" rel="noopener">Official wild camping guidance</a></p></div>`;
}

/* ---------------- Controls ---------------- */
function ctl(id, label, icon, extra = '') {
  return `<button class="ctl" id="${id}" aria-label="${label}" title="${label}" ${extra}>${icon}</button>`;
}
$('#controls').innerHTML = `
  <div class="ctl-group">${ctl('c-in', 'Zoom in', ICON.plus)}${ctl('c-out', 'Zoom out', ICON.minus)}</div>
  <div class="ctl-group">${ctl('c-3d', '3D view', '<span class="ctl-text">3D</span>', 'aria-pressed="true"')}${ctl('c-north', 'Face north', `<span class="compass">${ICON.compass}</span>`)}</div>
  <div class="ctl-group">${ctl('c-me', 'Show my location', ICON.locate)}${ctl('c-reset', 'Reset view', ICON.reset)}</div>`;
const dur = (d) => (reduceMotion ? 0 : d);
$('#c-in').onclick = () => map.zoomIn({ duration: dur(300) });
$('#c-out').onclick = () => map.zoomOut({ duration: dur(300) });
$('#c-3d').onclick = () => map.easeTo({ pitch: map.getPitch() > 5 ? 0 : 62, duration: dur(600) });
$('#c-north').onclick = () => map.easeTo({ bearing: 0, duration: dur(600) });
$('#c-reset').onclick = () => { selectSection(null); map.easeTo({ ...HOME, duration: dur(1000) }); };
map.on('rotate', syncControls);
map.on('pitch', syncControls);
function syncControls() {
  $('#c-north .compass').style.transform = `rotate(${-map.getBearing()}deg)`;
  $('#c-3d').setAttribute('aria-pressed', String(map.getPitch() > 5));
}
syncControls();

let meMarker = null;
$('#c-me').onclick = () => {
  if (!navigator.geolocation) return toast('Your browser cannot share your location.');
  toast('Finding your location…');
  navigator.geolocation.getCurrentPosition((pos) => {
    const ll = [pos.coords.longitude, pos.coords.latitude];
    if (!meMarker) {
      const el = document.createElement('div'); el.className = 'me-mk'; el.setAttribute('aria-label', 'Your location');
      meMarker = new maplibregl.Marker({ element: el });
    }
    meMarker.setLngLat(ll).addTo(map);
    const inArea = ll[0] > -5.13 && ll[0] < -4.72 && ll[1] > 56.6 && ll[1] < 56.78;
    if (inArea) { map.easeTo({ center: ll, zoom: 15, duration: dur(900) }); toast('Showing your location.'); }
    else toast('You’re outside this section of the map. Your location is shown when you’re between Kingshouse and Kinlochleven.');
  }, () => toast('Location is off. Allow location access in your browser to see where you are.'), { enableHighAccuracy: true, timeout: 10000 });
};

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4200);
}

/* ---------------- Mobile sheet ---------------- */
function setSheet(state) {
  const panel = $('#panel');
  if (!matchMedia('(max-width: 760px)').matches) return;
  panel.dataset.state = state;
  $('#sheet-handle').setAttribute('aria-expanded', String(state === 'open'));
  $('#sheet-handle .visually-hidden').textContent = state === 'open' ? 'Hide route details' : 'Show route details';
}
$('#sheet-handle').onclick = () => setSheet($('#panel').dataset.state === 'open' ? 'peek' : 'open');
{
  // drag the sheet handle / header up and down
  let y0 = null;
  const head = $('#panel');
  head.addEventListener('touchstart', (e) => { if (e.target.closest('.panel-body')) return; y0 = e.touches[0].clientY; }, { passive: true });
  head.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0; y0 = null;
    if (dy < -30) setSheet('open'); else if (dy > 30) setSheet('peek');
  });
}

/* ---------------- About dialog ---------------- */
$('#about-body').innerHTML = `
  <p>This is a working prototype for the West Highland Way website, built end to end for one section. It isn’t for navigation: carry a map and compass.</p>
  <h3>Terrain</h3>
  <ul>
    <li><b>LiDAR for Scotland Phase 1, bare-earth DTM.</b> 1 m grid, flown 2011–12. Tiles NN15, NN16, NN25 and NN26 from the <a href="https://remotesensingdata.gov.scot/" target="_blank" rel="noopener">Scottish Remote Sensing Portal</a>. Crown copyright Scottish Government, SEPA and Scottish Water (2012), Open Government Licence v3.</li>
    <li><b>OS Terrain 50.</b> 50 m grid, used where the LiDAR has no coverage, including about ${(100 - route.lidar_pct)}% of this section north of the Devil’s Staircase. Contains OS data © Crown copyright and database right 2026, Open Government Licence v3.</li>
    <li>On the map, the LiDAR is resampled to 2 m and the terrain tiles go down to 2.6 m per pixel. The two sources are blended over 80 m where they meet. Contours and hillshading come from the same terrain.</li>
  </ul>
  <div class="legend-row"><span class="sw" style="background:rgba(47,127,138,.25);border:1.5px dashed #2F7F8A"></span>Area covered by LiDAR</div>
  <div class="legend-row"><span class="sw" style="background:repeating-linear-gradient(135deg,#9AA79B 0 2px,transparent 2px 5px)"></span>On the profile: heights from OS Terrain 50</div>
  <label class="toggle"><input type="checkbox" id="lidar-toggle"> Show the LiDAR coverage on the map</label>
  <h3>Route</h3>
  <ul><li>The line is <a href="https://www.openstreetmap.org/relation/${route.osm_relation}" target="_blank" rel="noopener">OpenStreetMap relation ${route.osm_relation}</a> © OpenStreetMap contributors, ODbL. It measures ${km(route.length_m)} km against the official 14.5 km.</li>
  <li>Heights, climb and descent are taken from the terrain above, smoothed over about 50 m. They count only rises and falls of 3 m or more.</li>
  <li>The official GPS track is on the <a href="https://www.westhighlandway.org/the-route/kingshouse-to-kinlochleven/" target="_blank" rel="noopener">section page</a>.</li></ul>
  <h3>Places and notices</h3>
  <ul><li>Places come from the official <a href="https://www.westhighlandway.org/location/" target="_blank" rel="noopener">services and accommodation listings</a>, Top-up Taps and notices on westhighlandway.org, checked ${fmtDate(data.checked)}.</li>
  <li>Places marked with a dashed outline aren’t on the official listings. They’re mapped in OpenStreetMap, so check them before relying on them.</li>
  <li>Opening hours, prices and timetables change, so each place links to its own source instead.</li></ul>
  <h3>Basemap</h3>
  <ul><li><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> vector tiles © OpenMapTiles © OpenStreetMap contributors.</li></ul>`;
$('#about-btn').onclick = () => $('#about').showModal();
$('#lidar-toggle').addEventListener('change', (e) => {
  const v = e.target.checked ? 'visible' : 'none';
  map.setLayoutProperty('lidar-fill', 'visibility', v);
  map.setLayoutProperty('lidar-line', 'visibility', v);
});

renderChips();
renderList();
window.__map = map; // for testing
