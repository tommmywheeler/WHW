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
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const dur = (d) => (reduceMotion ? 0 : d);
const isMobile = () => matchMedia('(max-width: 760px)').matches;
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const GROUPS = {
  water: { label: 'Water', one: 'Water point' },
  food: { label: 'Food and shops', one: 'Food and shops' },
  stay: { label: 'Places to stay', one: 'Place to stay' },
  transport: { label: 'Transport', one: 'Transport' },
};
// a place shows as its most useful category: official taps first, since refills are what walkers hunt for
const primaryGroup = (p) => (p.official_tap ? 'water' : p.groups.includes('transport') ? 'transport'
  : p.groups.includes('stay') ? 'stay' : p.groups.includes('food') ? 'food' : 'water');

const [route, data, towns, meta] = await Promise.all(
  ['data/route.json', 'data/places.json', 'data/towns.json', 'terrain/meta.json'].map((u) => fetch(`${BASE}${u}`).then((r) => r.json())),
);
const places = data.places;
const N = route.line.length;

/* ---------------- Map ---------------- */
const demSource = new mlcontour.DemSource({
  url: `${BASE}terrain/{z}/{x}/{y}.webp`, encoding: 'mapbox', maxzoom: 12, minzoom: 7, sparse: true, worker: true,
});
demSource.setupMaplibre(maplibregl);

const [vb0, vb1, vb2, vb3] = meta.view_bounds;
const map = new maplibregl.Map({
  container: 'map',
  style: buildStyle({ base: BASE, bounds: meta.tile_bounds }),
  bounds: [[vb0, vb1], [vb2, vb3]],
  maxZoom: 16,
  maxPitch: 70,
  attributionControl: false,
  canvasContextAttributes: { antialias: true },
});
map.addControl(new maplibregl.AttributionControl({
  compact: true,
  customAttribution: [
    'Contains OS data © Crown copyright and database right 2026 (OS Terrain 50)',
    '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
    'Route © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    'Places: <a href="https://www.westhighlandway.org/" target="_blank" rel="noopener">westhighlandway.org</a> and OpenStreetMap',
  ],
}), 'bottom-right');
map.on('error', (e) => console.warn('map:', e.sourceId || '', e.error?.message || e.error));
const attrib = document.querySelector('.maplibregl-ctrl-attrib');
const closeAttrib = () => { attrib?.classList.remove('maplibregl-compact-show'); attrib?.removeAttribute('open'); };
closeAttrib(); map.once('idle', closeAttrib);

const routeBounds = route.line.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(route.line[0], route.line[0]));
const padding = () => (isMobile()
  ? { top: 70, bottom: 170, left: 24, right: 64 }
  : { top: 60, bottom: 190, left: 60, right: 90 });
let HOME = null;
// On wide screens turn the map so the Way runs left to right (Milngavie to Fort William),
// lining up with the profile underneath. On phones it runs bottom to top.
function homeView() {
  const a = route.line[0], b = route.line[N - 1];
  const travel = (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
  const bearing = 0; // always north-up
  // fit the route's own outline in the rotated frame (a lat/lon box over-fits once rotated)
  // screen x/y of a mercator point under this bearing: rotate by -bearing (mercator y points down)
  const th = (-bearing * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
  const pts = route.line.filter((_, i) => i % 10 === 0).map((c) => maplibregl.MercatorCoordinate.fromLngLat(c));
  const rot = pts.map((p) => [p.x * cs - p.y * sn, p.x * sn + p.y * cs]);
  const xs = rot.map((r) => r[0]), ys = rot.map((r) => r[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = padding(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const zoom = Math.log2(Math.min((W - pad.left - pad.right) / ((x1 - x0) * 512), (H - pad.top - pad.bottom) / ((y1 - y0) * 512)));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const c = new maplibregl.MercatorCoordinate(cx * cs + cy * sn, -cx * sn + cy * cs).toLngLat();
  // shift the centre so the route sits in the space above the profile
  const shift = (pad.bottom - pad.top) / 2 / (512 * 2 ** zoom);
  const c2 = new maplibregl.MercatorCoordinate(cx * cs + (cy + shift) * sn, -cx * sn + (cy + shift) * cs).toLngLat();
  return { center: c2 || c, zoom: zoom - 0.1, bearing, pitch: 40 };
}

// Always face north: no rotating by mouse, touch or keyboard.
map.dragRotate.disable();
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();

map.on('load', () => {
  map.setTerrain({ source: 'terrain', exaggeration: 1.3 });
  HOME = homeView();
  map.jumpTo(HOME);
  map.setMinZoom(HOME.zoom - 0.6);

  map.addSource('contours', {
    type: 'vector',
    tiles: [demSource.contourProtocolUrl({
      thresholds: { 9: [200, 1000], 10: [100, 500], 11: [50, 250], 12: [50, 250], 13: [25, 100], 14: [10, 50], 15: [10, 50] },
      contourLayer: 'contours', elevationKey: 'ele', levelKey: 'level', extent: 4096, buffer: 1,
    })],
    maxzoom: 15,
  });
  map.addLayer({
    id: 'contours', type: 'line', source: 'contours', 'source-layer': 'contours',
    paint: { 'line-color': '#000', 'line-opacity': ['match', ['get', 'level'], 1, 0.12, 0.06], 'line-width': 0.7 },
  }, 'roads');

  map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: route.line } } });
  map.addLayer({
    id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': C.ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 3, 15, 5.5] },
  });
  map.addLayer({ id: 'route-hit', type: 'line', source: 'route', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 24 } });

  bindRouteHover();
  addTowns();
  addPlaces();
  syncZoomClass();
});

