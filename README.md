# Synesthetic Systems

A fullscreen audio-reactive WebGPU synesthesia experience for `synesthetic.systems`.

## Architecture

- **Visual Layers (`src/synesthesia/`):**
  - **Luminous Threads (`threads.ts`):** Periodic 3D curved cubic-Bézier spectral filament tapestry with three blendable motion fields: **Dancing** (elastic rhythmic sway and frequency tilt), **Breathing** (8-zone speech-frequency regional expansion and contraction), and **Swim-Through** (non-returning 3D glide with central foveal parting).
  - **Banded Spectrogram (`shaders.ts`):** 32-band speech-calibrated (`85 Hz – 3.8 kHz`) horizontal spectral waterfall fracturing cleanly over time.
  - **Acoustic Caustics (`shaders.ts`):** Coupled 2-substep 2D wave simulation emitting phase-matched fronts evenly across all four screen edges with chromatic prism dispersion and HDR bloom (`renderer.ts`).
  - **Filament Typography (`filamentText.ts`, `CornerWordmark.tsx`, `WordPuffOverlay.tsx`):** Stroke-fitted `Inter Variable` 250 quadratic-Bézier spectral filaments for the corner `synesthetic systems` wordmark and faint center-outward spoken-word puffs.
- **Audio Engine (`src/audio/`):**
  - **Live Microphone + Stereo Chorus (`engine.ts`):** Always-open low-latency vocal input stage feeding a 4-voice quadrature Stereo Chorus (`< 15 ms` Haas fusion) and unitary 4×4 Hadamard prime-delay **Chorus Decay** (`0.00–3.00 s`) sustain network.
  - **Background Ambience & Spoken Words (`public/ambience/`, `public/words/`):** Selectable ambient and music beds (`Music · Haze` default) paired with periodic understated spoken conceptual words (`tools/generate-voice-words.mjs`).
- **Controls (`src/App.tsx`, `GeometricToggle.tsx`):**
  - Lower-left morphing flat geometric shape toggles live microphone capture (`Space`).
  - Upper-right `Lab` button (`L`) opens the Lighting Lab parameter drawer; `H` or `?pure` enters Pure View; `?mute` starts muted.

## Development & Verification

```sh
bun install
./dev.sh
bun run check
bun run lint
bun run build
```

Open `/tools/visual-verify.html` on the dev server to run the deterministic zero-audio WebGPU + `OfflineAudioContext` verification suite.

Production builds deploy automatically via `.github/workflows/deploy.yml` on pushes to `main`.
