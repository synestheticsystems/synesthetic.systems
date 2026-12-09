import { seededRand } from './filamentText';

export type Pt = [number, number];

export type IslandId = 'name' | 'email' | 'message' | 'send' | 'close';

export interface TessTriangle {
  a: Pt;
  b: Pt;
  c: Pt;
  centroid: Pt;
  area: number;
  island: IslandId;
  /** Idle flat-shaded mineral facet color */
  fillIdle: string;
  /** Active/focused/hovered flat-shaded facet color */
  fillActive: string;
  /** Sent confirmation viridian/emerald facet color */
  fillSent: string;
  strokeIdle: string;
  strokeActive: string;
  /** Ray direction angle for 360-degree all-directions off-screen launch */
  launchAngle: number;
  /** Extra off-screen distance beyond viewport edge */
  launchOvershoot: number;
  /** Initial rotation in radians before locking into place */
  launchSpin: number;
  /** Initial scale multiplier */
  launchScale: number;
  /** Normalized stagger offset 0..0.24 */
  stagger: number;
  /** Phase seed for keystroke / hover crystalline micro-response */
  ripplePhase: number;
}

export interface IslandBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TessellationMesh {
  width: number;
  height: number;
  triangles: TessTriangle[];
  bounds: Record<IslandId, IslandBounds>;
}

function triArea(a: Pt, b: Pt, c: Pt): number {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * 0.5;
}

function triCentroid(a: Pt, b: Pt, c: Pt): Pt {
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
}

interface RawShardTri {
  a: Pt;
  b: Pt;
  c: Pt;
  island: IslandId;
  accent?: boolean;
}

/**
 * Builds a freestanding, boldly faceted asymmetric multi-scale triangulated island
 * (water-tight inside the island, with sharp triangular prows, dorsal/ventral crests,
 * and zero straight rectangular borders).
 */
