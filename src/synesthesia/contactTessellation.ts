import { seededRand } from './filamentText';

export type Pt = [number, number];

export type IslandId = 'frame' | 'name' | 'email' | 'message' | 'send' | 'close';
export type InteractiveIslandId = Exclude<IslandId, 'frame'>;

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
  /** Normalized stagger offset 0..0.26 */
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
  bounds: Record<InteractiveIslandId, IslandBounds>;
}

function triArea(a: Pt, b: Pt, c: Pt): number {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * 0.5;
}

function triCentroid(a: Pt, b: Pt, c: Pt): Pt {
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
}

interface RawTri {
  a: Pt;
  b: Pt;
  c: Pt;
  island: IslandId;
  accent?: boolean;
  /** Optional rim bevel bias (-1 shadow lip, +1 lit lip) */
  rimBias?: number;
}

/**
 * Water-tight 20-triangle origami `×` close button inlay inside exact quad `(tl, tr, br, bl)`.
 * Uses only `(tl, tr, br, bl)` on its outer perimeter so it plugs into the master grid
 * with zero cracks and zero T-junctions.
 */
function buildWatertightCloseCell(tl: Pt, tr: Pt, br: Pt, bl: Pt): RawTri[] {
  const cx = (tl[0] + tr[0] + br[0] + bl[0]) * 0.25;
  const cy = (tl[1] + tr[1] + br[1] + bl[1]) * 0.25;
  const cellW = Math.min(tr[0] - tl[0], br[0] - bl[0]);
  const cellH = Math.min(bl[1] - tl[1], br[1] - tr[1]);
  const half = Math.min(cellW, cellH) * 0.275;
  const pinch = half * 0.31;

  const iTL: Pt = [cx - half, cy - half];
  const iTR: Pt = [cx + half, cy - half];
  const iBR: Pt = [cx + half, cy + half];
  const iBL: Pt = [cx - half, cy + half];

  const cPt: Pt = [cx, cy];
  const nPt: Pt = [cx, cy - pinch];
  const ePt: Pt = [cx + pinch, cy];
  const sPt: Pt = [cx, cy + pinch];
  const wPt: Pt = [cx - pinch, cy];

  return [
    // Outer recessed collar around the `×` (8 triangles)
    { a: tl, b: tr, c: iTR, island: 'close', accent: false },
    { a: tl, b: iTR, c: iTL, island: 'close', accent: false },
    { a: tr, b: br, c: iBR, island: 'close', accent: false },
    { a: tr, b: iBR, c: iTR, island: 'close', accent: false },
    { a: br, b: bl, c: iBL, island: 'close', accent: false },
    { a: br, b: iBL, c: iBR, island: 'close', accent: false },
    { a: bl, b: tl, c: iTL, island: 'close', accent: false },
    { a: bl, b: iTL, c: iBL, island: 'close', accent: false },
    // Inner dark wedges between the 4 `×` arms (4 triangles)
    { a: iTL, b: iTR, c: nPt, island: 'close', accent: false },
    { a: iTR, b: iBR, c: ePt, island: 'close', accent: false },
    { a: iBR, b: iBL, c: sPt, island: 'close', accent: false },
    { a: iBL, b: iTL, c: wPt, island: 'close', accent: false },
    // 4 crisp dual-facet origami `×` blades (8 triangles)
    { a: iTL, b: nPt, c: cPt, island: 'close', accent: true },
    { a: iTL, b: cPt, c: wPt, island: 'close', accent: true },
    { a: iTR, b: ePt, c: cPt, island: 'close', accent: true },
    { a: iTR, b: cPt, c: nPt, island: 'close', accent: true },
    { a: iBR, b: sPt, c: cPt, island: 'close', accent: true },
    { a: iBR, b: cPt, c: ePt, island: 'close', accent: true },
    { a: iBL, b: wPt, c: cPt, island: 'close', accent: true },
    { a: iBL, b: cPt, c: sPt, island: 'close', accent: true },
  ];
}

