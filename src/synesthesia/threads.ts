/**
 * Crisp, Gossamer 3D Luminous Threads — spacious periodic uneven-density
 * curved cubic-Bezier filament tapestry with three independent, blendable
 * motion styles:
 *
 * 1. Dancing (u.threadStyle.x): Elastic in-place rhythmic sway, traveling
 *    acoustic weave ripples, curved strand bowing, and frequency-driven 3D
 *    orientation tilt that springs back smoothly in silence.
 * 2. Breathing (u.threadStyle.y): Smooth C-infinity 3D multi-zone acoustic
 *    divergence field across 8 speech-frequency regions—active frequency zones
 *    radially expand and lengthen their curved filaments while quieter zones
 *    simultaneously contract into taut luminous knots without clumping or tearing.
 * 3. Swim-Through (u.threadStyle.z): Non-returning voice-propelled 3D glide
 *    with smooth foveal parting and tangential fluid curl so filaments part
 *    and bend gracefully around your central gaze.
 */

export const THREAD_EDGE_SEGMENTS = 18;
const NUM_ZONES = 8;

export interface ThreadGraph {
  nodes: Float32Array;
  clusters: Float32Array;
  edges: Uint32Array;
  count: number;
  clusterCount: number;
  edgeCount: number;
  cellX: number;
  cellY: number;
  cellZ: number;
}

type Pt = { x: number; y: number; z: number };

function wrapDelta(d: number, period: number): number {
  return d - period * Math.floor(d / period + 0.5);
}

/**
 * Periodic 3D spatial hash grid so filament connections tile seamlessly
 * across the 3D volume without artificial cluster spheres or boundary gaps.
 */
class PeriodicGrid3D {
  private cells = new Map<string, number[]>();
  private nx: number;
  private ny: number;
  private nz: number;

  constructor(
    points: Pt[],
    private cellX: number,
    private cellY: number,
    private cellZ: number,
    approxBucket: number,
  ) {
    this.nx = Math.max(4, Math.round(cellX / approxBucket));
    this.ny = Math.max(4, Math.round(cellY / approxBucket));
    this.nz = Math.max(4, Math.round(cellZ / approxBucket));

    for (let i = 0; i < points.length; i++) {
      const cx = ((Math.floor((points[i].x / cellX) * this.nx) % this.nx) + this.nx) % this.nx;
      const cy = ((Math.floor((points[i].y / cellY) * this.ny) % this.ny) + this.ny) % this.ny;
      const cz = ((Math.floor((points[i].z / cellZ) * this.nz) % this.nz) + this.nz) % this.nz;
      const key = `${cx},${cy},${cz}`;
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(i);
      else this.cells.set(key, [i]);
    }
  }

  nearby(x: number, y: number, z: number, radius: number, rand: () => number, samplesPerCell = 3): number[] {
    const result: number[] = [];
    const rx = Math.ceil((radius / this.cellX) * this.nx);
    const ry = Math.ceil((radius / this.cellY) * this.ny);
    const rz = Math.ceil((radius / this.cellZ) * this.nz);
    const cx0 = Math.floor((x / this.cellX) * this.nx);
    const cy0 = Math.floor((y / this.cellY) * this.ny);
    const cz0 = Math.floor((z / this.cellZ) * this.nz);

    for (let dz = -rz; dz <= rz; dz++) {
      const cz = (((cz0 + dz) % this.nz) + this.nz) % this.nz;
      for (let dy = -ry; dy <= ry; dy++) {
        const cy = (((cy0 + dy) % this.ny) + this.ny) % this.ny;
        for (let dx = -rx; dx <= rx; dx++) {
          const cx = (((cx0 + dx) % this.nx) + this.nx) % this.nx;
          const cell = this.cells.get(`${cx},${cy},${cz}`);
          if (!cell) continue;
          if (cell.length <= samplesPerCell) {
            result.push(...cell);
          } else {
            const start = Math.floor(rand() * cell.length);
            for (let i = 0; i < samplesPerCell; i++) {
              result.push(cell[(start + i) % cell.length]);
            }
          }
        }
      }
    }
    return result;
  }
}

