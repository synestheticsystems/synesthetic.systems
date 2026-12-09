export interface WordmarkStrand {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  color: string;
  alpha: number;
  width: number;
  phase: number;
  band: number;
}

export interface PuffStrand {
  /** Endpoints and quadratic control point centered around word ink centroid (0, 0) */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  /** Strand midpoint relative to word center (0, 0) */
  mx: number;
  my: number;
  /** Outward 360-degree radial puff unit vector from center */
  rx: number;
  ry: number;
  /** Aerodynamic radial dispersion multiplier */
  drift: number;
  /** Perpendicular eddy curl factor */
  curl: number;
  /** Gentle angular unravel speed as the puff disperses */
  spin: number;
  hueT: number;
  alpha: number;
  width: number;
  phase: number;
}

export interface PuffWordGeometry {
  text: string;
  fontSize: number;
  halfW: number;
  halfH: number;
  strands: PuffStrand[];
}

const PALETTE: readonly [number, number, number][] = [
  [164, 88, 255],
  [242, 92, 176],
  [84, 152, 255],
  [72, 232, 236],
  [184, 228, 92],
  [255, 176, 82],
];

export function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashTextSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

export function spectralCss(t: number): string {
  const scaled = (((t * 5.2) % 6) + 6) % 6;
  const i0 = Math.floor(scaled);
  const i1 = (i0 + 1) % 6;
  const frac = scaled - i0;
  const a = PALETTE[i0];
  const b = PALETTE[i1];
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  return `rgb(${r},${g},${bl})`;
}

// Precomputed 256-entry full 6-stop spectral cycle LUT for zero-allocation animation frames
const SPECTRAL_LUT: readonly string[] = Array.from({ length: 256 }, (_, idx) => {
  const scaled = (idx / 256) * 6;
  const i0 = Math.floor(scaled) % 6;
  const i1 = (i0 + 1) % 6;
  const frac = scaled - Math.floor(scaled);
  const a = PALETTE[i0];
  const b = PALETTE[i1];
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  return `rgb(${r},${g},${bl})`;
});

export function spectralLutCss(t: number): string {
  const cycle = (((t * (5.2 / 6)) % 1) + 1) % 1;
  return SPECTRAL_LUT[Math.floor(cycle * 256) & 255];
}

interface RawFittedCurve {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  mx: number;
  my: number;
}

