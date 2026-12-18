// Elevation profile linked to the map. SVG, keyboard (role=slider) and pointer/touch.
// Places (water, food, stay) sit as buttons along its top edge at their distance along the Way.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export class Profile {
  constructor(host, readout, poiHost, route, { onScrub, onCommit, onPick }) {
    this.host = host; this.read = readout; this.poiHost = poiHost; this.r = route;
    this.onScrub = onScrub; this.onCommit = onCommit; this.onPick = onPick;
    this.i = null; this.pinned = false; this.section = null; this.pois = [];
    this.ymax = Math.ceil((route.max + 30) / 100) * 100;
    this.svg = el('svg', { role: 'presentation' }, host);
    new ResizeObserver(() => { this.draw(); this.renderReadout(); this.drawPois(); }).observe(host);
    this.bind();
    this.renderReadout();
  }

  get W() { return this.host.clientWidth; }
  get H() { return this.host.clientHeight; }
  m() { return { l: 34, r: 8, t: 4, b: 18 }; }
  x(d) { const m = this.m(); return m.l + (d / this.r.length_m) * (this.W - m.l - m.r); }
  y(e) { const m = this.m(); return m.t + (1 - e / this.ymax) * (this.H - m.t - m.b); }
  idxAtX(px) {
    const m = this.m();
    const d = ((px - m.l) / (this.W - m.l - m.r)) * this.r.length_m;
    return Math.max(0, Math.min(this.r.dist.length - 1, Math.round(d / 10)));
  }

  draw() {
    const { svg, r } = this;
    const W = this.W, H = this.H;
    if (!W || !H) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const m = this.m();
    const defs = el('defs', {}, svg);
    const hatch = el('pattern', { id: 'hatch', width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 5, height: 5, fill: '#E6E6E3' }, hatch);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 5, stroke: '#B5B5B0', 'stroke-width': 1.4 }, hatch);

    for (const v of [0, 200, 400, 600].filter((v) => v <= this.ymax)) {
      el('line', { x1: m.l, x2: W - m.r, y1: this.y(v), y2: this.y(v), stroke: '#EDEDEA', 'stroke-width': 1 }, svg);
      const t = el('text', { x: m.l - 6, y: this.y(v) + 4, 'text-anchor': 'end' }, svg); t.textContent = v ? `${v}` : '0 m';
    }
    const stepKm = W < 420 ? 4 : 2;
    for (let k = 0; k <= r.length_m / 1000; k += stepKm) {
      const t = el('text', { x: this.x(k * 1000), y: H - 3, 'text-anchor': k === 0 ? 'start' : 'middle' }, svg);
      t.textContent = k === 0 ? '0 km' : `${k}`;
    }

    if (this.section != null) {
      const s = r.sections[this.section];
      el('rect', { x: this.x(s.start_m), y: m.t, width: this.x(s.end_m) - this.x(s.start_m), height: this.y(0) - m.t, fill: '#FBF0C4' }, svg);
    }

    const pts = r.dist.map((d, i) => `${this.x(d).toFixed(1)},${this.y(r.ele[i]).toFixed(1)}`);
    const base = this.y(0);
    const area = `M${this.x(0)},${base}L${pts.join('L')}L${this.x(r.length_m)},${base}Z`;
    const clip = el('clipPath', { id: 'under' }, defs); el('path', { d: area }, clip);
    el('path', { d: area, fill: '#E2E2DE' }, svg);
    let i0 = null;
    for (let i = 0; i <= r.src.length; i++) {
      const lidar = i === r.src.length ? 1 : r.src[i];
      if (!lidar && i0 == null) i0 = i;
      if (lidar && i0 != null) {
        el('rect', { x: this.x(r.dist[i0]), y: m.t, width: this.x(r.dist[i - 1]) - this.x(r.dist[i0]), height: base - m.t, fill: 'url(#hatch)', 'clip-path': 'url(#under)' }, svg);
        i0 = null;
      }
    }
    el('path', { d: `M${pts.join('L')}`, fill: 'none', stroke: '#111', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    r.sections.forEach((s, k) => {
      if (k > 0) el('line', { x1: this.x(s.start_m), x2: this.x(s.start_m), y1: m.t, y2: base, stroke: '#111', 'stroke-width': 1, 'stroke-dasharray': '2 3', opacity: 0.45 }, svg);
    });

    this.cur = el('g', { visibility: 'hidden' }, svg);
    el('line', { y1: m.t, y2: base, stroke: '#111', 'stroke-width': 1.5 }, this.cur);
    el('circle', { r: 5.5, fill: '#F3C623', stroke: '#111', 'stroke-width': 2.5 }, this.cur);
    this.placeCursor();
  }

  // pois: [{ group, icon, label, items:[place], km }]
  setPois(pois) { this.pois = pois; this.drawPois(); }
  drawPois() {
    const host = this.poiHost;
    host.replaceChildren();
    if (!this.W) return;
    const order = ['water', 'food', 'stay'];
    // cluster per group by pixel distance, then spread groups that share a spot
    const marks = [];
    for (const g of order) {
      const list = this.pois.filter((p) => p.group === g).sort((a, b) => a.km - b.km);
      let cur = null;
      for (const p of list) {
        const x = this.x(p.km * 1000);
        if (cur && x - cur.x < 22) { cur.items.push(...p.items); continue; }
        cur = { g, x, icon: p.icon, label: p.label, items: [...p.items] };
        marks.push(cur);
      }
    }
    const spots = [];
    for (const mk of marks) {
      const s = spots.find((s) => Math.abs(s.x - mk.x) < 26);
      if (s) s.list.push(mk); else spots.push({ x: mk.x, list: [mk] });
    }
    const maxX = this.W - 14;
    for (const s of spots) {
      const n = s.list.length;
      const right = Math.min(s.x, maxX - (n - 1) * 27);
      const start = Math.max(14, n > 1 ? right - ((n - 1) * 27) / 2 : right);
      s.list.forEach((mk, k) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'poi';
        b.style.left = `${start + k * 27}px`;
        const names = mk.items.map((p) => p.name).join(', ');
        b.setAttribute('aria-label', `${mk.label}: ${names}`);
        b.title = `${mk.label}: ${names}`;
        b.innerHTML = mk.icon + (mk.items.length > 1 ? `<span class="n" aria-hidden="true">${mk.items.length}</span>` : '');
        b.addEventListener('click', () => this.onPick(mk.items, mk.g));
        host.appendChild(b);
      });
    }
  }

  placeCursor() {
    if (!this.cur) return;
    if (this.i == null) { this.cur.setAttribute('visibility', 'hidden'); return; }
    const x = this.x(this.r.dist[this.i]), y = this.y(this.r.ele[this.i]);
    this.cur.setAttribute('visibility', 'visible');
    this.cur.children[0].setAttribute('x1', x); this.cur.children[0].setAttribute('x2', x);
    this.cur.children[1].setAttribute('cx', x); this.cur.children[1].setAttribute('cy', y);
  }

  sectionAt(i) { return this.r.sections.findIndex((s) => i >= s.i0 && i <= s.i1); }

  renderReadout() {
    const r = this.r;
    if (this.i == null) {
      this.read.innerHTML = '<span>Drag along the profile to follow the route</span>';
      this.host.setAttribute('aria-valuetext', 'No point selected. Use the arrow keys to move along the route.');
      return;
    }
    const d = r.dist[this.i], e = Math.round(r.ele[this.i]);
    const k = this.sectionAt(this.i), s = r.sections[k];
    this.read.innerHTML = `<b>${(d / 1000).toFixed(1)} km</b><b>${e} m</b><span>${s.from} to ${s.to}</span>`;
    this.host.setAttribute('aria-valuenow', (d / 1000).toFixed(1));
    this.host.setAttribute('aria-valuetext', `${(d / 1000).toFixed(1)} kilometres from Kingshouse, ${e} metres high, ${s.from} to ${s.to}`);
  }

  setIndex(i, { fromMap = false } = {}) {
    if (this.pinned && i == null) return;
    this.i = i;
    this.placeCursor();
    this.renderReadout();
    if (!fromMap) this.onScrub(i);
  }
  pin(i) { this.pinned = true; this.setIndex(i); }
  setSection(k) { this.section = k; this.draw(); }

  bind() {
    const h = this.host;
    let down = null;
    const rel = (e) => e.clientX - h.getBoundingClientRect().left;
    h.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, moved: false };
      h.setPointerCapture(e.pointerId);
      this.pinned = true;
      this.setIndex(this.idxAtX(rel(e)));
    });
    h.addEventListener('pointermove', (e) => {
      if (down) { if (Math.abs(e.clientX - down.x) > 4) down.moved = true; this.setIndex(this.idxAtX(rel(e))); return; }
      if (e.pointerType === 'mouse' && !this.pinned) this.setIndex(this.idxAtX(rel(e)));
    });
    h.addEventListener('pointerup', () => { if (down && !down.moved) this.onCommit(this.i); down = null; });
    h.addEventListener('pointercancel', () => { down = null; });
    h.addEventListener('pointerleave', (e) => {
      if (!down && !this.pinned && e.pointerType === 'mouse') this.setIndex(null);
    });
    h.addEventListener('keydown', (e) => {
      const n = this.r.dist.length - 1;
      const cur = this.i ?? 0;
      const step = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 100, PageDown: -100 }[e.key];
      let next = null;
      if (step != null) next = Math.max(0, Math.min(n, cur + step * (e.shiftKey ? 10 : 1)));
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = n;
      else if (e.key === 'Enter' || e.key === ' ') { if (this.i != null) this.onCommit(this.i); e.preventDefault(); return; }
      else if (e.key === 'Escape') { this.pinned = false; this.setIndex(null); this.onScrub(null); return; }
      else return;
      e.preventDefault();
      this.pinned = true;
      this.setIndex(next);
    });
  }
}
