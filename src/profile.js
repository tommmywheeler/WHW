// Elevation profile linked to the map. SVG, keyboard (role=slider) and pointer/touch.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export class Profile {
  constructor(host, readout, route, { onScrub, onCommit }) {
    this.host = host; this.read = readout; this.r = route;
    this.onScrub = onScrub; this.onCommit = onCommit;
    this.i = null; this.pinned = false; this.section = null;
    this.ymax = Math.ceil((route.max + 30) / 100) * 100;
    this.svg = el('svg', { role: 'presentation' }, host);
    new ResizeObserver(() => { this.draw(); this.renderReadout(); }).observe(host);
    this.bind();
    this.renderReadout();
  }

  get W() { return this.host.clientWidth; }
  get H() { return this.host.clientHeight; }
  m() { return { l: 34, r: 8, t: 16, b: 18 }; }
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
    el('rect', { width: 5, height: 5, fill: '#CFD8CB' }, hatch);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 5, stroke: '#8E9C90', 'stroke-width': 1.6 }, hatch);

    // grid + y labels
    for (let v = 0; v <= this.ymax; v += this.ymax > 800 ? 200 : 100) {
      if (v % 200 && this.H < 110) continue;
      el('line', { x1: m.l, x2: W - m.r, y1: this.y(v), y2: this.y(v), stroke: '#DCE2D8', 'stroke-width': 1 }, svg);
      const t = el('text', { x: m.l - 6, y: this.y(v) + 4, 'text-anchor': 'end' }, svg); t.textContent = v ? `${v}` : '0 m';
    }
    // x labels (km)
    const stepKm = W < 420 ? 4 : 2;
    for (let k = 0; k <= r.length_m / 1000; k += stepKm) {
      const t = el('text', { x: this.x(k * 1000), y: H - 3, 'text-anchor': k === 0 ? 'start' : 'middle' }, svg);
      t.textContent = k === 0 ? '0 km' : `${k}`;
    }

    // selected section tint
    if (this.section != null) {
      const s = r.sections[this.section];
      el('rect', { x: this.x(s.start_m), y: m.t, width: this.x(s.end_m) - this.x(s.start_m), height: H - m.t - m.b, fill: '#FFF1BD' }, svg);
    }

    // area + line
    const pts = r.dist.map((d, i) => `${this.x(d).toFixed(1)},${this.y(r.ele[i]).toFixed(1)}`);
    const base = this.y(0);
    const area = `M${this.x(0)},${base}L${pts.join('L')}L${this.x(r.length_m)},${base}Z`;
    const clip = el('clipPath', { id: 'under' }, defs); el('path', { d: area }, clip);
    el('path', { d: area, fill: '#C6D3BE' }, svg);
    // Terrain 50 spans (hatched)
    let i0 = null;
    for (let i = 0; i <= r.src.length; i++) {
      const lidar = i === r.src.length ? 1 : r.src[i];
      if (!lidar && i0 == null) i0 = i;
      if (lidar && i0 != null) {
        el('rect', { x: this.x(r.dist[i0]), y: m.t, width: this.x(r.dist[i - 1]) - this.x(r.dist[i0]), height: base - m.t, fill: 'url(#hatch)', 'clip-path': 'url(#under)' }, svg);
        i0 = null;
      }
    }
    el('path', { d: `M${pts.join('L')}`, fill: 'none', stroke: '#1E2B25', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);

    // section dividers + numbers
    r.sections.forEach((s, k) => {
      if (k > 0) el('line', { x1: this.x(s.start_m), x2: this.x(s.start_m), y1: m.t - 2, y2: base, stroke: '#1E2B25', 'stroke-width': 1, 'stroke-dasharray': '3 3', opacity: 0.6 }, svg);
      const cx = (this.x(s.start_m) + this.x(s.end_m)) / 2;
      const g = el('g', { transform: `translate(${cx},${m.t - 7})` }, svg);
      el('circle', { r: 8, fill: '#F3C623', stroke: '#1E2B25', 'stroke-width': 1.5 }, g);
      const t = el('text', { y: 4, 'text-anchor': 'middle', class: 'sec-label', style: 'fill:#1E2B25;font-size:11px;font-weight:700' }, g); t.textContent = k + 1;
    });

    // cursor
    this.cur = el('g', { visibility: 'hidden' }, svg);
    el('line', { y1: m.t, y2: base, stroke: '#1E2B25', 'stroke-width': 1.5 }, this.cur);
    el('circle', { r: 5.5, fill: '#F3C623', stroke: '#1E2B25', 'stroke-width': 2.5 }, this.cur);
    this.placeCursor();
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
    const narrow = this.host.clientWidth < 560;
    if (this.i == null) {
      this.read.innerHTML = narrow
        ? '<span>Drag along the profile to follow the route</span>'
        : '<span>Hover over or drag along the profile to follow the route on the map</span><span class="muted" style="margin-left:auto">Hatched: heights from OS Terrain 50</span>';
      this.host.setAttribute('aria-valuetext', 'No point selected. Use the arrow keys to move along the route.');
      return;
    }
    const d = r.dist[this.i], e = Math.round(r.ele[this.i]);
    const k = this.sectionAt(this.i);
    const s = r.sections[k];
    const src = r.src[this.i] ? 'LiDAR' : 'OS Terrain 50';
    this.read.innerHTML = narrow
      ? `<span><b>${(d / 1000).toFixed(1)} km</b> from Kingshouse</span><span><b>${e} m</b> high</span><span class="muted" style="margin-left:auto">${src}</span>`
      : `<span><b>${(d / 1000).toFixed(1)} km</b> from Kingshouse</span><span><b>${e} m</b> high</span><span class="muted">Section ${k + 1}: ${s.from} to ${s.to}</span><span class="muted" style="margin-left:auto">Height from ${src}</span>`;
    this.host.setAttribute('aria-valuenow', (d / 1000).toFixed(1));
    this.host.setAttribute('aria-valuetext', `${(d / 1000).toFixed(1)} kilometres from Kingshouse, ${e} metres high, section ${k + 1}, ${s.from} to ${s.to}`);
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
    const up = () => {
      if (!down) return;
      if (!down.moved) this.onCommit(this.i);
      down = null;
    };
    h.addEventListener('pointerup', up);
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