function buildTriangulatedIsland(
  island: IslandId,
  colX: number[],
  rowY: number[],
  prowLeft: number,
  prowRight: number,
  edgeJaggedY: number,
  edgeJaggedX: number,
  crestBias: number,
  splitPass0Prob: number,
  splitPass1Prob: number,
  rand: () => number,
): RawShardTri[] {
  const cols = colX.length - 1;
  const rows = rowY.length - 1;
  const minStepX = Math.min(...colX.slice(1).map((v, i) => v - colX[i]));
  const minStepY = Math.min(...rowY.slice(1).map((v, i) => v - rowY[i]));
  const intJitterX = minStepX * 0.30;
  const intJitterY = minStepY * 0.28;

  const grid: Pt[][] = [];
  for (let r = 0; r <= rows; r++) {
    const rowPts: Pt[] = [];
    const vNorm = r / rows;
    // Asymmetric crystal flank profile: skew peak away from 0.5 on multi-row islands
    // so multi-row vessels (`message`) have bold diagonal triangular flanks instead of vertical sides!
    const leftPeakV = rows >= 3 ? 0.34 : 0.50;
    const rightPeakV = rows >= 3 ? 0.66 : 0.50;
    const leftOut = Math.max(0, 1 - Math.abs(vNorm - leftPeakV) / Math.max(leftPeakV, 1 - leftPeakV));
    const rightOut = Math.max(0, 1 - Math.abs(vNorm - rightPeakV) / Math.max(rightPeakV, 1 - rightPeakV));
    for (let c = 0; c <= cols; c++) {
      const uNorm = c / cols;
      let x = colX[c];
      let y = rowY[r];
      const onLeft = c === 0;
      const onRight = c === cols;
      const onTop = r === 0;
      const onBottom = r === rows;

      if (onLeft) {
        const staggerJag = rows >= 3 ? (r % 2 === 1 ? -5.5 : 4.5) : 0;
        x -= leftOut * prowLeft - (1 - leftOut) * (prowLeft * 0.56) + staggerJag + (rand() - 0.5) * edgeJaggedX;
      } else if (onRight) {
        const staggerJag = rows >= 3 ? (r % 2 === 0 ? 5.5 : -4.5) : 0;
        x += rightOut * prowRight - (1 - rightOut) * (prowRight * 0.54) + staggerJag + (rand() - 0.5) * edgeJaggedX;
      } else {
        x += (rand() - 0.5) * 2 * intJitterX;
      }

      // Macro asymmetric dorsal/ventral ridge so no island ever reads as a horizontal bar
      const ridgeArch = Math.sin(uNorm * Math.PI) * (1 + 0.45 * Math.cos((uNorm - crestBias) * Math.PI * 2));

      if (onTop) {
        const tooth = (c % 2 === 1 ? -1 : 0.72) * edgeJaggedY;
        const cornerChamfer = (onLeft || onRight) ? edgeJaggedY * 0.85 : 0;
        y += tooth - ridgeArch * edgeJaggedY * 0.65 + cornerChamfer + (rand() - 0.5) * edgeJaggedY * 0.65;
      } else if (onBottom) {
        const tooth = (c % 2 === 0 ? 1 : -0.68) * edgeJaggedY;
        const cornerChamfer = (onLeft || onRight) ? -edgeJaggedY * 0.85 : 0;
        y += tooth + ridgeArch * edgeJaggedY * 0.60 + cornerChamfer + (rand() - 0.5) * edgeJaggedY * 0.65;
      } else {
        y += (rand() - 0.5) * 2 * intJitterY;
      }

      rowPts.push([x, y]);
    }
    grid.push(rowPts);
  }

  let tris: RawShardTri[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p00 = grid[r][c];
      const p10 = grid[r][c + 1];
      const p01 = grid[r + 1][c];
      const p11 = grid[r + 1][c + 1];
      if ((r + c + (rand() > 0.5 ? 1 : 0)) % 2 === 0) {
        tris.push({ a: p00, b: p10, c: p11, island }, { a: p00, b: p11, c: p01, island });
      } else {
        tris.push({ a: p00, b: p10, c: p01, island }, { a: p10, b: p11, c: p01, island });
      }
    }
  }

  // Conformal 1-to-3 interior subdivisions preserve outer edges 100% water-tight
  // while pairing broad unsplit plates directly against tight crystal splinters!
  const subdivide = (list: RawShardTri[], prob: number, minArea: number): RawShardTri[] => {
    const next: RawShardTri[] = [];
    for (const item of list) {
      const area = triArea(item.a, item.b, item.c);
      // Leave ~42% of the biggest broad triangles unsplit for dramatic scale contrast
      if (area > 2200 && rand() < 0.44) {
        next.push(item);
        continue;
      }
      if (area > minArea && rand() < prob) {
        const wA = 0.20 + rand() * 0.36;
        const wB = 0.20 + rand() * 0.36;
        const wC = Math.max(0.16, 1 - wA - wB);
        const s = wA + wB + wC;
        const p: Pt = [
          (item.a[0] * wA + item.b[0] * wB + item.c[0] * wC) / s,
          (item.a[1] * wA + item.b[1] * wB + item.c[1] * wC) / s,
        ];
        next.push(
          { a: item.a, b: item.b, c: p, island },
          { a: item.b, b: item.c, c: p, island },
          { a: item.c, b: item.a, c: p, island },
        );
      } else {
        next.push(item);
      }
    }
    return next;
  };

  tris = subdivide(tris, splitPass0Prob, 420);
  if (splitPass1Prob > 0) {
    tris = subdivide(tris, splitPass1Prob, 290);
  }
  return tris;
}

/**
 * Builds the freestanding 8-triangle origami fractured-cross (`×`) close star—
 * zero font glyphs, 100% pure triangles!
 */
function buildCloseStar(cx: number, cy: number, outerR: number, rand: () => number): RawShardTri[] {
  const tris: RawShardTri[] = [];
  const angles = [
    Math.PI * 0.25,
    Math.PI * 0.75,
    Math.PI * 1.25,
    Math.PI * 1.75,
  ];
  for (let i = 0; i < 4; i++) {
    const ang = angles[i] + (rand() - 0.5) * 0.08;
    const perp = ang + Math.PI * 0.5;
    const innerDist = 2.4;
    const tipDist = outerR * (0.92 + rand() * 0.18);
    const shoulderDist = outerR * 0.42;
    const halfWidth = outerR * 0.24;

    const root: Pt = [cx + Math.cos(ang) * innerDist, cy + Math.sin(ang) * innerDist];
    const tip: Pt = [cx + Math.cos(ang) * tipDist, cy + Math.sin(ang) * tipDist];
    const leftFlank: Pt = [
      cx + Math.cos(ang) * shoulderDist + Math.cos(perp) * halfWidth,
      cy + Math.sin(ang) * shoulderDist + Math.sin(perp) * halfWidth,
    ];
    const rightFlank: Pt = [
      cx + Math.cos(ang) * shoulderDist - Math.cos(perp) * halfWidth,
      cy + Math.sin(ang) * shoulderDist - Math.sin(perp) * halfWidth,
    ];

    tris.push(
      { a: root, b: leftFlank, c: tip, island: 'close', accent: true },
      { a: root, b: tip, c: rightFlank, island: 'close', accent: false },
    );
  }
  return tris;
}