/**
 * Water-tight 12-triangle directional arrow inlay cell at the right end of `send`,
 * matching the 6 boundary vertices `(tl, tr, rm, br, bl, lm)` on the master grid.
 */
function buildWatertightSendArrowCell(
  tl: Pt,
  tr: Pt,
  rm: Pt,
  br: Pt,
  bl: Pt,
  lm: Pt,
): RawTri[] {
  const cx = (tl[0] + tr[0]) * 0.5;
  const cy = (lm[1] + rm[1]) * 0.5;
  const spanX = tr[0] - tl[0];
  const aTop: Pt = [cx - spanX * 0.21, cy - 5.6];
  const aNotch: Pt = [cx - spanX * 0.06, cy];
  const aBot: Pt = [cx - spanX * 0.21, cy + 5.6];
  const aTip: Pt = [cx + spanX * 0.25, cy];

  return [
    // Upper terracotta surround (5 triangles)
    { a: lm, b: tl, c: aTop, island: 'send', accent: false },
    { a: tl, b: tr, c: aTop, island: 'send', accent: false },
    { a: tr, b: rm, c: aTip, island: 'send', accent: false },
    { a: tr, b: aTip, c: aTop, island: 'send', accent: false },
    { a: lm, b: aTop, c: aNotch, island: 'send', accent: false },
    // Upper & lower bright ivory directional arrow prism (2 triangles)
    { a: aTop, b: aTip, c: aNotch, island: 'send', accent: true },
    { a: aNotch, b: aTip, c: aBot, island: 'send', accent: true },
    // Lower terracotta surround (5 triangles)
    { a: lm, b: aNotch, c: aBot, island: 'send', accent: false },
    { a: lm, b: aBot, c: bl, island: 'send', accent: false },
    { a: bl, b: aBot, c: br, island: 'send', accent: false },
    { a: br, b: aBot, c: aTip, island: 'send', accent: false },
    { a: rm, b: br, c: aTip, island: 'send', accent: false },
  ];
}

/**
 * Constructs ONE single cohesive, water-tight rectangular contact form box `[0, width] x [0, height]`
 * where every structural element—outer chassis, field mullions/dividers, recessed `name`/`email`/`message`
 * wells, `close` `×` inlay, and `send` button + arrow inlay—is built purely from multi-sized triangles.
 */
