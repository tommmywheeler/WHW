import './style.css';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import mlcontour from 'maplibre-contour';
import { buildStyle, C, TERRAIN_BOUNDS } from './mapstyle.js';
import { ICON } from './icons.js';
import { Profile } from './profile.js';

maplibregl.setWorkerUrl(workerUrl);

const BASE = new URL(import.meta.env.BASE_URL, location.href).href;
const $ = (s) => document.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const km = (m) => (m / 1000).toFixed(1);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const dur = (d) => (reduceMotion ? 0 : d);
const isMobile = () => matchMedia('(max-width: 760px)').matches;

const GROUPS = {
  water: { label: 'Water', one: 'Water point' },
  food: { label: 'Food and shops', one: 'Food and shops' },
  stay: { label: 'Places to stay', one: 'Place to stay' },
  transport: { label: 'Transport', one: 'Transport' },
};
const primaryGroup = (p) => (p.groups.includes('transport') ? 'transport'
  : p.groups.length === 1 ? p.groups[0]
  : p.groups.includes('stay') ? 'stay' : p.groups[0]);

const [route, data, lidarMask] = await Promise.all([
  fetch(`${BASE}data/route.json`).then((r) => r.json()),
  fetch(`${BASE}data/places.json`).then((r) => r.json()),
  fetch(`${BASE}data/lidar_mask.geojson`).then((r) => r.json()),
]);
const places = data.places;
const N = route.line.length;
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/* ---------------- Map ---------------- */
const demSource = new mlcontour.DemSource({
  url: `${BASE}terrain/{z}/{x}/{y}.webp`, encoding: 'mapbox', maxzoom: 15, minzoom: 8, sparse: true, worker: true,
});
demSource.setupMaplibre(maplibregl);

let HOME = { center: [-4.905, 56.6795], zoom: 12.35, pitch: 60, bearing: -28 };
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
    'Terrain: LiDAR for Scotland Phase 1, Crown copyright Scottish Government, SEPA and Scottish Water (2012), OGL v3',
    'Contains OS data © Crown copyright and database right 2026 (OS Terrain 50)',
    '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
    'Route and some places © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    'Listings: <a href="https://www.westhighlandway.org/" target="_blank" rel="noopener">westhighlandway.org</a>',
  ],
}), 'bottom-right');
// Tiles outside the terrain area are expected to be missing; log other errors quietly.
map.on('error', (e) => console.warn('map:', e.sourceId || '', e.error?.message || e.error));
const attrib = document.querySelector('.maplibregl-ctrl-attrib');
const closeAttrib = () => { attrib?.classList.remove('maplibregl-compact-show'); attrib?.removeAttribute('open'); };
closeAttrib();
map.once('idle', closeAttrib);

const sectionFeatures = route.sections.map((s, k) => ({
  type: 'Feature', id: k, properties: { k },
  geometry: { type: 'LineString', coordinates: route.line.slice(s.i0, s.i1 + 1) },
}));
const routeBounds = route.line.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(route.line[0], route.line[0]));

function fitPadding() {
  if (isMobile()) return { top: 60, bottom: 330, left: 30, right: 70 };
  const pw = $('#panel').offsetWidth;
  return { top: 60, bottom: 220, left: pw + 60, right: 90 };
}

