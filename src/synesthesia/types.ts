export type ParadigmId = 'threads' | 'spectrogram' | 'caustics' | 'threadsBands' | 'all';

export type AmbientTrackId =
  | 'office'
  | 'river-of-time'
  | 'haze'
  | 'keyboard-typing'
  | 'black-forest'
  | 'oakley-forest'
  | 'desert-morning'
  | 'suburban-evening'
  | 'oslo-skyline'
  | 'city-night'
  | 'none';

export interface AmbientTrackOption {
  id: AmbientTrackId;
  label: string;
  url: string | null;
}

export const AMBIENT_TRACKS: readonly AmbientTrackOption[] = [
  {
    id: 'haze',
    label: 'Music · Haze',
    url: '/ambience/haze-hanna-lindgren.mp3',
  },
  {
    id: 'river-of-time',
    label: 'Music · River of Time',
    url: '/ambience/river-of-time-resonant-circuits.mp3',
  },
  {
    id: 'office',
    label: 'Busy Office',
    url: '/ambience/busy-office.mp3',
  },
  {
    id: 'keyboard-typing',
    label: 'Fast Keyboard Typing',
    url: '/ambience/keyboard-typing-fast.mp3',
  },
  {
    id: 'black-forest',
    label: 'Black Forest Birdsong',
    url: '/ambience/black-forest-birdsong.mp3',
  },
  {
    id: 'oakley-forest',
    label: 'Oakley Forest',
    url: '/ambience/oakley-forest.mp3',
  },
  {
    id: 'desert-morning',
    label: 'Desert Mountainside Morning',
    url: '/ambience/desert-saddle-mountain-morning.mp3',
  },
  {
    id: 'suburban-evening',
    label: 'Evening Crickets & Hum',
    url: '/ambience/suburban-evening-crickets.mp3',
  },
  {
    id: 'oslo-skyline',
    label: 'Oslo Distant Skyline',
    url: '/ambience/urban-oslo-skyline.mp3',
  },
  {
    id: 'city-night',
    label: 'Urban City Night',
    url: '/ambience/urban-city-night.mp3',
  },
  {
    id: 'none',
    label: 'Off (No Ambience)',
    url: null,
  },
];

export const SPOKEN_WORD_CLIPS: readonly { slug: string; label: string; url: string }[] = [
  { slug: 'innovate', label: 'Innovate', url: '/words/innovate.mp3?v=2' },
  { slug: 'analogy', label: 'Analogy', url: '/words/analogy.mp3?v=2' },
  { slug: 'semantics', label: 'Semantics', url: '/words/semantics.mp3?v=2' },
  { slug: 'knowledge-graph', label: 'Knowledge graph', url: '/words/knowledge-graph.mp3?v=2' },
  { slug: 'join-semilattice', label: 'Join semilattice', url: '/words/join-semilattice.mp3?v=2' },
  { slug: 'isomorphism', label: 'Isomorphism', url: '/words/isomorphism.mp3?v=2' },
  { slug: 'fixed-point', label: 'Fixed point', url: '/words/fixed-point.mp3?v=2' },
  { slug: 'ontology', label: 'Ontology', url: '/words/ontology.mp3?v=2' },
  { slug: 'homotopy', label: 'Homotopy', url: '/words/homotopy.mp3?v=2' },
  { slug: 'emergence', label: 'Emergence', url: '/words/emergence.mp3?v=2' },
  { slug: 'bisimulation', label: 'Bisimulation', url: '/words/bisimulation.mp3?v=2' },
  { slug: 'invariance', label: 'Invariance', url: '/words/invariance.mp3?v=2' },
  { slug: 'phase-space', label: 'Phase space', url: '/words/phase-space.mp3?v=2' },
  { slug: 'eigenvalue', label: 'Eigenvalue', url: '/words/eigenvalue.mp3?v=2' },
  { slug: 'morphogenesis', label: 'Morphogenesis', url: '/words/morphogenesis.mp3?v=2' },
  { slug: 'adjunction', label: 'Adjunction', url: '/words/adjunction.mp3?v=2' },
  { slug: 'resonance', label: 'Resonance', url: '/words/resonance.mp3?v=2' },
  { slug: 'counterpoint', label: 'Counterpoint', url: '/words/counterpoint.mp3?v=2' },
  { slug: 'synesthesia', label: 'Synesthesia', url: '/words/synesthesia.mp3?v=2' },
];

export interface SynesthesiaParams {
  /** Authentic 3D WebGPU Luminous Threads visibility/intensity (0..1 -> 0-100%). */
  threads: number;
  /** Crisp colorful 32-band speech spectrogram (0..1 -> 0-100%). */
  spectrogram: number;
  /** Refractive Acoustic Caustics wave optics (0..1 -> 0-100%). */
  caustics: number;