function seededRandom(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Original 6-stop jewel spectral palette
const PALETTE = [
  [0.55, 0.16, 1.0],
  [0.95, 0.26, 0.66],
  [0.24, 0.49, 1.0],
  [0.18, 0.91, 0.92],
  [0.71, 0.89, 0.29],
  [1.0, 0.65, 0.2],
];

function samplePalette(t: number): [number, number, number] {
  const hue = (((t * 5.2) % 6) + 6) % 6;
  const i0 = Math.floor(hue);
  const i1 = (i0 + 1) % 6;
  const f = hue - i0;
  const a = PALETTE[i0];
  const b = PALETTE[i1];
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
}

/**
 * Generates an airy, architectural, uneven-density 3D filament tapestry across
 * (cellX, cellY, cellZ) with 8 distributed speech-frequency breathing zones.
 */
export function createThreadGraph(width: number, height: number, lowPower = false): ThreadGraph {
  const rand = seededRandom(0x51a7e);
  const count = lowPower ? 2600 : 5200;
  const shortSide = Math.min(width, height);
  const cellX = width * 1.72;
  const cellY = height * 1.72;
  const cellZ = shortSide * 2.25;

  // 8 octant-stratified 3D acoustic breathing zones spanning 85 Hz..3.8 kHz
  const bandOrder = [0, 5, 2, 7, 4, 1, 6, 3];
  const zones: { cx: number; cy: number; cz: number; radius: number; freqBand: number; phase: number }[] = [];
  const clusters: number[] = [];

  for (let z = 0; z < NUM_ZONES; z++) {
    const ox = z & 1;
    const oy = (z >> 1) & 1;
    const oz = (z >> 2) & 1;
    const cx = ((ox + 0.24 + rand() * 0.52) * 0.5) * cellX;
    const cy = ((oy + 0.24 + rand() * 0.52) * 0.5) * cellY;
    const cz = ((oz + 0.22 + rand() * 0.56) * 0.5) * cellZ;
    const radius = shortSide * (0.44 + rand() * 0.14);
    const freqBand = 0.05 + (bandOrder[z] / (NUM_ZONES - 1)) * 0.90;
    const phase = rand() * Math.PI * 2;
    zones.push({ cx, cy, cz, radius, freqBand, phase });
    clusters.push(cx, cy, cz, radius, freqBand, phase, rand(), rand());
  }

  const nodes: number[] = [];
  const points: Pt[] = [];

  for (let i = 0; i < count; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    // Periodic uneven-density organic sculpting: sweeping gossamer streams + open dark negative space
    for (let attempt = 0; attempt < 20; attempt++) {
      x = rand() * cellX;
      y = rand() * cellY;
      z = rand() * cellZ;
      const fx = (x / cellX) * Math.PI * 2;
      const fy = (y / cellY) * Math.PI * 2;
      const fz = (z / cellZ) * Math.PI * 2;
      const streamA = Math.sin(fx + fy * 0.8 + Math.sin(fz + fx * 0.5) * 1.1);
      const streamB = Math.cos(fy * 2.0 - fz + Math.cos(fx * 2.0) * 0.8);
      const density = Math.max(0, 0.48 + 0.30 * streamA + 0.24 * streamB);
      if (rand() < 0.08 + Math.pow(density, 2.1) * 0.92) break;
    }

    // Harmonize node's primary frequency & color smoothly with nearby spatial zones
    let wSum = 0.0001;
    let fSum = 0;
    let nearestZone = 0;
    let bestW = -1;
    for (let k = 0; k < NUM_ZONES; k++) {
      const zn = zones[k];
      const dx = wrapDelta(x - zn.cx, cellX);
      const dy = wrapDelta(y - zn.cy, cellY);
      const dz = wrapDelta(z - zn.cz, cellZ);
      const d2 = dx * dx + dy * dy + dz * dz;
      const w = Math.exp(-d2 / (zn.radius * zn.radius * 1.1));
      wSum += w;
      fSum += w * zn.freqBand;
      if (w > bestW) {
        bestW = w;
        nearestZone = k;
      }
    }

    const baseFreq = fSum / wSum;
    const nodeFreq = Math.max(0, Math.min(1, baseFreq + (rand() - 0.5) * 0.16));
    const [cr, cg, cb] = samplePalette(nodeFreq + (z / cellZ - 0.5) * 0.18 + (rand() - 0.5) * 0.08);

    const hero = rand() > 0.994;
    const radius = hero ? 2.1 + rand() * 2.0 : 0.58 + rand() * 0.88;
    const brightness = hero ? 1.55 : 0.11 + rand() * 0.14;

    nodes.push(
      x, y, z, radius,
      cr, cg, cb, brightness,
      rand() * Math.PI * 2, nodeFreq, rand(), nearestZone,
    );
    points.push({ x, y, z });
  }

  const edges: number[] = [];
  const seen = new Set<number>();
  const minLength = shortSide * 0.055;
  const maxLength = shortSide * 0.25;
  const grid = new PeriodicGrid3D(points, cellX, cellY, cellZ, shortSide * 0.12);

  const addEdge = (a: number, b: number) => {
    const key = Math.min(a, b) * count + Math.max(a, b);
    if (seen.has(key)) return;
    seen.add(key);
    edges.push(a, b);
  };

  for (let i = 0; i < count; i++) {
    const p = points[i];
    const neighbors: { index: number; distance: number }[] = [];
    for (const j of grid.nearby(p.x, p.y, p.z, maxLength, rand, 3)) {
      if (j === i) continue;
      const q = points[j];
      const dx = wrapDelta(p.x - q.x, cellX);
      const dy = wrapDelta(p.y - q.y, cellY);
      const dz = wrapDelta(p.z - q.z, cellZ);
      const d = Math.hypot(dx, dy, dz);
      if (d >= minLength && d < maxLength) {
        neighbors.push({ index: j, distance: d });
      }
    }
    neighbors.sort((a, b) => a.distance - b.distance);

    const linkCount = 3 + Math.floor(rand() * 2);
    const chosen = [
      ...neighbors.slice(0, 2),
      ...neighbors.slice(2, 16)
        .map(n => ({ ...n, score: n.distance * (0.55 + rand() * 0.9) }))
        .sort((a, b) => a.score - b.score)
        .slice(0, linkCount - 2),
    ];
    for (const { index } of chosen) addEdge(i, index);
  }

  return {
    nodes: new Float32Array(nodes),
    clusters: new Float32Array(clusters),
    edges: new Uint32Array(edges),
    count,
    clusterCount: NUM_ZONES,
    edgeCount: edges.length / 2,
    cellX,
    cellY,
    cellZ,
  };
}

const threadCommon = /* wgsl */ `
struct Uniforms {
  view: vec4f,        // width, height, time, dt
  audioA: vec4f,      // rms, sub, bass, lowMid
  audioB: vec4f,      // highMid, high, centroid, flatness
  audioC: vec4f,      // transient, pitchNorm, liveLevel, echoLevel
  weights: vec4f,     // caustics, threads, unused, unused
  optics: vec4f,      // trailDecaySec, prismSpread, exposure, phase
  specCtrl: vec4f,    // specHead, spectrogramWeight, stateCode, reducedMotion
  flightA: vec4f,     // camX, camY, camZ, swimSpeed
  flightB: vec4f,     // camYaw, camPitch, camRoll, breathEnergy
  threadStyle: vec4f, // dance, breath, swim, unused
}

struct ThreadNode {
  worldPos: vec4f, // x, y, z, radius inside periodic 3D cell
  color: vec4f,    // r, g, b, baseBrightness
  traits: vec4f,   // phase, freqBand, weightSeed, zoneIndex
}

struct ThreadCluster {
  center: vec4f,   // cx, cy, cz, zoneRadius inside periodic 3D cell
  props: vec4f,    // freqBand, phase, axisSeed, stretchSeed
}

struct ThreadPos {
  point: vec4f,    // screenX, screenY, radius, brightness
  camera: vec4f,   // camX, camY, camZ, focalScale
  excite: vec4f,   // bandEnergy, fovealBend, depthFade, zoneId
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> spectrum: array<vec4f>;
@group(0) @binding(2) var<storage, read> nodes: array<ThreadNode>;

fn specAt(idx: u32, offset: u32) -> f32 {
  let clamped = min(idx, 63u);
  let v = spectrum[offset + (clamped >> 2u)];
  let lane = clamped & 3u;
  if (lane == 0u) { return v.x; }
  if (lane == 1u) { return v.y; }
  if (lane == 2u) { return v.z; }
  return v.w;
}

fn specSmooth(t: f32) -> f32 {
  let x = clamp(t, 0.0, 1.0) * 63.0;
  let i0 = u32(floor(x));
  let i1 = min(i0 + 1u, 63u);
  return mix(specAt(i0, 0u), specAt(i1, 0u), fract(x));
}

fn specRaw(t: f32) -> f32 {
  let x = clamp(t, 0.0, 1.0) * 63.0;
  let i0 = u32(floor(x));
  let i1 = min(i0 + 1u, 63u);
  return mix(specAt(i0, 16u), specAt(i1, 16u), fract(x));
}

fn nearPlane() -> f32 { return min(u.view.x, u.view.y) * 0.14; }
fn cellSize3() -> vec3f {
  let unit = min(u.view.x, u.view.y);
  return vec3f(u.view.x * 1.72, u.view.y * 1.72, unit * 2.25);
}
fn projectPoint(p: vec3f) -> vec2f {
  return u.view.xy * vec2f(0.5, 0.5) + p.xy * (max(u.view.x, u.view.y) * 1.12) / max(nearPlane(), p.z);
}
`;

export const threadComputeShader = threadCommon + /* wgsl */ `
@group(0) @binding(3) var<storage, read_write> positions: array<ThreadPos>;
@group(0) @binding(4) var<storage, read> clusters: array<ThreadCluster>;

fn rot3Y(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

fn rot3X(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

fn rot3Z(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
}

fn wrapCoord(v: vec3f, cell: vec3f) -> vec3f {
  return v - cell * floor(v / cell + 0.5);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&nodes)) { return; }
  let n = nodes[id.x];
  let ph = u.optics.w;
  let t = u.view.z;
  let cell = cellSize3();
  let unit = min(u.view.x, u.view.y);

  let wDance = clamp(u.threadStyle.x, 0.0, 1.0);
  let wBreath = clamp(u.threadStyle.y, 0.0, 1.0);
  let wSwim = clamp(u.threadStyle.z, 0.0, 1.0);

  let nodeFreq = n.traits.y;
  let nodeEnergy = max(specRaw(nodeFreq) * 0.92, specSmooth(nodeFreq) * 0.85);
  let energy = max(u.audioA.x, max(u.audioC.z, u.audioC.w * 0.7));
  let wake = smoothstep(0.010, 0.13, energy + nodeEnergy * 0.75);

  // Seamless periodic position relative to the 3D swim camera (parked at origin when Swim-Through = 0%)
  let baseRel = wrapCoord(n.worldPos.xyz - u.flightA.xyz, cell);
  var rel = baseRel;

  // ── 1. BREATHING: Smooth C-infinity 3D multi-zone regional expansion & contraction ──
  // Active frequency regions expand outward (lengthening filaments), quieter regions contract inward!
  var zoneEnergyPeak = 0.0;
  if (wBreath > 0.001) {
    var breathOffset = vec3f(0.0);
    let zoneCount = arrayLength(&clusters);
    for (var z = 0u; z < zoneCount; z++) {
      let zn = clusters[z];
      let zRel = wrapCoord(zn.center.xyz - u.flightA.xyz, cell);
      let dVec = wrapCoord(baseRel - zRel, cell);
      let rNorm2 = dot(dVec, dVec) / max(1.0, zn.center.w * zn.center.w);
      if (rNorm2 < 3.6) {
        let wZ = exp(-rNorm2 * 1.15);
        let zFreq = zn.props.x;
        let zEnergy = max(specRaw(zFreq) * 0.92, specSmooth(zFreq) * 0.85);
        zoneEnergyPeak = max(zoneEnergyPeak, zEnergy * wZ);
        // Gentle slow resting breath (4%) + dramatic active expansion (+65%) & quiet contraction (-38%)
        let idleTide = sin(t * 0.55 + zn.props.y) * 0.045;
        let voiceDiv = ((zEnergy - energy * 0.44) * 0.82 + sin(ph * 0.95 + zn.props.y - sqrt(rNorm2) * 2.2) * (0.12 + zEnergy * 0.25)) * wake;
        breathOffset += dVec * (wZ * (idleTide + voiceDiv) * wBreath);
      }
    }
    rel += breathOffset;
  }

  // ── 2. DANCING: Elastic in-place rhythmic weave flex & frequency-driven 3D tilt ──
  if (wDance > 0.001) {
    let space = n.worldPos.xyz / cell;
    // Subtle living silk drift in silence + expressive rhythmic dance when voice enters
    let idleMicro = 1.6 * wDance;
    let activeAmp = (10.0 + nodeEnergy * 44.0 + u.audioC.x * 18.0) * wake * wDance;
    let amp = idleMicro + activeAmp;
    let broad = sin(dot(space.xy, vec2f(6.283, 6.283)) + ph * 1.35 + t * 0.45);
    let eddy = cos(dot(space.yz, vec2f(-6.283, 6.283)) - ph * 1.05 - t * 0.35);
    let detail = sin(n.traits.x + nodeFreq * 6.2 + ph * 1.85 + t * 0.65);
    rel += vec3f(
      broad * 0.52 + detail * 0.48,
      eddy * 0.52 + cos(n.traits.x * 1.3 + ph * 1.55) * 0.48,
      (broad - eddy) * 0.38
    ) * amp;

    // Elastic frequency-driven 3D orientation tilt (springs cleanly back to 0 in silence)
    let danceYaw = (u.audioC.y - 0.35) * 0.46 * wake * wDance;
    let dancePitch = (u.audioB.z - 0.42) * 0.38 * wake * wDance;
    let danceRoll = (u.audioA.z - u.audioB.x) * 0.30 * wake * wDance;
    rel = rot3Y(rel, danceYaw);
    rel = rot3X(rel, dancePitch);
    rel = rot3Z(rel, danceRoll);
  }

  // Apply cumulative swim camera orientation and place volume cleanly in front of lens
  var cam = rot3Y(rel, -u.flightB.x);
  cam = rot3X(cam, -u.flightB.y);
  cam = rot3Z(cam, -u.flightB.z);
  cam.z += cell.z * 0.52;

  // ── 3. SWIM-THROUGH: Foveal parting & tangential fluid curl around your central gaze ──
  var fovealBend = 0.0;
  if (wSwim > 0.001) {
    let nearFactor = smoothstep(cell.z * 0.62, nearPlane() * 1.25, cam.z);
    let xyLen = length(cam.xy);
    let fovealRad = unit * 0.44;
    let fovealZone = exp(-pow(xyLen / fovealRad, 2.0)) * nearFactor;
    let swimDrive = (0.28 + wake * 0.85 + u.flightA.w * 0.95) * wSwim;

    let outDir = select(vec2f(cos(n.traits.x), sin(n.traits.x)), cam.xy / max(1.0, xyLen), xyLen > 1.0);
    let tangDir = vec2f(-outDir.y, outDir.x);
    let swirlSign = select(-1.0, 1.0, sin(n.traits.x * 1.7) >= 0.0);

    let partDist = fovealZone * swimDrive * unit * 0.46;
    let swirlDist = fovealZone * swimDrive * unit * 0.20 * swirlSign;
    cam.x += outDir.x * partDist + tangDir.x * swirlDist;
    cam.y += outDir.y * partDist + tangDir.y * swirlDist;
    fovealBend = fovealZone * swimDrive;
  }

  let projected = projectPoint(cam);
  let focal = max(u.view.x, u.view.y) * 1.12;
  let scale = focal / max(nearPlane(), cam.z);
  let proximity = min(2.6, sqrt(scale));

  // Smooth fade before periodic wrap boundaries so edges straddling +-cell*0.5 fade to 0 invisibly
  let nearFade = smoothstep(nearPlane(), nearPlane() * 2.6, cam.z);
  let farFade = smoothstep(cell.z * 0.96, cell.z * 0.62, cam.z);
  let boxFadeX = smoothstep(cell.x * 0.48, cell.x * 0.34, abs(baseRel.x));
  let boxFadeY = smoothstep(cell.y * 0.48, cell.y * 0.34, abs(baseRel.y));
  let depthFade = nearFade * farFade * boxFadeX * boxFadeY;

  // Protect upper-left corner wordmark legibility
  let screenUv = projected / max(vec2f(1.0), u.view.xy);
  let wordmarkClear = smoothstep(0.06, 0.22, length(screenUv * vec2f(1.0, 2.2) - vec2f(0.14, 0.14)));

  // Independent, perceptually smooth 0..100% Luminous Threads brightness curve (zero coupling to Caustics!)
  let wThreads = clamp(u.weights.y, 0.0, 1.0);
  let sliderGain = pow(wThreads, 1.35);

  let bandBoost = max(nodeEnergy, zoneEnergyPeak);
  // Crisp, clearly visible jewel tapestry at rest (0.96) -> surges ~3.5x brighter with live voice energy
  let audioLift = 0.96 + wake * (0.75 + bandBoost * 2.45 + u.audioC.x * 1.15);
  let rawBright = n.color.w * proximity * audioLift * depthFade * mix(0.42, 1.0, wordmarkClear);
  let controlledBright = (rawBright / (1.0 + rawBright * 0.38)) * sliderGain * 1.55;

  positions[id.x].point = vec4f(projected, n.worldPos.w * min(2.4, sqrt(scale)) * (0.75 + bandBoost * 0.65), controlledBright);
  positions[id.x].camera = vec4f(cam, unit * 1.45);
  positions[id.x].excite = vec4f(bandBoost, fovealBend, depthFade, n.traits.w);
}
`;

const threadRenderCommon = threadCommon + /* wgsl */ `
@group(0) @binding(3) var<storage, read> positions: array<ThreadPos>;
@group(0) @binding(4) var<storage, read> edges: array<vec2u>;

fn clip(p: vec2f) -> vec4f {
  return vec4f(p / u.view.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
}

fn quadCorner(i: u32) -> vec2f {
  let corners = array<vec2f, 6>(vec2f(0,-1), vec2f(1,-1), vec2f(0,1), vec2f(0,1), vec2f(1,-1), vec2f(1,1));
  return corners[i];
}

struct ThreadVarying {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) details: vec2f,
}
`;

export const threadEdgeShader = threadRenderCommon + /* wgsl */ `
fn curve3(a: vec3f, b: vec3f, t: f32, bends: vec2f) -> vec3f {
  let delta = b.xy - a.xy;
  let normal = vec2f(-delta.y, delta.x) / max(length(delta), 0.01);
  let c1 = a.xy + delta * 0.28 + normal * bends.x;
  let c2 = a.xy + delta * 0.72 + normal * bends.y;
  let s = 1.0 - t;
  return vec3f(s*s*s*a.xy + 3.0*s*s*t*c1 + 3.0*s*t*t*c2 + t*t*t*b.xy, mix(a.z, b.z, t));
}

@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) instance: u32) -> ThreadVarying {
  let edge = edges[instance];
  let a = positions[edge.x];
  let b = positions[edge.y];
  let n = nodes[edge.x];
  let m = nodes[edge.y];

  var out: ThreadVarying;
  out.uv = vec2f(0.0);
  out.color = vec4f(0.0);
  out.details = vec2f(0.0);
  out.position = vec4f(2.0, 2.0, 0.0, 1.0);

  let meanBright = (a.point.w + b.point.w) * 0.5;
  if (meanBright < 0.00025) { return out; }

  let camA = a.camera.xyz;
  let camB = b.camera.xyz;
  let rawDist = length(camB - camA);
  // Cull edges whose endpoints wrapped to opposite sides of the periodic box
  let maxSpan = min(u.view.x, u.view.y) * 0.62;
  if (rawDist > maxSpan) { return out; }
  let spanFade = smoothstep(maxSpan, maxSpan * 0.72, rawDist);

  let near = nearPlane();
  if (max(camA.z, camB.z) <= near) { return out; }

  let excite = max(a.excite.x, b.excite.x);
  let wDance = clamp(u.threadStyle.x, 0.0, 1.0);
  let fovealBend = max(a.excite.y, b.excite.y);
  // High exponent (4.0) keeps >90% of strands razor-thin gossamer silk with selective hero fibers
  let weight = pow(fract(n.traits.z * 13.37 + m.traits.z * 7.19), 4.0);
  let span = distance(camA.xy, camB.xy);

  // Organic resting curve + Dancing rhythmic bow + Swim-Through outward foveal deflection
  let bowPhase = n.traits.x + m.traits.x + u.view.z * (0.35 + (1.4 + n.traits.y * 4.6) * excite * wDance);
  let bowOsc = sin(bowPhase);
  let curvature = span * (0.02 + pow(n.traits.z, 2.0) * 0.21) * (1.0 + excite * wDance * 0.85);

  let midXY = (camA.xy + camB.xy) * 0.5;
  let deltaXY = camB.xy - camA.xy;
  let edgeNorm = vec2f(-deltaXY.y, deltaXY.x) / max(length(deltaXY), 0.01);
  let outwardSign = select(-1.0, 1.0, dot(edgeNorm, midXY) >= 0.0);
  let swimDeflect = outwardSign * fovealBend * span * 0.45;

  let bend = bowOsc * curvature + swimDeflect;
  let bends = vec2f(bend, bend * (0.65 + m.traits.z * 0.5));

  let dz = camB.z - camA.z;
  var first = 0.0;
  var last = 1.0;
  if (camA.z < near) { first = (near - camA.z) / dz; }
  if (camB.z < near) { last = (near - camA.z) / dz; }

  let start = projectPoint(curve3(camA, camB, first, bends));
  let end = projectPoint(curve3(camA, camB, last, bends));
  let maxScale = max(u.view.x, u.view.y) * 1.12 / max(near, min(camA.z, camB.z));
  let padding = max(abs(bends.x), abs(bends.y)) * maxScale + 96.0;
  if (any(max(start, end) + padding < vec2f(0.0)) || any(min(start, end) - padding > u.view.xy)) { return out; }

  let segments = u32(clamp(ceil(sqrt(max(abs(bends.x), abs(bends.y)) * maxScale * 0.82)), 2.0, ${THREAD_EDGE_SEGMENTS}.0));
  let vertexIndex = min(v, segments * 2u + 1u);
  let side = f32(vertexIndex % 2u) * 2.0 - 1.0;
  let t = mix(first, last, f32(vertexIndex / 2u) / f32(segments));

  let cam = curve3(camA, camB, t, bends);
  let projected = projectPoint(cam);
  let dir = projectPoint(curve3(camA, camB, min(last, t + 0.002), bends))
          - projectPoint(curve3(camA, camB, max(first, t - 0.002), bends));
  let normal = normalize(vec2f(-dir.y, dir.x) + vec2f(0.00001));

  // Tight gossamer fiber widths (never wide blurry ribbon sheets!)
  let scale = mix(a.camera.w, b.camera.w, t) / max(near, cam.z);
  let taper = 0.70 + 0.30 * sin(t * 3.14159265);
  let strandWidth = (0.58 + weight * 1.95) * (0.90 + excite * 0.35);
  let halfWidth = strandWidth * taper * min(2.15, pow(scale, 0.36));

  let brightness = mix(a.point.w, b.point.w, t) * (0.28 + weight * 0.64) * taper * spanFade;
  out.position = clip(projected + normal * side * halfWidth);
  out.uv = vec2f(t, side);
  out.color = vec4f(mix(n.color.rgb, m.color.rgb, t), brightness);
  out.details = vec2f(excite, weight);
  return out;
}

@fragment fn fragment(in: ThreadVarying) -> @location(0) vec4f {
  let sharpness = mix(5.0, 2.8, in.details.y);
  let variance = 1.0 / (sharpness * sharpness);
  let footprint = fwidth(in.uv.y);
  let filtered = variance + footprint * footprint / 6.0;
  let core = exp(-in.uv.y * in.uv.y / filtered) * sqrt(variance / filtered);
  let halo = exp(-pow(in.uv.y * 2.1, 2.0)) * 0.048;
  return vec4f(in.color.rgb * in.color.a * (core + halo), 1.0);
}
`;

export const threadNodeShader = threadRenderCommon + /* wgsl */ `
@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> ThreadVarying {
  let n = nodes[i];
  let p = positions[i].point;
  let ex = positions[i].excite;
  let cam = positions[i].camera;
  let uv = vec2f(quadCorner(v).x * 2.0 - 1.0, quadCorner(v).y);
  let nearSoft = smoothstep(min(u.view.x, u.view.y) * 0.65, nearPlane() * 2.2, cam.z);
  let radius = p.z * 4.8 * mix(1.0, 1.5, nearSoft);

  var out: ThreadVarying;
  if (p.w < 0.00025 || cam.z <= nearPlane()) {
    out.position = vec4f(2.0, 2.0, 0.0, 1.0);
    out.uv = vec2f(0.0);
    out.color = vec4f(0.0);
    out.details = vec2f(0.0);
    return out;
  }

  let point = p.xy + uv * radius;
  out.position = clip(point);
  out.uv = uv;
  out.color = vec4f(n.color.rgb, p.w / (1.0 + nearSoft * 1.5));
  out.details = vec2f(nearSoft, ex.x);
  return out;
}

@fragment fn fragment(in: ThreadVarying) -> @location(0) vec4f {
  let r = length(in.uv);
  let bokeh = in.details.x;
  let core = exp(-r * r * mix(115.0, 9.0, bokeh)) * mix(1.75, 0.14, bokeh);
  let halo = exp(-r * r * 10.0) * mix(0.13, 0.07, bokeh);
  let star = (exp(-abs(in.uv.x) * 105.0) * exp(-abs(in.uv.y) * 7.5)
            + exp(-abs(in.uv.y) * 105.0) * exp(-abs(in.uv.x) * 7.5)) * 0.095 * (1.0 - bokeh);
  let col = mix(in.color.rgb, vec3f(1.0), min(0.58, core * 0.26));
  return vec4f(col * in.color.a * (core + halo + star), 1.0);
}
`;
