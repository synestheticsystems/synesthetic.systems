const commonHeader = /* wgsl */ `
struct Uniforms {
  view: vec4f,     // width, height, time, dt
  audioA: vec4f,   // rms, sub, bass, lowMid
  audioB: vec4f,   // highMid, high, centroid, flatness
  audioC: vec4f,   // transient, pitchNorm, liveLevel, echoLevel
  weights: vec4f,  // caustics, threads, unused, unused
  optics: vec4f,   // trailDecaySec, prismSpread, exposure, phase
  specCtrl: vec4f, // specHead, spectrogramWeight, stateCode, reducedMotion
  flightA: vec4f,  // camX, camY, camZ, swimSpeed
  flightB: vec4f,  // camYaw, camPitch, camRoll, breathEnergy
  threadStyle: vec4f, // dance, breath, swim, unused
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> spectrum: array<vec4f>;

struct FullscreenOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vsFullscreen(@builtin(vertex_index) i: u32) -> FullscreenOut {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var out: FullscreenOut;
  out.pos = vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
  out.uv = uv;
  return out;
}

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

fn hash21(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn noise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u2 = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u2.x), mix(c, d, u2.x), u2.y);
}

fn fbm2(pIn: vec2f) -> f32 {
  var p = pIn;
  var val = 0.0;
  var amp = 0.5;
  let rot = mat2x2f(0.80, -0.60, 0.60, 0.80);
  for (var i = 0; i < 4; i++) {
    val += amp * noise2(p);
    p = rot * p * 2.03 + vec2f(11.3, 7.1);
    amp *= 0.5;
  }
  return val;
}

fn curl2(p: vec2f, t: f32) -> vec2f {
  let e = 0.025;
  let n1 = fbm2(p + vec2f(0.0, e) + vec2f(t * 0.06, -t * 0.04));
  let n2 = fbm2(p - vec2f(0.0, e) + vec2f(t * 0.06, -t * 0.04));
  let n3 = fbm2(p + vec2f(e, 0.0) + vec2f(t * 0.06, -t * 0.04));
  let n4 = fbm2(p - vec2f(e, 0.0) + vec2f(t * 0.06, -t * 0.04));
  return vec2f((n1 - n2), -(n3 - n4)) / (2.0 * e);
}

// Vibrant full-spectrum synesthetic colormap matching the wordmark:
// Bass = ruby-magenta -> low-mid = violet/cobalt -> mid = turquoise-cyan -> high-mid = emerald/gold -> highs = coral-amber
fn spectralColor(fNorm: f32) -> vec3f {
  let x = clamp(fNorm, 0.0, 1.0) * 5.0;
  let c0 = vec3f(0.92, 0.14, 0.52); // deep ruby-magenta (sub/bass)
  let c1 = vec3f(0.46, 0.24, 1.00); // electric violet-indigo (low-mid)
  let c2 = vec3f(0.10, 0.62, 1.00); // vivid sapphire-azure (vocal core)
  let c3 = vec3f(0.08, 0.90, 0.78); // luminous turquoise-emerald (formants)
  let c4 = vec3f(0.76, 0.92, 0.18); // radiant chartreuse-gold (harmonics)
  let c5 = vec3f(1.00, 0.52, 0.18); // warm amber-coral (air/shimmer)
  if (x < 1.0) { return mix(c0, c1, x); }
  if (x < 2.0) { return mix(c1, c2, x - 1.0); }
  if (x < 3.0) { return mix(c2, c3, x - 2.0); }
  if (x < 4.0) { return mix(c3, c4, x - 3.0); }
  return mix(c4, c5, x - 4.0);
}

// Smooth branchless mirror reflection across [0, 1] borders (zero clamping artifacts)
fn mirrorUv(p: vec2f) -> vec2f {
  return 1.0 - abs(1.0 - abs(clamp(p, vec2f(-0.98), vec2f(1.98))));
}
`;

/**
 * Pass 1: Real-time coupled 2D wave-equation + curl-advected spectral memory
 * simulation with symmetric, aspect-normalized 4-edge acoustic wave emission
 * and clean mirror-reflective boundaries (quiescent in silence).
 * R = current wave height h(t)
 * G = previous wave height h(t-1)
 * B = advected luminous energy / ripple density
 * A = spectral frequency/hue memory carried inward with waves
 */