map.on('load', () => {
  map.setTerrain({ source: 'terrain', exaggeration: 1 });
  const cam = map.cameraForBounds(routeBounds, { padding: fitPadding(), bearing: -28, pitch: 60 });
  HOME = { center: cam.center, zoom: cam.zoom, bearing: -28, pitch: 60 };
  map.jumpTo(HOME);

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
    paint: { 'line-color': '#000', 'line-opacity': ['match', ['get', 'level'], 1, 0.3, 0.14], 'line-width': ['match', ['get', 'level'], 1, 0.9, 0.5] },
  }, 'building');

  map.addSource('lidar', { type: 'geojson', data: lidarMask });
  map.addLayer({ id: 'lidar-fill', type: 'fill', source: 'lidar', layout: { visibility: 'none' }, paint: { 'fill-color': '#1D5FD1', 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'lidar-line', type: 'line', source: 'lidar', layout: { visibility: 'none' }, paint: { 'line-color': '#1D5FD1', 'line-width': 1.5, 'line-dasharray': [2, 1.5] } });

  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: sectionFeatures } });
  map.addLayer({
    id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': C.ink,
      'line-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.35, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5.5, 12, 7, 14, 10, 16, 14],
    },
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': C.route,
      'line-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.4, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 12, 4.2, 14, 6, 16, 9],
    },
  });
  map.addLayer({ id: 'route-hit', type: 'line', source: 'route', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 26 } });

  map.addSource('landmarks', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: route.landmarks.map((l) => ({ type: 'Feature', properties: { name: l.name }, geometry: { type: 'Point', coordinates: route.line[l.i] } })) },
  });
  map.addLayer({ id: 'landmark-dot', type: 'circle', source: 'landmarks', paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': C.ink, 'circle-stroke-width': 2 } });
  map.addLayer({
    id: 'landmark-label', type: 'symbol', source: 'landmarks',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-max-width': 10 },
    paint: { 'text-color': C.ink, 'text-halo-color': '#fff', 'text-halo-width': 2 },
  });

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

/* ---------------- Profile <-> map ---------------- */
const posEl = document.createElement('div');
posEl.className = 'pos-mk';
const posMarker = new maplibregl.Marker({ element: posEl }).setLngLat(route.line[0]);
let posShown = false;
function showPosition(i) {
  if (i == null) { posMarker.remove(); posShown = false; return; }
  posMarker.setLngLat(route.line[i]);
  if (!posShown) { posMarker.addTo(map); posShown = true; }
}
const profile = new Profile($('#profile-plot'), $('#profile-read'), $('#profile-pois'), route, {
  onScrub: showPosition,
  onCommit: (i) => map.easeTo({ center: route.line[i], zoom: Math.max(map.getZoom(), 14), duration: dur(900) }),
  onPick: (items, g) => (items.length === 1 ? openPlace(items[0].id, { fly: true }) : openList(items, g)),
});

function nearestIndex(ll) {
  const cos = Math.cos((ll.lat * Math.PI) / 180);
  let best = 0, bd = Infinity;
  for (let i = 0; i < N; i++) {
    const dx = (route.line[i][0] - ll.lng) * cos, dy = route.line[i][1] - ll.lat;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function bindRouteHover() {
  map.on('mousemove', 'route-hit', (e) => {
    map.getCanvas().style.cursor = 'pointer';
    const i = nearestIndex(e.lngLat);
    profile.setIndex(i, { fromMap: true }); showPosition(i);
  });
  map.on('mouseleave', 'route-hit', () => {
    map.getCanvas().style.cursor = '';
    if (!profile.pinned) { profile.setIndex(null, { fromMap: true }); showPosition(null); }
  });
  map.on('click', 'route-hit', (e) => { const i = nearestIndex(e.lngLat); profile.pin(i); showPosition(i); });
}

/* ---------------- Panel ---------------- */
$('#stats').innerHTML = [['Distance', `${km(route.length_m)} km`], ['Climb', `${route.gain} m`], ['Descent', `${route.loss} m`]]
  .map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('');
$('#notice').innerHTML = `<span>No closures or diversions. <a href="${data.notices.section.url}" target="_blank" rel="noopener">Notices</a></span>`;

let selectedSection = null;
$('#sections').innerHTML = route.sections.map((s, k) => `
  <li><button aria-pressed="false" data-k="${k}" aria-label="Section ${k + 1}: ${esc(s.from)} to ${esc(s.to)}, ${s.km.toFixed(1)} kilometres, climb ${s.gain} metres, descent ${s.loss} metres">
    <span class="sec-n" aria-hidden="true">${k + 1}</span>
    <span class="sec-name">${esc(s.to === 'Kinlochleven' ? 'Down to Kinlochleven' : s.to === "Devil's Staircase top" ? "Devil's Staircase" : `${s.from} to ${s.to}`)}</span>
    <span class="sec-km">${s.km.toFixed(1)} km<br>${s.gain > s.loss ? `+${s.gain}` : `−${s.loss}`} m</span>
  </button></li>`).join('');
$('#sections').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (b) selectSection(Number(b.dataset.k) === selectedSection ? null : Number(b.dataset.k));
});
function selectSection(k) {
  selectedSection = k;
  route.sections.forEach((_, j) => map.setFeatureState({ source: 'route', id: j }, { dim: k != null && j !== k }));
  document.querySelectorAll('#sections button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.k) === k)));
  profile.setSection(k);
  if (k == null) return;
  const coords = sectionFeatures[k].geometry.coordinates;
  const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
  map.fitBounds(b, { padding: fitPadding(), pitch: 55, bearing: map.getBearing(), duration: dur(1100), maxZoom: 15 });
}

/* ---------------- Filters, markers, profile icons ---------------- */
const active = new Set(['water', 'food', 'stay', 'transport']);
const visible = (p) => p.groups.some((g) => active.has(g));
const markers = new Map();
let selectedPlace = null;

$('#chips').innerHTML = Object.entries(GROUPS).map(([g, m]) => `
  <button class="chip" aria-pressed="true" data-g="${g}">${ICON[g]}${m.label}</button>`).join('');
$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const g = b.dataset.g;
  active.has(g) ? active.delete(g) : active.add(g);
  b.setAttribute('aria-pressed', String(active.has(g)));
  updateMarkerVisibility();
  updatePois();
});

function updatePois() {
  const pois = [];
  for (const p of places) {
    if (p.off_route_m > 800) continue;
    for (const g of ['water', 'food', 'stay']) {
      if (p.groups.includes(g) && active.has(g)) pois.push({ group: g, icon: ICON[g], label: GROUPS[g].label, km: p.route_km, items: [p] });
    }
  }
  profile.setPois(pois);
}

function renderMarkers() {
  for (const p of places) {
    const g = primaryGroup(p);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `mk${p.source === 'osm' ? ' osm' : ''}`;
    el.innerHTML = ICON[g];
    el.setAttribute('aria-label', `${p.name}, ${GROUPS[g].one.toLowerCase()}${p.source === 'osm' ? ', not on the official listings' : ''}`);
    el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); openPlace(p.id, { fly: false }); });
    markers.set(p.id, new maplibregl.Marker({ element: el, opacityWhenCovered: '0.35' }).setLngLat([p.lon, p.lat]).addTo(map));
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
  el.addEventListener('click', () => map.easeTo({ center: [c.lon, c.lat], zoom: 15.2, duration: dur(900) }));
  c.el = el;
  new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 8] }).setLngLat([c.lon, c.lat]).addTo(map);
}
function updateMarkerVisibility() {
  const grouped = map.getZoom() < CLUSTER_Z;
  for (const e of endLabels) e.hidden = !grouped;
  for (const c of clusters) {
    const vis = c.items.filter(visible);
    const groupedHere = grouped && c.items.length > 1;
    for (const p of c.items) {
      const el = markers.get(p.id)?.getElement();
      if (el) el.hidden = !visible(p) || (groupedHere && p.id !== selectedPlace);
    }
    if (c.el) {
      c.el.hidden = !groupedHere || !vis.length;
      c.el.textContent = `${vis.length} places`;
      c.el.setAttribute('aria-label', `${vis.length} places here. Zoom in to see them.`);
    }
  }
}
map.on('zoomend', updateMarkerVisibility);

