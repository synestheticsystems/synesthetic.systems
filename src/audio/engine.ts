import { SpectralAnalyzer, type AudioFeatures, SPECTRUM_BINS } from './analyzer';
import { createZeroAudioFeatures, DeterministicSpeechSignal } from './testSignal';
import { AMBIENT_TRACKS, SPOKEN_WORD_CLIPS, type AmbientTrackId } from '../synesthesia/types';

export type AudioState = 'silent' | 'listening';

export interface AudioStatusSnapshot {
  state: AudioState;
  audioUnlocked: boolean;
  micDenied: boolean;
  muted: boolean;
  ambientPlaying: boolean;
  ambientMissing: boolean;
}

export interface SpokenWordEvent {
  slug: string;
  label: string;
  pan: number;
  duration: number;
}

export interface ChorusSettings {
  /** Master processed output level (0..1 -> 0-100%). */
  outputLevel: number;
  /** Equal-power wet/dry chorus mix (0 = 100% dry, 0.5 = 50/50, 1 = 100% wet stereo chorus). */
  chorusMix: number;
  /** Phase-locked quadrature stereo chorus LFO rate in Hz (0.15..2.50 Hz). */
  chorusRateHz: number;
  /** Peak delay modulation depth in milliseconds (0.0..2.5 ms). */
  chorusSweepMs: number;
  /** Modulated stereo chorus sustain tail RT60 decay time in seconds (0.00..3.00 s). */
  chorusDecaySec: number;
}

// Prime-ratio FDN delay lengths in seconds (mean loop = 76.0 ms) for dense, flutter-free chorus bloom
const FDN_DELAYS_SEC = [0.053, 0.067, 0.083, 0.101] as const;
const FDN_MEAN_LOOP_SEC = (0.053 + 0.067 + 0.083 + 0.101) / 4;

// Skip quiet fade-in leaders on initial track start while preserving full-track gapless looping
const TRACK_START_OFFSETS_SEC: Partial<Record<AmbientTrackId, number>> = {
  haze: 1.85,
  'black-forest': 1.0,
  office: 0.8,
  'suburban-evening': 0.8,
};

// Unitary 4x4 Hadamard scattering matrix (H^T * H = I) -> unconditionally stable for |g| < 1
const HADAMARD_4X4: readonly (readonly number[])[] = [
  [ 0.5,  0.5,  0.5,  0.5],
  [ 0.5, -0.5,  0.5, -0.5],
  [ 0.5,  0.5, -0.5, -0.5],
  [ 0.5, -0.5, -0.5,  0.5],
];

export interface ChorusDspHandle {
  input: GainNode;
  output: DynamicsCompressorNode;
  update(settings: Partial<ChorusSettings>, now: number): void;
  stop(): void;
}

/**
 * Builds the pure 4-voice quadrature Stereo Chorus + 4x4 Hadamard modulated
 * chorus-sustain FDN on any BaseAudioContext (live AudioContext or silent
 * OfflineAudioContext in the deterministic test suite).
 */