export const physicsShader = commonHeader + /* wgsl */ `
@group(0) @binding(2) var prevField: texture_2d<f32>;
@group(0) @binding(3) var linSampler: sampler;

@fragment fn fsPhysics(in: FullscreenOut) -> @location(0) vec4f {
  let dims = vec2f(textureDimensions(prevField));
  let texel = 1.0 / dims;
  let uv = in.uv;
  let t = u.view.z;
  let dt = clamp(u.view.w, 0.004, 0.033);
  let aspect = u.view.x / max(1.0, u.view.y);

  // Smooth mirror-reflective Neumann boundary on all 4 screen edges (no clamped border spikes)
  let cL = mirrorUv(uv - vec2f(texel.x, 0.0));
  let cR = mirrorUv(uv + vec2f(texel.x, 0.0));
  let cU = mirrorUv(uv - vec2f(0.0, texel.y));
  let cD = mirrorUv(uv + vec2f(0.0, texel.y));

  let cur = textureSample(prevField, linSampler, uv);
  let nL = textureSample(prevField, linSampler, cL);
  let nR = textureSample(prevField, linSampler, cR);
  let nU = textureSample(prevField, linSampler, cU);
  let nD = textureSample(prevField, linSampler, cD);

  let laplacian = (nL.r + nR.r + nU.r + nD.r - 4.0 * cur.r);
  let c2 = 0.30 + u.audioA.y * 0.04;
  let energy = max(u.audioA.x, max(u.audioC.z, u.audioC.w * 0.65));
  let trailNorm = clamp(u.optics.x / 2.5, 0.0, 1.0);
  // Phase-matched 2-substep wave propagation: waves travel smoothly from all 4 borders right across
  // the dead center and absorb cleanly at the opposite wall without saturating the tank!
  let damping = mix(0.940, 0.990, clamp(energy * 1.9 + trailNorm * 0.14, 0.0, 1.0));
  var hNext = (2.0 * cur.r - cur.g + c2 * laplacian) * damping;

  // Aspect-normalized physical distance from each of the 4 screen edges (in viewport-height units)
  let dLeft = uv.x * aspect;
  let dRight = (1.0 - uv.x) * aspect;
  let dTop = uv.y;
  let dBottom = 1.0 - uv.y;
  let minEdge = min(min(dLeft, dRight), min(dTop, dBottom));

  // Gentle rim sponge absorbs residual energy at opposite wall without killing outgoing waves
  let wallSponge = mix(0.85, 1.0, smoothstep(0.0, 0.022, minEdge));
  hNext *= wallSponge;

  // Symmetric Gaussian emitter ribbons just inside all 4 screen walls
  let wL = exp(-pow((dLeft - 0.022) / 0.022, 2.0));
  let wR = exp(-pow((dRight - 0.022) / 0.022, 2.0));
  let wT = exp(-pow((dTop - 0.022) / 0.022, 2.0));
  let wB = exp(-pow((dBottom - 0.022) / 0.022, 2.0));

  // Corner-matched continuous speech frequency coordinates along all 4 walls (zero seams anywhere!)
  // Bottom corners = 0.0 (bass), Top corners = 1.0 (highs), Bottom/Top centers arch into vocal core
  let uL = clamp(1.0 - uv.y, 0.0, 1.0);
  let uR = clamp(1.0 - uv.y, 0.0, 1.0);
  let archX = sin(uv.x * 3.14159265);
  let uB = clamp(archX * 0.68, 0.0, 1.0);
  let uT = clamp(1.0 - archX * 0.72, 0.0, 1.0);

  let voiceWake = smoothstep(0.008, 0.055, energy);
  let boost = 0.85 + u.audioC.x * 0.85;
  let driveL = wL * (specRaw(uL) * 0.68 + specSmooth(uL) * 0.38 + energy * 0.24) * voiceWake;
  let driveR = wR * (specRaw(uR) * 0.68 + specSmooth(uR) * 0.38 + energy * 0.24) * voiceWake;
  let driveT = wT * (specRaw(uT) * 0.68 + specSmooth(uT) * 0.38 + energy * 0.24) * voiceWake;
  let driveB = wB * (specRaw(uB) * 0.68 + specSmooth(uB) * 0.38 + energy * 0.24) * voiceWake;

  // Phase-velocity-matched curved water-wave fronts (omega/k ~= 0.304 h/s) launched from all 4 walls
  let oscL = sin(dLeft * 24.0 - t * (4.2 + uL * 7.8) + sin(uv.y * 7.0 + t * 0.85) * 1.4);
  let oscR = sin(dRight * 24.0 - t * (4.2 + uR * 7.8) + sin(uv.y * 7.0 - t * 0.85 + 1.9) * 1.4);
  let oscT = sin(dTop * 24.0 - t * (4.2 + uT * 7.8) + sin(uv.x * 8.0 + t * 0.95 + 0.8) * 1.4);
  let oscB = sin(dBottom * 24.0 - t * (4.2 + uB * 7.8) + sin(uv.x * 8.0 - t * 0.95 + 2.7) * 1.4);

  let waveInject = (driveL * oscL + driveR * oscR + driveT * oscT + driveB * oscB) * 0.072 * boost;
  hNext += waveInject;

  // Smooth perpendicular inward push from all 4 edges + curl-noise + wave-gradient advection
  let grad = vec2f(nR.r - nL.r, nD.r - nU.r);
  let aspectUv = vec2f((uv.x - 0.5) * aspect, uv.y - 0.5);
  let edgePush = (
      vec2f( 1.0,  0.0) * (driveL + wL * energy * 0.25)
    + vec2f(-1.0,  0.0) * (driveR + wR * energy * 0.25)
    + vec2f( 0.0,  1.0) * (driveT + wT * energy * 0.25)
    + vec2f( 0.0, -1.0) * (driveB + wB * energy * 0.25)
  ) * vec2f(1.0 / max(0.5, aspect), 1.0) * 0.0085;
  let interiorFeather = smoothstep(0.0, 0.04, minEdge);
  let flowVel = curl2(aspectUv * 2.1, t) * (0.0003 + energy * 0.0042) * interiorFeather
              + grad * (0.016 + u.audioA.z * 0.024) * interiorFeather
              + edgePush;
  let backUv = mirrorUv(uv - flowVel * (dt * 30.0));
  let advected = textureSample(prevField, linSampler, backUv);

  let blurB = (advected.b * 0.74 + (nL.b + nR.b + nU.b + nD.b) * 0.065);
  let memoryDecay = mix(0.920, 0.972, clamp(trailNorm * 0.45 + energy * 0.55, 0.0, 1.0));
  var density = blurB * memoryDecay;
  var hueMem = mix(advected.a, (nL.a + nR.a + nU.a + nD.a) * 0.25, 0.05);

  let totalEdgeDrive = driveL + driveR + driveT + driveB;
  density += totalEdgeDrive * 0.055 + abs(hNext) * voiceWake * 0.020;

  if (totalEdgeDrive > 0.004) {
    let weightedHue = (driveL * uL + driveR * uR + driveT * uT + driveB * uB) / max(0.0001, totalEdgeDrive);
    hueMem = mix(hueMem, weightedHue, clamp(totalEdgeDrive * 0.65, 0.0, 0.8));
  }

  hNext = clamp(hNext, -2.0, 2.0);
  density = clamp(density, 0.0, 2.5);
  hueMem = clamp(hueMem, 0.0, 1.0);
  return vec4f(hNext, cur.r, density, hueMem);
}
`;

