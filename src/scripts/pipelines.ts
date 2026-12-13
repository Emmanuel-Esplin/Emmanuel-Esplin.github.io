// "Data pipelines": the hero background. Faint records drift through the
// world until a source pulls them in; each one then travels as a lit packet
// through bronze, silver and gold, and drains down into the page.
//
// The sources are the real ones behind the projects on this site. Pauses when
// off-screen or hidden, and renders one still frame when the user prefers
// reduced motion.

const WORLD = ['#22d3ee', '#3b82f6', '#a78bfa'];
const RAW = '#22d3ee';
const LAYERS = [
  { name: 'BRONZE', sub: 'raw', color: '#d4915a' },
  { name: 'SILVER', sub: 'clean', color: '#cbd5e1' },
  { name: 'GOLD', sub: 'marts', color: '#f5c451' },
];
// Sources behind the projects, most visual first so the short mobile list keeps the best.
const SOURCES = [
  'openf1',
  'cricsheet',
  'arxiv',
  'nyc_tlc',
  'stats_sa',
  'hugging_face',
  'jolpica',
  'hacker_news',
  'sarb',
];

const PACKET_SPEED = 0.16; // px per ms
const MAX_PACKETS = 48;
const TRAIL = 42; // px

// Small seeded PRNG so the scene starts the same on every visit.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth pseudo-noise from layered sines, used to make drifting records wander.
function field(x: number, y: number, t: number) {
  return Math.sin(x * 0.0021 + t) * 1.4 + Math.cos(y * 0.0027 - t * 0.7) * 1.2 + Math.sin((x + y) * 0.0013 + t * 0.4);
}

interface Pt {
  x: number;
  y: number;
}

// A path sampled into points with cumulative lengths, for constant-speed travel.
interface Path {
  pts: Pt[];
  cum: number[];
  len: number;
}

function makePath(pts: Pt[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  return { pts, cum, len: cum[cum.length - 1] };
}

function bezier(a: Pt, b: Pt, c: Pt, d: Pt, n = 48): Path {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push({
      x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
      y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
    });
  }
  return makePath(pts);
}

function line(a: Pt, b: Pt): Path {
  return makePath([a, b]);
}