export function buildContactTessellation(width: number, height: number, seed = 0x51a9d3): TessellationMesh {
  const rand = seededRand(seed);

  const padX = Math.round(Math.max(16, width * 0.048));
  const closeSize = 22;
  const innerRight = width - padX;
  const closeLeft = innerRight - closeSize;
  const sendLeft = Math.round(width * 0.53);

  // 9 vertical grid lines (c = 0..8)
  const colX = [
    0,
    padX,
    Math.round(padX + (sendLeft - padX) * 0.32),
    Math.round(padX + (sendLeft - padX) * 0.67),
    sendLeft,
    Math.round(sendLeft + (closeLeft - sendLeft) * 0.52),
    closeLeft,
    innerRight,
    width,
  ];

  // Proportional vertical architecture (18 horizontal grid lines, r = 0..17)
  const sy = height / 408;
  const closeTop = Math.round(10 * sy);
  const closeBot = closeTop + closeSize;
  const nameTop = Math.max(closeBot + 9, Math.round(42 * sy));
  const nameBot = Math.round(84 * sy);
  const emailTop = Math.round(98 * sy);
  const emailBot = Math.round(140 * sy);
  const msgTop = Math.round(154 * sy);
  const msgBot = Math.round(328 * sy);
  const sendTop = Math.round(344 * sy);
  const sendBot = Math.round(390 * sy);

  const rowY = [
    0,
    closeTop,
    closeBot,
    nameTop,
    Math.round((nameTop + nameBot) * 0.5),
    nameBot,
    emailTop,
    Math.round((emailTop + emailBot) * 0.5),
    emailBot,
    msgTop,
    Math.round(msgTop + (msgBot - msgTop) * 0.24),
    Math.round(msgTop + (msgBot - msgTop) * 0.50),
    Math.round(msgTop + (msgBot - msgTop) * 0.76),
    msgBot,
    sendTop,
    Math.round((sendTop + sendBot) * 0.5),
    sendBot,
    height,
  ];

  const R = rowY.length - 1; // 17
  const C = colX.length - 1; // 8

  // Build master conforming vertex grid V[r][c], locking ONLY structural straight edges
  // so outer box edges and internal form wells are razor-crisp while triangle sizes & angles vary wildly!
  const V: Pt[][] = [];
  for (let r = 0; r <= R; r++) {
    const rowPts: Pt[] = [];
    for (let c = 0; c <= C; c++) {
      const onOuterX = c === 0 || c === C;
      const onOuterY = r === 0 || r === R;

      const onWellLeft = c === 1 && ((r >= 3 && r <= 5) || (r >= 6 && r <= 8) || (r >= 9 && r <= 13));
      const onWellRight = c === 7 && (
        (r >= 1 && r <= 2)
        || (r >= 3 && r <= 5)
        || (r >= 6 && r <= 8)
        || (r >= 9 && r <= 13)
        || (r >= 14 && r <= 16)
      );
      const onSendLeft = c === 4 && (r >= 14 && r <= 16);
      const onCloseOrArrowLeft = c === 6 && ((r >= 1 && r <= 2) || (r >= 14 && r <= 16));
      const lockX = onOuterX || onWellLeft || onWellRight || onSendLeft || onCloseOrArrowLeft;

      const onCloseHoriz = (r === 1 || r === 2) && (c >= 6 && c <= 7);
      const onNameHoriz = (r === 3 || r === 5) && (c >= 1 && c <= 7);
      const onEmailHoriz = (r === 6 || r === 8) && (c >= 1 && c <= 7);
      const onMsgHoriz = (r === 9 || r === 13) && (c >= 1 && c <= 7);
      const onSendHoriz = (r === 14 || r === 16) && (c >= 4 && c <= 7);
      const onArrowMidY = r === 15 && (c === 6 || c === 7);
      const lockY = onOuterY || onCloseHoriz || onNameHoriz || onEmailHoriz || onMsgHoriz || onSendHoriz || onArrowMidY;

      let x = colX[c];
      let y = rowY[r];

      if (!lockX) {
        const spanL = colX[c] - colX[c - 1];
        const spanR = colX[c + 1] - colX[c];
        const maxDx = Math.min(spanL, spanR) * 0.34;
        x += (rand() - 0.5) * 2 * maxDx;
      }
      if (!lockY) {
        const spanU = rowY[r] - rowY[r - 1];
        const spanD = rowY[r + 1] - rowY[r];
        const maxDy = Math.min(spanU, spanD) * 0.34;
        y += (rand() - 0.5) * 2 * maxDy;
      }

      rowPts.push([x, y]);
    }
    V.push(rowPts);
  }

  const cellIsland = (r: number, c: number): IslandId => {
    if (r === 1 && c === 6) return 'close';
    if (r >= 3 && r <= 4 && c >= 1 && c <= 6) return 'name';
    if (r >= 6 && r <= 7 && c >= 1 && c <= 6) return 'email';
    if (r >= 9 && r <= 12 && c >= 1 && c <= 6) return 'message';
    if (r >= 14 && r <= 15 && c >= 4 && c <= 6) return 'send';
    return 'frame';
  };

  // Macro 2x2 merged blocks (omitting interior center vertex for dramatic large sweeping plates!)
  // Every macro block is chosen strictly inside a single island so boundaries remain razor-sharp.
  const macroBlocks: Array<{ r0: number; c0: number; island: IslandId }> = [
    { r0: 9, c0: 2, island: 'message' },
    { r0: 11, c0: 4, island: 'message' },
    { r0: 14, c0: 1, island: 'frame' },
  ];

  const consumed = new Set<string>();
  let rawTris: RawTri[] = [];

  for (const mb of macroBlocks) {
    const { r0, c0, island } = mb;
    for (let dr = 0; dr < 2; dr++) {
      for (let dc = 0; dc < 2; dc++) {
        consumed.add(`${r0 + dr},${c0 + dc}`);
      }
    }
    const p00 = V[r0][c0];
    const p10 = V[r0][c0 + 1];
    const p20 = V[r0][c0 + 2];
    const p21 = V[r0 + 1][c0 + 2];
    const p22 = V[r0 + 2][c0 + 2];
    const p12 = V[r0 + 2][c0 + 1];
    const p02 = V[r0 + 2][c0];
    const p01 = V[r0 + 1][c0];

    // 6-triangle water-tight 8-gon triangulation with two giant cross-block plates
    // and zero collinear boundary triples!
    rawTris.push(
      { a: p00, b: p10, c: p22, island, rimBias: r0 === 9 ? -0.5 : 0 },
      { a: p10, b: p21, c: p22, island },
      { a: p10, b: p20, c: p21, island, rimBias: r0 === 9 ? -0.4 : 0 },
      { a: p00, b: p22, c: p12, island, rimBias: r0 + 2 === 13 ? 0.45 : 0 },
      { a: p00, b: p12, c: p01, island },
      { a: p01, b: p12, c: p02, island, rimBias: r0 + 2 === 13 ? 0.4 : 0 },
    );
  }

  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (consumed.has(`${r},${c}`)) continue;

      // Special water-tight geometric `×` close inlay cell
      if (r === 1 && c === 6) {
        rawTris.push(...buildWatertightCloseCell(V[1][6], V[1][7], V[2][7], V[2][6]));
        continue;
      }

      // Special water-tight 2-row directional arrow inlay cell at right end of `send`
      if (r === 14 && c === 6) {
        consumed.add('15,6');
        rawTris.push(
          ...buildWatertightSendArrowCell(V[14][6], V[14][7], V[15][7], V[16][7], V[16][6], V[15][6]),
        );
        continue;
      }

      const island = cellIsland(r, c);
      const p00 = V[r][c];
      const p10 = V[r][c + 1];
      const p01 = V[r + 1][c];
      const p11 = V[r + 1][c + 1];

      // Subtle architectural recess bevel: top row of an input well catches slight inner shadow,
      // bottom row catches a faint upward bounce lip
      const isWellTop = (island === 'name' && r === 3) || (island === 'email' && r === 6) || (island === 'message' && r === 9);
      const isWellBot = (island === 'name' && r === 4) || (island === 'email' && r === 7) || (island === 'message' && r === 12);
      const topBias = isWellTop ? -0.55 : 0;
      const botBias = isWellBot ? 0.55 : 0;

      if (rand() < 0.5) {
        rawTris.push(
          { a: p00, b: p10, c: p11, island, rimBias: topBias },
          { a: p00, b: p11, c: p01, island, rimBias: botBias },
        );
      } else {
        rawTris.push(
          { a: p00, b: p10, c: p01, island, rimBias: topBias },
          { a: p10, b: p11, c: p01, island, rimBias: botBias },
        );
      }
    }
  }

  // Focal crystalline clusters for dramatic 1-to-3 multi-scale triangle subdivision
  // (preserves every shared edge 100% water-tight while creating dense crystal splinters
  // right alongside sweeping broad architectural plates!)
  const focalClusters: Pt[] = [
    [width * 0.90, height * 0.08],
    [width * 0.10, height * 0.34],
    [width * 0.88, height * 0.78],
    [width * 0.14, height * 0.92],
    [width * 0.66, height * 0.90],
  ];

  const subdividePass = (list: RawTri[], minArea: number, baseProb: number): RawTri[] => {
    const out: RawTri[] = [];
    for (const tri of list) {
      if (tri.island === 'close' || tri.accent) {
        out.push(tri);
        continue;
      }
      const area = triArea(tri.a, tri.b, tri.c);
      // Preserve ~55% of the sweeping giant plates so scale contrast exceeds 80x-200x!
      if (area > 2300 && rand() < 0.58) {
        out.push(tri);
        continue;
      }
      const cent = triCentroid(tri.a, tri.b, tri.c);
      let nearCluster = 0;
      for (const fc of focalClusters) {
        const dist = Math.hypot(cent[0] - fc[0], cent[1] - fc[1]);
        nearCluster = Math.max(nearCluster, Math.max(0, 1 - dist / 115));
      }
      const prob = baseProb + nearCluster * 0.46;
      if (area > minArea && rand() < prob) {
        const wA = 0.21 + rand() * 0.35;
        const wB = 0.21 + rand() * 0.35;
        const wC = Math.max(0.16, 1 - wA - wB);
        const s = wA + wB + wC;
        const p: Pt = [
          (tri.a[0] * wA + tri.b[0] * wB + tri.c[0] * wC) / s,
          (tri.a[1] * wA + tri.b[1] * wB + tri.c[1] * wC) / s,
        ];
        out.push(
          { a: tri.a, b: tri.b, c: p, island: tri.island, rimBias: tri.rimBias },
          { a: tri.b, b: tri.c, c: p, island: tri.island, rimBias: tri.rimBias },
          { a: tri.c, b: tri.a, c: p, island: tri.island, rimBias: tri.rimBias },
        );
      } else {
        out.push(tri);
      }
    }
    return out;
  };

  rawTris = subdividePass(rawTris, 440, 0.22);
  rawTris = subdividePass(rawTris, 320, 0.14);

  const bounds: Record<InteractiveIslandId, IslandBounds> = {
    close: {
      left: closeLeft,
      top: closeTop,
      width: closeSize,
      height: closeSize,
    },
    name: {
      left: padX,
      top: nameTop,
      width: innerRight - padX,
      height: nameBot - nameTop,
    },
    email: {
      left: padX,
      top: emailTop,
      width: innerRight - padX,
      height: emailBot - emailTop,
    },
    message: {
      left: padX,
      top: msgTop,
      width: innerRight - padX,
      height: msgBot - msgTop,
    },
    send: {
      left: sendLeft,
      top: sendTop,
      width: innerRight - sendLeft,
      height: sendBot - sendTop,
    },
  };

  const triangles: TessTriangle[] = rawTris.map((item, idx) => {
    const { a, b, c, island, accent, rimBias = 0 } = item;
    const centroid = triCentroid(a, b, c);
    const area = triArea(a, b, c);
    const nx = centroid[0] / width;
    const ny = centroid[1] / height;

    // Directional upper-left amethyst key light + lower-right warm bounce + dihedral parity contrast
    const keyLight = (1 - nx) * 0.52 + (1 - ny) * 0.48;
    const rimWarm = nx * 0.55 + ny * 0.45;
    const dihedralFold = ((idx % 3) - 1) * 0.21;
    const facetTilt = (rand() - 0.5) * 0.82 + dihedralFold + rimBias * 0.28;
    const shade = Math.max(0, Math.min(1, keyLight * 0.50 + 0.36 + facetTilt * 0.50));
    const glint = shade > 0.78 ? (shade - 0.78) * 1.35 : 0;

    let fillIdle: string;
    let fillActive: string;
    let fillSent: string;
    let strokeIdle: string;
    let strokeActive: string;

    if (island === 'frame') {
      // Architectural cohesive chassis & mullions: visibly lighter faceted slate/amethyst
      // so the 3 recessed input wells stand out unmistakably as crisp form boxes!
      const warm = Math.round(rimWarm * shade * 12);
      const r = Math.min(255, Math.round(30 + shade * 42 + glint * 28 + warm));
      const g = Math.min(255, Math.round(28 + shade * 38 + glint * 24));
      const bl = Math.min(255, Math.round(48 + shade * 58 + glint * 34));
      fillIdle = `rgba(${r},${g},${bl},0.94)`;
      fillActive = fillIdle;
      fillSent = `rgba(${Math.round(22 + shade * 28)},${Math.round(44 + shade * 46)},${Math.round(42 + shade * 42)},0.94)`;
      strokeIdle = 'rgba(218,206,255,0.30)';
      strokeActive = strokeIdle;
    } else if (island === 'send') {
      if (accent) {
        const v = Math.round(238 + shade * 16);
        fillIdle = `rgba(${v},${Math.round(v - 14)},${Math.round(v - 38)},0.98)`;
        fillActive = 'rgba(255,253,246,1)';
        fillSent = 'rgba(228,255,244,0.98)';
        strokeIdle = 'rgba(255,246,232,0.65)';
        strokeActive = 'rgba(255,255,255,0.9)';
      } else {
        const r = Math.min(255, Math.round(146 + shade * 86 + glint * 22));
        const g = Math.min(255, Math.round(54 + shade * 70 + glint * 20 + (rand() - 0.5) * 14));
        const bl = Math.min(255, Math.round(42 + shade * 32 + glint * 12));
        fillIdle = `rgba(${r},${g},${bl},0.96)`;
        fillActive = `rgba(${Math.min(255, r + 24)},${Math.min(255, g + 26)},${Math.min(255, bl + 18)},0.98)`;
        fillSent = `rgba(${Math.round(32 + shade * 42)},${Math.round(146 + shade * 68)},${Math.round(110 + shade * 48)},0.96)`;
        strokeIdle = 'rgba(255,216,188,0.40)';
        strokeActive = 'rgba(255,242,222,0.68)';
      }
    } else if (island === 'close') {
      if (accent) {
        // The 8 crisp `×` blades
        const r = Math.round(184 + shade * 52);
        const g = Math.round(172 + shade * 48);
        const bl = Math.round(218 + shade * 34);
        fillIdle = `rgba(${r},${g},${bl},0.96)`;
        fillActive = 'rgba(255,232,216,0.99)';
        fillSent = fillIdle;
        strokeIdle = 'rgba(238,228,255,0.55)';
        strokeActive = 'rgba(255,245,236,0.85)';
      } else {
        // Recessed close button tile surround
        const r = Math.round(18 + shade * 20);
        const g = Math.round(16 + shade * 18);
        const bl = Math.round(30 + shade * 30);
        fillIdle = `rgba(${r},${g},${bl},0.95)`;
        fillActive = `rgba(${Math.round(88 + shade * 42)},${Math.round(38 + shade * 24)},${Math.round(44 + shade * 24)},0.97)`;
        fillSent = fillIdle;
        strokeIdle = 'rgba(196,182,238,0.26)';
        strokeActive = 'rgba(255,198,176,0.58)';
      }
    } else {
      // Recessed `name`, `email`, and `message` input wells:
      // Clearly recessed deeper than the `frame` chassis (10..34 vs 30..86), yet distinctly
      // faceted triangle-by-triangle so each input box itself is visibly built of triangles!
      const r = Math.round(10 + shade * 20 + glint * 12);
      const g = Math.round(10 + shade * 19 + glint * 11);
      const bl = Math.round(18 + shade * 32 + glint * 18);
      fillIdle = `rgba(${r},${g},${bl},0.94)`;

      // Hover / focus illuminates ONLY this input well's triangles into mineral glacier-teal
      const ar = Math.round(15 + shade * 28 + glint * 16);
      const ag = Math.round(30 + shade * 48 + glint * 22);
      const ab = Math.round(46 + shade * 64 + glint * 26);
      fillActive = `rgba(${ar},${ag},${ab},0.96)`;

      const sr = Math.round(12 + shade * 22);
      const sg = Math.round(34 + shade * 44);
      const sb = Math.round(32 + shade * 38);
      fillSent = `rgba(${sr},${sg},${sb},0.95)`;

      strokeIdle = 'rgba(192,180,238,0.23)';
      strokeActive = 'rgba(138,230,236,0.54)';
    }

    const launchAngle = idx * 2.39996323 + (rand() - 0.5) * 0.28;
    const sizeNorm = Math.min(1, Math.sqrt(area) / 68);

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
    bounds,
  };
}