/**
 * Pass 2: Unified colorful spectrogram + four-paradigm parametric optical renderer.
 * Every mix slider scales honestly from 0% to 100% (normalized by max(1.0, sum),
 * never blowing up 1% to 100%!).
 */
export const sceneShader = commonHeader + /* wgsl */ `
@group(0) @binding(2) var fieldTex: texture_2d<f32>;
@group(0) @binding(3) var linSampler: sampler;
@group(0) @binding(4) var specTex: texture_2d<f32>;
@group(0) @binding(5) var specSampler: sampler;

// ─── COLORFUL BANDED WATERFALL SPECTROGRAM ──────────────────────────────────
fn evalSpectrogram(uv: vec2f, aspect: f32) -> vec3f {
  let field = textureSampleLevel(fieldTex, linSampler, uv, 0.0);

  // Horizontal time axis: crisp fresh bands enter on the right (0.95) and flow cleanly left
  let age = clamp((0.95 - uv.x) / 0.90, 0.0, 1.0);
  let horizMask = smoothstep(0.985, 0.935, uv.x) * smoothstep(0.01, 0.12, uv.x);
  let vertMask = smoothstep(0.02, 0.05, uv.y) * smoothstep(0.98, 0.95, uv.y);

  // Quantize vertical axis into 32 crisp, distinct horizontal frequency bands (no wavy wobble!)
  let bandCount = 32.0;
  let freqContinuous = clamp((0.96 - uv.y) / 0.92, 0.0, 1.0);
  let bandIndex = floor(freqContinuous * bandCount);
  let bandCenter = (bandIndex + 0.5) / bandCount;
  let bandLocal = fract(freqContinuous * bandCount);

  // Clean dark gap between bands so every frequency reads as a distinct, razor-sharp band
  let gap = 0.17 + age * 0.12;
  let bandBody = smoothstep(gap, gap + 0.08, bandLocal) * smoothstep(1.0 - gap, 1.0 - gap - 0.08, bandLocal);
  if (bandBody < 0.002) { return vec3f(0.0); }

  // Crisp subtle time-slice cells along each band that gradually break apart into drifting dashes as age grows
  let cellCount = 96.0;
  let timePos = age * cellCount;
  let cellId = floor(timePos);
  let cellLocal = fract(timePos);
  let cellHash = hash21(vec2f(cellId, bandIndex + 17.0));
  // Fresh leading side is solid crisp bands; older tail fractures cleanly into spaced segments
  let fractureMask = smoothstep(age * 0.62 - 0.18, age * 0.62 + 0.05, cellHash);
  let cellEdge = smoothstep(0.0, 0.10, cellLocal) * smoothstep(1.0, 0.90, cellLocal);
  let segmentMask = mix(1.0, cellEdge * (0.25 + 0.75 * fractureMask), smoothstep(0.08, 0.85, age));

  // Sample exact band-center intensity from the circular GPU spectrogram texture
  let sampleU = fract(u.specCtrl.x - age * 0.95);
  let s = textureSampleLevel(specTex, specSampler, vec2f(sampleU, bandCenter), 0.0);
  let liveMag = pow(s.r, 1.1) * 0.85 + s.g * 0.42;
  let fxMag = s.b * 0.65;
  let bandMag = max(liveMag, fxMag * 0.85) + min(liveMag, fxMag) * 0.25;

  if (bandMag < 0.006) { return vec3f(0.0); }

  // Vivid frequency-true jewel palette per band (ruby bass -> violet -> cyan -> emerald -> amber highs)
  let baseCol = spectralColor(bandCenter);
  // Subtle chromatic prism edge along the top/bottom bevel of each band
  let disp = (0.018 + u.optics.y * 0.032) * (bandLocal - 0.5);
  let bandCol = vec3f(
    spectralColor(bandCenter + disp).r,
    baseCol.g,
    spectralColor(bandCenter - disp).b
  );
  // Crisp luminous center spine inside each band
  let innerCore = exp(-pow((bandLocal - 0.5) * 3.6, 2.0));
  let litCol = mix(bandCol, vec3f(1.0, 0.98, 0.95), clamp(pow(bandMag, 1.9) * innerCore * 0.45, 0.0, 0.52));

  // Leading-edge active band highlight (like an instant live spectral column on the right)
  let leadBoost = 1.0 + exp(-pow((uv.x - 0.935) * 36.0, 2.0)) * 0.95;
  let fadeAge = pow(1.0 - age * 0.72, 1.15);

  // Subtle ambient coupling to active wave energy without bending the bands into waves
  let shimmer = 1.0 + abs(field.r) * 0.18 * (aspect * 0.0 + 1.0);

  // Protect upper-left corner so the synesthetic systems wordmark stays legible
  let wordmarkClear = smoothstep(0.08, 0.24, length(uv * vec2f(1.0, 2.2) - vec2f(0.14, 0.14)));
  let outCol = litCol * bandMag * bandBody * segmentMask * fadeAge * leadBoost * shimmer * 1.25
             * horizMask * vertMask * mix(0.28, 1.0, wordmarkClear);
  return outCol / (1.0 + outCol * 0.42);
}

// ─── PARADIGM 1: ACOUSTIC CAUSTICS ──────────────────────────────────────────
fn sampleWaveHeight(uv: vec2f) -> f32 {
  let m = mirrorUv(uv);
  let f = textureSampleLevel(fieldTex, linSampler, m, 0.0);
  let t = u.view.z;
  let activity = clamp(u.audioA.x * 1.4 + f.b * 0.8, 0.0, 1.0);
  let ambient = (fbm2(m * vec2f(4.6, 3.4) + vec2f(t * 0.04, -t * 0.03)) - 0.5) * (0.004 + activity * 0.028);
  return f.r + ambient;
}

fn causticIntensityAt(uv: vec2f, dispOffset: vec2f, aspect: f32) -> f32 {
  let e = vec2f(0.0056 / max(0.5, aspect), 0.0056);
  let p = uv + dispOffset;
  let hL = sampleWaveHeight(p - vec2f(e.x, 0.0));
  let hR = sampleWaveHeight(p + vec2f(e.x, 0.0));
  let hU = sampleWaveHeight(p - vec2f(0.0, e.y));
  let hD = sampleWaveHeight(p + vec2f(0.0, e.y));

  let grad = vec2f(hR - hL, hD - hU) * 14.5;
  let refractedUv = mirrorUv(p - grad * 0.022);
  let hRef = sampleWaveHeight(refractedUv);
  let hRefL = sampleWaveHeight(refractedUv - vec2f(e.x * 1.5, 0.0));
  let hRefR = sampleWaveHeight(refractedUv + vec2f(e.x * 1.5, 0.0));
  let hRefU = sampleWaveHeight(refractedUv - vec2f(0.0, e.y * 1.5));
  let hRefD = sampleWaveHeight(refractedUv + vec2f(0.0, e.y * 1.5));

  // Focus light strictly on converging wave cusps so troughs remain deep obsidian black,
  // while mid-screen interfering wave ridges gleam crisply across the full interior!
  let convergence = max(0.0, -(hRefL + hRefR + hRefU + hRefD - 4.0 * hRef) * 21.0);
  let cusp = pow(clamp(convergence, 0.0, 2.3), 1.92) * 1.08;
  let ridge = pow(clamp(length(grad) * 0.30, 0.0, 1.3), 2.8) * 0.16;
  let rawCaustic = cusp + ridge;
  return rawCaustic / (1.0 + rawCaustic * 0.95);
}

fn evalCaustics(uv: vec2f, aspect: f32) -> vec3f {
  let t = u.view.z;
  let field = textureSampleLevel(fieldTex, linSampler, uv, 0.0);
  let voiceGate = smoothstep(0.008, 0.12, u.audioA.x + u.audioC.w * 0.55 + field.b * 0.85 + abs(field.r) * 1.1);
  if (voiceGate < 0.002) { return vec3f(0.0); }

  let disp = (0.0024 + u.optics.y * 0.0054 + u.audioC.x * 0.0025) * vec2f(1.0 / max(0.6, aspect), 0.78);
  let angle = 0.42 + u.audioB.z * 0.95 + sin(t * 0.18) * 0.25;
  let dir = vec2f(cos(angle), sin(angle));

  let cR = causticIntensityAt(uv, dir * disp, aspect);
  let cG = causticIntensityAt(uv, vec2f(0.0), aspect);
  let cB = causticIntensityAt(uv, -dir * disp, aspect);
  let prism = vec3f(cR, cG, cB);

  // Carry each edge's true frequency hue inward via field.a against deep obsidian background,
  // tapering near the raw emitter strip so borders & center balance evenly without edge blowout!
  let minEdge = min(min(uv.x * aspect, (1.0 - uv.x) * aspect), min(uv.y, 1.0 - uv.y));
  let emitterBalance = mix(0.28, 1.0, smoothstep(0.01, 0.22, minEdge));
  let hueVal = mix(clamp(1.0 - uv.y, 0.0, 1.0), field.a, clamp(0.52 + field.b * 0.85, 0.52, 0.92));
  let freqTint = spectralColor(hueVal);
  let causticTint = mix(freqTint * 1.30, vec3f(0.99, 0.97, 0.94), clamp(cG * 0.40, 0.0, 0.44));
  let wordmarkClear = smoothstep(0.08, 0.24, length(uv * vec2f(1.0, 2.2) - vec2f(0.14, 0.14)));
  return prism * causticTint * voiceGate * emitterBalance
       * (0.58 + min(0.55, field.b) * 0.48 + u.audioA.x * 0.34)
       * mix(0.24, 1.0, wordmarkClear);
}

fn specSilky(uPos: f32) -> f32 {
  let d = 0.028;
  return specSmooth(uPos - d * 2.0) * 0.10
       + specSmooth(uPos - d) * 0.22
       + specSmooth(uPos) * 0.36
       + specSmooth(uPos + d) * 0.22
       + specSmooth(uPos + d * 2.0) * 0.10;
}

fn evalWallRim(dWall: f32, wallU: f32, waveImpact: f32, disp: f32) -> vec3f {
  let specWall = specSilky(wallU);
  let bevelLine = exp(-dWall * 145.0) * (0.14 + specWall * 0.65 + waveImpact * 0.38);
  let inwardWash = exp(-dWall * 28.0) * (0.03 + specWall * 0.18 + waveImpact * 0.14);
  let colR = spectralColor(wallU + disp).r;
  let colG = spectralColor(wallU).g;
  let colB = spectralColor(wallU - disp).b;
  let prismCol = mix(vec3f(colR, colG, colB), vec3f(0.98, 0.96, 0.92), clamp(bevelLine * 0.24, 0.0, 0.32));
  return prismCol * (bevelLine * 0.22 + inwardWash * 0.08);
}

// Symmetric 4-edge prism bezel matching the 4 caustic wave emitters (zero corner miter seams!)
fn evalReactiveEdgeSurface(uv: vec2f, aspect: f32) -> vec3f {
  let field = textureSampleLevel(fieldTex, linSampler, uv, 0.0);
  let energy = max(u.audioA.x, max(u.audioC.z, u.audioC.w * 0.55));
  let activity = smoothstep(0.012, 0.15, energy + abs(field.r) * 0.55 + field.b * 0.45);
  if (activity < 0.002) { return vec3f(0.0); }

  let dLeft = uv.x * aspect;
  let dRight = (1.0 - uv.x) * aspect;
  let dTop = uv.y;
  let dBottom = 1.0 - uv.y;

  let uL = clamp(1.0 - uv.y, 0.0, 1.0);
  let uR = clamp(1.0 - uv.y, 0.0, 1.0);
  let archX = sin(uv.x * 3.14159265);
  let uB = clamp(archX * 0.68, 0.0, 1.0);
  let uT = clamp(1.0 - archX * 0.72, 0.0, 1.0);

  let waveImpact = abs(field.r) * 1.35 + field.b * 0.45;
  let disp = 0.055 * (0.35 + u.optics.y * 0.85);

  let walls = evalWallRim(dLeft, uL, waveImpact, disp)
            + evalWallRim(dRight, uR, waveImpact, disp)
            + evalWallRim(dTop, uT, waveImpact, disp)
            + evalWallRim(dBottom, uB, waveImpact, disp);

  let wordmarkClear = smoothstep(0.08, 0.24, length(uv * vec2f(1.0, 2.2) - vec2f(0.14, 0.14)));
  let rawEdge = walls * activity * mix(0.28, 1.0, wordmarkClear);
  return rawEdge / (1.0 + rawEdge * 0.85);
}

@fragment fn fsScene(in: FullscreenOut) -> @location(0) vec4f {
  let uv = in.uv;
  let aspect = u.view.x / max(1.0, u.view.y);

  // Independent 0..1 slider scaling: each Visual Mix slider controls ONLY its own layer!
  let wC = clamp(u.weights.x, 0.0, 1.0);
  var color = vec3f(0.0);
  if (wC > 0.001) {
    color += (evalCaustics(uv, aspect) + evalReactiveEdgeSurface(uv, aspect)) * wC;
  }

  let wSpec = clamp(u.specCtrl.y, 0.0, 1.0);
  if (wSpec > 0.001) {
    color += evalSpectrogram(uv, aspect) * wSpec;
  }

  return vec4f(max(vec3f(0.0), color), 1.0);
}
`;