/* Keep the camera on the Way: if the view drifts too far from the route, bring it back. */
const sample = route.line.filter((_, i) => i % 8 === 0);
function nearestOnRoute(ll) {
  const cos = Math.cos((ll.lat * Math.PI) / 180);
  let best = sample[0], bd = Infinity;
  for (const p of sample) {
    const dx = (p[0] - ll.lng) * cos, dy = p[1] - ll.lat, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = p; }
  }
  return { p: best, km: Math.sqrt(bd) * 111 };
}
map.on('moveend', (e) => {
  if (e.leash) return;
  const n = nearestOnRoute(map.getCenter());
  const limit = Math.max(4, 30 / 2 ** (map.getZoom() - 10)); // looser when zoomed out
  if (n.km > limit) map.easeTo({ center: n.p, duration: dur(500) }, { leash: true });
});

/* ---------------- Towns, places ---------------- */
// Stage towns win over the rest when names would overlap.
const STAGE = new Set(route.sections.flatMap((s) => [s.from, s.to]));
const townEls = [];
function addTowns() {
  towns.forEach((t, k) => {
    const el = document.createElement('div');
    const end = k === 0 || k === towns.length - 1;
    el.className = `town${end ? ' end' : ''}`;
    el.textContent = t.name;
    townEls.push({ el, rank: end ? 0 : STAGE.has(t.name) ? 1 : 2 });
    new maplibregl.Marker({ element: el, anchor: 'left', offset: [8, 0] }).setLngLat([t.lon, t.lat]).addTo(map);
  });
  townEls.sort((a, b) => a.rank - b.rank);
  declutter();
}
function declutter() {
  const shown = [];
  for (const t of townEls) {
    t.el.style.visibility = '';
    const r = t.el.getBoundingClientRect();
    const hit = shown.some((s) => r.left < s.right + 6 && r.right > s.left - 6 && r.top < s.bottom + 2 && r.bottom > s.top - 2);
    if (hit) t.el.style.visibility = 'hidden'; else shown.push(r);
  }
}
map.on('moveend', declutter);

const markers = new Map();
let selected = null;
function addPlaces() {
  for (const p of places) {
    const g = primaryGroup(p);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `mk g-${g}`;
    el.innerHTML = ICON[g];
    el.setAttribute('aria-label', `${p.name}, ${GROUPS[g].one.toLowerCase()}`);
    el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); openPlace(p.id, false); });
    markers.set(p.id, new maplibregl.Marker({ element: el, opacityWhenCovered: '0.25' }).setLngLat([p.lon, p.lat]).addTo(map));
  }
}
const syncZoomClass = () => map.getContainer().classList.toggle('near', map.getZoom() >= 12.5);
map.on('zoom', syncZoomClass);

/* ---------------- Profile <-> map ---------------- */
const posEl = document.createElement('div'); posEl.className = 'pos-mk';
posEl.innerHTML = '<span class="pos-label"></span><span class="pos-stem"></span><span class="pos-dot"></span>';
const posMarker = new maplibregl.Marker({ element: posEl, anchor: 'bottom' });
let posShown = false;
function showPosition(i) {
  if (i == null) { posMarker.remove(); posShown = false; return; }
  posMarker.setLngLat(route.line[i]);
  posEl.firstChild.textContent = `${(route.dist[i] / 1000).toFixed(1)} km`;
  if (!posShown) { posMarker.addTo(map); posShown = true; }
}
const profile = new Profile($('#profile-plot'), $('#profile-read'), $('#profile-pois'), route, {
  onScrub: showPosition,
  onCommit: (i) => map.easeTo({ center: route.line[i], zoom: Math.max(map.getZoom(), 13), duration: dur(900) }),
  onPick: (items, g) => (items.length === 1 ? openPlace(items[0].id, true) : openList(items, g)),
});
profile.setPois(places.filter((p) => p.off_route_m <= 1000).flatMap((p) =>
  ['water', 'food', 'stay'].filter((g) => p.groups.includes(g)).map((g) => ({ group: g, label: GROUPS[g].label, km: p.route_km, items: [p] }))));

