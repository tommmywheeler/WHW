import './style.css';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import mlcontour from 'maplibre-contour';
import OpeningHours from 'opening_hours';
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
  // furthest you can zoom out: the whole route with a little space around it
  map.setMinZoom(HOME.zoom);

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

  map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: smooth(route.line, 2) } } });
  map.addLayer({
    id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': C.ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 3, 15, 5.5] },
  });
  map.addLayer({ id: 'route-hit', type: 'line', source: 'route', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 24 } });

  bindRouteHover();
  addTowns();
  addPlaces(); syncStates();
  syncZoomClass();
  map.once('idle', updateClusters);
});

// Chaikin corner cutting: rounds off small kinks in the mapped path without moving it far
function smooth(pts, passes) {
  let out = pts;
  for (let k = 0; k < passes; k++) {
    const next = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const [a, b] = [out[i], out[i + 1]];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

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
    el.innerHTML = ICON[g] + '<span class="st"></span>';
    el.setAttribute('aria-label', `${p.name}, ${GROUPS[g].one.toLowerCase()}`);
    el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', (ev) => { ev.stopPropagation(); openPlace(p.id, false); });
    markers.set(p.id, new maplibregl.Marker({ element: el, opacityWhenCovered: '0.25' }).setLngLat([p.lon, p.lat]).addTo(map));
  }
}
// open or closed right now, from the season first and then the opening hours; null when unknown
function placeState(p, now = new Date()) {
  const s = p.season, k = s?.simple || {};
  let season = null;
  if (s?.status === 'permanently_closed') return 'shut';
  if (k.kind === 'all_year') season = 'open';
  else if (k.open && k.close) season = inSeason(k.open, k.close, now) ? 'open' : 'shut';
  else if (k.open || k.close) season = seasonLine(p).includes('Closed') ? 'shut' : 'open';
  if (season === 'shut') return 'shut';
  if (p.hours) {
    try { return new OpeningHours(p.hours, { address: { country_code: 'gb', state: 'Scotland' } }).getState(now) ? 'open' : 'shut'; } catch { /* unparsed hours */ }
  }
  return season;
}
function syncStates() {
  for (const p of places) {
    const el = markers.get(p.id)?.getElement();
    if (!el) continue;
    const st = placeState(p);
    el.dataset.state = st || '';
    el.setAttribute('aria-label', `${p.name}, ${GROUPS[primaryGroup(p)].one.toLowerCase()}${st ? (st === 'open' ? ', open now' : ', closed now') : ''}`);
  }
}
setInterval(syncStates, 60000);
const syncZoomClass = () => map.getContainer().classList.toggle('near', map.getZoom() >= 12.5);
map.on('zoom', syncZoomClass);

/* Same-category places that sit close together on screen become one counted circle,
   and split apart again as you zoom in. */