/**
 * Pass 3: Clean, zero-smear temporal optical trail persistence.
 * Stationary filaments stay razor-sharp (zero curl-noise drift smearing), while
 * moving light leaves silky frame-rate-independent afterimages governed by Trail Decay (s).
 */
export const trailShader = commonHeader + /* wgsl */ `
@group(0) @binding(2) var curScene: texture_2d<f32>;
@group(0) @binding(3) var prevTrail: texture_2d<f32>;
@group(0) @binding(4) var linSampler: sampler;

@fragment fn fsTrail(in: FullscreenOut) -> @location(0) vec4f {
  let uv = in.uv;
  let sharp = textureSample(curScene, linSampler, uv).rgb;
  let prev = textureSample(prevTrail, linSampler, uv).rgb;

  // Frame-rate-independent optical trail decay from real half-life in seconds (u.optics.x)
  let halfLife = select(max(0.0, u.optics.x), 0.0, u.specCtrl.w > 0.5);
  let dt = clamp(u.view.w, 0.001, 0.05);
  let retain = select(0.0, clamp(exp(-dt * 0.693147 / max(0.015, halfLife)), 0.0, 0.96), halfLife > 0.01);
  let aged = prev * retain;
  let outCol = max(sharp, aged);
  return vec4f(outCol, 1.0);
}
`;