/**
 * Builds the freestanding swept swallowtail delta-wing `send` polyhedron out of warm
 * terracotta/ochre triangles tapering to an eastern dart apex—zero rectangular boxes!
 */
function buildSendWing(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  rand: () => number,
): RawShardTri[] {
  const w = x1 - x0;
  const h = y1 - y0;
  const midY = y0 + h * 0.50;

  // Swallowtail western fins + faceted dorsal/ventral fuselage tapering to a sharp eastern delta apex
  const tailTopTip: Pt = [x0 - w * 0.02, y0 + h * 0.04];
  const tailNotch: Pt = [x0 + w * 0.11, midY + (rand() - 0.5) * 3];
  const tailBotTip: Pt = [x0 + w * 0.01, y0 + h * 0.96];

  const top1: Pt = [x0 + w * 0.25, y0 - h * 0.04];
  const top2: Pt = [x0 + w * 0.54, y0 + h * 0.05];
  const top3: Pt = [x0 + w * 0.80, y0 + h * 0.17];

  const mid1: Pt = [x0 + w * 0.30, midY - h * 0.06];
  const mid2: Pt = [x0 + w * 0.57, midY + h * 0.05];
  const mid3: Pt = [x0 + w * 0.77, midY - h * 0.02];

  const bot1: Pt = [x0 + w * 0.27, y0 + h * 1.03];
  const bot2: Pt = [x0 + w * 0.55, y0 + h * 0.94];
  const bot3: Pt = [x0 + w * 0.80, y0 + h * 0.83];

  const noseApex: Pt = [x1 + w * 0.04, midY];

  let tris: RawShardTri[] = [
    // Swallowtail fins
    { a: tailTopTip, b: top1, c: tailNotch, island: 'send' },
    { a: top1, b: mid1, c: tailNotch, island: 'send' },
    { a: tailNotch, b: mid1, c: bot1, island: 'send' },
    { a: tailNotch, b: bot1, c: tailBotTip, island: 'send' },
    // Mid wing fuselage
    { a: top1, b: top2, c: mid1, island: 'send' },
    { a: top2, b: mid2, c: mid1, island: 'send' },
    { a: mid1, b: mid2, c: bot1, island: 'send' },
    { a: mid2, b: bot2, c: bot1, island: 'send' },
    // Forward wing taper
    { a: top2, b: top3, c: mid2, island: 'send' },
    { a: top3, b: mid3, c: mid2, island: 'send' },
    { a: mid2, b: mid3, c: bot2, island: 'send' },
    { a: mid3, b: bot3, c: bot2, island: 'send' },
    // Eastern delta nose cone
    { a: top3, b: noseApex, c: mid3, island: 'send' },
    { a: mid3, b: noseApex, c: bot3, island: 'send' },
  ];

  // Subdivide select wing plates for crisp multi-scale crystalline facets
  const next: RawShardTri[] = [];
  for (const item of tris) {
    const area = triArea(item.a, item.b, item.c);
    if (area > 420 && rand() < 0.58) {
      const wA = 0.22 + rand() * 0.34;
      const wB = 0.22 + rand() * 0.34;
      const wC = Math.max(0.18, 1 - wA - wB);
      const s = wA + wB + wC;
      const p: Pt = [
        (item.a[0] * wA + item.b[0] * wB + item.c[0] * wC) / s,
        (item.a[1] * wA + item.b[1] * wB + item.c[1] * wC) / s,
      ];
      next.push(
        { a: item.a, b: item.b, c: p, island: 'send' },
        { a: item.b, b: item.c, c: p, island: 'send' },
        { a: item.c, b: item.a, c: p, island: 'send' },
      );
    } else {
      next.push(item);
    }
  }
  tris = next;

  // Embedded 3-triangle bright ivory-gold directional dart prism near the nose
  const gx = x0 + w * 0.835;
  const gy = midY;
  const dTop: Pt = [gx - 7.5, gy - 6.2];
  const dMid: Pt = [gx - 3.6, gy];
  const dBot: Pt = [gx - 7.5, gy + 6.2];
  const dApex: Pt = [gx + 8.5, gy];
  const dRidge: Pt = [gx - 1.0, gy - 2.3];

  tris.push(
    { a: dTop, b: dRidge, c: dMid, island: 'send', accent: true },
    { a: dRidge, b: dApex, c: dMid, island: 'send', accent: true },
    { a: dMid, b: dApex, c: dBot, island: 'send', accent: true },
  );

  return tris;
}