function fitMaskFilamentCurves(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  fontSize: number,
  nodeCap: number,
  nodeFloor: number,
  rand: () => number,
): { curves: RawFittedCurve[]; minX: number; maxX: number; minY: number; maxY: number } {
  const alphaAt = (x: number, y: number): number => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return 0;
    return pixels[(iy * width + ix) * 4 + 3] / 255;
  };

  const points: [number, number][] = [];
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 96) {
        points.push([x, y]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (points.length < 20) {
    return { curves: [], minX: 0, maxX: width, minY: 0, maxY: height };
  }

  // Bucket interior stroke points into a tight spatial grid to link true stroke-local neighbors
  const cellSize = Math.max(8, Math.round(fontSize * 0.29));
  const grid = new Map<string, number[]>();
  const nodeCount = Math.min(nodeCap, Math.max(nodeFloor, Math.round(points.length * (nodeCap > 1000 ? 0.45 : 0.48))));
  const nodes: [number, number][] = [];

  for (let i = 0; i < nodeCount; i++) {
    const pt = points[Math.floor(rand() * points.length)];
    const nx = pt[0] + (rand() - 0.5) * 0.7;
    const ny = pt[1] + (rand() - 0.5) * 0.7;
    nodes.push([nx, ny]);
    const key = `${Math.floor(nx / cellSize)},${Math.floor(ny / cellSize)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(i);
    else grid.set(key, [i]);
  }

  const scoreCurve = (ax: number, ay: number, cx: number, cy: number, bx: number, by: number): number => {
    let minA = 1;
    let sumA = 0;
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const s = 1 - t;
      const px = s * s * ax + 2 * s * t * cx + t * t * bx;
      const py = s * s * ay + 2 * s * t * cy + t * t * by;
      const a = alphaAt(px, py);
      if (a < minA) minA = a;
      sumA += a;
    }
    // Reject any chord that jumps across empty air between letters or across counters
    if (minA < 0.22) return 0;
    return sumA / 5;
  };

  const curves: RawFittedCurve[] = [];
  const seen = new Set<number>();
  const minLen = fontSize * 0.13;
  const maxLen = fontSize * 0.36;

  for (let i = 0; i < nodes.length; i++) {
    const [ax, ay] = nodes[i];
    const gx = Math.floor(ax / cellSize);
    const gy = Math.floor(ay / cellSize);
    const candidates: number[] = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const b = grid.get(`${gx + dx},${gy + dy}`);
        if (b) candidates.push(...b);
      }
    }

    let links = 0;
    for (let attempt = 0; attempt < Math.min(24, candidates.length) && links < 2; attempt++) {
      const j = candidates[Math.floor(rand() * candidates.length)];
      if (j === i) continue;
      const pairKey = Math.min(i, j) * nodeCount + Math.max(i, j);
      if (seen.has(pairKey)) continue;

      const [bx, by] = nodes[j];
      const d = Math.hypot(bx - ax, by - ay);
      if (d < minLen || d > maxLen) continue;

      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      const nx = -(by - ay) / d;
      const ny = (bx - ax) / d;
      let bestBend = 0;
      let bestScore = 0;
      for (const bend of [-0.36, -0.18, 0, 0.18, 0.36]) {
        const score = scoreCurve(ax, ay, mx + nx * d * bend, my + ny * d * bend, bx, by);
        if (score > bestScore) {
          bestScore = score;
          bestBend = bend;
        }
      }
      if (bestScore < 0.42) continue;

      seen.add(pairKey);
      curves.push({
        ax,
        ay,
        bx,
        by,
        cx: mx + nx * d * bestBend,
        cy: my + ny * d * bestBend,
        mx,
        my,
      });
      links++;
    }
  }

  return { curves, minX, maxX, minY, maxY };
}

/**
 * Builds the upper-left corner `synesthetic systems` filament weave.
 */
export function buildWordmarkStrands(width: number, height: number, stacked: boolean): WordmarkStrand[] {
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const fontSize = stacked ? 28 : 34;
  ctx.font = `250 ${fontSize}px "Inter Variable", system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  const padX = 10;
  const padY = 10;
  const lines = stacked ? ['synesthetic', 'systems'] : ['synesthetic systems'];
  lines.forEach((line, i) => ctx.fillText(line, padX, padY + i * fontSize * 1.2));

  const pixels = ctx.getImageData(0, 0, width, height).data;
  const rand = seededRand(0x51a7e2);
  const { curves } = fitMaskFilamentCurves(pixels, width, height, fontSize, 920, 460, rand);
  const textW = Math.max(120, ctx.measureText(lines[0]).width);

  return curves.map(c => {
    const hueT = (c.mx - padX) / textW + (rand() - 0.5) * 0.04;
    return {
      ax: c.ax,
      ay: c.ay,
      bx: c.bx,
      by: c.by,
      cx: c.cx,
      cy: c.cy,
      color: spectralCss(hueT),
      alpha: 0.28 + rand() * 0.36,
      width: 0.45 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      band: ((c.ay * 0.09) % 1 + 1) % 1,
    };
  });
}

/**
 * Builds a single-line luminous-thread link word weave (`ankurah`, `tay`, `koinon group`)
 * using the exact same `Inter Variable` 250 quadratic-Bezier strand algorithm as the wordmark.
 */
export function buildLinkWordStrands(
  rawText: string,
  fontSize: number,
  hueOffset = 0,
): { width: number; height: number; strands: WordmarkStrand[] } {
  const text = rawText.trim().toLowerCase();
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  const fontSpec = `250 ${fontSize}px "Inter Variable", system-ui, sans-serif`;
  if (!measureCtx || !text) {
    return { width: 80, height: 38, strands: [] };
  }
  measureCtx.font = fontSpec;
  const textW = Math.max(28, Math.ceil(measureCtx.measureText(text).width));
  const padX = 10;
  const padY = 8;
  const width = textW + padX * 2;
  const height = Math.ceil(fontSize * 1.35) + padY * 2;

  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { width, height, strands: [] };

  ctx.font = fontSpec;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, padX, padY);

  const pixels = ctx.getImageData(0, 0, width, height).data;
  const rand = seededRand(hashTextSeed(text) ^ 0x51a7e2);
  const { curves } = fitMaskFilamentCurves(pixels, width, height, fontSize, 560, 180, rand);

  const strands: WordmarkStrand[] = curves.map(c => {
    const hueT = hueOffset + (c.mx - padX) / Math.max(70, textW) * 0.72 + (rand() - 0.5) * 0.05;
    return {
      ax: c.ax,
      ay: c.ay,
      bx: c.bx,
      by: c.by,
      cx: c.cx,
      cy: c.cy,
      color: spectralCss(hueT),
      alpha: 0.32 + rand() * 0.38,
      width: 0.48 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      band: ((c.ay * 0.09) % 1 + 1) % 1,
    };
  });

  return { width, height, strands };
}

/**
 * Builds centered stroke-fitted spectral filament geometry for a spoken word
 * using the exact same `Inter Variable` 250 quadratic-Bezier strand weave as
 * the corner wordmark, enriched with 360-degree radial outward puff vectors.
 */
export function buildPuffWordGeometry(rawText: string, fontSize: number, seed?: number): PuffWordGeometry {
  const text = rawText.trim().toLowerCase();
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx || !text) {
    return { text, fontSize, halfW: 60, halfH: 20, strands: [] };
  }

  const fontSpec = `250 ${fontSize}px "Inter Variable", system-ui, sans-serif`;
  measureCtx.font = fontSpec;
  const textW = Math.max(40, Math.ceil(measureCtx.measureText(text).width));
  const padX = Math.max(12, Math.ceil(fontSize * 0.45));
  const padY = Math.max(12, Math.ceil(fontSize * 0.45));
  const width = textW + padX * 2;
  const height = Math.ceil(fontSize * 1.45) + padY * 2;

  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { text, fontSize, halfW: textW * 0.5, halfH: fontSize * 0.5, strands: [] };
  }

  ctx.font = fontSpec;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, padX, padY);

  const pixels = ctx.getImageData(0, 0, width, height).data;
  const rand = seededRand((seed ?? hashTextSeed(text)) ^ 0x51a7e2);
  const { curves, minX, maxX, minY, maxY } = fitMaskFilamentCurves(
    pixels,
    width,
    height,
    fontSize,
    1200,
    340,
    rand,
  );

  const ox = (minX + maxX) * 0.5;
  const oy = (minY + maxY) * 0.5;
  const halfW = Math.max(24, (maxX - minX) * 0.5);
  const halfH = Math.max(12, (maxY - minY) * 0.5);

  const strands: PuffStrand[] = curves.map(c => {
    const ax = c.ax - ox;
    const ay = c.ay - oy;
    const bx = c.bx - ox;
    const by = c.by - oy;
    const cx = c.cx - ox;
    const cy = c.cy - oy;
    const mx = c.mx - ox;
    const my = c.my - oy;

    // Elliptically normalized outward angle so top/bottom/left/right strokes
    // puff radially outward across all 360 degrees from screen center
    const ex = mx / halfW;
    const ey = my / halfH;
    const eLen = Math.hypot(ex, ey);
    const baseAngle = eLen > 0.03
      ? Math.atan2(ey * 0.72 + (my / halfW) * 0.28, ex)
      : rand() * Math.PI * 2;
    const angle = baseAngle + (rand() - 0.5) * 0.52;
    const shell = Math.min(1.25, eLen);

    return {
      ax,
      ay,
      bx,
      by,
      cx,
      cy,
      mx,
      my,
      rx: Math.cos(angle),
      ry: Math.sin(angle),
      drift: (0.52 + 0.38 * shell) * (0.72 + rand() * 0.62),
      curl: (rand() - 0.5) * 1.45,
      spin: (rand() - 0.5) * 1.75,
      hueT: (c.mx - padX) / Math.max(80, textW) + (rand() - 0.5) * 0.04,
      alpha: 0.30 + rand() * 0.36,
      width: 0.52 + rand() * 0.60,
      phase: rand() * Math.PI * 2,
    };
  });

  return { text, fontSize, halfW, halfH, strands };
}

