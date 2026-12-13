// "Section rail": gold leaves the hero, crosses to the left margin and runs
// down beside the content, with a branch into each section. When a section
// scrolls into view a packet rides the rail into its branch, and the
// section's label reports `✓ loaded · N rows` (N comes from its data).
//
// The rail is drawn only when the hero uses its wide layout and the margin
// has room; otherwise the labels still load, without the pipe. Reduced motion
// marks sections loaded straight away.

import { drainX } from './pipelines';

const NS = 'http://www.w3.org/2000/svg';
const RADIUS = 14; // pipe corner radius
const FEED = 360; // px of rail a packet rides before turning into its branch
const SPEED = 0.9; // px per ms
const SEG = 46; // lit trail length
const MIN_GUTTER = 56; // smallest left margin that fits the rail

interface Stop {
  section: HTMLElement;
  label: HTMLElement;
  status: HTMLElement;
  rows: number;
  state: 'idle' | 'loading' | 'loaded';
  y: number;
  branch?: SVGPathElement;
  node?: SVGCircleElement;
  feed?: string; // path from the start of the rail into this branch
  feedLen: number;
}

interface Anim {
  core: SVGPathElement;
  halo: SVGPathElement;
  head: SVGGElement;
  path: SVGPathElement;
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
    stop.branch?.classList.add('lit');
    stop.node?.classList.add('lit');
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
    stops.push({ section, label, status, rows: Number(section.dataset.rows) || 0, state: 'idle', y: 0, feedLen: 0 });
  }

  let active = false;
  let anims: Anim[] = [];
  let frame = 0;
  let trunk: SVGPathElement | null = null;
  let verticalStart = 0; // trunk length where the left-margin descent begins
  let railTop = 0;
  let railX = 0;

  function build() {
    for (const a of anims) a.done();
    anims = [];
    svg.replaceChildren();
    const mainBox = main.getBoundingClientRect();
    const left = stops[0]?.label.getBoundingClientRect().left - mainBox.left;
    const drain =
      hero && canvas instanceof HTMLCanvasElement ? drainX(canvas.clientWidth, canvas.clientHeight) : null;
    active = drain !== null && left >= MIN_GUTTER && stops.length > 0;
    svg.style.display = active ? '' : 'none';
    for (const s of stops) {
      s.branch = s.node = undefined;
    }
    if (!active || !hero) return;

    svg.setAttribute('width', String(main.clientWidth));
    svg.setAttribute('height', String(main.clientHeight));

    const r = RADIUS;
    const top = hero.getBoundingClientRect().bottom - mainBox.top;
    railTop = top + 44;
    railX = left - Math.min(44, left * 0.6);
    const branchEnd = left - 10;
    for (const s of stops) {
      const b = s.label.getBoundingClientRect();
      s.y = b.top + b.height / 2 - mainBox.top;
    }
    const lastY = stops[stops.length - 1].y;

    // Down out of the hero, across to the margin, then down beside the content.
    const head = `M ${drain} ${top} V ${railTop - r} Q ${drain} ${railTop} ${drain! - r} ${railTop} H ${railX + r} Q ${railX} ${railTop} ${railX} ${railTop + r}`;
    // Measure the bends once; getTotalLength needs the path in the document.
    const probe = el('path', { d: head });
    svg.append(probe);
    verticalStart = probe.getTotalLength();
    probe.remove();

    const d = `${head} V ${lastY}`;
    svg.append(el('path', { d, class: 'rail-glow' }));
    trunk = el('path', { d, class: 'rail-pipe' });
    svg.append(trunk);

    for (const s of stops) {
      s.branch = el('path', { d: `M ${railX} ${s.y} H ${branchEnd}`, class: 'rail-pipe rail-branch' });
      s.node = el('circle', { cx: railX, cy: s.y, r: 3.5, class: 'rail-node' });
      svg.append(s.branch, s.node, el('circle', { cx: branchEnd, cy: s.y, r: 1.8, class: 'rail-tip' }));
      s.feed = `${head} V ${s.y} H ${branchEnd}`;
      s.feedLen = verticalStart + (s.y - railTop - r) + (branchEnd - railX);
      if (s.state === 'loaded') setStatus(s, 'loaded');
    }
  }

  function loop(now: number) {
    for (const a of anims) {
      const t = Math.min(1, (now - a.start) / a.dur);
      const s = a.s0 + (a.s1 - a.s0) * ease(t);
      const offset = String(SEG - s);
      a.core.setAttribute('stroke-dashoffset', offset);
      a.halo.setAttribute('stroke-dashoffset', offset);
      const p = a.path.getPointAtLength(s);
      a.head.setAttribute('transform', `translate(${p.x} ${p.y})`);
      if (t >= 1) a.done();
    }
    anims = anims.filter((a) => a.core.isConnected);
    frame = anims.length ? requestAnimationFrame(loop) : 0;
  }

  // A lit packet: a dash on a copy of the route, plus a glowing head.
  function ride(d: string, s0: number, s1: number, done: () => void) {
    const len = s1 + SEG;
    const dash = `${SEG} ${len + SEG}`;
    const halo = el('path', { d, class: 'rail-packet-halo', 'stroke-dasharray': dash, 'stroke-dashoffset': SEG - s0 });
    const core = el('path', { d, class: 'rail-packet', 'stroke-dasharray': dash, 'stroke-dashoffset': SEG - s0 });
    const head = el('g', { class: 'rail-head' });
    head.append(el('circle', { r: 7, class: 'rail-head-glow' }), el('circle', { r: 2.2, class: 'rail-head-core' }));
    svg.append(halo, core, head);
    const anim: Anim = {
      core,
      halo,
      head,
      path: core,
      s0,
      s1,
      start: performance.now(),
      dur: Math.max(500, (s1 - s0) / SPEED),
      done: () => {
        halo.remove();
        core.remove();
        head.remove();
        done();
      },
    };
    anims.push(anim);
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

  // Now and then a packet runs down the part of the rail in view, so it stays live.
  function pulse() {
    if (active && trunk && !document.hidden && anims.length < 3) {
      const mainTop = main.getBoundingClientRect().top;
      const viewTop = -mainTop + 40;
      const lastY = stops[stops.length - 1].y;
      const y0 = Math.max(railTop + RADIUS, viewTop);
      const y1 = Math.min(lastY, y0 + window.innerHeight * 0.8);
      if (y1 - y0 > 120) {
        const s0 = verticalStart + (y0 - railTop - RADIUS);
        ride(trunk.getAttribute('d')!, s0, s0 + (y1 - y0), () => {});
      }
    }
    setTimeout(pulse, 3200 + Math.random() * 2400);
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

  // Content height shifts with fonts, images and width: redraw to match.
  let timer: number | undefined;
  let lastSize = '';
  new ResizeObserver(() => {
    const size = `${main.clientWidth}x${main.clientHeight}`;
    if (size === lastSize) return;
    lastSize = size;
    clearTimeout(timer);
    timer = window.setTimeout(build, 120);
  }).observe(main);

  if (!reduceMotion) setTimeout(pulse, 2500);
}