/* ---------------- Place card and short lists ---------------- */
const typeLine = (p) => (p.source === 'osm' ? GROUPS[primaryGroup(p)].one : p.categories.filter((c) => c !== 'Passport Points').join(', '));
const whereText = (p) => {
  const at = p.route_km >= route.length_m / 1000 - 0.3 ? 'Kinlochleven' : p.route_km < 0.3 ? 'Kingshouse' : `${p.route_km} km along the Way`;
  const off = p.off_route_m <= 30 ? 'on the Way' : p.off_route_m >= 1000 ? `${(p.off_route_m / 1000).toFixed(1)} km off the Way` : `${p.off_route_m} m off the Way`;
  return `${at}, ${off}`;
};

function showView(html) {
  const card = $('#view-place');
  card.innerHTML = `<button class="back" id="back">${ICON.back}Back</button>${html}`;
  $('#view-overview').hidden = true;
  card.hidden = false;
  $('#panel-body').scrollTop = 0;
  setSheet('open');
  $('#back').addEventListener('click', closePlace);
  card.querySelector('h2')?.focus({ preventScroll: true });
}

function openList(items, g) {
  showView(`<h2 tabindex="-1">${GROUPS[g].label}</h2>
    <ul class="pc-links">${items.map((p) => `<li><a href="#" data-id="${p.id}">${esc(p.name)}</a></li>`).join('')}</ul>`);
  $('#view-place').querySelectorAll('a[data-id]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openPlace(a.dataset.id, { fly: true }); }));
  const b = items.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([items[0].lon, items[0].lat], [items[0].lon, items[0].lat]));
  map.fitBounds(b, { padding: fitPadding(), maxZoom: 15.5, duration: dur(900) });
}