export interface DrawPuffOptions {
  centerX: number;
  centerY: number;
  /** Normalized puff lifetime 0..1 */
  progress: number;
  timeSec: number;
  /** Live acoustic energy 0..1 */
  energy: number;
  hueShift: number;
  puffRadius: number;
  reducedMotion: boolean;
}

/**
 * Renders one frame of a very, very faint spoken-word filament puff expanding
 * and dispersing radially outward from `(centerX, centerY)`.
 */
export function drawPuffWordFrame(
  ctx: CanvasRenderingContext2D,
  geom: PuffWordGeometry,
  opts: DrawPuffOptions,
): void {
  const p = opts.progress;
  if (p <= 0 || p >= 1 || geom.strands.length === 0) return;

  // Soft inhalation arrival (0..0.14), ~1s ghostly readable plateau while the word
  // is spoken, then a long, airy outward filament dissolve (0.30..1.0)
  const u = Math.min(1, p / 0.14);
  const fadeIn = u * u * (3 - 2 * u);
  const v = Math.max(0, (p - 0.28) / 0.72);
  const fadeOut = Math.pow(1 - v, 1.95);
  const env = fadeIn * fadeOut;

  // Calibrated genuinely faint & ghostly (~25-30% of the corner wordmark) yet
  // clearly perceptible in the central fovea over active Music · Haze visuals
  const energy = Math.max(0, Math.min(1, opts.energy));
  const prom = env * (0.092 + energy * 0.036);
  if (prom < 0.004) return;

  const fastArrival = 1 - Math.pow(1 - Math.min(1, p / 0.32), 2.4);
  const outwardGlide = Math.pow(p, 1.38);
  const scale = opts.reducedMotion
    ? 0.96 + p * 0.08
    : 0.44 + 0.54 * fastArrival + 0.84 * outwardGlide;

  // Coheres as it puffs out from center, softly loosening into 360-degree drifting filaments
  const billow = opts.reducedMotion
    ? 0
    : Math.pow(Math.max(0, (p - 0.10) / 0.90), 1.42);

  const motionScale = opts.reducedMotion ? 0 : 1;
  const micro = motionScale * (0.35 + energy * 0.95);
  const t = opts.timeSec;
  const { centerX, centerY, puffRadius, hueShift } = opts;

  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  const strands = geom.strands;
  for (let i = 0; i < strands.length; i++) {
    const s = strands[i];
    const alpha = s.alpha * prom;
    if (alpha < 0.0038) continue;

    const radialDist = billow * puffRadius * s.drift;
    const eddyDist = billow * puffRadius * 0.22 * s.curl;
    const dx = s.rx * radialDist - s.ry * eddyDist;
    const dy = s.ry * radialDist + s.rx * eddyDist;

    const jx = Math.sin(t * 2.1 + s.phase) * micro * 0.62;
    const jy = Math.cos(t * 1.7 + s.phase * 1.3) * micro * 0.52;

    const mxWorld = centerX + s.mx * scale + dx;
    const myWorld = centerY + s.my * scale + dy;

    const theta = billow * s.spin * 0.85;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const strandStretch = scale * (1 - billow * 0.12);

    const daX = (s.ax - s.mx) * strandStretch;
    const daY = (s.ay - s.my) * strandStretch;
    const dcX = (s.cx - s.mx) * strandStretch;
    const dcY = (s.cy - s.my) * strandStretch;
    const dbX = (s.bx - s.mx) * strandStretch;
    const dbY = (s.by - s.my) * strandStretch;

    const ax = mxWorld + (daX * cosT - daY * sinT) + jx;
    const ay = myWorld + (daX * sinT + daY * cosT) + jy;
    const cx = mxWorld + (dcX * cosT - dcY * sinT) + jx * 1.25;
    const cy = myWorld + (dcX * sinT + dcY * cosT) - jy * 1.05;
    const bx = mxWorld + (dbX * cosT - dbY * sinT) - jx * 0.55;
    const by = myWorld + (dbX * sinT + dbY * cosT) + jy * 0.75;

    ctx.strokeStyle = spectralLutCss(s.hueT + hueShift);
    ctx.lineWidth = s.width;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx, cy, bx, by);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