export function buildStereoChorusDsp(
  ctx: BaseAudioContext,
  initial: ChorusSettings,
): ChorusDspHandle {
  const now = ctx.currentTime;
  let cur: ChorusSettings = { ...initial };

  const input = ctx.createGain();
  input.gain.value = 1.0;

  // Zero-latency, always-open linear input stage (no front-end compressor lookahead or gate ->
  // every initial consonant & breath passes at sample 0 with instant attack!)
  const makeupGain = ctx.createGain();
  makeupGain.gain.value = 1.45;
  input.connect(makeupGain);

  const merger = ctx.createChannelMerger(2);

  // 1. Clean dry monitor path
  const dryGain = ctx.createGain();
  makeupGain.connect(dryGain);
  dryGain.connect(merger, 0, 0);
  dryGain.connect(merger, 0, 1);

  // 2. Tight 4-voice quadrature stereo chorus (<17 ms Haas fusion zone -> zero slapback echo)
  const wetHP = ctx.createBiquadFilter();
  wetHP.type = 'highpass';
  wetHP.frequency.value = 115;
  wetHP.Q.value = 0.5;

  const wetLP = ctx.createBiquadFilter();
  wetLP.type = 'lowpass';
  wetLP.frequency.value = 6400;
  wetLP.Q.value = 0.5;

  makeupGain.connect(wetHP);
  wetHP.connect(wetLP);

  const delayL1 = ctx.createDelay(0.04);
  const delayL2 = ctx.createDelay(0.04);
  const delayR1 = ctx.createDelay(0.04);
  const delayR2 = ctx.createDelay(0.04);
  delayL1.delayTime.value = 0.0075;
  delayL2.delayTime.value = 0.0118;
  delayR1.delayTime.value = 0.0095;
  delayR2.delayTime.value = 0.0142;

  // Exact 90-degree quadrature LFO pair at identical rate
  const lfoSin = ctx.createOscillator();
  lfoSin.type = 'sine';
  lfoSin.frequency.value = cur.chorusRateHz;

  const lfoCos = ctx.createOscillator();
  const cosWave = ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]));
  lfoCos.setPeriodicWave(cosWave);
  lfoCos.frequency.value = cur.chorusRateHz;

  const gPosSin = ctx.createGain();
  const gNegSin = ctx.createGain();
  const gPosCos = ctx.createGain();
  const gNegCos = ctx.createGain();
  const sweepPos = [gPosSin, gPosCos];
  const sweepNeg = [gNegSin, gNegCos];

  lfoSin.connect(gPosSin);
  gPosSin.connect(delayL1.delayTime);
  lfoSin.connect(gNegSin);
  gNegSin.connect(delayR1.delayTime);

  lfoCos.connect(gPosCos);
  gPosCos.connect(delayL2.delayTime);
  lfoCos.connect(gNegCos);
  gNegCos.connect(delayR2.delayTime);

  wetLP.connect(delayL1);
  wetLP.connect(delayL2);
  wetLP.connect(delayR1);
  wetLP.connect(delayR2);

  const wetGainL = ctx.createGain();
  const wetGainR = ctx.createGain();
  delayL1.connect(wetGainL);
  delayL2.connect(wetGainL);
  delayR1.connect(wetGainR);
  delayR2.connect(wetGainR);

  wetGainL.connect(merger, 0, 0);
  wetGainR.connect(merger, 0, 1);

  // 3. Modulated 4x4 Hadamard Chorus Sustain / Bloom Network (governed by Chorus Decay 0..3 s)
  //    Fed directly by the 4 quadrature chorus taps so the sustain tail shimmers smoothly
  //    without metallic room modes or abrupt phrase-end cutoffs.
  const fdnFeedbackGains: GainNode[] = [];
  const chorusTaps = [delayL1, delayR1, delayL2, delayR2];
  const fdnIn: GainNode[] = [];

  for (let ch = 0; ch < 4; ch++) {
    const sumIn = ctx.createGain();
    sumIn.gain.value = 1.0;
    fdnIn.push(sumIn);

    const tapFeed = ctx.createGain();
    tapFeed.gain.value = 0.5;
    chorusTaps[ch].connect(tapFeed);
    tapFeed.connect(sumIn);

    const dLine = ctx.createDelay(0.15);
    dLine.delayTime.value = FDN_DELAYS_SEC[ch];

    // Gentle quadrature micro-modulation (+-0.42 ms) erases any static comb coloration in the tail
    const modGain = ctx.createGain();
    modGain.gain.value = (ch % 2 === 0 ? 1 : -1) * 0.00042;
    (ch < 2 ? lfoSin : lfoCos).connect(modGain);
    modGain.connect(dLine.delayTime);

    // Strictly passive damping filters (Q = 0.5 -> |H(w)| <= 1.000 at all frequencies!)
    const loopLP = ctx.createBiquadFilter();
    loopLP.type = 'lowpass';
    loopLP.frequency.value = 3100;
    loopLP.Q.value = 0.5;

    const loopHP = ctx.createBiquadFilter();
    loopHP.type = 'highpass';
    loopHP.frequency.value = 135;
    loopHP.Q.value = 0.5;

    const loopFb = ctx.createGain();
    loopFb.gain.value = 0;
    fdnFeedbackGains.push(loopFb);

    sumIn.connect(dLine);
    dLine.connect(loopLP);
    loopLP.connect(loopHP);
    loopHP.connect(loopFb);
  }

  // Orthogonal 4x4 Hadamard cross-scattering across all 4 prime FDN lanes
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const m = ctx.createGain();
      m.gain.value = HADAMARD_4X4[row][col];
      fdnFeedbackGains[col].connect(m);
      m.connect(fdnIn[row]);
    }
  }

  // Decorrelated stereo chorus sustain return (lanes 0, 2 -> Left; lanes 1, 3 -> Right)
  const tailToneL = ctx.createBiquadFilter();
  tailToneL.type = 'lowpass';
  tailToneL.frequency.value = 3800;
  tailToneL.Q.value = 0.5;

  const tailToneR = ctx.createBiquadFilter();
  tailToneR.type = 'lowpass';
  tailToneR.frequency.value = 3800;
  tailToneR.Q.value = 0.5;

  const tailOutL = ctx.createGain();
  const tailOutR = ctx.createGain();

  fdnFeedbackGains[0].connect(tailToneL);
  fdnFeedbackGains[2].connect(tailToneL);
  fdnFeedbackGains[1].connect(tailToneR);
  fdnFeedbackGains[3].connect(tailToneR);
  tailToneL.connect(tailOutL);
  tailToneR.connect(tailOutR);
  tailOutL.connect(merger, 0, 0);
  tailOutR.connect(merger, 0, 1);

  // Brickwall output safety limiter at -3 dB prevents feedback spikes on open speakers
  const safetyLimiter = ctx.createDynamicsCompressor();
  safetyLimiter.threshold.value = -3;
  safetyLimiter.knee.value = 6;
  safetyLimiter.ratio.value = 12;
  safetyLimiter.attack.value = 0.002;
  safetyLimiter.release.value = 0.08;

  merger.connect(safetyLimiter);

  const setSmooth = (param: AudioParam, target: number, atTime: number, tau: number, immediate: boolean) => {
    param.cancelScheduledValues(atTime);
    if (immediate) param.value = target;
    else param.setTargetAtTime(target, atTime, tau);
  };

  const applyParams = (atTime: number, immediate = false) => {
    const rate = Math.max(0.15, Math.min(2.50, cur.chorusRateHz));
    const requestedSweepSec = Math.max(0, Math.min(2.5, cur.chorusSweepMs)) * 0.001;
    const safeSweepSec = Math.min(requestedSweepSec, 0.0055 / Math.max(0.65, rate));
    const mix = Math.max(0, Math.min(1, cur.chorusMix));
    const decaySec = Math.max(0, Math.min(3.0, cur.chorusDecaySec));

    const dryLevel = Math.cos(mix * Math.PI * 0.5) * 0.92;
    const wetLevel = Math.sin(mix * Math.PI * 0.5) * 0.76;
    setSmooth(dryGain.gain, dryLevel, atTime, 0.018, immediate);
    setSmooth(wetGainL.gain, wetLevel, atTime, 0.018, immediate);
    setSmooth(wetGainR.gain, wetLevel, atTime, 0.018, immediate);

    setSmooth(lfoSin.frequency, rate, atTime, 0.02, immediate);
    setSmooth(lfoCos.frequency, rate, atTime, 0.02, immediate);

    for (const g of sweepPos) setSmooth(g.gain, safeSweepSec, atTime, 0.02, immediate);
    for (const g of sweepNeg) setSmooth(g.gain, -safeSweepSec, atTime, 0.02, immediate);

    // Calibrated to audible open-room decay (-36 dB, ~RT36) so "0.85 s" genuinely lingers ~0.85 s
    // above ambient room floor (anechoic -60 dB fades below room noise in half the stated time!).
    let fbGain = 0;
    let tailLevel = 0;
    if (decaySec > 0.02 && mix > 0.005) {
      fbGain = Math.min(0.88, Math.exp((-4.15 * FDN_MEAN_LOOP_SEC) / Math.max(0.06, decaySec)));
      const tailMix = Math.min(1, Math.pow(decaySec / 1.1, 0.52));
      tailLevel = (wetLevel * 0.52 * tailMix) / Math.max(0.35, fbGain);
    }
    for (const fg of fdnFeedbackGains) setSmooth(fg.gain, fbGain, atTime, 0.025, immediate);
    setSmooth(tailOutL.gain, tailLevel, atTime, 0.025, immediate);
    setSmooth(tailOutR.gain, tailLevel, atTime, 0.025, immediate);
  };

  lfoSin.start(now);
  lfoCos.start(now);
  applyParams(now, true);

  return {
    input,
    output: safetyLimiter,
    update(partial, atTime) {
      cur = { ...cur, ...partial };
      applyParams(atTime);
    },
    stop() {
      try { lfoSin.stop(); } catch { /* ignore */ }
      try { lfoCos.stop(); } catch { /* ignore */ }
    },
  };
}