const clusterMarkers = [];
const CLUSTER_PX = 38, NO_CLUSTER_Z = 15;
function updateClusters() {
  for (const c of clusterMarkers) c.remove();
  clusterMarkers.length = 0;
  const z = map.getZoom();
  const all = places.map((p) => ({ p, g: primaryGroup(p), el: markers.get(p.id)?.getElement() })).filter((x) => x.el);
  for (const x of all) x.el.hidden = false;
  if (z >= NO_CLUSTER_Z) return;
  const list = [];
  for (const x of all) {
    if (x.p.id === selected) continue; // keep the selected place visible on its own
    x.pt = map.project([x.p.lon, x.p.lat]);
    list.push(x);
  }
  {
    const groups = [];
    for (const x of list) {
      const hit = groups.find((c) => Math.hypot(c.pt.x - x.pt.x, c.pt.y - x.pt.y) < CLUSTER_PX);
      if (hit) { hit.items.push(x); hit.pt = { x: (hit.pt.x * (hit.items.length - 1) + x.pt.x) / hit.items.length, y: (hit.pt.y * (hit.items.length - 1) + x.pt.y) / hit.items.length }; }
      else groups.push({ pt: x.pt, items: [x] });
    }
    for (const c of groups) {
      if (c.items.length < 2) continue;
      for (const x of c.items) x.el.hidden = true;
      const counts = {};
      for (const x of c.items) counts[x.g] = (counts[x.g] || 0) + 1;
      const kinds = Object.keys(counts);
      const ORDER = ['stay', 'food', 'water', 'transport'];
      kinds.sort((x, y) => counts[y] - counts[x] || ORDER.indexOf(x) - ORDER.indexOf(y));
      const g = kinds[0]; // the biggest category is the main circle
      const lon = c.items.reduce((a, x) => a + x.p.lon, 0) / c.items.length;
      const lat = c.items.reduce((a, x) => a + x.p.lat, 0) / c.items.length;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `mk cl g-${g}`;
      if (counts[g] > 1) el.textContent = counts[g];
      else { el.innerHTML = ICON[g]; el.classList.add('one'); }
      // every other category sits on the edge as a small dot, with its count if more than one
      kinds.slice(1).forEach((k, n) => {
        const sat = document.createElement('span');
        sat.className = `sat g-${k}${counts[k] > 1 ? ' n' : ''}`;
        sat.style.setProperty('--a', `${-55 + n * 55}deg`);
        if (counts[k] > 1) sat.textContent = counts[k];
        el.append(sat);
      });
      const what = kinds.map((k) => `${counts[k]} ${(counts[k] === 1 ? GROUPS[k].one : GROUPS[k].label).toLowerCase()}`).join(', ');
      el.setAttribute('aria-label', `${what} here. Select to zoom in.`);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const b = c.items.reduce((bb, x) => bb.extend([x.p.lon, x.p.lat]), new maplibregl.LngLatBounds([lon, lat], [lon, lat]));
        const cam = map.cameraForBounds(b, { padding: padding(), maxZoom: 16 });
        map.easeTo({ center: cam.center, zoom: Math.max(cam.zoom, map.getZoom() + 1.5), duration: dur(700) });
      });
      clusterMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map));
    }
  }
}
map.on('moveend', updateClusters);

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
    if (profile.pinned) return;
    const i = nearestIndex(e.lngLat); profile.setIndex(i, { fromMap: true }); showPosition(i);
  });
  map.on('mouseleave', 'route-hit', () => {
    map.getCanvas().style.cursor = '';
    if (!profile.pinned) { profile.setIndex(null, { fromMap: true }); showPosition(null); }
  });
  map.on('click', (e) => {
    const onPath = map.queryRenderedFeatures(e.point, { layers: ['route-hit'] }).length > 0;
    if (onPath) { const i = nearestIndex(e.lngLat); profile.pin(i); showPosition(i); return; }
    if (profile.pinned) { profile.unpin(); showPosition(null); }
  });
}

/* ---------------- Place card ---------------- */
const card = $('#card');
function showCard(html) {
  card.innerHTML = `<button class="close" id="card-close" aria-label="Close">${ICON.close}</button>${html}`;
  card.classList.toggle('has-photo', html.startsWith('<figure'));
  card.hidden = false;
  delete card.dataset.camp;
  $('#card-close').addEventListener('click', closeCard);
  card.querySelector('h2')?.focus({ preventScroll: true });
}
function closeCard() {
  const prev = selected;
  if (prev) markers.get(prev)?.getElement().setAttribute('aria-pressed', 'false');
  selected = null;
  card.hidden = true;
  updateClusters();
  if (prev) markers.get(prev)?.getElement().focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden && !$('#about').open) closeCard(); });

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const hhmm = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const dayMonth = (d) => (d.day ? `${ordinal(d.day)} ${MONTHS[d.month - 1]}` : MONTHS[d.month - 1]);
const status = (cls, main, sub = '') => `<p class="status"><b class="${cls}">${main}</b>${sub ? `<span>${sub}</span>` : ''}</p>`;

function hoursLine(p) {
  if (!p.hours) return '';
  try {
    const oh = new OpeningHours(p.hours, { address: { country_code: 'gb', state: 'Scotland' } });
    const now = new Date();
    const next = oh.getNextChange(now);
    const when = (d) => (d.toDateString() === now.toDateString() ? hhmm(d) : `${DAYS[d.getDay()]} ${hhmm(d)}`);
    return oh.getState(now)
      ? status('open', 'Open now', next ? `Closes ${when(next)}` : '')
      : status('shut', 'Closed now', next ? `Opens ${when(next)}` : '');
  } catch {
    return '';
  }
}