/**
 * Passes 4-6: Thresholded separable HDR Gaussian bloom + chromatic fringe +
 * obsidian filmic tonemap & micro-grain.
 */
export const postShader = commonHeader + /* wgsl */ `
@group(0) @binding(2) var imageTex: texture_2d<f32>;
@group(0) @binding(3) var bloomTex: texture_2d<f32>;
@group(0) @binding(4) var linSampler: sampler;

fn sampleBright(uv: vec2f) -> vec3f {
  let c = textureSample(imageTex, linSampler, uv).rgb;
  let lum = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let soft = smoothstep(0.20, 0.88, lum);
  return c * soft;
}

@fragment fn fsBloomH(in: FullscreenOut) -> @location(0) vec4f {
  let texel = vec2f(2.4, 0.0) / vec2f(textureDimensions(imageTex));
  var c = sampleBright(in.uv) * 0.227027;
  c += sampleBright(in.uv + texel * 1.384615) * 0.316216;
  c += sampleBright(in.uv - texel * 1.384615) * 0.316216;
  c += sampleBright(in.uv + texel * 3.230769) * 0.070270;
  c += sampleBright(in.uv - texel * 3.230769) * 0.070270;
  return vec4f(c, 1.0);
}

@fragment fn fsBloomV(in: FullscreenOut) -> @location(0) vec4f {
  let texel = vec2f(0.0, 2.4) / vec2f(textureDimensions(imageTex));
  var c = textureSample(imageTex, linSampler, in.uv).rgb * 0.227027;
  c += textureSample(imageTex, linSampler, in.uv + texel * 1.384615).rgb * 0.316216;
  c += textureSample(imageTex, linSampler, in.uv - texel * 1.384615).rgb * 0.316216;
  c += textureSample(imageTex, linSampler, in.uv + texel * 3.230769).rgb * 0.070270;
  c += textureSample(imageTex, linSampler, in.uv - texel * 3.230769).rgb * 0.070270;
  return vec4f(c, 1.0);
}

fn acesFilmic(x: vec3f) -> vec3f {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

@fragment fn fsComposite(in: FullscreenOut) -> @location(0) vec4f {
  let uv = in.uv;
  let centered = uv - 0.5;
  let radial = length(centered);

  let dispStrength = (0.001 + u.optics.y * 0.002 + u.audioC.x * 0.002) * (0.35 + radial * 1.15);
  let offset = centered * dispStrength;

  let sharp = vec3f(
    textureSample(imageTex, linSampler, clamp(uv + offset, vec2f(0.0), vec2f(1.0))).r,
    textureSample(imageTex, linSampler, uv).g,
    textureSample(imageTex, linSampler, clamp(uv - offset, vec2f(0.0), vec2f(1.0))).b
  );
  let bloom = vec3f(
    textureSample(bloomTex, linSampler, clamp(uv + offset * 1.8, vec2f(0.0), vec2f(1.0))).r,
    textureSample(bloomTex, linSampler, uv).g,
    textureSample(bloomTex, linSampler, clamp(uv - offset * 1.8, vec2f(0.0), vec2f(1.0))).b
  );

  let exposure = u.optics.z;
  let hdr = (sharp + bloom * 0.68) * exposure;
  let mapped = acesFilmic(hdr);

  let borderGlow = smoothstep(0.02, 0.22, u.audioA.x + u.audioC.z);
  let vignette = 1.0 - smoothstep(0.34, 0.96, radial) * mix(0.42, 0.16, borderGlow);
  let grain = (hash21(uv * u.view.xy + fract(u.view.z * 13.7)) - 0.5) * 0.01;
  let finalCol = clamp(vec3f(0.006, 0.0065, 0.009) + mapped * vignette + grain, vec3f(0.0), vec3f(1.0));
  return vec4f(finalCol, 1.0);
}
`;