/**
 * Live-microphone Stereo Chorus engine tuned for open-speaker listening:
 * - Disables WebRTC `noiseSuppression` and `autoGainControl` VAD gating so the
 *   start of a spoken phrase is NEVER chopped off after silence, using our own
 *   always-open fast preamp + 3:1 WebAudio vocal leveler instead (while keeping
 *   `echoCancellation: true` to prevent open-speaker feedback loops).
 * - Adds a smooth **Chorus Decay (`0.00-3.00 s`)** 4x4 Hadamard modulated
 *   chorus-sustain network so phrases linger gracefully instead of cutting dead.
 */
export class SynestheticAudioEngine {
  private ctx: AudioContext | null = null;
  private liveAnalyser: AnalyserNode | null = null;
  private fxAnalyser: AnalyserNode | null = null;
  private analyzer: SpectralAnalyzer | null = null;
  private emptyFeatures = createZeroAudioFeatures();
  private testSignal = new DeterministicSpeechSignal();
  private readonly testSignalEnabled: boolean;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micPcmBuf = new Float32Array(512);
  private micNodes: AudioNode[] = [];

  private dsp: ChorusDspHandle | null = null;
  private speakerMaster: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientVisualSend: GainNode | null = null;
  private ambientChorusGain: GainNode | null = null;
  private ambientSpeakerGain: GainNode | null = null;
  private ambientAudio: HTMLAudioElement | null = null;
  private ambientMediaNode: MediaElementAudioSourceNode | null = null;
  private ambientSourceGain: GainNode | null = null;
  private activeAmbientTrack: AmbientTrackId = 'none';
  private ambientTrack: AmbientTrackId = 'haze';
  private ambientLevel = 0.35;
  private ambientChorus = 0.0;
  private ambientPlaying = false;
  private ambientMissing = false;

  // Randomized ~5s spoken conceptual words (Daniel 1 voice) routed into spatial stereo + Stereo Chorus
  private wordLevel = 0.58;
  private wordBuffers = new Map<string, AudioBuffer>();
  private wordBag: number[] = [];
  private lastWordIdx = -1;
  private wordTimer = 0;
  private wordLoopRunning = false;
  private wordActiveUntil = 0;
  private wordBusGain: GainNode | null = null;
  private wordDirectSpeakerGain: GainNode | null = null;
  private mouseQuiet = false;
  private mouseQuietTimer = 0;
  private wordDeferredByMouse = false;
  private graphBuilt = false;

