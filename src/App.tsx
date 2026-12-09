import { useCallback, useEffect, useRef, useState } from 'react';
import '@fontsource-variable/inter';
import { SPECTRUM_BINS, type AudioFeatures } from './audio/analyzer';
import { SynestheticAudioEngine, type AudioStatusSnapshot } from './audio/engine';
import { CornerWordmark } from './synesthesia/CornerWordmark';
import { FilamentLinksBar } from './synesthesia/FilamentLinksBar';
import { GeometricToggle } from './synesthesia/GeometricToggle';
import { SynesthesiaRenderer } from './synesthesia/renderer';
import { TessellatedContact } from './synesthesia/TessellatedContact';
import { WordPuffOverlay, type WordPuffOverlayHandle } from './synesthesia/WordPuffOverlay';
import {
  AMBIENT_TRACKS,
  DEFAULT_PARAMS,
  PARADIGM_PRESETS,
  SPOKEN_WORD_CLIPS,
  type AmbientTrackId,
  type ParadigmId,
  type SynesthesiaParams,
} from './synesthesia/types';
import './App.css';

const urlParams = new URLSearchParams(location.search);
const pureOnLoad = urlParams.has('pure');
const labOnLoad = urlParams.has('lab') && !pureOnLoad;
const mutedOnLoad = urlParams.has('mute');
const testSignalOnLoad = urlParams.has('testSignal');
const testPuffOnLoad = urlParams.has('testPuff');
const initialModeParam = urlParams.get('mode') as ParadigmId | null;
const initialPreset: ParadigmId | 'custom' = initialModeParam && initialModeParam in PARADIGM_PRESETS
  ? initialModeParam
  : 'custom';

function makeInitialParams(): SynesthesiaParams {
  if (initialPreset === 'custom') return { ...DEFAULT_PARAMS };
  return { ...DEFAULT_PARAMS, ...PARADIGM_PRESETS[initialPreset].params };
}

