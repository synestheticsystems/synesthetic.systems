import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { AudioFeatures } from '../audio/analyzer';
import type { SpokenWordEvent } from '../audio/engine';
import {
  buildPuffWordGeometry,
  drawPuffWordFrame,
  hashTextSeed,
  type PuffWordGeometry,
} from './filamentText';

export interface WordPuffOverlayHandle {
  spawn(event: SpokenWordEvent): void;
  clear(): void;
}

interface WordPuffOverlayProps {
  featuresRef: React.MutableRefObject<AudioFeatures>;
  enabled: boolean;
  reducedMotion: boolean;
}

interface ActivePuff {
  geom: PuffWordGeometry;
  bornMs: number;
  lifeMs: number;
  hueShift: number;
}

function computePuffFontSize(text: string, vw: number, vh: number): number {
  const capByViewport = Math.min(50, Math.max(24, Math.round(Math.min(vw, vh) * 0.082)));
  const capByLength = Math.floor((vw * 0.64) / Math.max(5.2, text.length * 0.52));
  return Math.max(22, Math.min(capByViewport, capByLength));
}

/**
 * Fullscreen screen-blended filament canvas that renders spoken conceptual
 * words very, very faintly using the exact same stroke-fitted curved spectral
 * filament weave as the upper-left wordmark, puffing outward from the center
 * of the screen and unweaving into dark space. Sleeps at 0% CPU when idle.
 */
export const WordPuffOverlay = forwardRef<WordPuffOverlayHandle, WordPuffOverlayProps>(
  function WordPuffOverlay({ featuresRef, enabled, reducedMotion }, ref) {
    const isEnabled = enabled !== false;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const enabledRef = useRef(isEnabled);
    const reducedRef = useRef(reducedMotion);
    enabledRef.current = isEnabled;
    reducedRef.current = reducedMotion;

    const puffsRef = useRef<ActivePuff[]>([]);
    const geomCacheRef = useRef<Map<string, PuffWordGeometry>>(new Map());
    const wakeLoopRef = useRef<(() => void) | null>(null);
    const clearCanvasRef = useRef<(() => void) | null>(null);
    const fontReadyRef = useRef<Promise<unknown> | null>(null);

    useImperativeHandle(ref, () => ({
      spawn(event: SpokenWordEvent) {
        if (!enabledRef.current) return;
        const enqueue = () => {
          if (!enabledRef.current) return;
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 720;
          const text = event.label.trim().toLowerCase();
          const fontSize = computePuffFontSize(text, vw, vh);
          const cacheKey = `${event.slug}:${fontSize}`;
          let geom = geomCacheRef.current.get(cacheKey);
          if (!geom) {
            geom = buildPuffWordGeometry(text, fontSize, hashTextSeed(event.slug));
            if (geomCacheRef.current.size > 48) {
              geomCacheRef.current.clear();
            }
            geomCacheRef.current.set(cacheKey, geom);
          }
          if (geom.strands.length === 0) return;

          const lifeSec = Math.max(3.5, Math.min(4.6, (event.duration || 1.1) + 2.45));
          const hueSeed = ((hashTextSeed(event.slug) >>> 0) % 997) / 997;
          puffsRef.current.push({
            geom,
            bornMs: performance.now(),
            lifeMs: lifeSec * 1000,
            hueShift: (hueSeed + Math.random() * 0.35) % 1,
          });
          wakeLoopRef.current?.();
        };

        if (!fontReadyRef.current) {
          fontReadyRef.current = document.fonts.load('250 44px "Inter Variable"').catch(() => undefined);
        }
        void fontReadyRef.current.then(enqueue);
      },
      clear() {
        puffsRef.current.length = 0;
        clearCanvasRef.current?.();
      },
    }), []);

    useEffect(() => {
      if (!isEnabled) {
        puffsRef.current.length = 0;
        clearCanvasRef.current?.();
      }
    }, [isEnabled]);

    useEffect(() => {
      let disposed = false;
      let frame = 0;
      let running = false;
      let cssW = window.innerWidth || 1280;
      let cssH = window.innerHeight || 720;
      let dpr = 1;

      if (!fontReadyRef.current) {
        fontReadyRef.current = document.fonts.load('250 44px "Inter Variable"').catch(() => undefined);
      }

      const syncSize = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        cssW = Math.max(1, window.innerWidth);
        cssH = Math.max(1, window.innerHeight);
        dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      };

      const clearOnly = () => {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        running = false;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      };

      const tick = () => {
        if (disposed) return;
        const puffs = puffsRef.current;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');

        if (!enabledRef.current || puffs.length === 0 || !canvas || !ctx) {
          puffs.length = 0;
          clearOnly();
          return;
        }

        // Always read performance.now() (matching bornMs) to avoid WebKit rAF timeline epoch skew!
        const nowMs = performance.now();

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const f = featuresRef.current;
        const energy = Math.min(1, f.rms * 0.85 + f.echoLevel * 0.75 + f.transient * 0.5);
        const timeSec = nowMs * 0.001;
        const centerX = cssW * 0.5;
        const centerY = cssH * 0.5;
        const puffRadius = Math.min(cssW, cssH) * 0.28;

        let writeIdx = 0;
        for (let i = 0; i < puffs.length; i++) {
          const puff = puffs[i];
          const rawElapsed = Math.max(0, nowMs - puff.bornMs);
          const progress = rawElapsed / puff.lifeMs;
          if (progress >= 1) continue;
          drawPuffWordFrame(ctx, puff.geom, {
            centerX,
            centerY,
            progress: Math.max(0.002, progress),
            timeSec,
            energy,
            hueShift: puff.hueShift,
            puffRadius,
            reducedMotion: reducedRef.current,
          });
          puffs[writeIdx++] = puff;
        }
        puffs.length = writeIdx;

        if (puffs.length > 0) {
          frame = requestAnimationFrame(tick);
        } else {
          clearOnly();
        }
      };

      const wake = () => {
        if (disposed || running || !enabledRef.current || puffsRef.current.length === 0) return;
        running = true;
        frame = requestAnimationFrame(tick);
      };

      wakeLoopRef.current = wake;
      clearCanvasRef.current = clearOnly;
      syncSize();

      window.addEventListener('resize', syncSize);
      return () => {
        disposed = true;
        wakeLoopRef.current = null;
        clearCanvasRef.current = null;
        if (frame) cancelAnimationFrame(frame);
        window.removeEventListener('resize', syncSize);
      };
    }, [featuresRef]);

    return (
      <div className="word-puff-overlay" aria-hidden="true">
        <canvas ref={canvasRef} className="word-puff-canvas" />
      </div>
    );
  },
);
