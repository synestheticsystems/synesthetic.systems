export const SPECTRUM_BINS = 64;

export interface AudioFeatures {
  /** 64 log-spaced smoothed spectral bins (0..1) for fluid/optical response. */
  bins: Float32Array;
  /** 64 fast-response spectral bins (0..1) for the live unraveling spectral contour. */
  rawBins: Float32Array;
  rms: number;
  sub: number;
  bass: number;
  lowMid: number;
  highMid: number;
  high: number;
  centroid: number;
  flatness: number;
  transient: number;
  pitchNorm: number;
  liveLevel: number;
  echoLevel: number;
  phase: number;
}

// Calibrated specifically to human speech acoustics (85 Hz -> 3800 Hz):
// - 85-220 Hz:  vocal fundamental F0 (bottom 0-25% of chart)
// - 220-900 Hz: vowel formant F1 (25-62%)
// - 900-2200 Hz: vowel formant F2 (62-85%)
// - 2200-3800 Hz: formant F3 & articulation/sibilance (85-100%)
const MIN_FREQ = 85;
const MAX_FREQ = 3800;
// Raised floor (-72 dB) keeps quiet room hiss from triggering false motion.
const DB_FLOOR = -72;
const DB_CEIL = -16;

/**
 * Low-latency perceptual spectral analyzer. Reacts within ~1-2 frames when
 * speech enters and settles cleanly to zero during silence.
 */
export class SpectralAnalyzer {
  readonly features: AudioFeatures;
  private liveFft: Float32Array;
  private echoFft: Float32Array;
  private prevBins: Float32Array;
  private binRanges: { f0: number; f1: number; b0: number; b1: number; exactCenter: number }[] = [];
  private sampleRate = 48000;

  constructor(
    private liveNode: AnalyserNode,
    private echoNode: AnalyserNode,
    sampleRate: number,
  ) {
    this.sampleRate = sampleRate;
    const count = liveNode.frequencyBinCount;
    this.liveFft = new Float32Array(count);
    this.echoFft = new Float32Array(count);
    this.prevBins = new Float32Array(SPECTRUM_BINS);
    this.features = {
      bins: new Float32Array(SPECTRUM_BINS),
      rawBins: new Float32Array(SPECTRUM_BINS),
      rms: 0,
      sub: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      high: 0,
      centroid: 0.35,
      flatness: 0.2,
      transient: 0,
      pitchNorm: 0.25,
      liveLevel: 0,
      echoLevel: 0,
      phase: 0,
    };
    this.buildBinRanges(count);
  }

