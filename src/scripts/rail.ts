// "Section rail": gold leaves the hero and snakes down the page. Above each
// section a horizontal pipe crosses the page (alternating direction, joined
// by short drops at the edges), and a branch drops from it onto the
// section's label. When a section scrolls into view a packet rides the
// pipes into its label, which reports `✓ loaded · N rows` (N comes from its
// data), and that section's pipe stays lit gold. A steady stream of gold
// packets keeps flowing through the part of the page in view.
//
// Reduced motion marks sections loaded straight away and sends no packets.

import { drainX } from './pipelines';

const NS = 'http://www.w3.org/2000/svg';
const RADIUS = 14; // pipe corner radius
const FEED = 520; // px of pipe a loading packet rides before reaching its label
const SPEED = 0.85; // px per ms
const SEG = 46; // lit trail length
const MAX_PACKETS = 14;

interface Pt {
  x: number;
  y: number;
}

interface Stop {
  section: HTMLElement;
  label: HTMLElement;
  status: HTMLElement;
  rows: number;
  state: 'idle' | 'loading' | 'loaded';
  y: number; // height of this section's horizontal pipe
  pipe?: SVGPathElement;
  branch?: SVGPathElement;
  node?: SVGCircleElement;
  feed?: string; // route from the hero into this label
  feedLen: number;
  runStart: number; // trunk length where this section's drop + crossing begins
  runEnd: number; // trunk length where its crossing ends
}