function nearestIndex(ll) {
  const cos = Math.cos((ll.lat * Math.PI) / 180);
  let best = 0, bd = Infinity;
  for (let i = 0; i < N; i++) {
    const dx = (route.line[i][0] - ll.lng) * cos, dy = route.line[i][1] - ll.lat, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function bindRouteHover() {
  map.on('mousemove', 'route-hit', (e) => {
    map.getCanvas().style.cursor = 'pointer';
    const i = nearestIndex(e.lngLat); profile.setIndex(i, { fromMap: true }); showPosition(i);
  });
  map.on('mouseleave', 'route-hit', () => {
    map.getCanvas().style.cursor = '';
    if (!profile.pinned) { profile.setIndex(null, { fromMap: true }); showPosition(null); }
  });
  map.on('click', 'route-hit', (e) => { const i = nearestIndex(e.lngLat); profile.pin(i); showPosition(i); });
}

/* ---------------- Place card ---------------- */
const card = $('#card');
function showCard(html) {
  card.innerHTML = `<button class="close" id="card-close" aria-label="Close">${ICON.close}</button>${html}`;
  card.hidden = false;
  $('#card-close').addEventListener('click', closeCard);
  card.querySelector('h2')?.focus({ preventScroll: true });
}
function closeCard() {
  const prev = selected;
  if (prev) markers.get(prev)?.getElement().setAttribute('aria-pressed', 'false');
  selected = null;
  card.hidden = true;
  if (prev) markers.get(prev)?.getElement().focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden && !$('#about').open) closeCard(); });

function placeWhere(p) {
  const off = p.off_route_m <= 30 ? 'on the Way' : p.off_route_m >= 1000 ? `${(p.off_route_m / 1000).toFixed(1)} km off the Way` : `${p.off_route_m} m off the Way`;
  return `${p.route_km} km from Milngavie, ${off}`;
}
function openPlace(id, fly) {
  const p = places.find((x) => x.id === id);
  if (!p) return;
  if (selected) markers.get(selected)?.getElement().setAttribute('aria-pressed', 'false');
  selected = id;
  markers.get(id)?.getElement().setAttribute('aria-pressed', 'true');
  const links = [];
  if (p.website) links.push(`<li><a href="${esc(p.website)}" target="_blank" rel="noopener">Website</a></li>`);
  if (p.phone) links.push(`<li><a href="tel:${esc(p.phone.replace(/\s/g, ''))}">${esc(p.phone)}</a></li>`);
  if (p.groups.includes('transport')) links.push(`<li><a href="${data.links.traveline}" target="_blank" rel="noopener">Times</a></li>`);
  if (p.source === 'official') links.push(`<li><a href="${p.source_url}" target="_blank" rel="noopener">Official listing</a></li>`);
  const tap = p.official_tap ? 'Scottish Water top-up tap.'
    : p.source === 'official' && p.tap ? 'Lists a top-up tap for walkers.'
    : p.source === 'osm' && p.groups.includes('water') ? 'Check it’s working and safe to drink before relying on it.' : '';
  const src = p.source === 'osm' ? `<p class="note">Not on the official West Highland Way listings. From <a href="${p.source_url}" target="_blank" rel="noopener">OpenStreetMap</a>.</p>` : '';
  showCard(`<h2 tabindex="-1">${esc(p.name)}</h2>
    <p class="type">${esc(p.type)}</p>
    <p class="where">${placeWhere(p)}</p>
    ${tap ? `<p class="note">${tap}</p>` : ''}
    ${links.length ? `<ul>${links.join('')}</ul>` : ''}
    ${src}`);
  const i = Math.min(N - 1, Math.round((p.route_km * 1000) / (route.dist[1] - route.dist[0])));
  profile.pin(i); showPosition(i);
  if (fly) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), duration: dur(900) });
}
function openList(items, g) {
  showCard(`<h2 tabindex="-1">${GROUPS[g].label}</h2>
    <p class="where">Around ${items[0].route_km} km from Milngavie</p>
    <ul class="list">${items.map((p) => `<li><a href="#" data-id="${p.id}">${esc(p.name)}</a></li>`).join('')}</ul>`);
  card.querySelectorAll('a[data-id]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openPlace(a.dataset.id, true); }));
  const b = items.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([items[0].lon, items[0].lat], [items[0].lon, items[0].lat]));
  map.fitBounds(b, { padding: padding(), maxZoom: 15, duration: dur(900) });
}