function openPlace(id, { fly }) {
  const p = places.find((x) => x.id === id);
  if (!p) return;
  if (selectedPlace) markers.get(selectedPlace)?.getElement().setAttribute('aria-pressed', 'false');
  selectedPlace = id;
  markers.get(id)?.getElement().setAttribute('aria-pressed', 'true');
  const links = [];
  if (p.website) links.push(`<li><a href="${esc(p.website)}" target="_blank" rel="noopener">Website</a></li>`);
  if (p.phone) links.push(`<li><a href="tel:${esc(p.phone.replace(/\s/g, ''))}">${esc(p.phone)}</a></li>`);
  if (p.groups.includes('transport')) links.push('<li><a href="https://www.travelinescotland.com/" target="_blank" rel="noopener">Times on Traveline Scotland</a></li>');
  if (p.source === 'official') links.push(`<li><a href="${p.source_url}" target="_blank" rel="noopener">Official listing</a></li>`);
  const tap = p.features?.['Top-up tap (listed)'] ? '<p class="pc-where">Lists a top-up tap for walkers.</p>' : '';
  showView(`
    <h2 tabindex="-1">${esc(p.name)}</h2>
    <p class="pc-type">${esc(typeLine(p))}</p>
    <p class="pc-where">${whereText(p)}</p>
    ${tap}
    <ul class="pc-links">${links.join('')}</ul>
    ${p.source === 'osm' ? `<p class="pc-osm">Not on the official listings. Mapped in <a href="${p.source_url}" target="_blank" rel="noopener">OpenStreetMap</a>, so check before relying on it.</p>` : ''}`);
  const i = Math.min(N - 1, Math.round((p.route_km * 1000) / 10));
  profile.pin(i); showPosition(i);
  if (fly) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 15), duration: dur(900), padding: fitPadding() });
  updateMarkerVisibility();
}
function closePlace() {
  const prev = selectedPlace;
  if (prev) markers.get(prev)?.getElement().setAttribute('aria-pressed', 'false');
  selectedPlace = null;
  $('#view-place').hidden = true;
  $('#view-overview').hidden = false;
  (prev && markers.get(prev)?.getElement()) ? markers.get(prev).getElement().focus() : $('#chips .chip')?.focus();
  updateMarkerVisibility();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#view-place').hidden && !$('#about').open) closePlace(); });

/* ---------------- Controls ---------------- */
const ctl = (id, label, icon, extra = '') => `<button class="ctl" id="${id}" aria-label="${label}" title="${label}" ${extra}>${icon}</button>`;
$('#controls').innerHTML = `
  <div class="ctl-group">${ctl('c-in', 'Zoom in', ICON.plus)}${ctl('c-out', 'Zoom out', ICON.minus)}</div>
  <div class="ctl-group">${ctl('c-3d', '3D view', '<span class="ctl-text">3D</span>', 'aria-pressed="true"')}${ctl('c-north', 'Face north', `<span class="compass">${ICON.compass}</span>`)}</div>
  <div class="ctl-group">${ctl('c-me', 'Show my location', ICON.locate)}${ctl('c-reset', 'Reset view', ICON.reset)}</div>`;
$('#c-in').onclick = () => map.zoomIn({ duration: dur(300) });
$('#c-out').onclick = () => map.zoomOut({ duration: dur(300) });
$('#c-3d').onclick = () => map.easeTo({ pitch: map.getPitch() > 5 ? 0 : 60, duration: dur(600) });
$('#c-north').onclick = () => map.easeTo({ bearing: 0, duration: dur(600) });
$('#c-reset').onclick = () => { selectSection(null); map.easeTo({ ...HOME, duration: dur(1000) }); };
const syncControls = () => {
  $('#c-north .compass').style.transform = `rotate(${-map.getBearing()}deg)`;
  $('#c-3d').setAttribute('aria-pressed', String(map.getPitch() > 5));
};
map.on('rotate', syncControls); map.on('pitch', syncControls); syncControls();

let meMarker = null;
$('#c-me').onclick = () => {
  if (!navigator.geolocation) return toast('Your browser can’t share your location.');
  navigator.geolocation.getCurrentPosition((pos) => {
    const ll = [pos.coords.longitude, pos.coords.latitude];
    if (!meMarker) { const el = document.createElement('div'); el.className = 'me-mk'; meMarker = new maplibregl.Marker({ element: el }); }
    meMarker.setLngLat(ll).addTo(map);
    const [w, s, e, n] = TERRAIN_BOUNDS;
    if (ll[0] > w && ll[0] < e && ll[1] > s && ll[1] < n) map.easeTo({ center: ll, zoom: 15, duration: dur(900) });
    else toast('You’re outside this section of the map.');
  }, () => toast('Allow location access in your browser to see where you are.'), { enableHighAccuracy: true, timeout: 10000 });
};
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4000);
}