  private settings: ChorusSettings = {
    outputLevel: 0.80,
    chorusMix: 0.70,
    chorusRateHz: 1.05,
    chorusSweepMs: 0.55,
    chorusDecaySec: 0.75,
  };

  private state: AudioState = 'silent';
  private micDenied = false;
  private muted = false;
  private disposed = false;

  private onStatus?: (status: AudioStatusSnapshot) => void;
  private onWord?: (event: SpokenWordEvent) => void;

  constructor(
    onStatus?: (status: AudioStatusSnapshot) => void,
    testSignalEnabled = false,
    initiallyMuted = false,
  ) {
    this.onStatus = onStatus;
    this.testSignalEnabled = testSignalEnabled;
    this.muted = initiallyMuted;
  }

  setWordListener(listener?: (event: SpokenWordEvent) => void) {
    this.onWord = listener;
  }

  getStatus(): AudioStatusSnapshot {
    const ctxRunning = this.ctx?.state === 'running';
    return {
      state: this.state,
      audioUnlocked: Boolean(ctxRunning),
      micDenied: this.micDenied,
      muted: this.muted,
      ambientPlaying: Boolean(ctxRunning && this.ambientPlaying && !this.muted),
      ambientMissing: this.ambientMissing,
    };
  }

  updateChorus(partial: Partial<ChorusSettings>) {
    this.settings = { ...this.settings, ...partial };
    this.syncParams();
  }

  updateAmbient(
    partial: {
      ambientTrack?: AmbientTrackId;
      ambientLevel?: number;
      ambientChorus?: number;
      wordLevel?: number;
    },
    unlock = false,
  ) {
    const trackChanged = partial.ambientTrack !== undefined && partial.ambientTrack !== this.ambientTrack;
    if (partial.ambientTrack !== undefined) this.ambientTrack = partial.ambientTrack;
    if (partial.ambientLevel !== undefined) this.ambientLevel = Math.max(0, Math.min(1, partial.ambientLevel));
    if (partial.ambientChorus !== undefined) this.ambientChorus = Math.max(0, Math.min(1, partial.ambientChorus));
    if (partial.wordLevel !== undefined) this.wordLevel = Math.max(0, Math.min(1, partial.wordLevel));
    this.syncParams();
    if (trackChanged && !this.muted && (this.ctx || unlock)) {
      this.prepareAndPlayAmbient(unlock);
    } else if (unlock && !this.muted) {
      this.unlockAmbientIfNeeded();
    }
    this.syncWordScheduler();
  }

  /**
   * Preloads the selected ambient stream immediately on page load and attempts
   * optimistic autoplay (succeeds immediately on engaged tabs; otherwise stays
   * pre-buffered at the track's musical entry offset for <20ms start on first tap).
   */
  startAmbientAutostart() {
    if (this.disposed || this.muted) return;
    if (this.ambientTrack !== 'none') {
      this.prepareAndPlayAmbient(true);
    } else if (this.wordLevel > 0.005) {
      this.ensureContextSync(true);
    }
    this.syncWordScheduler();
  }