/* ---------------- Controls ---------------- */
const ctl = (id, label, icon, extra = '') => `<button class="ctl" id="${id}" aria-label="${label}" title="${label}" ${extra}>${icon}</button>`;
$('#controls').innerHTML = `${ctl('c-in', 'Zoom in', ICON.plus)}${ctl('c-out', 'Zoom out', ICON.minus)}<span class="ctl-gap"></span>
  ${ctl('c-3d', '3D view', '<span class="ctl-text">3D</span>', 'aria-pressed="true"')}<span class="ctl-gap"></span>
  ${ctl('c-me', 'Show my location', ICON.locate)}${ctl('c-reset', 'Show the whole route', ICON.reset)}`;
$('#c-in').onclick = () => map.zoomIn({ duration: dur(300) });
$('#c-out').onclick = () => map.zoomOut({ duration: dur(300) });
$('#c-3d').onclick = () => map.easeTo({ pitch: map.getPitch() > 5 ? 0 : 50, duration: dur(600) });
$('#c-reset').onclick = () => { closeCard(); if (HOME) map.easeTo({ ...HOME, duration: dur(1000) }); };
const syncControls = () => {
  $('#c-3d').setAttribute('aria-pressed', String(map.getPitch() > 5));
};
map.on('pitch', syncControls); syncControls();

let meMarker = null;
$('#c-me').onclick = () => {
  if (!navigator.geolocation) return toast('Your browser can’t share your location.');
  navigator.geolocation.getCurrentPosition((pos) => {
    const ll = { lng: pos.coords.longitude, lat: pos.coords.latitude };
    if (nearestOnRoute(ll).km > 5) return toast('You’re not near the West Highland Way right now.');
    if (!meMarker) { const el = document.createElement('div'); el.className = 'me-mk'; meMarker = new maplibregl.Marker({ element: el }); }
    meMarker.setLngLat(ll).addTo(map);
    map.easeTo({ center: ll, zoom: 14, duration: dur(900) });
  }, () => toast('Allow location access in your browser to see where you are.'), { enableHighAccuracy: true, timeout: 10000 });
};
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4000);
}

/* ---------------- Info ---------------- */
{
  const L = data.links;
  const totalOfficial = route.sections.reduce((a, s) => a + Number(s.official_km || 0), 0);
  $('#about-body').innerHTML = `
    <p>Milngavie to Fort William, ${(route.length_m / 1000).toFixed(0)} km with about ${route.gain.toLocaleString('en-GB')} m of climbing. Prototype, not for navigation.</p>
    <div class="legend">
      <span><i class="g-water"></i>Water</span><span><i class="g-food"></i>Food and shops</span>
      <span><i class="g-stay"></i>Places to stay</span><span><i class="g-transport"></i>Transport</span>
    </div>
    <h3>Latest notices</h3>
    <ul>${data.notices.map((n) => `<li><a href="${n.url}" target="_blank" rel="noopener">${esc(n.title)}</a>, ${fmtDate(n.date)}</li>`).join('')}</ul>
    <p><a href="${L.notices}" target="_blank" rel="noopener">All notices</a></p>
    <h3>Planning</h3>
    <ul>
      <li><a href="${L.transport}" target="_blank" rel="noopener">Getting to and from the route</a> and <a href="${L.traveline}" target="_blank" rel="noopener">Traveline Scotland</a></li>
      <li><a href="${L.taps}" target="_blank" rel="noopener">Top-up taps</a>. Treat stream water before drinking.</li>
      <li><a href="${L.camping}" target="_blank" rel="noopener">Wild camping guidance</a></li>
    </ul>
    <h3>Data</h3>
    <ul>
      <li>Terrain: OS Terrain 50. Contains OS data © Crown copyright and database right 2026, Open Government Licence.</li>
      <li>Route: <a href="https://www.openstreetmap.org/relation/${route.osm_relation}" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL), ${(route.length_m / 1000).toFixed(1)} km against the official ${totalOfficial.toFixed(0)} km.</li>
      <li>Places and notices: <a href="${L.listings}" target="_blank" rel="noopener">westhighlandway.org</a>, checked ${fmtDate(data.checked)}. The official list only includes member businesses, so other cafés, shops, places to stay, taps and stops come from OpenStreetMap (ODbL) and are marked as such. Hours and prices change, so check with each place.</li>
      <li>Basemap: OpenFreeMap © OpenMapTiles © OpenStreetMap contributors.</li>
    </ul>`;
}
$('#about-btn').onclick = () => $('#about').showModal();

window.__map = map; // for testing