// Is today inside a season that runs from `open` to `close` (month/day, may wrap the new year)?
function inSeason(open, close, now = new Date()) {
  const v = (d, end) => d.month * 100 + (d.day ?? (end ? 31 : 1));
  const t = (now.getMonth() + 1) * 100 + now.getDate();
  const a = v(open, false), b = v(close, true);
  return a <= b ? t >= a && t <= b : t >= a || t <= b;
}
function seasonLine(p) {
  const s = p.season;
  if (!s) return '';
  if (s.status === 'unknown') return '<p class="muted">Season not published. Check before you book.</p>';
  if (s.status === 'permanently_closed') return status('shut', 'Permanently closed');
  const k = s.simple || {};
  const old = k.old ? '<p class="muted">Based on older information.</p>' : '';
  if (k.kind === 'all_year') return status('open', 'Open all year') + old;
  if (k.kind === 'permit') return status('', 'Camping permit needed', `${dayMonth(k.start)} to ${dayMonth(k.end)}`);
  const now = new Date();
  if (k.open && k.close && inSeason(k.open, k.close, now)) return status('open', 'Open for the season', `Until ${dayMonth(k.close)}`) + old;
  // closed now: we know it's out of season if we have both dates, or if it closed and hasn't reopened
  const opensLater = k.open ? `Opens ${dayMonth(k.open)}` : 'Reopening date not published';
  if (k.open && k.close) return status('shut', 'Closed for winter', opensLater) + old;
  if (k.open && !k.close) {
    const t = (now.getMonth() + 1) * 100 + now.getDate();
    const o = k.open.month * 100 + (k.open.day ?? 1);
    return (t < o || now.getMonth() >= 9 ? status('shut', 'Closed for winter', opensLater) : status('open', 'Open for the season')) + old;
  }
  if (k.close && !k.open) return status('shut', 'Closed for winter', opensLater) + old;
  return '';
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
  const tap = p.official_tap ? 'Scottish Water refill tap'
    : p.source === 'official' && p.tap ? 'Water refill for walkers'
    : p.source === 'osm' && p.groups.includes('water') ? 'Check the tap works before relying on it' : '';
  const src = p.source === 'osm' ? `<p class="muted">From <a href="${p.source_url}" target="_blank" rel="noopener">OpenStreetMap</a>, not the official list.</p>` : '';
  const type = p.type.split(', ').slice(0, 2).join(', ');
  const ph = p.photo;
  const photo = ph ? `<figure class="photo"><img src="${BASE}${esc(ph.file)}" alt="${esc(ph.title)}" loading="lazy">
      <figcaption><a href="${esc(ph.link)}" target="_blank" rel="noopener">${esc(ph.author)}</a>, CC BY-SA 2.0</figcaption></figure>` : '';
  showCard(`${photo}<h2 tabindex="-1">${esc(p.name)}</h2>
    <p class="type">${esc(type)}, ${p.route_km < 0.3 ? 'at the start of the Way' : p.route_km > route.length_m / 1000 - 0.3 ? 'at the end of the Way' : `${p.route_km} km along the Way`}</p>
    ${seasonLine(p)}${hoursLine(p)}
    ${tap ? `<p class="note">${tap}</p>` : ''}
    ${links.length ? `<ul>${links.join('')}</ul>` : ''}
    ${src}`);
  const i = Math.min(N - 1, Math.round((p.route_km * 1000) / (route.dist[1] - route.dist[0])));
  profile.pin(i); showPosition(i);
  updateClusters();
  if (fly) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), duration: dur(900) });
}
function openList(items, g) {
  showCard(`<h2 tabindex="-1">${GROUPS[g].label}</h2>
    <p class="type">Around ${items[0].route_km} km along the Way</p>
    <ul class="list">${items.map((p) => `<li><a href="#" data-id="${p.id}">${p.photo ? `<img src="${BASE}${esc(p.photo.file)}" alt="" loading="lazy">` : '<span class="nophoto"></span>'}<span>${esc(p.name)}</span></a></li>`).join('')}</ul>`);
  card.querySelectorAll('a[data-id]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openPlace(a.dataset.id, true); }));
  const b = items.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([items[0].lon, items[0].lat], [items[0].lon, items[0].lat]));
  map.fitBounds(b, { padding: padding(), maxZoom: 15, duration: dur(900) });
}

/* ---------------- Controls ---------------- */
const ctl = (id, label, icon, extra = '') => `<button class="ctl" id="${id}" aria-label="${label}" title="${label}" ${extra}>${icon}</button>`;
$('#controls').innerHTML = `${ctl('c-in', 'Zoom in', ICON.plus)}${ctl('c-out', 'Zoom out', ICON.minus)}<span class="ctl-gap"></span>
  ${ctl('c-3d', '3D view', '<span class="ctl-text">3D</span>', 'aria-pressed="true"')}<span class="ctl-gap"></span>
  ${ctl('c-me', 'Show my location', ICON.locate)}${ctl('c-reset', 'Show the whole route', ICON.reset)}<span class="ctl-gap"></span>
  ${ctl('c-camp', 'Wild camping spots', ICON.tent, 'aria-pressed="false"')}${ctl('about-btn', 'Info and sources', ICON.info)}`;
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

