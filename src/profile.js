// Elevation profile linked to the map. SVG, keyboard (role=slider) and pointer/touch.
// Places sit as small coloured dots along its top edge at their distance along the Way.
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
    this.i = null; this.pinned = false; this.pois = [];
    this.step = route.dist[1] - route.dist[0];
    this.ymax = Math.ceil((route.max + 50) / 200) * 200;
    this.svg = el('svg', { role: 'presentation' }, host);
    new ResizeObserver(() => { this.draw(); this.renderReadout(); this.drawPois(); }).observe(host);
    this.bind();
    this.renderReadout();
  }

  get W() { return this.host.clientWidth; }
  get H() { return this.host.clientHeight; }
  m() { return { l: 30, r: 6, t: 4, b: 18 }; }
  x(d) { const m = this.m(); return m.l + (d / this.r.length_m) * (this.W - m.l - m.r); }
  y(e) { const m = this.m(); return m.t + (1 - e / this.ymax) * (this.H - m.t - m.b); }
  idxAtX(px) {
    const m = this.m();
    const d = ((px - m.l) / (this.W - m.l - m.r)) * this.r.length_m;
    return Math.max(0, Math.min(this.r.dist.length - 1, Math.round(d / this.step)));
  }

  draw() {
    const { svg, r } = this;
    const W = this.W, H = this.H;
    if (!W || !H) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const m = this.m();
    const base = this.y(0);
    for (let v = 0; v <= this.ymax; v += this.ymax >= 600 ? 200 : 100) {
      if (v) el('line', { x1: m.l, x2: W - m.r, y1: this.y(v), y2: this.y(v), stroke: '#F0F0EC', 'stroke-width': 1 }, svg);
      const t = el('text', { x: m.l - 6, y: this.y(v) + 3.5, 'text-anchor': 'end' }, svg); t.textContent = v ? `${v}` : '0';
    }
    // x axis: stage towns when there is room, otherwise km
    const wide = W > 760;
    if (wide) {
      const ends = [{ m: 0, name: r.sections[0].from }, ...r.sections.map((s) => ({ m: s.end_m, name: s.to }))];
      ends.forEach((e, k) => {
        const t = el('text', { x: this.x(e.m), y: H - 3, 'text-anchor': k === 0 ? 'start' : k === ends.length - 1 ? 'end' : 'middle', class: 'town' }, svg);
        t.textContent = e.name;
      });
    } else {
      for (let k = 0; k <= r.length_m / 1000; k += 25) {
        const t = el('text', { x: this.x(k * 1000), y: H - 3, 'text-anchor': k === 0 ? 'start' : 'middle' }, svg);
        t.textContent = k === 0 ? '0 km' : `${k}`;
      }
    }
    const pts = r.dist.map((d, i) => `${this.x(d).toFixed(1)},${this.y(r.ele[i]).toFixed(1)}`);
    el('path', { d: `M${this.x(0)},${base}L${pts.join('L')}L${this.x(r.length_m)},${base}Z`, fill: '#EFEFEB' }, svg);
    r.sections.slice(0, -1).forEach((s) => {
      el('line', { x1: this.x(s.end_m), x2: this.x(s.end_m), y1: m.t, y2: base, stroke: '#DEDED9', 'stroke-width': 1 }, svg);
    });
    el('path', { d: `M${pts.join('L')}`, fill: 'none', stroke: '#141414', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, svg);

    this.cur = el('g', { visibility: 'hidden' }, svg);
    el('line', { y1: m.t, y2: base, stroke: '#141414', 'stroke-width': 1.5 }, this.cur);
    el('circle', { r: 4, fill: '#141414' }, this.cur);
    this.placeCursor();
  }

  // pois: [{ group, label, km, items:[place] }]
  setPois(pois) { this.pois = pois; this.drawPois(); }
  drawPois() {
    const host = this.poiHost;
    host.replaceChildren();
    if (!this.W) return;
    // one thin lane per category, so nothing overlaps on narrow screens
    ['water', 'food', 'stay'].forEach((g, lane) => {
      const list = this.pois.filter((p) => p.group === g).sort((a, b) => a.km - b.km);
      const marks = [];
      for (const p of list) {
        const x = this.x(p.km * 1000);
        const last = marks[marks.length - 1];
        if (last && x - last.x < 12) { last.items.push(...p.items); continue; }
        marks.push({ x, label: p.label, items: [...p.items] });
      }
      for (const mk of marks) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = `poi g-${g}`;
        b.style.left = `${mk.x}px`; b.style.top = `${lane * 13}px`;
        const n = mk.items.length;
        if (n > 1) b.style.transform = `translateX(-50%) scale(${Math.min(1.35, 1 + (n - 1) * 0.08)})`;
        const names = mk.items.map((p) => p.name).join(', ');
        b.setAttribute('aria-label', `${mk.label}: ${names}`);
        b.title = `${mk.label}: ${names}`;
        b.addEventListener('click', () => this.onPick(mk.items, g));
        host.appendChild(b);
      }
    });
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
      this.read.innerHTML = `<span><b>${(r.length_m / 1000).toFixed(0)} km</b></span><span>${r.gain.toLocaleString('en-GB')} m climb</span><span style="margin-left:auto">Drag along the profile</span>`;
      this.host.setAttribute('aria-valuetext', 'No point selected. Use the arrow keys to move along the route.');
      return;
    }
    const d = r.dist[this.i], e = Math.round(r.ele[this.i]);
    const s = r.sections[Math.max(0, this.sectionAt(this.i))];
    this.read.innerHTML = `<b>${(d / 1000).toFixed(1)} km</b><b>${e} m</b><span>${s.from} to ${s.to}</span>`;
    this.host.setAttribute('aria-valuenow', (d / 1000).toFixed(1));
    this.host.setAttribute('aria-valuetext', `${(d / 1000).toFixed(1)} kilometres from Milngavie, ${e} metres high, between ${s.from} and ${s.to}`);
  }

  setIndex(i, { fromMap = false } = {}) {
    if (this.pinned && i == null) return;
    this.i = i;
    this.placeCursor();
    this.renderReadout();
    if (!fromMap) this.onScrub(i);
  }
  pin(i) { this.pinned = true; this.setIndex(i); }
  unpin() { this.pinned = false; this.setIndex(null); }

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
    h.addEventListener('pointerleave', (e) => { if (!down && !this.pinned && e.pointerType === 'mouse') this.setIndex(null); });
    h.addEventListener('keydown', (e) => {
      const n = this.r.dist.length - 1;
      const cur = this.i ?? 0;
      const per100m = 100 / this.step;
      const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 50, PageDown: -50 }[e.key];
      let next = null;
      if (step != null) next = Math.max(0, Math.min(n, Math.round(cur + step * per100m * (e.shiftKey ? 10 : 1))));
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