  /**
   * Runs synchronously inside user-gesture handlers (`pointerdown`, `touchend`,
   * `click`, `keydown`). Idempotent across multi-event gesture sequences—never
   * cancels or restarts an in-flight download or already-playing stream!
   */
  unlockAmbientIfNeeded(): void {
    if (this.disposed || this.muted) return;
    if (this.ambientTrack !== 'none') {
      this.prepareAndPlayAmbient(true);
    } else if (this.wordLevel > 0.005) {
      this.ensureContextSync(true);
    }
    this.syncWordScheduler();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.clearWordTimer();
      if (this.ambientAudio && !this.ambientAudio.paused) {
        try { this.ambientAudio.pause(); } catch { /* ignore */ }
      }
      this.ambientPlaying = false;
    }
    this.syncParams();
    if (!muted) this.syncWordScheduler();
    this.emitStatus();
  }

  /**
   * Enters a mild quieting mode while the user is actively moving the mouse:
   * lowers background music gently (~-5 dB) without stopping it, and pauses
   * spoken words until ~2.2s after mouse movement ceases.
   */
  notifyMouseActivity(): void {
    if (this.disposed) return;
    const wasQuiet = this.mouseQuiet;
    this.mouseQuiet = true;
    if (!wasQuiet) {
      this.syncParams(true);
    }
    if (this.mouseQuietTimer) {
      window.clearTimeout(this.mouseQuietTimer);
    }
    this.mouseQuietTimer = window.setTimeout(() => {
      this.mouseQuietTimer = 0;
      if (this.disposed) return;
      this.mouseQuiet = false;
      this.syncParams(true);
      if (
        this.wordDeferredByMouse
        && this.wordLoopRunning
        && !this.muted
        && this.wordLevel > 0.005
        && this.ctx?.state === 'running'
      ) {
        this.wordDeferredByMouse = false;
        if (this.wordTimer) window.clearTimeout(this.wordTimer);
        this.wordTimer = window.setTimeout(() => {
          void this.triggerRandomWord();
        }, (1.1 + Math.random() * 1.4) * 1000);
      }
    }, 2200);
  }

  private emitStatus() {
    this.onStatus?.(this.getStatus());
  }

  private syncIosAudioSession(wantMic: boolean) {
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        nav.audioSession.type = wantMic ? 'play-and-record' : 'playback';
      }
    } catch {
      /* ignore on browsers without W3C AudioSession */
    }
  }

  private ensureContextSync(tryResume = true): AudioContext | null {
    if (this.disposed) return null;
    this.syncIosAudioSession(this.state === 'listening');
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const created = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = created;

      this.liveAnalyser = created.createAnalyser();
      this.liveAnalyser.fftSize = 4096;
      this.liveAnalyser.smoothingTimeConstant = 0.22;

      this.fxAnalyser = created.createAnalyser();
      this.fxAnalyser.fftSize = 4096;
      this.fxAnalyser.smoothingTimeConstant = 0.26;

      this.analyzer = new SpectralAnalyzer(this.liveAnalyser, this.fxAnalyser, created.sampleRate);
      this.buildGraph(created);

      created.addEventListener('statechange', () => {
        if (this.disposed) return;
        if (
          created.state === 'running'
          && !this.muted
          && this.ambientTrack !== 'none'
          && this.ambientAudio
          && this.ambientAudio.paused
        ) {
          void this.ambientAudio.play().catch(() => {});
        }
        this.syncParams();
        this.syncWordScheduler();
        this.emitStatus();
      });
    }

    if (tryResume && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.disposed ? null : this.ctx;
  }

  private async ensureContext(): Promise<AudioContext | null> {
    const ctx = this.ensureContextSync(true);
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* ignore */ }
    }
    return this.disposed ? null : ctx;
  }

  private buildGraph(ctx: AudioContext) {
    if (this.graphBuilt) return;
    this.graphBuilt = true;

    const visualBus = ctx.createGain();
    visualBus.gain.value = 1.0;
    if (this.liveAnalyser) visualBus.connect(this.liveAnalyser);

    this.dsp = buildStereoChorusDsp(ctx, this.settings);
    this.dsp.input.connect(visualBus);
    if (this.fxAnalyser) this.dsp.output.connect(this.fxAnalyser);

    const speakerMaster = ctx.createGain();
    speakerMaster.gain.value = 0;
    this.speakerMaster = speakerMaster;

    this.dsp.output.connect(speakerMaster);
    speakerMaster.connect(ctx.destination);

    // Background ambience bus: crossfades smoothly between clean direct stereo (0% Ambient Chorus)
    // and the 4-voice Stereo Chorus + Chorus Decay pipeline (100% Ambient Chorus), keeping visual drive constant!
    const ambientGain = ctx.createGain();
    ambientGain.gain.value = this.ambientLevel;
    this.ambientGain = ambientGain;

    const ambientVisualSend = ctx.createGain();
    ambientVisualSend.gain.value = 0.95;
    this.ambientVisualSend = ambientVisualSend;
    ambientGain.connect(ambientVisualSend);
    ambientVisualSend.connect(visualBus);

    const ambientChorusGain = ctx.createGain();
    ambientChorusGain.gain.value = 0;
    this.ambientChorusGain = ambientChorusGain;
    ambientGain.connect(ambientChorusGain);
    ambientChorusGain.connect(this.dsp.input);

    const ambientSpeakerGain = ctx.createGain();
    ambientSpeakerGain.gain.value = 0;
    this.ambientSpeakerGain = ambientSpeakerGain;
    ambientGain.connect(ambientSpeakerGain);
    ambientSpeakerGain.connect(ctx.destination);

    // Spoken-words bus: sends randomized stereo-panned words into both direct spatial stereo AND
    // the 4-voice Stereo Chorus + Chorus Decay FDN (driving visuals & lush chorus tail together!)
    const wordBusGain = ctx.createGain();
    wordBusGain.gain.value = this.wordLevel;
    this.wordBusGain = wordBusGain;

    const wordDirectSpeakerGain = ctx.createGain();
    wordDirectSpeakerGain.gain.value = 0;
    this.wordDirectSpeakerGain = wordDirectSpeakerGain;
    wordBusGain.connect(wordDirectSpeakerGain);
    wordDirectSpeakerGain.connect(ctx.destination);

    this.syncParams();
  }

  private syncParams(gentleQuietRamp = false) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.dsp?.update(this.settings, now);

    const ambActive = this.ambientPlaying && this.ambientLevel > 0.002;
    const wordsActive = this.wordLevel > 0.005;
    const cSend = Math.max(0, Math.min(1, this.ambientChorus));
    const chorusBusNeeded = this.state === 'listening' || (ambActive && cSend > 0.005) || wordsActive;

    const outVol = this.muted || !chorusBusNeeded || this.settings.outputLevel <= 0.002
      ? 0
      : 2.0 * this.settings.outputLevel;
    this.speakerMaster?.gain.setTargetAtTime(outVol, now, 0.02);

    const effectiveAmbient = this.ambientLevel * (this.mouseQuiet ? 0.56 : 1.0);
    const ambTau = gentleQuietRamp ? 0.28 : 0.035;
    this.ambientGain?.gain.setTargetAtTime(effectiveAmbient, now, ambTau);
    const chorusFeed = ambActive ? cSend * 0.42 : 0;
    const visualFeed = 0.95 - chorusFeed;
    const ambDirectOut = this.muted || !ambActive ? 0 : 0.85 * (1 - cSend);

    this.ambientChorusGain?.gain.setTargetAtTime(chorusFeed, now, 0.03);
    this.ambientVisualSend?.gain.setTargetAtTime(visualFeed, now, 0.03);
    this.ambientSpeakerGain?.gain.setTargetAtTime(ambDirectOut, now, 0.03);

    this.wordBusGain?.gain.setTargetAtTime(this.wordLevel, now, 0.03);
    this.wordDirectSpeakerGain?.gain.setTargetAtTime(this.muted || !wordsActive ? 0 : 0.42, now, 0.03);
  }

  private nextWordIndex(): number {
    if (this.wordBag.length === 0) {
      const indices = SPOKEN_WORD_CLIPS.map((_, idx) => idx);
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
      }
      // Prevent back-to-back repeat across shuffle bag boundaries
      if (indices.length > 1 && indices[indices.length - 1] === this.lastWordIdx) {
        const tmp = indices[indices.length - 1];
        indices[indices.length - 1] = indices[0];
        indices[0] = tmp;
      }
      this.wordBag = indices;
    }
    const next = this.wordBag.pop() ?? 0;
    this.lastWordIdx = next;
    return next;
  }

  private clearWordTimer() {
    if (this.wordTimer) {
      window.clearTimeout(this.wordTimer);
      this.wordTimer = 0;
    }
    this.wordLoopRunning = false;
  }

  private syncWordScheduler() {
    if (this.disposed || this.muted || this.wordLevel <= 0.005) {
      this.clearWordTimer();
      return;
    }
    // Only count down spoken words once AudioContext is genuinely running!
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.wordLoopRunning) return;

    this.wordLoopRunning = true;
    // Varied initial arrival (2.4..5.4s) after audio begins running
    const initialDelayMs = (2.4 + Math.random() * 3.0) * 1000;
    this.wordTimer = window.setTimeout(() => {
      void this.triggerRandomWord();
    }, initialDelayMs);
  }

  private async triggerRandomWord(): Promise<void> {
    if (this.disposed || !this.wordLoopRunning || this.muted || this.wordLevel <= 0.005) {
      this.clearWordTimer();
      return;
    }

    // Pause spoken words while mouse movement quieting mode is active
    if (this.mouseQuiet) {
      this.wordDeferredByMouse = true;
      return;
    }

    // Skewed organic spacing (4.2s..13.8s, mean ~8.4s): occasional closer pairings (~4.5-6s)
    // mixed with spacious 9-13.5s breathing stretches so arrivals never feel metronomic!
    const scheduleNext = (minSec = 4.2, spanSec = 9.6) => {
      if (this.disposed || !this.wordLoopRunning || this.muted || this.wordLevel <= 0.005) return;
      const skewed = Math.pow(Math.random(), 1.25);
      const delayMs = (minSec + skewed * spanSec) * 1000;
      this.wordTimer = window.setTimeout(() => {
        void this.triggerRandomWord();
      }, delayMs);
    };

    // If user is actively speaking into the live mic right now, wait politely for a pause
    // (measured strictly on raw mic input so background ambience never blocks spoken words!)
    if (this.state === 'listening' && this.getMicInputRms() > 0.045) {
      scheduleNext(3.0, 3.5);
      return;
    }

    const ctx = await this.ensureContext();
    if (this.disposed || !ctx || !this.wordLoopRunning || !this.dsp || !this.wordBusGain) {
      this.clearWordTimer();
      return;
    }

    const clip = SPOKEN_WORD_CLIPS[this.nextWordIndex()];
    let buffer = this.wordBuffers.get(clip.slug);
    if (!buffer) {
      try {
        const res = await fetch(clip.url);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && !ct.includes('text/html')) {
          buffer = await ctx.decodeAudioData(await res.arrayBuffer());
          this.wordBuffers.set(clip.slug, buffer);
        }
      } catch {
        buffer = undefined;
      }
    }

    if (this.mouseQuiet) {
      this.wordDeferredByMouse = true;
      return;
    }

    if (buffer && !this.disposed && this.wordLoopRunning && !this.muted && this.wordLevel > 0.005) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      // Subtle grounded micro-inflection (0.985..1.005 — never pitched sharp, keeping calm understated register)
      const rate = 0.985 + Math.random() * 0.02;
      src.playbackRate.value = rate;

      // Random stereo placement (-0.55..+0.55) + gentle clip-level jitter
      const pan = (Math.random() * 2 - 1) * 0.55;
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;

      const clipGain = ctx.createGain();
      clipGain.gain.value = (0.86 + Math.random() * 0.18) * this.wordLevel;

      // Send both to spatial stereo bus AND into the 4-voice Stereo Chorus + Chorus Decay FDN!
      const chorusSend = ctx.createGain();
      chorusSend.gain.value = 0.72;

      src.connect(clipGain);
      clipGain.connect(panner);
      panner.connect(this.wordBusGain);
      clipGain.connect(chorusSend);
      chorusSend.connect(this.dsp.input);

      src.start(now);
      const playedDuration = buffer.duration / rate;
      this.onWord?.({
        slug: clip.slug,
        label: clip.label,
        pan,
        duration: playedDuration,
      });
      this.wordActiveUntil = Math.max(
        this.wordActiveUntil,
        now + playedDuration + this.settings.chorusDecaySec + 0.9,
      );
      src.onended = () => {
        try { src.disconnect(); } catch { /* ignore */ }
        try { clipGain.disconnect(); } catch { /* ignore */ }
        try { panner.disconnect(); } catch { /* ignore */ }
        try { chorusSend.disconnect(); } catch { /* ignore */ }
      };

      // Space next word organically across 4.2..13.8s (skewed mean ~8.4s)
      scheduleNext(4.2, 9.6);
      return;
    }

    scheduleNext(5.0, 7.0);
  }

  private stopAmbientSource(immediate = false) {
    const prevAudio = this.ambientAudio;
    const prevMedia = this.ambientMediaNode;
    const prevGain = this.ambientSourceGain;
    this.ambientAudio = null;
    this.ambientMediaNode = null;
    this.ambientSourceGain = null;
    this.activeAmbientTrack = 'none';
    this.ambientPlaying = false;

    const releaseMedia = () => {
      if (prevAudio) {
        try { prevAudio.pause(); } catch { /* ignore */ }
        try {
          prevAudio.removeAttribute('src');
          prevAudio.load();
        } catch { /* ignore */ }
      }
      try { prevMedia?.disconnect(); } catch { /* ignore */ }
      try { prevGain?.disconnect(); } catch { /* ignore */ }
    };

    if (!immediate && prevAudio && prevGain && this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      try {
        prevGain.gain.cancelScheduledValues(now);
        prevGain.gain.setValueAtTime(prevGain.gain.value, now);
        prevGain.gain.linearRampToValueAtTime(0, now + 0.08);
      } catch {
        /* ignore */
      }
      window.setTimeout(releaseMedia, 110);
    } else {
      releaseMedia();
    }
  }

  /**
   * Streams ambient tracks via a pre-buffered `<audio preload="auto">` element
   * fed into `MediaElementAudioSourceNode` so playback begins after the first
   * ~64 KB chunk (~150 ms) instead of waiting for a 6.5 MB full-file download
   * + 3.5-minute `decodeAudioData`, and never cancels in-flight loads on extra taps.
   */
  private prepareAndPlayAmbient(attemptPlay: boolean): void {
    const trackId = this.ambientTrack;
    const meta = AMBIENT_TRACKS.find(t => t.id === trackId);

    if (!meta || !meta.url || trackId === 'none') {
      this.stopAmbientSource();
      this.ambientMissing = false;
      this.syncParams();
      this.emitStatus();
      return;
    }

    const ctx = this.ensureContextSync(attemptPlay);
    if (this.disposed || !ctx || !this.ambientGain) return;

    // Idempotent fast path: track element & WebAudio node are already wired!
    if (this.ambientAudio && this.ambientMediaNode && this.activeAmbientTrack === trackId) {
      if (attemptPlay && !this.muted && this.ambientAudio.paused) {
        if (this.ambientSourceGain) {
          const now = ctx.currentTime;
          this.ambientSourceGain.gain.cancelScheduledValues(now);
          this.ambientSourceGain.gain.setValueAtTime(0, now);
          this.ambientSourceGain.gain.linearRampToValueAtTime(1, now + 0.14);
        }
        void this.ambientAudio.play().catch(() => {});
      }
      return;
    }

    this.stopAmbientSource();

    const audio = new Audio();
    audio.preload = 'auto';
    audio.loop = true;
    (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    audio.src = meta.url;

    const startOffset = TRACK_START_OFFSETS_SEC[trackId] ?? 0;
    if (startOffset > 0) {
      const seekToEntry = () => {
        if (this.ambientAudio !== audio || this.disposed) return;
        try {
          if (audio.duration > startOffset + 2 && audio.currentTime < startOffset) {
            audio.currentTime = startOffset;
          }
        } catch {
          /* ignore */
        }
      };
      if (audio.readyState >= 1) seekToEntry();
      else audio.addEventListener('loadedmetadata', seekToEntry, { once: true });
    }

    const srcGain = ctx.createGain();
    const now = ctx.currentTime;
    srcGain.gain.setValueAtTime(0, now);
    srcGain.gain.linearRampToValueAtTime(1, now + 0.16);

    const mediaNode = ctx.createMediaElementSource(audio);
    mediaNode.connect(srcGain);
    srcGain.connect(this.ambientGain);

    this.ambientAudio = audio;
    this.ambientMediaNode = mediaNode;
    this.ambientSourceGain = srcGain;
    this.activeAmbientTrack = trackId;
    this.ambientMissing = false;

    audio.addEventListener('playing', () => {
      if (this.ambientAudio !== audio || this.disposed) return;
      this.ambientPlaying = true;
      this.ambientMissing = false;
      this.syncParams();
      this.syncWordScheduler();
      this.emitStatus();
    });

    audio.addEventListener('pause', () => {
      if (this.ambientAudio !== audio || this.disposed) return;
      this.ambientPlaying = false;
      this.syncParams();
      this.emitStatus();
    });

    audio.addEventListener('error', () => {
      if (this.ambientAudio !== audio || this.disposed) return;
      this.ambientPlaying = false;
      this.ambientMissing = true;
      this.syncParams();
      this.emitStatus();
    });

    // Setting audio.src with preload='auto' starts streaming immediately; attempt autoplay right away when unmuted
    if (attemptPlay && !this.muted) {
      void audio.play().catch(() => {});
    }
    this.syncParams();
    this.emitStatus();
  }

  private getMicInputRms(): number {
    if (!this.micAnalyser) return 0;
    this.micAnalyser.getFloatTimeDomainData(this.micPcmBuf);
    let sum = 0;
    for (let i = 0; i < this.micPcmBuf.length; i++) {
      const s = this.micPcmBuf[i];
      sum += s * s;
    }
    return Math.sqrt(sum / this.micPcmBuf.length);
  }

  private stopMicOnly() {
    this.micAnalyser = null;
    for (const node of this.micNodes) {
      try { node.disconnect(); } catch { /* ignore */ }
    }
    this.micNodes = [];
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch { /* ignore */ }
      this.micSource = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) track.stop();
      this.micStream = null;
    }
  }

  async toggleListening(): Promise<AudioStatusSnapshot> {
    const ctx = await this.ensureContext();
    if (this.disposed || !ctx) return this.getStatus();

    if (this.state === 'listening') {
      this.stopMicOnly();
      this.state = 'silent';
      this.syncIosAudioSession(false);
      this.syncParams();
      this.emitStatus();
      return this.getStatus();
    }

    this.syncIosAudioSession(true);

    // Ensure background ambience & spoken-word scheduler also start once audio is unlocked
    if (!this.muted && this.ambientTrack !== 'none') {
      this.prepareAndPlayAmbient(true);
    }
    this.syncWordScheduler();

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        // CRITICAL FOR PHRASE-ONSET INTEGRITY:
        // Disable WebRTC `noiseSuppression` & `autoGainControl` so Chrome's VAD gate
        // never swallows the first 80-150 ms of a new phrase or clamps sustain tails!
        // Keep `echoCancellation: true` for open-speaker feedback protection, and use
        // our own always-open 3.2x preamp + fast WebAudio compressor for full levels.
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        if (this.disposed) {
          stream.getTracks().forEach(t => t.stop());
          return this.getStatus();
        }
        this.micDenied = false;
        this.micStream = stream;
        this.micSource = ctx.createMediaStreamSource(stream);

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 80;
        hp.Q.value = 0.707;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 8500;
        lp.Q.value = 0.707;

        // Strong linear preamp compensating for raw un-AGC'd mic level (+10.6 dB before 1.55x makeup + 2.0x master)
        const micGain = ctx.createGain();
        micGain.gain.value = 3.4;

        const micAnalyser = ctx.createAnalyser();
        micAnalyser.fftSize = 512;
        this.micAnalyser = micAnalyser;

        this.micSource.connect(hp);
        hp.connect(lp);
        lp.connect(micGain);
        lp.connect(micAnalyser);
        if (this.dsp) micGain.connect(this.dsp.input);
        this.micNodes = [hp, lp, micGain, micAnalyser];

        this.state = 'listening';
        this.syncParams();
        this.emitStatus();
        return this.getStatus();
      } catch {
        this.micDenied = true;
        this.emitStatus();
      }
    } else {
      this.micDenied = true;
      this.emitStatus();
    }

    return this.getStatus();
  }

  sampleFeatures(dt: number): AudioFeatures {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));

    if (this.testSignalEnabled && this.state !== 'listening') {
      return this.testSignal.step(safeDt, 'speech');
    }

    const wordsFlowing = Boolean(this.ctx && this.wordActiveUntil > this.ctx.currentTime);
    const hasLiveSignal = this.state === 'listening'
      || (this.ambientPlaying && this.ambientLevel > 0.002)
      || wordsFlowing;
    if (!this.ctx || this.ctx.state !== 'running' || !this.analyzer || !hasLiveSignal) {
      const f = this.emptyFeatures;
      const decay = Math.exp(-safeDt * 8.0);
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
      return f;
    }

    this.analyzer.update(safeDt, true);
    return this.analyzer.features;
  }

  destroy() {
    this.disposed = true;
    if (this.mouseQuietTimer) {
      window.clearTimeout(this.mouseQuietTimer);
      this.mouseQuietTimer = 0;
    }
    this.clearWordTimer();
    this.stopMicOnly();
    this.stopAmbientSource(true);
    this.dsp?.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
