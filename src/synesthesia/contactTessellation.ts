import { seededRand } from './filamentText';

export type Pt = [number, number];

export type FacetZone = 'frame' | 'well' | 'send' | 'close';

export interface TessTriangle {
  a: Pt;
  b: Pt;
  c: Pt;
  centroid: Pt;
  area: number;
  zone: FacetZone;
  fill: string;
  stroke: string;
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
}

export interface TessellationMesh {
  width: number;
  height: number;
  triangles: TessTriangle[];
}

function triArea(a: Pt, b: Pt, c: Pt): number {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) * 0.5;
}

function triCentroid(a: Pt, b: Pt, c: Pt): Pt {
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
}

/**
 * Generates a water-tight, zero-gap multi-scale planar triangulation of
 * genuinely differing triangle sizes (broad ~115px plates interlocked with
 * medium ~50px facets and tight ~15px crystalline splinters) with an angular
 * polygonal outer silhouette—so the assembled panel unmistakably reads as a
 * geometric tessellated sculpture.
 */
export function buildContactTessellation(width: number, height: number, seed = 0x7c3a91): TessellationMesh {
  const rand = seededRand(seed);

  // Deliberately unequal column & row intervals whose grid seams directly frame
  // the recessed identity well (rows 1..2), faceted ridge (2..3), message well (3..4),
  // and warm terracotta transmit shard cluster (cols 3..5, rows 4..5)
  const colFracs = [0.00, 0.10, 0.38, 0.56, 0.90, 1.00];
  const rowFracs = [0.00, 0.145, 0.395, 0.445, 0.765, 0.93, 1.00];
  const cols = colFracs.length - 1;
  const rows = rowFracs.length - 1;

  const grid: Pt[][] = [];
  for (let r = 0; r <= rows; r++) {
    const rowPts: Pt[] = [];
    for (let c = 0; c <= cols; c++) {
      let x = colFracs[c] * width;
      let y = rowFracs[r] * height;

      const onLeft = c === 0;
      const onRight = c === cols;
      const onTop = r === 0;
      const onBottom = r === rows;
      const isCorner = (onLeft || onRight) && (onTop || onBottom);
      const onWellBoundary = (c === 1 || c === 4) || (r >= 1 && r <= 4);

      if (isCorner) {
        // Chamfered asymmetric crystal corners (never a 90-degree CSS box!)
        const insetX = (8 + rand() * 14) * (onLeft ? 1 : -1);
        const insetY = (7 + rand() * 13) * (onTop ? 1 : -1);
        x += insetX;
        y += insetY;
      } else if (onLeft || onRight) {
        // Jagged faceted vertical silhouette edges
        x += ((r % 2 === 0 ? 11 : -4) + (rand() - 0.5) * 9) * (onLeft ? 1 : -1);
        y += (rand() - 0.5) * 12;
      } else if (onTop || onBottom) {
        // Jagged faceted horizontal silhouette edges
        y += ((c % 2 === 1 ? 10 : -4) + (rand() - 0.5) * 8) * (onTop ? 1 : -1);
        x += (rand() - 0.5) * 14;
      } else if (onWellBoundary) {
        // Subtle faceted crystal wobble along the input-well rims so triangle seams frame the inputs cleanly
        x += (rand() - 0.5) * 9;
        y += (rand() - 0.5) * 6;
      } else {
        x += (rand() - 0.5) * 22;
        y += (rand() - 0.5) * 16;
      }
      rowPts.push([x, y]);
    }
    grid.push(rowPts);
  }

  // 1. Coarse irregular triangulation (60 triangles of varying aspect & area)
  let rawTris: [Pt, Pt, Pt][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p00 = grid[r][c];
      const p10 = grid[r][c + 1];
      const p01 = grid[r + 1][c];
      const p11 = grid[r + 1][c + 1];
      if ((r + c + (rand() > 0.5 ? 1 : 0)) % 2 === 0) {
        rawTris.push([p00, p10, p11], [p00, p11, p01]);
      } else {
        rawTris.push([p00, p10, p01], [p10, p11, p01]);
      }
    }
  }

  // 2. Selective conformal 1-to-3 interior splits (water-tight: outer edges stay intact
  //    so giant unsplit plates lock seamlessly against clusters of medium & tiny shards!)
  const splitOnce = (tris: [Pt, Pt, Pt][], pass: number): [Pt, Pt, Pt][] => {
    const out: [Pt, Pt, Pt][] = [];
    for (const [a, b, c] of tris) {
      const area = triArea(a, b, c);
      const [cx, cy] = triCentroid(a, b, c);
      const nx = cx / width;
      const ny = cy / height;
      const nearSend = nx > 0.52 && ny > 0.77;
      const nearClose = nx > 0.78 && ny < 0.17;
      const nearRim = nx < 0.16 || nx > 0.84 || ny < 0.15 || ny > 0.86;

      let splitProb = pass === 0 ? 0.42 : 0.22;
      if (nearSend || nearClose) splitProb += 0.36;
      else if (nearRim) splitProb += 0.14;
      // Preserve ~35% of large broad plates completely unsplit for dramatic scale contrast!
      if (pass === 0 && area > 3400 && rand() < 0.45 && !nearSend) {
        out.push([a, b, c]);
        continue;
      }

      if (area > (pass === 0 ? 900 : 650) && rand() < splitProb) {
        const wA = 0.22 + rand() * 0.34;
        const wB = 0.22 + rand() * 0.34;
        const wC = Math.max(0.16, 1 - wA - wB);
        const sum = wA + wB + wC;
        const p: Pt = [
          (a[0] * wA + b[0] * wB + c[0] * wC) / sum,
          (a[1] * wA + b[1] * wB + c[1] * wC) / sum,
        ];
        out.push([a, b, p], [b, c, p], [c, a, p]);
      } else {
        out.push([a, b, c]);
      }
    }
    return out;
  };

  rawTris = splitOnce(rawTris, 0);
  rawTris = splitOnce(rawTris, 1);

  const emailBox = { x0: width * 0.10, x1: width * 0.90, y0: height * 0.145, y1: height * 0.395 };
  const msgBox = { x0: width * 0.10, x1: width * 0.90, y0: height * 0.445, y1: height * 0.765 };

  const triangles: TessTriangle[] = rawTris.map(([a, b, c], idx) => {
    const centroid = triCentroid(a, b, c);
    const area = triArea(a, b, c);
    const [gx, gy] = centroid;
    const nx = gx / width;
    const ny = gy / height;

    const inWell =
      (gx > emailBox.x0 && gx < emailBox.x1 && gy > emailBox.y0 && gy < emailBox.y1)
      || (gx > msgBox.x0 && gx < msgBox.x1 && gy > msgBox.y0 && gy < msgBox.y1);
    const inSend = nx >= 0.54 && nx <= 0.94 && ny >= 0.79 && ny <= 0.955;
    const inClose = nx >= 0.82 && ny <= 0.145;

    let zone: FacetZone = 'frame';
    if (inSend) zone = 'send';
    else if (inClose) zone = 'close';
    else if (inWell) zone = 'well';

    // Directional flat facet shading so every individual triangle is unmistakably distinct
    const lightBias = (1 - nx) * 0.45 + (1 - ny) * 0.55;
    const facetTilt = (rand() - 0.5) * 0.85;
    const shade = Math.max(0, Math.min(1, lightBias * 0.65 + 0.35 + facetTilt * 0.42));

    let fill: string;
    let stroke: string;
    if (zone === 'send') {
      // Warm mineral terracotta / ochre / vermilion tessellated action cluster
      const r = Math.round(166 + shade * 62);
      const g = Math.round(68 + shade * 58 + (rand() - 0.5) * 16);
      const bl = Math.round(52 + shade * 28);
      fill = `rgba(${r},${g},${bl},0.94)`;
      stroke = 'rgba(255,214,186,0.34)';
    } else if (zone === 'close') {
      const v = Math.round(28 + shade * 26);
      fill = `rgba(${v + 12},${v + 4},${v + 24},0.95)`;
      stroke = 'rgba(218,198,248,0.32)';
    } else if (zone === 'well') {
      // Deep recessed obsidian-indigo facets behind the input text
      const v = Math.round(7 + shade * 11);
      fill = `rgba(${v},${v},${v + 7},0.96)`;
      stroke = 'rgba(176,158,224,0.16)';
    } else {
      // Architectural dark slate-amethyst chassis facets with strong facet-to-facet contrast
      const base = Math.round(13 + shade * 26);
      const tintR = Math.round(base + (nx * 6));
      const tintG = Math.round(base - 1 + ((1 - ny) * 4));
      const tintB = Math.round(base + 9 + (shade * 10));
      fill = `rgba(${tintR},${tintG},${tintB},0.95)`;
      stroke = 'rgba(208,194,242,0.24)';
    }

    // Golden-angle 360-degree distribution so shards fly in from ALL directions off-screen!
    const launchAngle = idx * 2.39996323 + (rand() - 0.5) * 0.28;
    const sizeNorm = Math.min(1, Math.sqrt(area) / 75);

    return {
      a,
      b,
      c,
      centroid,
      area,
      zone,
      fill,
      stroke,
      launchAngle,
      launchOvershoot: 130 + rand() * 340,
      launchSpin: (rand() - 0.5) * Math.PI * 2.3,
      launchScale: 0.55 + rand() * 0.75,
      // Larger structural plates sweep in slightly earlier; tiny splinters lock in right after
      stagger: (1 - sizeNorm) * 0.14 + rand() * 0.12,
    };
  });

  return {
    width,
    height,
    triangles,
  };
}