/* ---------------- Mobile sheet ---------------- */
function setSheet(state) {
  if (!isMobile()) return;
  $('#panel').dataset.state = state;
  $('#sheet-handle').setAttribute('aria-expanded', String(state === 'open'));
  $('#sheet-handle .visually-hidden').textContent = state === 'open' ? 'Hide route details' : 'Show route details';
}
$('#sheet-handle').onclick = () => setSheet($('#panel').dataset.state === 'open' ? 'peek' : 'open');
{
  let y0 = null;
  const panel = $('#panel');
  panel.addEventListener('touchstart', (e) => { if (!e.target.closest('.panel-body')) y0 = e.touches[0].clientY; }, { passive: true });
  panel.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0; y0 = null;
    if (dy < -30) setSheet('open'); else if (dy > 30) setSheet('peek');
  });
}

/* ---------------- Walker info and sources ---------------- */
{
  const gd = data.guidance, n = data.notices;
  $('#about-body').innerHTML = `
    <h3>Notices</h3>
    <p>${esc(n.section.status)} Checked ${fmtDate(n.checked)}.</p>
    <ul>${n.items.map((x) => `<li><a href="${x.url}" target="_blank" rel="noopener">${esc(x.title)}</a>, ${fmtDate(x.date)}</li>`).join('')}</ul>
    <p><a href="${n.all_url}" target="_blank" rel="noopener">All notices</a></p>
    <h3>${esc(gd.water.title)}</h3>
    <p>${esc(gd.water.summary)} <a href="${gd.water.url}" target="_blank" rel="noopener">Official Top-up Taps</a></p>
    <h3>${esc(gd.transport.title)}</h3>
    <ul>${gd.transport.points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <p><a href="${gd.transport.url}" target="_blank" rel="noopener">Getting to and from the route</a>. Check times on <a href="${gd.transport.planner}" target="_blank" rel="noopener">Traveline Scotland</a>.</p>
    <h3>${esc(gd.camping.title)}</h3>
    <p>${esc(gd.camping.summary)} <a href="${gd.camping.url}" target="_blank" rel="noopener">Official guidance</a></p>
    <h3>Map data</h3>
    <ul>
      <li>Hills and moor: OS Terrain 50 (50 m grid) throughout, so the mountains read as one consistent surface. Contains OS data © Crown copyright and database right 2026, OGL v3.</li>
      <li>Towns: LiDAR for Scotland Phase 1 DTM (1 m, flown 2011–12) in Kinlochleven and Kingshouse, where it covers everything. Crown copyright Scottish Government, SEPA and Scottish Water (2012), OGL v3.</li>
      <li>Profile heights use the LiDAR wherever it exists along the Way (${route.lidar_pct}% of this section). The hatched stretch uses OS Terrain 50.</li>
      <li>Route: <a href="https://www.openstreetmap.org/relation/${route.osm_relation}" target="_blank" rel="noopener">OpenStreetMap</a>, ODbL. ${km(route.length_m)} km against the official 14.5 km.</li>
      <li>Places and notices: <a href="https://www.westhighlandway.org/location/" target="_blank" rel="noopener">westhighlandway.org</a>, checked ${fmtDate(data.checked)}. Markers with a dashed outline come from OpenStreetMap instead.</li>
      <li>Basemap: OpenFreeMap © OpenMapTiles © OpenStreetMap contributors.</li>
    </ul>
    <label class="toggle"><input type="checkbox" id="lidar-toggle"> Show where LiDAR is used on the map</label>
    <p style="margin-top:14px;color:#8A8A8A">Prototype. Not for navigation.</p>`;
}
$('#about-btn').onclick = () => $('#about').showModal();
$('#lidar-toggle').addEventListener('change', (e) => {
  const v = e.target.checked ? 'visible' : 'none';
  map.setLayoutProperty('lidar-fill', 'visibility', v);
  map.setLayoutProperty('lidar-line', 'visibility', v);
});

updatePois();
window.__map = map; // for testing