interface Anim {
  core: SVGPathElement;
  halo: SVGPathElement;
  head: SVGGElement;
  s0: number;
  s1: number;
  start: number;
  dur: number;
  done: () => void;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

// A polyline through the points with rounded corners.
function rounded(pts: Pt[], r = RADIUS) {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const la = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const lc = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    const k1 = Math.min(r, la / 2) / la;
    const k2 = Math.min(r, lc / 2) / lc;
    d += ` L ${b.x - (b.x - a.x) * k1} ${b.y - (b.y - a.y) * k1}`;
    d += ` Q ${b.x} ${b.y} ${b.x + (c.x - b.x) * k2} ${b.y + (c.y - b.y) * k2}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

function setStatus(stop: Stop, state: Stop['state']) {
  stop.state = state;
  const s = stop.status;
  s.className = `load-status is-${state}`;
  if (state === 'loading') s.textContent = '… loading';
  if (state === 'loaded') {
    s.textContent = '';
    const tick = document.createElement('span');
    tick.className = 'tick';
    tick.textContent = '✓';
    s.append(tick, ` loaded · ${stop.rows} ${stop.rows === 1 ? 'row' : 'rows'}`);
    stop.label.classList.add('is-loaded');
    for (const e of [stop.pipe, stop.branch, stop.node]) e?.classList.add('lit');
  }
}

export function startRail(main: HTMLElement, svg: SVGSVGElement) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hero = document.getElementById('top');
  const canvas = document.getElementById('pipelines');

  const stops: Stop[] = [];
  for (const section of main.querySelectorAll<HTMLElement>('section[id]')) {
    const label = section.querySelector<HTMLElement>('.section-label');
    if (!label || section === hero) continue;
    const status = document.createElement('span');
    status.className = 'load-status';
    status.setAttribute('aria-hidden', 'true');
    label.append(status);
    stops.push({
      section,
      label,
      status,
      rows: Number(section.dataset.rows) || 0,
      state: 'idle',
      y: 0,
      feedLen: 0,
      runStart: 0,
      runEnd: 0,
    });
  }

  let active = false;
  let anims: Anim[] = [];
  let frame = 0;
  let trunkD = '';

  // Length of a route, measured in the document.
  function measure(d: string) {
    const probe = el('path', { d });
    svg.append(probe);
    const len = probe.getTotalLength();
    probe.remove();
    return len;
  }

  function build() {
    for (const a of anims) a.done();
    anims = [];
    svg.replaceChildren();
    for (const s of stops) s.pipe = s.branch = s.node = undefined;
    active = canvas instanceof HTMLCanvasElement && !!hero && stops.length > 0;
    svg.style.display = active ? '' : 'none';
    if (!active || !hero || !(canvas instanceof HTMLCanvasElement)) return;

    svg.setAttribute('width', String(main.clientWidth));
    svg.setAttribute('height', String(main.clientHeight));

    const box = main.getBoundingClientRect();
    const top = (e: Element) => e.getBoundingClientRect().top - box.top;
    const contentLeft = stops[0].label.getBoundingClientRect().left - box.left;
    // The pipe turns in the page margins: wide screens use the gutter, phones the edge.
    const xL = Math.max(6, contentLeft - Math.min(44, contentLeft * 0.6));
    const xR = main.clientWidth - xL;
    const heroBottom = top(hero) + hero.offsetHeight;
    const start: Pt = { x: drainX(canvas.clientWidth), y: heroBottom };

    // Each crossing runs through the gap above its section, halfway down to its label.
    let prevBottom = heroBottom;
    const labels = stops.map((s) => {
      const r = s.label.getBoundingClientRect();
      const labelTop = r.top - box.top;
      s.y = (Math.max(top(s.section), prevBottom) + labelTop) / 2;
      prevBottom = top(s.section) + s.section.offsetHeight;
      return { x: r.left - box.left + 4, y: labelTop + r.height / 2 - 11 };
    });

    // Trunk: down out of the hero, then across above each section in turn.
    const pts: Pt[] = [start];
    const crossings: { from: number; to: number }[] = [];
    let side = start.x;
    stops.forEach((s, i) => {
      const to = i % 2 === 0 ? xL : xR;
      pts.push({ x: side, y: s.y }, { x: to, y: s.y });
      crossings.push({ from: side, to });
      side = to;
    });
    trunkD = rounded(pts);
    svg.append(el('path', { d: trunkD, class: 'rail-glow' }), el('path', { d: trunkD, class: 'rail-pipe' }));

    stops.forEach((s, i) => {
      const c = crossings[i];
      const lbl = labels[i];
      s.pipe = el('path', { d: `M ${c.from} ${s.y} H ${c.to}`, class: 'rail-pipe rail-run' });
      s.branch = el('path', { d: `M ${lbl.x} ${s.y} V ${lbl.y}`, class: 'rail-pipe rail-branch' });
      s.node = el('circle', { cx: lbl.x, cy: s.y, r: 3.5, class: 'rail-node' });
      svg.append(s.pipe, s.branch, s.node, el('circle', { cx: lbl.x, cy: lbl.y, r: 1.8, class: 'rail-tip' }));

      // Route into this label: the trunk up to the start of this crossing,
      // along it to the label, then down the branch.
      s.feed = rounded([...pts.slice(0, 2 + i * 2), { x: lbl.x, y: s.y }, lbl]);
      s.feedLen = measure(s.feed);
      s.runStart = i === 0 ? 0 : measure(rounded(pts.slice(0, 1 + i * 2)));
      s.runEnd = measure(rounded(pts.slice(0, 3 + i * 2)));
      if (s.state === 'loaded') setStatus(s, 'loaded');
    });
  }

  function loop(now: number) {
    for (const a of anims) {
      const t = Math.min(1, (now - a.start) / a.dur);
      const s = a.s0 + (a.s1 - a.s0) * ease(t);
      const offset = String(SEG - s);
      a.core.setAttribute('stroke-dashoffset', offset);
      a.halo.setAttribute('stroke-dashoffset', offset);
      const p = a.core.getPointAtLength(s);
      a.head.setAttribute('transform', `translate(${p.x} ${p.y})`);
      if (t >= 1) a.done();
    }
    anims = anims.filter((a) => a.core.isConnected);
    frame = anims.length ? requestAnimationFrame(loop) : 0;
  }

  // A lit packet: a dash on a copy of the route, plus a glowing head.
  function ride(d: string, s0: number, s1: number, done: () => void = () => {}) {
    const dash = `${SEG} ${s1 + SEG * 2}`;
    const halo = el('path', { d, class: 'rail-packet-halo', 'stroke-dasharray': dash, 'stroke-dashoffset': SEG - s0 });
    const core = el('path', { d, class: 'rail-packet', 'stroke-dasharray': dash, 'stroke-dashoffset': SEG - s0 });
    const head = el('g', { class: 'rail-head' });
    head.append(el('circle', { r: 7, class: 'rail-head-glow' }), el('circle', { r: 2.2, class: 'rail-head-core' }));
    svg.append(halo, core, head);
    anims.push({
      core,
      halo,
      head,
      s0,
      s1,
      start: performance.now(),
      dur: Math.max(600, (s1 - s0) / SPEED),
      done: () => {
        halo.remove();
        core.remove();
        head.remove();
        done();
      },
    });
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function load(stop: Stop) {
    if (stop.state !== 'idle') return;
    if (reduceMotion) return setStatus(stop, 'loaded');
    setStatus(stop, 'loading');
    if (!active || !stop.feed) {
      setTimeout(() => setStatus(stop, 'loaded'), 650);
      return;
    }
    // The first section's packet comes all the way from the hero.
    const s0 = stop === stops[0] ? 0 : Math.max(0, stop.feedLen - FEED);
    ride(stop.feed, s0, stop.feedLen, () => {
      if (stop.state !== 'loaded') setStatus(stop, 'loaded');
    });
  }

  // Keep gold moving where the visitor is looking: along a crossing in view,
  // or, for a section that has loaded, on into its label.
  function stream() {
    if (active && !document.hidden && anims.length < MAX_PACKETS) {
      const viewTop = -main.getBoundingClientRect().top;
      const inView = stops.filter((s) => s.y > viewTop - 200 && s.y < viewTop + window.innerHeight + 200);
      const stop = inView[Math.floor(Math.random() * inView.length)];
      if (stop?.feed) {
        if (stop.state === 'loaded' && Math.random() < 0.45) {
          ride(stop.feed, Math.max(0, stop.feedLen - FEED), stop.feedLen);
        } else {
          ride(trunkD, stop.runStart, stop.runEnd);
        }
      }
    }
    setTimeout(stream, 260 + Math.random() * 380);
  }

  build();
  document.fonts?.ready.then(build);

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const stop = stops.find((s) => s.section === e.target);
        if (stop) load(stop);
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -30% 0px' },
  );
  for (const s of stops) io.observe(s.section);

  // Content height shifts with fonts, images, width and the projects layout: redraw to match.
  let timer: number | undefined;
  let lastSize = '';
  new ResizeObserver(() => {
    const size = `${main.clientWidth}x${main.clientHeight}`;
    if (size === lastSize) return;
    lastSize = size;
    clearTimeout(timer);
    timer = window.setTimeout(build, 120);
  }).observe(main);

  if (!reduceMotion) setTimeout(stream, 1200);
}