/* ---------------- Wild camping (community feature, visual preview only) ----------------
   Example spots placed along the Way to show how the feature would look. They are not real
   recommendations: every card says so. */
const CAMP_EXAMPLES = [
  [9.5, 'Riverside meadow', 14], [26.5, 'Woodland clearing', 9], [47.2, 'Lochside shingle', 31], [58.4, 'Quiet bay', 22],
  [70.3, 'Glen floor by the river', 17], [79.6, 'Pine woodland', 12], [92.1, 'Moorland knoll', 8], [104.5, 'Lochan view', 26],
  [118.4, 'Below the Staircase', 19], [136.2, 'High glen', 11], [146.8, 'Forest edge', 7],
];
const campSpots = CAMP_EXAMPLES.map(([km, name, votes], k) => {
  const i = Math.min(N - 1, Math.round((km * 1000) / (route.dist[1] - route.dist[0])));
  const a = route.line[Math.max(0, i - 4)], b = route.line[Math.min(N - 1, i + 4)];
  const cos = Math.cos((a[1] * Math.PI) / 180);
  const dx = (b[0] - a[0]) * cos, dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const off = 0.0016 * (k % 2 ? 1 : -1); // ~180 m to one side of the path
  return { id: `camp-${k}`, km, name, votes, lon: route.line[i][0] + (-dy / len) * off / cos, lat: route.line[i][1] + (dx / len) * off };
});
const campMarkers = [];
const myVote = {};
let campOn = false;
function toggleCamp() {
  campOn = !campOn;
  $('#c-camp').setAttribute('aria-pressed', String(campOn));
  $('#camp-banner').hidden = !campOn;
  if (campOn) {
    for (const s of campSpots) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'mk g-camp';
      el.innerHTML = ICON.tent;
      el.setAttribute('aria-label', `${s.name}, example wild camping spot`);
      el.addEventListener('click', (ev) => { ev.stopPropagation(); openCamp(s); });
      campMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map));
    }
  } else {
    campMarkers.splice(0).forEach((m) => m.remove());
    if (card.dataset.camp) closeCard();
  }
}
function openCamp(s) {
  const v = s.votes + (myVote[s.id] || 0);
  const inPark = s.km > 28 && s.km < 86; // Loch Lomond & The Trossachs National Park section
  showCard(`<figure class="photo empty">${ICON.camera}<span>No photos yet</span><button class="add-photo" type="button">Add a photo</button></figure>
    <h2 tabindex="-1">${esc(s.name)}</h2>
    <p class="type">Wild camping spot, ${s.km} km along the Way</p>
    <div class="votes" role="group" aria-label="Rate this spot">
      <button type="button" class="vote up" aria-pressed="${myVote[s.id] === 1}" aria-label="Good spot">${ICON.up}</button>
      <b>${v}</b>
      <button type="button" class="vote down" aria-pressed="${myVote[s.id] === -1}" aria-label="Not a good spot">${ICON.down}</button>
      <span>walkers recommend this</span>
    </div>
    ${inPark ? '<p class="muted">Inside the National Park: a camping permit is needed here from 1st March to 30th September.</p>' : ''}
    <p class="muted">Example spot to preview the feature. Not a real recommendation. <a href="${data.links.camping}" target="_blank" rel="noopener">Wild camping guidance</a></p>`);
  card.dataset.camp = '1';
  card.querySelector('.add-photo').addEventListener('click', () => toast('Photo uploads are coming soon.'));
  card.querySelectorAll('.vote').forEach((b) => b.addEventListener('click', () => {
    const dir = b.classList.contains('up') ? 1 : -1;
    myVote[s.id] = myVote[s.id] === dir ? 0 : dir;
    openCamp(s);
  }));
  const i = Math.min(N - 1, Math.round((s.km * 1000) / (route.dist[1] - route.dist[0])));
  profile.pin(i); showPosition(i);
}
$('#c-camp').onclick = toggleCamp;
$('#camp-suggest').onclick = () => toast('Suggesting spots is coming soon.');

window.__map = map; // for testing