function pointAt(p: Path, d: number): Pt {
  if (d <= 0) return p.pts[0];
  if (d >= p.len) return p.pts[p.pts.length - 1];
  let i = 1;
  while (p.cum[i] < d) i++;
  const k = (d - p.cum[i - 1]) / (p.cum[i] - p.cum[i - 1] || 1);
  const a = p.pts[i - 1];
  const b = p.pts[i];
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

interface Source extends Pt {
  label: string;
  pipe: Path;
  flash: number;
}

interface Block extends Pt {
  w: number;
  h: number;
  name: string;
  sub: string;
  color: string;
  glow: number;
}

interface Layout {
  sources: Source[];
  blocks: Block[];
  links: Path[]; // bronze→silver, silver→gold, gold→page
  world: { x0: number; x1: number; y0: number; y1: number };
  labels: boolean;
}

// The pipeline runs as a band under the hero text, across the content
// column, at every width. Hero.astro reserves the space with padding below
// the buttons; startPipelines measures where the buttons end.
const BAND_GAP = 36; // between the buttons and the band

/** Height of the band at this width. Keep in step with the padding in Hero.astro. */
export function bandHeight(w: number) {
  return w >= 1000 ? 220 : w >= 520 ? 190 : 160;
}

function column(w: number) {
  // Matches .container: min(1120px, 100% - 32px), centred.
  const span = Math.min(w - 32, 1120);
  return { left: (w - span) / 2, span };
}

function boxWidth(w: number) {
  return w >= 700 ? 74 : 58;
}

function layerXs(w: number) {
  const { left, span } = column(w);
  const bw = boxWidth(w);
  return [left + span * 0.5, left + span * 0.72, left + span - bw / 2 - 4];
}

function buildLayout(w: number, h: number, bandTop: number): Layout {
  const count = w >= 1000 ? SOURCES.length : w >= 520 ? 6 : 4;
  const labels = w >= 700;
  const bw = boxWidth(w);
  const bh = labels ? 40 : 32;
  const { left } = column(w);

  const sx = left + 4;
  const top = bandTop + 18;
  const bottom = bandTop + bandHeight(w) - 14;
  const cy = (top + bottom) / 2;

  const blocks: Block[] = LAYERS.map((l, i) => ({ ...l, x: layerXs(w)[i], y: cy, w: bw, h: bh, glow: 0 }));
  const bronze = blocks[0];
  const inlet: Pt = { x: bronze.x - bw / 2, y: cy };

  const sources: Source[] = SOURCES.slice(0, count).map((label, i) => {
    const y = count === 1 ? cy : top + ((bottom - top) * i) / (count - 1);
    const s: Pt = { x: sx, y };
    const dx = inlet.x - s.x;
    return {
      label,
      x: s.x,
      y: s.y,
      flash: 0,
      pipe: bezier(s, { x: s.x + dx * 0.55, y: s.y }, { x: inlet.x - dx * 0.45, y: cy }, inlet),
    };
  });

  const links = [
    line({ x: blocks[0].x + bw / 2, y: cy }, { x: blocks[1].x - bw / 2, y: cy }),
    line({ x: blocks[1].x + bw / 2, y: cy }, { x: blocks[2].x - bw / 2, y: cy }),
    // Gold drains down out of the hero, where the section rail picks it up.
    line({ x: blocks[2].x, y: cy + bh / 2 }, { x: blocks[2].x, y: h + 20 }),
  ];

  return {
    sources,
    blocks,
    links,
    // Records drift through the whole hero above the band.
    world: { x0: 0, x1: w, y0: 0, y1: Math.max(40, bandTop - 12) },
    labels,
  };
}

/** Where gold leaves the hero canvas, so the section rail can start under it. */
export function drainX(w: number): number {
  return layerXs(w)[2];
}

interface Mote extends Pt {
  px: number;
  py: number;
  target: number;
  color: string;
  age: number;
}

interface Packet {
  source: number;
  stage: number; // even: travelling along a pipe; odd: inside a block
  d: number;
  dwell: number;
}

// A soft radial glow per colour, drawn once and stamped with drawImage.
function glowSprite(color: string, r: number) {
  const c = document.createElement('canvas');
  c.width = c.height = r * 2;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, color);
  grad.addColorStop(0.25, color + '88');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, r * 2, r * 2);
  return c;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function startPipelines(canvas: HTMLCanvasElement, hero: HTMLElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = mulberry32(1998);
  const sprites = new Map<string, HTMLCanvasElement>();
  for (const c of [RAW, ...LAYERS.map((l) => l.color)]) sprites.set(c, glowSprite(c, 16));
  const stat = document.createElement('canvas');
  const sctx = stat.getContext('2d')!;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let layout: Layout;
  let motes: Mote[] = [];
  let packets: Packet[] = [];
  let t = 0;
  let hovered = -1;
  let hoverTimer = 0;

  const colorOf = (stage: number) => (stage < 2 ? RAW : LAYERS[Math.min(2, (stage - 1) >> 1)].color);
  const pathOf = (p: Packet) => (p.stage === 0 ? layout.sources[p.source].pipe : layout.links[(p.stage >> 1) - 1]);

  function spawnMote(fresh: boolean): Mote {
    const { x0, x1, y0, y1 } = layout.world;
    const x = x0 + rand() * (x1 - x0);
    const y = y0 + rand() * (y1 - y0);
    // Every source sits in the band below, so each record picks one at random.
    const target = Math.floor(rand() * layout.sources.length);
    return { x, y, px: x, py: y, target, color: WORLD[Math.floor(rand() * WORLD.length)], age: fresh ? 0 : 1000 };
  }

  function emit(source: number) {
    if (packets.length < MAX_PACKETS) packets.push({ source, stage: 0, d: 0, dwell: 0 });
    layout.sources[source].flash = 1;
  }

  // Pipes, block outlines and labels never move: draw them once per resize.
  function drawStatic() {
    stat.width = width * dpr;
    stat.height = height * dpr;
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.lineCap = 'round';

    const pipes = [...layout.sources.map((s) => s.pipe), ...layout.links];
    for (const [lw, style] of [
      [5, 'rgba(59, 130, 246, 0.07)'],
      [1.2, 'rgba(96, 165, 250, 0.28)'],
    ] as const) {
      sctx.lineWidth = lw;
      sctx.strokeStyle = style;
      for (const p of pipes) {
        sctx.beginPath();
        p.pts.forEach((pt, i) => (i ? sctx.lineTo(pt.x, pt.y) : sctx.moveTo(pt.x, pt.y)));
        sctx.stroke();
      }
    }

    sctx.font = '500 10px "Roboto Mono", ui-monospace, monospace';
    sctx.textBaseline = 'middle';
    for (const s of layout.sources) {
      sctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      sctx.beginPath();
      sctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
      sctx.fill();
      if (layout.labels) {
        sctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        sctx.textAlign = 'left';
        sctx.fillText(s.label, s.x + 8, s.y - 10);
      }
    }

    for (const b of layout.blocks) {
      roundRect(sctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 4);
      sctx.fillStyle = 'rgba(7, 8, 13, 0.85)';
      sctx.fill();
      sctx.lineWidth = 1;
      sctx.strokeStyle = b.color + '66';
      sctx.stroke();
      sctx.textAlign = 'center';
      sctx.fillStyle = b.color;
      sctx.font = `600 ${b.w > 60 ? 10 : 9}px "Roboto Mono", ui-monospace, monospace`;
      sctx.fillText(b.name, b.x, b.y);
      if (layout.labels) {
        sctx.font = '400 9px "Roboto Mono", ui-monospace, monospace';
        sctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
        sctx.fillText(b.sub, b.x, b.y - b.h / 2 - 12);
      }
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The band starts under the hero's buttons (Hero.astro reserves the room).
    const ctas = hero.querySelector('.ctas');
    const below = ctas
      ? ctas.getBoundingClientRect().bottom - canvas.getBoundingClientRect().top + BAND_GAP
      : height - bandHeight(width);
    layout = buildLayout(width, height, Math.min(below, height - bandHeight(width) - 8));
    const area = (layout.world.x1 - layout.world.x0) * (layout.world.y1 - layout.world.y0);
    motes = Array.from({ length: Math.min(140, Math.floor(area / 3200)) }, () => spawnMote(false));
    packets = [];
    hovered = -1;
    drawStatic();
  }

  function update(dt: number) {
    t += dt * 0.00015;

    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const s = layout.sources[m.target];
      const dx = s.x - m.x;
      const dy = s.y - m.y;
      const dist = Math.hypot(dx, dy) || 1;
      // Gentle drift far away; the pull strengthens close to the source.
      const pull = 0.028 + Math.min(0.25, 6 / dist);
      const wander = field(m.x, m.y, t) * Math.min(1, dist / 160) * 0.018;
      m.px = m.x;
      m.py = m.y;
      m.x += ((dx / dist) * pull - (dy / dist) * wander) * dt;
      m.y += ((dy / dist) * pull + (dx / dist) * wander) * dt;
      m.age += dt;
      if (dist < 7) {
        emit(m.target);
        motes[i] = spawnMote(true);
      }
    }

    if (hovered >= 0 && (hoverTimer -= dt) <= 0) {
      emit(hovered);
      hoverTimer = 220;
    }

    for (let i = packets.length - 1; i >= 0; i--) {
      const p = packets[i];
      if (p.stage & 1) {
        if ((p.dwell -= dt) <= 0) p.stage++;
        continue;
      }
      p.d += PACKET_SPEED * dt;
      const path = pathOf(p);
      if (p.d < path.len) continue;
      if (p.stage === 6) {
        packets.splice(i, 1);
        continue;
      }
      // Arrived at a block: it lights up and holds the packet briefly.
      layout.blocks[p.stage >> 1].glow = 1;
      p.stage++;
      p.d = 0;
      p.dwell = 140 + rand() * 260;
    }

    const fade = Math.exp(-dt / 380);
    for (const b of layout.blocks) b.glow *= fade;
    for (const s of layout.sources) s.flash *= fade;
  }

  function draw() {
    ctx!.clearRect(0, 0, width, height);
    ctx!.drawImage(stat, 0, 0, width, height);

    // Records out in the world, streaking as they are pulled in.
    ctx!.lineWidth = 1.2;
    ctx!.lineCap = 'round';
    for (const m of motes) {
      ctx!.globalAlpha = Math.min(1, m.age / 900) * 0.4;
      ctx!.strokeStyle = m.color;
      ctx!.beginPath();
      ctx!.moveTo(m.px, m.py);
      ctx!.lineTo(m.x + (m.x - m.px) * 2, m.y + (m.y - m.py) * 2);
      ctx!.stroke();
    }

    ctx!.globalCompositeOperation = 'lighter';
    const raw = sprites.get(RAW)!;
    for (const [i, s] of layout.sources.entries()) {
      const f = Math.max(s.flash, i === hovered ? 0.8 : 0);
      if (f < 0.02) continue;
      ctx!.globalAlpha = f;
      ctx!.drawImage(raw, s.x - 16, s.y - 16);
    }
    for (const b of layout.blocks) {
      if (b.glow < 0.02) continue;
      const sp = sprites.get(b.color)!;
      ctx!.globalAlpha = b.glow * 0.5;
      ctx!.drawImage(sp, b.x - b.w * 0.9, b.y - b.h * 1.2, b.w * 1.8, b.h * 2.4);
    }

    for (const p of packets) {
      if (p.stage & 1) continue;
      const path = pathOf(p);
      const color = colorOf(p.stage);
      ctx!.strokeStyle = color;
      ctx!.lineWidth = 2;
      // Trail: short segments behind the head, fading out.
      const steps = 6;
      for (let k = 0; k < steps; k++) {
        const a = pointAt(path, p.d - (TRAIL * (k + 1)) / steps);
        const b = pointAt(path, p.d - (TRAIL * k) / steps);
        ctx!.globalAlpha = 0.55 * (1 - k / steps);
        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.stroke();
      }
      const head = pointAt(path, p.d);
      ctx!.globalAlpha = 1;
      ctx!.drawImage(sprites.get(color)!, head.x - 10, head.y - 10, 20, 20);
    }
    ctx!.globalCompositeOperation = 'source-over';
    ctx!.globalAlpha = 1;

    // Block names on top so the glow never washes them out.
    for (const b of layout.blocks) {
      if (b.glow < 0.05) continue;
      ctx!.globalAlpha = b.glow;
      roundRect(ctx!, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 4);
      ctx!.strokeStyle = b.color;
      ctx!.lineWidth = 1.2;
      ctx!.stroke();
    }
    ctx!.globalAlpha = 1;
  }

  resize();

  // Start mid-run, with packets already in the pipes.
  const warm = () => {
    for (let i = 0; i < 300; i++) update(16);
  };
  warm();
  // Web fonts move the buttons and change the canvas labels: lay out again once they load.
  document.fonts?.ready.then(() => {
    resize();
    warm();
    if (reduceMotion) draw();
  });

  if (reduceMotion) {
    draw();
    return;
  }

  // Hovering a source pulls a steady stream from it; clicking sends a burst.
  const nearestSource = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let found = -1;
    layout.sources.forEach((s, i) => {
      if (Math.hypot(s.x - x, s.y - y) < 26) found = i;
    });
    return found;
  };
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    hovered = nearestSource(e);
  });
  hero.addEventListener('pointerleave', () => (hovered = -1));
  hero.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a, button')) return;
    const i = nearestSource(e as PointerEvent);
    if (i >= 0) for (let k = 0; k < 5; k++) setTimeout(() => emit(i), k * 90);
  });

  let running = false;
  let frame = 0;
  let last = 0;
  function loop(now: number) {
    if (!running) return;
    // Clamp the step so a long pause doesn't fast-forward the scene.
    update(Math.min(48, now - last));
    last = now;
    draw();
    frame = requestAnimationFrame(loop);
  }
  function setRunning(on: boolean) {
    if (on === running) return;
    running = on;
    if (on) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    } else cancelAnimationFrame(frame);
  }

  let visible = true;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    setRunning(visible && !document.hidden);
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => setRunning(visible && !document.hidden));

  let resizeTimer: number | undefined;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    // Mobile browsers fire resize when the address bar hides; only reset on width changes.
    resizeTimer = window.setTimeout(() => {
      if (canvas.clientWidth === width) return;
      resize();
      warm();
    }, 150);
  });

  setRunning(true);
}