function createZeroFeatures(): AudioFeatures {
  return {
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
}

const PRESET_ORDER: ParadigmId[] = ['threads', 'spectrogram', 'caustics', 'threadsBands', 'all'];

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<SynestheticAudioEngine | null>(null);
  const rendererRef = useRef<SynesthesiaRenderer | null>(null);
  const wordPuffRef = useRef<WordPuffOverlayHandle>(null);
  const featuresRef = useRef<AudioFeatures>(createZeroFeatures());

  const [params, setParams] = useState<SynesthesiaParams>(makeInitialParams);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const [activePreset, setActivePreset] = useState<ParadigmId | 'custom'>(initialPreset);
  const [audioStatus, setAudioStatus] = useState<AudioStatusSnapshot>({
    state: 'silent',
    audioUnlocked: false,
    micDenied: false,
    muted: mutedOnLoad,
    ambientPlaying: false,
    ambientMissing: false,
  });
  const statusRef = useRef(audioStatus);
  statusRef.current = audioStatus;

  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [fallbackReason, setFallbackReason] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);
  const reducedRef = useRef(false);

  const [labOpen, setLabOpen] = useState(labOnLoad);
  const [pureView, setPureView] = useState(pureOnLoad);
  const [contactOpen, setContactOpen] = useState(() => urlParams.has('contact'));

  const applyPreset = useCallback((id: ParadigmId) => {
    setActivePreset(id);
    setParams(prev => ({ ...prev, ...PARADIGM_PRESETS[id].params }));
  }, []);

  const updateParam = useCallback(<K extends keyof SynesthesiaParams>(key: K, value: SynesthesiaParams[K]) => {
    setParams(prev => ({ ...prev, [key]: value }));
    if (key === 'caustics' || key === 'threads' || key === 'spectrogram') {
      setActivePreset('custom');
    }
    if (key === 'outputLevel') {
      audioRef.current?.updateChorus({ outputLevel: Number(value) });
    } else if (key === 'chorusMix') {
      audioRef.current?.updateChorus({ chorusMix: Number(value) });
    } else if (key === 'chorusRateHz') {
      audioRef.current?.updateChorus({ chorusRateHz: Number(value) });
    } else if (key === 'chorusSweepMs') {
      audioRef.current?.updateChorus({ chorusSweepMs: Number(value) });
    } else if (key === 'chorusDecaySec') {
      audioRef.current?.updateChorus({ chorusDecaySec: Number(value) });
    } else if (key === 'ambientTrack') {
      audioRef.current?.updateAmbient({ ambientTrack: value as AmbientTrackId }, !statusRef.current.muted);
    } else if (key === 'ambientLevel') {
      audioRef.current?.updateAmbient({ ambientLevel: Number(value) }, !statusRef.current.muted);
    } else if (key === 'ambientChorus') {
      audioRef.current?.updateAmbient({ ambientChorus: Number(value) }, !statusRef.current.muted);
    } else if (key === 'wordLevel') {
      audioRef.current?.updateAmbient({ wordLevel: Number(value) }, !statusRef.current.muted);
    }
  }, []);

  const handleToggleMic = useCallback(() => {
    void audioRef.current?.toggleListening();
  }, []);

  const handleToggleContact = useCallback(() => {
    setContactOpen(prev => {
      const next = !prev;
      if (next) setLabOpen(false);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    const nextMuted = !statusRef.current.muted;
    engine.setMuted(nextMuted);
    if (!nextMuted) {
      engine.unlockAmbientIfNeeded();
    }
  }, []);

  useEffect(() => {
    const engine = new SynestheticAudioEngine(
      status => setAudioStatus(status),
      testSignalOnLoad,
      mutedOnLoad,
    );
    engine.setWordListener(event => {
      if (paramsRef.current.wordPuffs !== false) {
        wordPuffRef.current?.spawn(event);
      }
    });
    engine.updateChorus({
      outputLevel: paramsRef.current.outputLevel,
      chorusMix: paramsRef.current.chorusMix,
      chorusRateHz: paramsRef.current.chorusRateHz,
      chorusSweepMs: paramsRef.current.chorusSweepMs,
      chorusDecaySec: paramsRef.current.chorusDecaySec,
    });
    engine.updateAmbient({
      ambientTrack: paramsRef.current.ambientTrack,
      ambientLevel: paramsRef.current.ambientLevel,
      ambientChorus: paramsRef.current.ambientChorus,
      wordLevel: paramsRef.current.wordLevel,
    });
    if (mutedOnLoad) engine.setMuted(true);
    else engine.startAmbientAutostart();
    audioRef.current = engine;

    let testPuffTimer = 0;
    if (testPuffOnLoad) {
      const sample = SPOKEN_WORD_CLIPS[4];
      testPuffTimer = window.setTimeout(() => {
        if (paramsRef.current.wordPuffs !== false) {
          wordPuffRef.current?.spawn({
            slug: sample.slug,
            label: sample.label,
            pan: 0,
            duration: 1.35,
          });
        }
      }, 220);
    }

    // Auto-unlock background ambience on first user interaction if browser blocked initial autostart
    // (include touchstart + touchend + click for instant first-touch iOS Safari WebAudio unlock;
    // skip pre-setting `'playback'` session when tapping the mic toggle so `toggleListening()` enters
    // `'play-and-record'` directly without a double AVAudioSession switch!)
    const onFirstGesture = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-mic-toggle]')) {
        return;
      }
      if (!statusRef.current.muted) {
        engine.unlockAmbientIfNeeded();
      }
    };
    const onVisibility = () => {
      if (!document.hidden && !statusRef.current.muted) {
        engine.resumeIfInterrupted();
      }
    };
    // Mild quieting mode on recent mouse movement: lowers music gently & pauses spoken words
    let lastMouseX: number | null = null;
    let lastMouseY: number | null = null;
    const onMouseMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      if (lastMouseX !== null && lastMouseY !== null) {
        if (Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY) >= 2) {
          engine.notifyMouseActivity();
        }
      }
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    };

    window.addEventListener('touchstart', onFirstGesture, { passive: true });
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('touchend', onFirstGesture, { passive: true });
    window.addEventListener('click', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture);
    window.addEventListener('pointermove', onMouseMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (testPuffTimer) window.clearTimeout(testPuffTimer);
      window.removeEventListener('touchstart', onFirstGesture);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchend', onFirstGesture);
      window.removeEventListener('click', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('pointermove', onMouseMove);
      document.removeEventListener('visibilitychange', onVisibility);
      engine.destroy();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let frame = 0;
    let resizeTimer = 0;
    let observer: ResizeObserver | undefined;
    let renderer: SynesthesiaRenderer | undefined;
    let lastNow = performance.now();
    let elapsed = 0;

    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const syncReduced = () => {
      reducedRef.current = mq.matches;
      setReducedMotion(mq.matches);
    };
    syncReduced();
    mq.addEventListener('change', syncReduced);

    const fail = (err: unknown) => {
      if (disposed) return;
      const msg = err instanceof Error ? err.message : 'WebGPU is unavailable in this browser.';
      console.warn('Synesthetic WebGPU fallback:', err);
      cancelAnimationFrame(frame);
      setReady(false);
      setFallback(true);
      setFallbackReason(msg);
      setLabOpen(true);
    };

    const boot = async () => {
      if (!canvasRef.current) return;
      const created = await SynesthesiaRenderer.create(canvasRef.current, () => disposed);
      if (disposed || !created) {
        created?.destroy();
        return;
      }
      renderer = created;
      rendererRef.current = renderer;
      renderer.device.lost.then(info => {
        if (info.reason !== 'destroyed') fail(info.message);
      });
      renderer.device.addEventListener('uncapturederror', event => fail(event.error));

      let prevSize = '';
      const resize = () => {
        if (disposed || !canvasRef.current || !renderer) return;
        const { width, height } = canvasRef.current.getBoundingClientRect();
        if (width < 1 || height < 1) return;
        const dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2_400_000 / (width * height)));
        const key = `${Math.round(width)}:${Math.round(height)}:${dpr.toFixed(2)}`;
        if (key === prevSize) return;
        prevSize = key;
        renderer.resize(width, height, dpr);
      };
      resize();
      setReady(true);

      observer = new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(resize, 120);
      });
      observer.observe(canvasRef.current);

      lastNow = performance.now();
      const tick = (now: number) => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
        lastNow = now;

        if (!document.hidden) {
          elapsed += reducedRef.current ? dt * 0.2 : dt;
          const features = audioRef.current?.sampleFeatures(dt) ?? featuresRef.current;
          featuresRef.current = features;

          const st = statusRef.current.state;
          const stateCode = st === 'listening' ? 1 : 0;
          renderer?.render(elapsed, dt, features, paramsRef.current, stateCode, reducedRef.current);
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    boot().catch(fail);

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement
        || event.target instanceof HTMLTextAreaElement
        || event.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (event.key >= '1' && event.key <= '5') {
        const preset = PRESET_ORDER[Number(event.key) - 1];
        if (preset) applyPreset(preset);
      } else if (event.key === 'l' || event.key === 'L') {
        setPureView(false);
        setLabOpen(v => {
          const next = !v;
          if (next) setContactOpen(false);
          return next;
        });
      } else if (event.key === 'h' || event.key === 'H') {
        setPureView(v => {
          const next = !v;
          if (next) setLabOpen(false);
          return next;
        });
      } else if (event.key === 'Escape') {
        setLabOpen(false);
        setContactOpen(false);
      } else if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        handleToggleMic();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(resizeTimer);
      observer?.disconnect();
      mq.removeEventListener('change', syncReduced);
      window.removeEventListener('keydown', onKeyDown);
      renderer?.destroy();
      rendererRef.current = null;
    };
  }, [applyPreset, handleToggleMic]);

  const isListening = audioStatus.state === 'listening';
  const hasAmbience = audioStatus.ambientPlaying && params.ambientLevel > 0.005;
  const statusLabel = isListening
    ? audioStatus.muted
      ? 'Mic (Muted)'
      : hasAmbience
        ? 'Mic + Ambience'
        : 'Live Mic'
    : audioStatus.micDenied
      ? 'Mic Blocked'
      : hasAmbience
        ? audioStatus.muted
          ? 'Ambience (Muted)'
          : 'Ambience · Click shape'
        : 'Quiet · Click shape';

  return (
    <main className={`experience ${ready ? 'is-ready' : ''} ${fallback ? 'is-fallback' : ''}`}>
      <h1 className="sr-only">synesthetic systems</h1>
      <p className="sr-only">Synesthetic Systems — pure audio-reactive synesthesia experience.</p>

      <canvas ref={canvasRef} className="synesthesia-canvas" aria-hidden="true" />

      {/* Very faint center-outward spoken-word filament puff overlay (disablable in Lab) */}
      <WordPuffOverlay
        ref={wordPuffRef}
        featuresRef={featuresRef}
        enabled={params.wordPuffs !== false}
        reducedMotion={reducedMotion}
      />

      {/* Permanently anchored, slightly twitching luminous-thread corner wordmark */}
      <CornerWordmark
        featuresRef={featuresRef}
        presence={params.wordmarkPresence}
        reducedMotion={reducedMotion}
      />

      {/* Lower-left plain, unlit randomized geometric microphone control */}
      <GeometricToggle
        active={isListening}
        onToggle={handleToggleMic}
        reducedMotion={reducedMotion}
        variant="mic"
      />

      {/* Hidden hover-emerging luminous-thread project links along the bottom edge */}
      <FilamentLinksBar
        featuresRef={featuresRef}
        reducedMotion={reducedMotion}
      />

      {/* Lower-right randomized geometric shape summoning the flying tessellated contact form */}
      <GeometricToggle
        active={contactOpen}
        onToggle={handleToggleContact}
        reducedMotion={reducedMotion}
        variant="contact"
      />

      <TessellatedContact
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        reducedMotion={reducedMotion}
      />

      {/* Discreet parametric testbed drawer for comparing & mixing lighting paradigms */}
      {!pureView && (
        <div className="lab-shell">
          <button
            type="button"
            className="lab-toggle"
            onClick={() => setLabOpen(v => {
              const next = !v;
              if (next) setContactOpen(false);
              return next;
            })}
            aria-expanded={labOpen}
            aria-controls="synesthesia-lab"
          >
            {labOpen ? 'Close Lab' : 'Lab'}
          </button>

          {labOpen && (
            <aside className="lab-panel" id="synesthesia-lab" aria-label="Synesthesia lighting testbed">
              <div className="lab-header">
                <span className="lab-title">LIGHTING LAB</span>
                <span className={`lab-status state-${isListening ? 'listening' : 'idle'}`}>
                  {statusLabel}
                </span>
              </div>

              {fallback ? (
                <p className="lab-note">{fallbackReason || 'Live shaders require WebGPU.'}</p>
              ) : (
                <>
                  <div className="preset-grid" role="group" aria-label="Visual paradigms">
                    {PRESET_ORDER.map((id, idx) => (
                      <button
                        key={id}
                        type="button"
                        className={`preset-btn ${activePreset === id ? 'is-active' : ''}`}
                        onClick={() => applyPreset(id)}
                      >
                        <span className="preset-key">{idx + 1}</span>
                        <span>{PARADIGM_PRESETS[id].label}</span>
                      </button>
                    ))}
                  </div>

                  {activePreset !== 'custom' && (
                    <p className="preset-blurb">{PARADIGM_PRESETS[activePreset].blurb}</p>
                  )}

                  <div className="lab-section">
                    <div className="lab-section-title">Visual Mix</div>
                    {(
                      [
                        ['threads', 'Luminous Threads'],
                        ['spectrogram', 'Banded Spectrogram'],
                        ['caustics', 'Acoustic Caustics'],
                      ] as const
                    ).map(([key, label]) => (
                      <label className="slider-row" key={key}>
                        <span>{label}</span>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={params[key]}
                          onChange={e => updateParam(key, Number(e.target.value))}
                        />
                        <output>{Math.round(params[key] * 100)}%</output>
                      </label>
                    ))}
                  </div>

                  <div className="lab-section">
                    <div className="lab-section-title">Thread Motion</div>
                    {(
                      [
                        ['threadDance', 'Dancing'],
                        ['threadBreath', 'Breathing'],
                        ['threadSwim', 'Swim-Through'],
                      ] as const
                    ).map(([key, label]) => (
                      <label className="slider-row" key={key}>
                        <span>{label}</span>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={params[key]}
                          onChange={e => updateParam(key, Number(e.target.value))}
                        />
                        <output>{Math.round(params[key] * 100)}%</output>
                      </label>
                    ))}
                  </div>

                  <div className="lab-section">
                    <div className="lab-section-title">Background Ambience</div>
                    <label className="select-row">
                      <span>Sound</span>
                      <select
                        className="lab-select"
                        value={params.ambientTrack}
                        onChange={e => updateParam('ambientTrack', e.target.value as AmbientTrackId)}
                      >
                        {AMBIENT_TRACKS.map(t => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="slider-row">
                      <span>Ambient Level</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.ambientLevel}
                        onChange={e => updateParam('ambientLevel', Number(e.target.value))}
                      />
                      <output>{Math.round(params.ambientLevel * 100)}%</output>
                    </label>
                    <label className="slider-row">
                      <span>Ambient Chorus</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.ambientChorus}
                        onChange={e => updateParam('ambientChorus', Number(e.target.value))}
                      />
                      <output>{Math.round(params.ambientChorus * 100)}%</output>
                    </label>
                    <label className="slider-row">
                      <span>Spoken Words</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.wordLevel}
                        onChange={e => updateParam('wordLevel', Number(e.target.value))}
                      />
                      <output>{Math.round(params.wordLevel * 100)}%</output>
                    </label>
                    <div className="toggle-row">
                      <span id="word-puffs-label">Word Puffs</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={params.wordPuffs !== false}
                        aria-labelledby="word-puffs-label"
                        className={`lab-switch ${params.wordPuffs !== false ? 'is-on' : ''}`}
                        onClick={() => updateParam('wordPuffs', !(params.wordPuffs !== false))}
                      >
                        <span className="lab-switch-dot" aria-hidden="true" />
                        <span>{params.wordPuffs !== false ? 'On' : 'Off'}</span>
                      </button>
                    </div>
                    {audioStatus.ambientMissing && params.ambientTrack !== 'none' && (
                      <p className="lab-subnote">
                        Audio file pending download into <code>public/ambience/</code>.
                      </p>
                    )}
                  </div>

                  <div className="lab-section">
                    <div className="lab-section-title">Stereo Chorus</div>
                    <label className="slider-row">
                      <span>Output Level</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.outputLevel}
                        onChange={e => updateParam('outputLevel', Number(e.target.value))}
                      />
                      <output>{Math.round(params.outputLevel * 100)}%</output>
                    </label>
                    <label className="slider-row">
                      <span>Chorus Mix</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.chorusMix}
                        onChange={e => updateParam('chorusMix', Number(e.target.value))}
                      />
                      <output>{Math.round(params.chorusMix * 100)}%</output>
                    </label>
                    <label className="slider-row">
                      <span>Chorus Rate</span>
                      <input
                        type="range"
                        min="0.15"
                        max="2.50"
                        step="0.05"
                        value={params.chorusRateHz}
                        onChange={e => updateParam('chorusRateHz', Number(e.target.value))}
                      />
                      <output>{params.chorusRateHz.toFixed(2)} Hz</output>
                    </label>
                    <label className="slider-row">
                      <span>Chorus Depth</span>
                      <input
                        type="range"
                        min="0"
                        max="2.5"
                        step="0.05"
                        value={params.chorusSweepMs}
                        onChange={e => updateParam('chorusSweepMs', Number(e.target.value))}
                      />
                      <output>±{params.chorusSweepMs.toFixed(2)} ms</output>
                    </label>
                    <label className="slider-row">
                      <span>Chorus Decay</span>
                      <input
                        type="range"
                        min="0"
                        max="3.0"
                        step="0.05"
                        value={params.chorusDecaySec}
                        onChange={e => updateParam('chorusDecaySec', Number(e.target.value))}
                      />
                      <output>{params.chorusDecaySec.toFixed(2)} s</output>
                    </label>
                  </div>

                  <div className="lab-section">
                    <div className="lab-section-title">Optics</div>
                    <label className="slider-row">
                      <span>Trail Decay</span>
                      <input
                        type="range"
                        min="0"
                        max="2.5"
                        step="0.05"
                        value={params.trailDecaySec}
                        onChange={e => updateParam('trailDecaySec', Number(e.target.value))}
                      />
                      <output>{params.trailDecaySec.toFixed(2)} s</output>
                    </label>
                    <label className="slider-row">
                      <span>Prism Spread</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.prismSpread}
                        onChange={e => updateParam('prismSpread', Number(e.target.value))}
                      />
                      <output>{Math.round(params.prismSpread * 100)}%</output>
                    </label>
                    <label className="slider-row">
                      <span>Wordmark</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={params.wordmarkPresence}
                        onChange={e => updateParam('wordmarkPresence', Number(e.target.value))}
                      />
                      <output>{Math.round(params.wordmarkPresence * 100)}%</output>
                    </label>
                  </div>

                  <div className="lab-actions">
                    <button type="button" className="seed-btn" onClick={handleToggleMute}>
                      {audioStatus.muted ? 'Unmute Audio' : 'Mute Audio'}
                    </button>
                    <button
                      type="button"
                      className="pure-btn"
                      onClick={() => { setPureView(true); setLabOpen(false); }}
                    >
                      Pure View <kbd>H</kbd>
                    </button>
                  </div>
                  <p className="lab-hint">
                    Click the lower-left shape (or press Space) to awaken the voice-reactive visuals—different thread clusters expand and contract with frequency while acoustic caustics radiate from all four edges.
                  </p>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </main>
  );
}

export default App;