  // Luminous Threads motion style blend controls (0..1 -> 0-100% each)
  /** Elastic in-place rhythmic sway, acoustic bowing & frequency tilt (0-100%). */
  threadDance: number;
  /** Regional cluster expansion & contraction driven by vocal frequency bands (0-100%). */
  threadBreath: number;
  /** Non-returning 3D swim-through with foveal parting & distortion around gaze (0-100%). */
  threadSwim: number;

  /** Global optical afterimage half-life in seconds (0.0..2.5 s). */
  trailDecaySec: number;
  /** Chromatic RGB prism dispersion strength (0..1 -> 0-100%). */
  prismSpread: number;
  /** Corner wordmark visibility (0..1 -> 0-100%). */
  wordmarkPresence: number;

  // Audio processing controls (pure standard 4-voice quadrature stereo chorus + chorus sustain)
  /** Master processed voice output level (0..1 -> 0-100%). */
  outputLevel: number;
  /** Standard equal-power wet/dry chorus mix (0..1 -> 0-100%, default 70%). */
  chorusMix: number;
  /** Stereo chorus LFO rate in Hertz (0.15..2.50 Hz, default 0.65 Hz). */
  chorusRateHz: number;
  /** Stereo chorus delay depth excursion in milliseconds (0.0..2.5 ms, default 1.35 ms). */
  chorusSweepMs: number;
  /** Modulated stereo chorus sustain / bloom RT60 decay time in seconds (0.00..3.00 s, default 0.75 s). */
  chorusDecaySec: number;

  // Background ambient sound bed (plays both solo when mic is off and underneath live mic)
  /** Selected background ambience track (default 'haze'). */
  ambientTrack: AmbientTrackId;
  /** Background ambience playback level (0..1 -> 0-100%, default 35%). */
  ambientLevel: number;
  /** How much of the background ambience routes through the Stereo Chorus pipeline (0..1 -> 0-100%, default 0%). */
  ambientChorus: number;
  /** Randomized ~5s spoken conceptual words level in Daniel 1 voice (0..1 -> 0-100%, default 58%). */
  wordLevel: number;
  /** Faint center-outward filament word puffs synchronized to spoken words (default true). */
  wordPuffs: boolean;
}

export const PARADIGM_PRESETS: Record<ParadigmId, { label: string; blurb: string; params: Partial<SynesthesiaParams> }> = {
  threads: {
    label: 'Luminous Threads',
    blurb: 'Blendable 3D luminous filaments: dancing in place, regional breathing, and foveal swim-through',
    params: {
      threads: 1.0,
      spectrogram: 0.0,
      caustics: 0.0,
      threadDance: 0.65,
      threadBreath: 0.45,
      threadSwim: 0.35,
      trailDecaySec: 0.00,
      prismSpread: 0.55,
    },
  },
  spectrogram: {
    label: 'Banded Spectrogram',
    blurb: '32-band colorful speech spectrogram fracturing cleanly over time',
    params: { threads: 0.0, spectrogram: 1.0, caustics: 0.0, trailDecaySec: 0.10, prismSpread: 0.55 },
  },
  caustics: {
    label: 'Acoustic Caustics',
    blurb: 'Symmetric 4-edge refractive wave optics & prism-edged light focusing',
    params: { threads: 0.0, spectrogram: 0.0, caustics: 1.0, trailDecaySec: 0.18, prismSpread: 0.75 },
  },
  threadsBands: {
    label: 'Threads + Bands',
    blurb: '3D luminous threads layered with crisp colorful bands',
    params: {
      threads: 0.95,
      spectrogram: 0.70,
      caustics: 0.0,
      threadDance: 0.60,
      threadBreath: 0.45,
      threadSwim: 0.35,
      trailDecaySec: 0.00,
      prismSpread: 0.55,
    },
  },
  all: {
    label: 'All Three Blended',
    blurb: 'Signature blend: breathing swim-through threads, 4-edge caustics, and subtle bands',
    params: {
      threads: 1.00,
      spectrogram: 0.18,
      caustics: 0.44,
      threadDance: 0.00,
      threadBreath: 0.80,
      threadSwim: 1.00,
      trailDecaySec: 0.50,
      prismSpread: 0.66,
    },
  },
};

export const DEFAULT_PARAMS: SynesthesiaParams = {
  threads: 1.00,
  spectrogram: 0.18,
  caustics: 0.44,
  threadDance: 0.00,
  threadBreath: 0.80,
  threadSwim: 1.00,
  trailDecaySec: 0.50,
  prismSpread: 0.66,
  wordmarkPresence: 0.90,
  outputLevel: 0.80,
  chorusMix: 0.70,
  chorusRateHz: 1.05,
  chorusSweepMs: 0.55,
  chorusDecaySec: 0.75,
  ambientTrack: 'haze',
  ambientLevel: 0.35,
  ambientChorus: 0.0,
  wordLevel: 0.58,
  wordPuffs: true,
};