/**
 * Constructs the entire contact form SOLELY from 5 freestanding, non-rectangular
 * triangulated sculptures separated by open WebGPU negative-space rifts (zero
 * background card, zero CSS borders, zero rectangular boxes!).
 */
export function buildContactTessellation(width: number, height: number, seed = 0x7c3a91): TessellationMesh {
  const rand = seededRand(seed);

  // 1. Freestanding `close` fractured-cross star (upper-right, separated across an open rift)
  const closeCx = width * 0.935;
  const closeCy = height * 0.088;
  const closeR = Math.min(20, width * 0.050);
  const closeTris = buildCloseStar(closeCx, closeCy, closeR, rand);

  // 2. Freestanding `name` cantilevered crystal shard (top-left/center, open space before close star)
  const nameTris = buildTriangulatedIsland(
    'name',
    [width * 0.13, width * 0.28, width * 0.48, width * 0.67, width * 0.81],
    [height * 0.028, height * 0.092, height * 0.156],
    22,
    18,
    5.4,
    5,
    0.34,
    0.54,
    0.20,
    rand,
  );

  // --- Wide Open WebGPU Negative-Space Rift 1: y in [0.156 .. 0.246] * height (~39px nominal) ---

  // 3. Freestanding `email` cantilevered crystal shard (juts further left & right than `name`)
  const emailTris = buildTriangulatedIsland(
    'email',
    [width * 0.045, width * 0.21, width * 0.44, width * 0.67, width * 0.83, width * 0.945],
    [height * 0.246, height * 0.310, height * 0.374],
    20,
    19,
    5.6,
    5,
    0.66,
    0.52,
    0.20,
    rand,
  );

  // --- Wide Open WebGPU Negative-Space Rift 2: y in [0.374 .. 0.462] * height (~38px nominal) ---

  // 4. Freestanding `message` asymmetric multi-scale crystal vessel
  const messageTris = buildTriangulatedIsland(
    'message',
    [width * 0.072, width * 0.23, width * 0.47, width * 0.74, width * 0.88, width * 0.955],
    [height * 0.462, height * 0.560, height * 0.670, height * 0.768],
    26,
    22,
    6.8,
    6.0,
    0.42,
    0.56,
    0.28,
    rand,
  );

  // --- Wide Open WebGPU Negative-Space Rift 3: y in [0.768 .. 0.856] * height (~38px nominal) ---

  // 5. Freestanding `send` swept swallowtail terracotta delta wing (lower-right; lower-left stays open space!)
  const sendTris = buildSendWing(width * 0.44, width * 0.96, height * 0.856, height * 0.980, rand);

  const allRaw: RawShardTri[] = [
    ...nameTris,
    ...emailTris,
    ...messageTris,
    ...sendTris,
    ...closeTris,
  ];

  const islandBounds: Record<IslandId, IslandBounds> = {
    close: {
      left: closeCx - closeR - 6,
      top: closeCy - closeR - 6,
      width: (closeR + 6) * 2,
      height: (closeR + 6) * 2,
    },
    name: {
      left: width * 0.148,
      top: height * 0.040,
      width: width * 0.635,
      height: height * 0.104,
    },
    email: {
      left: width * 0.082,
      top: height * 0.258,
      width: width * 0.835,
      height: height * 0.104,
    },
    message: {
      left: width * 0.098,
      top: height * 0.484,
      width: width * 0.825,
      height: height * 0.264,
    },
    send: {
      left: width * 0.43,
      top: height * 0.850,
      width: width * 0.55,
      height: height * 0.136,
    },
  };

  const triangles: TessTriangle[] = allRaw.map((item, idx) => {
    const { a, b, c, island, accent } = item;
    const centroid = triCentroid(a, b, c);
    const area = triArea(a, b, c);
    const [gx, gy] = centroid;
    const nx = gx / width;
    const ny = gy / height;

    // Crisp 3D origami / mineral plane shading: dihedral parity fold + random normal tilt
    // guarantees adjacent triangles never merge into a flat dark patch!
    const keyLight = (1 - nx) * 0.50 + (1 - ny) * 0.50;
    const rimWarm = nx * 0.55 + ny * 0.45;
    const dihedralFold = ((idx % 3) - 1) * 0.24;
    const facetTilt = (rand() - 0.5) * 0.92 + dihedralFold;
    const shade = Math.max(0, Math.min(1, keyLight * 0.50 + 0.36 + facetTilt * 0.54));
    // ~18% of facets catch a crisp specular ridge highlight
    const glint = shade > 0.76 ? (shade - 0.76) * 1.45 : 0;

    let fillIdle: string;
    let fillActive: string;
    let fillSent: string;
    let strokeIdle: string;
    let strokeActive: string;

    if (island === 'send') {
      if (accent) {
        const v = Math.round(236 + shade * 18);
        fillIdle = `rgba(${v},${Math.round(v - 16)},${Math.round(v - 42)},0.97)`;
        fillActive = 'rgba(255,252,244,0.99)';
        fillSent = 'rgba(228,255,244,0.98)';
        strokeIdle = 'rgba(255,246,232,0.65)';
        strokeActive = 'rgba(255,255,255,0.88)';
      } else {
        const r = Math.round(142 + shade * 92 + glint * 24);
        const g = Math.round(52 + shade * 74 + glint * 22 + (rand() - 0.5) * 16);
        const bl = Math.round(42 + shade * 34 + glint * 14);
        fillIdle = `rgba(${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, bl)},0.94)`;
        fillActive = `rgba(${Math.min(255, r + 24)},${Math.min(255, g + 26)},${Math.min(255, bl + 18)},0.97)`;
        fillSent = `rgba(${Math.round(32 + shade * 42)},${Math.round(144 + shade * 68)},${Math.round(110 + shade * 48)},0.95)`;
        strokeIdle = 'rgba(255,216,188,0.42)';
        strokeActive = 'rgba(255,240,220,0.68)';
      }
    } else if (island === 'close') {
      const r = Math.round((accent ? 76 : 36) + shade * 48);
      const g = Math.round((accent ? 58 : 30) + shade * 38);
      const bl = Math.round((accent ? 110 : 58) + shade * 56);
      fillIdle = `rgba(${r},${g},${bl},0.95)`;
      fillActive = `rgba(${Math.min(255, r + 118)},${Math.min(255, g + 38)},${Math.max(50, bl - 10)},0.97)`;
      fillSent = fillIdle;
      strokeIdle = 'rgba(228,210,255,0.48)';
      strokeActive = 'rgba(255,218,200,0.78)';
    } else {
      // `name`, `email`, and `message` crystal shards: dramatic 3D mineral obsidian / indigo / amethyst / rose-rim planes
      // spanning luminance ~13..82 so every single triangle facet pops visually while white text stays crisp!
      const islandHue = island === 'name' ? -4 : (island === 'email' ? 4 : 0);
      const warmBounce = Math.round(rimWarm * shade * 12);
      const r = Math.min(255, Math.round(13 + shade * 44 + glint * 34 + warmBounce + islandHue));
      const g = Math.min(255, Math.round(13 + shade * 40 + glint * 30 + (island === 'name' ? 3 : 0)));
      const bl = Math.min(255, Math.round(23 + shade * 64 + glint * 42 + Math.abs(islandHue)));
      fillIdle = `rgba(${r},${g},${bl},0.91)`;

      // Focused / hovered crystal state illuminates the island's triangles into vibrant mineral glacier-teal & amethyst
      const ar = Math.min(255, Math.round(18 + shade * 40 + glint * 28));
      const ag = Math.min(255, Math.round(36 + shade * 62 + glint * 34));
      const ab = Math.min(255, Math.round(54 + shade * 78 + glint * 36));
      fillActive = `rgba(${ar},${ag},${ab},0.95)`;

      const sr = Math.round(14 + shade * 28);
      const sg = Math.round(42 + shade * 56);
      const sb = Math.round(38 + shade * 46);
      fillSent = `rgba(${sr},${sg},${sb},0.94)`;

      strokeIdle = 'rgba(212,198,252,0.34)';
      strokeActive = 'rgba(144,234,238,0.62)';
    }

    const launchAngle = idx * 2.39996323 + (rand() - 0.5) * 0.28;
    const sizeNorm = Math.min(1, Math.sqrt(area) / 70);

    return {
      a,
      b,
      c,
      centroid,
      area,
      island,
      fillIdle,
      fillActive,
      fillSent,
      strokeIdle,
      strokeActive,
      launchAngle,
      launchOvershoot: 140 + rand() * 360,
      launchSpin: (rand() - 0.5) * Math.PI * 2.4,
      launchScale: 0.52 + rand() * 0.78,
      stagger: (1 - sizeNorm) * 0.14 + rand() * 0.12,
      ripplePhase: rand() * Math.PI * 2,
    };
  });

  return {
    width,
    height,
    triangles,
    bounds: islandBounds,
  };
}