  private buildBinRanges(fftCount: number) {
    const nyquist = this.sampleRate * 0.5;
    const hzPerBin = nyquist / fftCount;
    const logMin = Math.log(MIN_FREQ);
    const logMax = Math.log(Math.min(MAX_FREQ, nyquist * 0.95));
    this.binRanges = [];
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const f0 = Math.exp(logMin + ((logMax - logMin) * i) / SPECTRUM_BINS);
      const f1 = Math.exp(logMin + ((logMax - logMin) * (i + 1)) / SPECTRUM_BINS);
      const fCenter = Math.sqrt(f0 * f1);
      const exactCenter = Math.max(1, Math.min(fftCount - 2, fCenter / hzPerBin));
      const b0 = Math.max(1, Math.floor(f0 / hzPerBin));
      const b1 = Math.max(b0, Math.min(fftCount - 1, Math.ceil(f1 / hzPerBin)));
      this.binRanges.push({ f0, f1, b0, b1, exactCenter });
    }
  }

  private sampleBand(fft: Float32Array, range: { b0: number; b1: number; exactCenter: number }): number {
    // At low frequencies where a log band is narrower than 1 FFT bin, interpolate
    // directly at the exact fractional bin center so low notes map cleanly to bottom bands.
    if (range.b1 - range.b0 <= 1) {
      const i0 = Math.floor(range.exactCenter);
      const i1 = Math.min(fft.length - 1, i0 + 1);
      const frac = range.exactCenter - i0;
      const v0 = this.dbToUnit(fft[i0]);
      const v1 = this.dbToUnit(fft[i1]);
      return v0 + (v1 - v0) * frac;
    }
    let peak = 0;
    for (let b = range.b0; b < range.b1; b++) {
      const v = this.dbToUnit(fft[b]);
      if (v > peak) peak = v;
    }
    return peak;
  }

  private dbToUnit(db: number): number {
    if (!Number.isFinite(db)) return 0;
    const norm = (db - DB_FLOOR) / (DB_CEIL - DB_FLOOR);
    return Math.max(0, Math.min(1, norm));
  }

  update(dt: number, active: boolean) {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    const f = this.features;
    // Snappy low-latency attack with clean release back to silence
    const smoothAttack = 1 - Math.exp(-safeDt * 36);
    const smoothRelease = 1 - Math.exp(-safeDt * 6.8);
    const rawAttack = 1 - Math.exp(-safeDt * 56);
    const rawRelease = 1 - Math.exp(-safeDt * 14);

    if (active) {
      this.liveNode.getFloatFrequencyData(this.liveFft);
      this.echoNode.getFloatFrequencyData(this.echoFft);
    } else {
      this.liveFft.fill(DB_FLOOR - 24);
      this.echoFft.fill(DB_FLOOR - 24);
    }

    let liveSum = 0;
    let echoSum = 0;
    let weightedFreq = 0;
    let totalEnergy = 0;
    let logSum = 0;
    let flux = 0;
    let peakVal = 0;
    let peakIndex = 16;

    let subAcc = 0, subN = 0;
    let bassAcc = 0, bassN = 0;
    let lowMidAcc = 0, lowMidN = 0;
    let highMidAcc = 0, highMidN = 0;
    let highAcc = 0, highN = 0;

    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const range = this.binRanges[i];
      const liveMax = this.sampleBand(this.liveFft, range);
      const echoMax = this.sampleBand(this.echoFft, range);

      // Balanced speech-weighted tilt: full weight at vocal fundamentals + gentle lift for F2/F3 clarity
      const u = i / (SPECTRUM_BINS - 1);
      const tilt = 1.05 + Math.pow(u, 1.5) * 0.45;
      // Soft noise gate below ~0.06 suppresses faint room ambience cleanly
      const liveGated = liveMax > 0.06 ? (liveMax - 0.06) / 0.94 : 0;
      const echoGated = echoMax > 0.07 ? (echoMax - 0.07) / 0.93 : 0;

      const liveVal = Math.min(1, Math.pow(liveGated, 1.25) * tilt * 1.15);
      const echoVal = Math.min(1, Math.pow(echoGated, 1.3) * tilt * 0.75);
      const combined = Math.min(1, Math.max(liveVal, echoVal * 0.85) + Math.min(liveVal, echoVal) * 0.2);

      liveSum += liveVal;
      echoSum += echoVal;

      const prev = this.prevBins[i];
      const delta = combined - prev;
      if (delta > 0) flux += delta;
      this.prevBins[i] = combined;

      const curSmooth = f.bins[i];
      f.bins[i] = curSmooth + (combined - curSmooth) * (combined > curSmooth ? smoothAttack : smoothRelease);

      const curRaw = f.rawBins[i];
      f.rawBins[i] = curRaw + (combined - curRaw) * (combined > curRaw ? rawAttack : rawRelease);

      const e = f.bins[i];
      weightedFreq += e * (i / (SPECTRUM_BINS - 1));
      totalEnergy += e;
      logSum += Math.log(e + 0.002);

      if (i < 42 && e > peakVal) {
        peakVal = e;
        peakIndex = i;
      }

      if (i < 10) { subAcc += e; subN++; }
      else if (i < 20) { bassAcc += e; bassN++; }
      else if (i < 34) { lowMidAcc += e; lowMidN++; }
      else if (i < 50) { highMidAcc += e; highMidN++; }
      else { highAcc += e; highN++; }
    }

    const avgEnergy = totalEnergy / SPECTRUM_BINS;
    const rawLive = Math.min(1, (liveSum / SPECTRUM_BINS) * 2.8);
    const rawEcho = Math.min(1, (echoSum / SPECTRUM_BINS) * 2.2);

    const targetRms = Math.min(1, avgEnergy * 2.7);
    f.rms += (targetRms - f.rms) * (targetRms > f.rms ? smoothAttack : smoothRelease);
    f.liveLevel += (rawLive - f.liveLevel) * (rawLive > f.liveLevel ? smoothAttack : smoothRelease);
    f.echoLevel += (rawEcho - f.echoLevel) * (rawEcho > f.echoLevel ? smoothAttack : smoothRelease);

    f.sub = Math.min(1, (subAcc / Math.max(1, subN)) * 1.55);
    f.bass = Math.min(1, (bassAcc / Math.max(1, bassN)) * 1.55);
    f.lowMid = Math.min(1, (lowMidAcc / Math.max(1, lowMidN)) * 1.6);
    f.highMid = Math.min(1, (highMidAcc / Math.max(1, highMidN)) * 1.65);
    f.high = Math.min(1, (highAcc / Math.max(1, highN)) * 1.7);

    const targetCentroid = totalEnergy > 0.03 ? weightedFreq / totalEnergy : f.centroid;
    f.centroid += (targetCentroid - f.centroid) * (1 - Math.exp(-safeDt * 4.5));

    const geoMean = Math.exp(logSum / SPECTRUM_BINS);
    const rawFlatness = totalEnergy > 0.03 ? Math.min(1, geoMean / (avgEnergy + 0.002)) : 0.2;
    f.flatness += (rawFlatness - f.flatness) * (1 - Math.exp(-safeDt * 5.0));

    const fluxImpulse = Math.min(1, flux * 0.34);
    const transientDecay = Math.exp(-safeDt * 7.5);
    f.transient = Math.max(f.transient * transientDecay, fluxImpulse);

    const targetPitch = peakVal > 0.03 ? peakIndex / 42 : f.pitchNorm;
    f.pitchNorm += (targetPitch - f.pitchNorm) * (1 - Math.exp(-safeDt * 5.0));

    // Advance phase smoothly with vocal energy (stays poised in silence, drifts organically when speaking)
    f.phase += safeDt * (0.04 + f.rms * 2.4 + f.transient * 1.4);
  }
}
