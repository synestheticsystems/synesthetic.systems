import { SPECTRUM_BINS, type AudioFeatures } from './analyzer';

export type TestStimulusKind = 'silence' | 'speech' | 'low120Hz' | 'mid650Hz' | 'high2600Hz';

// Matches analyzer.ts speech calibration (85 Hz -> 3800 Hz log-spaced)
const LOG_MIN = Math.log(85);
const LOG_MAX = Math.log(3800);

export function freqToNormBin(hz: number): number {
  return Math.max(0, Math.min(1, (Math.log(hz) - LOG_MIN) / (LOG_MAX - LOG_MIN)));
}

export function createZeroAudioFeatures(): AudioFeatures {
  return {
    bins: new Float32Array(SPECTRUM_BINS),
    rawBins: new Float32Array(SPECTRUM_BINS),
    rms: 0,
    sub: 0,
    bass: 0,
    lowMid: 0,
    highMid: 0,
    high: 0,
    centroid: 0.38,
    flatness: 0.2,
    transient: 0,
    pitchNorm: 0.25,
    liveLevel: 0,
    echoLevel: 0,
    phase: 0,
  };
}

/**
 * Deterministic, pure-math synthetic speech & calibration signal generator.
 * Never touches WebAudio or system speakers—produces repeatable frame-exact
 * AudioFeatures for visual regression checks and `?testSignal` previews.
 */
export class DeterministicSpeechSignal {
  readonly features: AudioFeatures = createZeroAudioFeatures();
  private time = 0;

  reset() {
    this.time = 0;
    const f = this.features;
    f.bins.fill(0);
    f.rawBins.fill(0);
    f.rms = 0;
    f.sub = 0;
    f.bass = 0;
    f.lowMid = 0;
    f.highMid = 0;
    f.high = 0;
    f.centroid = 0.38;
    f.flatness = 0.2;
    f.transient = 0;
    f.pitchNorm = 0.25;
    f.liveLevel = 0;
    f.echoLevel = 0;
    f.phase = 0;
  }

  step(dt: number, kind: TestStimulusKind = 'speech'): AudioFeatures {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    this.time += safeDt;
    const t = this.time;
    const f = this.features;

    if (kind === 'silence') {
      const decay = Math.exp(-safeDt * 12.0);
      for (let i = 0; i < SPECTRUM_BINS; i++) {
        f.bins[i] *= decay;
        f.rawBins[i] *= decay;
      }
      f.rms *= decay;
      f.sub *= decay;
      f.bass *= decay;
      f.lowMid *= decay;
      f.highMid *= decay;
      f.high *= decay;
      f.transient *= decay;
      f.liveLevel *= decay;
      f.echoLevel *= decay;
      f.phase += safeDt * 0.04;
      return f;
    }

    let sum = 0;
    let weighted = 0;
    let subAcc = 0, bassAcc = 0, lowMidAcc = 0, highMidAcc = 0, highAcc = 0;
    let peakVal = 0;
    let peakIdx = 16;
    let sibEnv = 0;
    let env = 1.0;

    let f0Pos = freqToNormBin(145);
    let f1Pos = freqToNormBin(560);
    let f2Pos = freqToNormBin(1550);

    if (kind === 'speech') {
      const phraseGate = Math.max(0.15, Math.sin(t * 0.85) * 0.65 + 0.55);
      const syllable = Math.pow(0.5 + 0.5 * Math.sin(t * 5.6 + Math.sin(t * 1.9) * 0.8), 1.35);
      env = Math.min(1, phraseGate * (0.30 + 0.70 * syllable));
      f0Pos = freqToNormBin(115 + 85 * (0.5 + 0.5 * Math.sin(t * 1.35)));
      f1Pos = freqToNormBin(380 + 360 * (0.5 + 0.5 * Math.sin(t * 0.95 + 1.1)));
      f2Pos = freqToNormBin(1150 + 1050 * (0.5 + 0.5 * Math.cos(t * 1.15 + 0.4)));
      sibEnv = Math.pow(Math.max(0, Math.sin(t * 4.2 + 1.8)), 5.0) * env;
    }

    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const u = i / (SPECTRUM_BINS - 1);
      let target = 0;

      if (kind === 'low120Hz') {
        const c = freqToNormBin(120);
        target = Math.exp(-Math.pow((u - c) / 0.045, 2)) * 0.92;
      } else if (kind === 'mid650Hz') {
        const c = freqToNormBin(650);
        target = Math.exp(-Math.pow((u - c) / 0.05, 2)) * 0.92;
      } else if (kind === 'high2600Hz') {
        const c = freqToNormBin(2600);
        target = Math.exp(-Math.pow((u - c) / 0.05, 2)) * 0.92;
      } else {
        const g0 = Math.exp(-Math.pow((u - f0Pos) / 0.055, 2)) * 0.90;
        const gHarm = Math.exp(-Math.pow((u - Math.min(1, f0Pos + 0.18)) / 0.05, 2)) * 0.62;
        const g1 = Math.exp(-Math.pow((u - f1Pos) / 0.085, 2)) * 0.84;
        const g2 = Math.exp(-Math.pow((u - f2Pos) / 0.075, 2)) * 0.72;
        const gSib = Math.exp(-Math.pow((u - freqToNormBin(2950)) / 0.075, 2)) * sibEnv * 0.85;
        target = Math.min(1, (g0 + gHarm + g1 + g2) * env + gSib);
      }

      f.rawBins[i] += (target - f.rawBins[i]) * (1 - Math.exp(-safeDt * 32));
      f.bins[i] += (target - f.bins[i]) * (1 - Math.exp(-safeDt * 15));

      const e = f.bins[i];
      sum += e;
      weighted += e * u;
      if (i < 42 && e > peakVal) {
        peakVal = e;
        peakIdx = i;
      }
      if (i < 10) subAcc += e / 10;
      else if (i < 20) bassAcc += e / 10;
      else if (i < 34) lowMidAcc += e / 14;
      else if (i < 50) highMidAcc += e / 16;
      else highAcc += e / 14;
    }

    f.rms = Math.min(1, (sum / SPECTRUM_BINS) * 2.4);
    f.liveLevel = f.rms;
    f.echoLevel = f.rms * 0.70;
    f.sub = Math.min(1, subAcc * 1.5);
    f.bass = Math.min(1, bassAcc * 1.5);
    f.lowMid = Math.min(1, lowMidAcc * 1.55);
    f.highMid = Math.min(1, highMidAcc * 1.6);
    f.high = Math.min(1, highAcc * 1.65);
    f.centroid = sum > 0.02 ? weighted / sum : 0.42;
    f.flatness = 0.22 + sibEnv * 0.35;
    f.transient = kind === 'speech'
      ? Math.min(1, Math.max(0, Math.cos(t * 5.6) * 0.52 * env) + sibEnv * 0.5)
      : 0.18;
    f.pitchNorm = peakVal > 0.03 ? peakIdx / 42 : 0.25;
    f.phase += safeDt * (0.04 + f.rms * 2.4 + f.transient * 1.4);
    return f;
  }
}
