import { useEffect, useRef } from 'react';
import type { AudioFeatures } from '../audio/analyzer';
import { buildWordmarkStrands, type WordmarkStrand } from './filamentText';

interface CornerWordmarkProps {
  featuresRef: React.MutableRefObject<AudioFeatures>;
  presence: number;
  reducedMotion: boolean;
}

/**
 * Permanently corner-anchored `synesthetic systems` wordmark woven from
 * slightly twitching luminous spectral filaments—zero camera pullback or
 * fly-in, rising and receding subtly with live acoustic & echo resonance.
 */
export function CornerWordmark({ featuresRef, presence, reducedMotion }: CornerWordmarkProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const presenceRef = useRef(presence);
  const reducedRef = useRef(reducedMotion);
  presenceRef.current = presence;
  reducedRef.current = reducedMotion;

  useEffect(() => {
    let disposed = false;
    let frame = 0;
    let strands: WordmarkStrand[] = [];
    let cssW = 390;
    let cssH = 66;

    const rebuild = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const stacked = window.innerWidth < 520;
      cssW = stacked ? 220 : 390;
      cssH = stacked ? 96 : 66;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      strands = buildWordmarkStrands(cssW, cssH, stacked);
    };

    const draw = (nowMs: number) => {
      if (disposed) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx && strands.length) {
        const dpr = canvas.width / cssW;
        const t = nowMs * 0.001;
        const f = featuresRef.current;
        const energy = Math.min(1, f.rms * 0.85 + f.echoLevel * 0.75 + f.transient * 0.5);
        const prom = presenceRef.current * (0.58 + energy * 0.62);
        const motionScale = reducedRef.current ? 0 : 1;

        // Rare localized horizontal filament twitch (every ~8.5s, plus acoustic transient tremor)
        const glitchPhase = t % 8.7;
        const ambientGlitch = glitchPhase < 0.14 ? Math.sin(glitchPhase * 115) * Math.exp(-glitchPhase * 18) : 0;
        const glitchBand = (Math.floor(t / 8.7) * 0.37) % 1;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';

        for (let i = 0; i < strands.length; i++) {
          const s = strands[i];
          const micro = motionScale * (0.38 + energy * 1.15);
          const jx = Math.sin(t * 2.1 + s.phase) * micro * 0.65;
          const jy = Math.cos(t * 1.7 + s.phase * 1.3) * micro * 0.55;

          const inGlitch = Math.abs(s.band - glitchBand) < 0.24;
          const gx = motionScale * ((inGlitch ? ambientGlitch * 2.4 : 0) + (f.transient > 0.18 ? Math.sin(t * 90 + s.phase) * f.transient * 1.9 : 0));

          // Soft filament glow pass + crisp luminous fiber core
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.width;
          ctx.globalAlpha = Math.min(0.95, s.alpha * prom);
          ctx.beginPath();
          ctx.moveTo(s.ax + jx + gx, s.ay + jy);
          ctx.quadraticCurveTo(s.cx + jx * 1.3 + gx, s.cy - jy * 1.1, s.bx - jx * 0.6 + gx, s.by + jy * 0.8);
          ctx.stroke();
        }
      }
      frame = requestAnimationFrame(draw);
    };

    document.fonts.load('250 31px "Inter Variable"').finally(() => {
      if (disposed) return;
      rebuild();
      frame = requestAnimationFrame(draw);
    });

    window.addEventListener('resize', rebuild);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', rebuild);
    };
  }, [featuresRef]);

  return (
    <div className="corner-wordmark" aria-hidden="true">
      <canvas ref={canvasRef} className="wordmark-canvas" />
    </div>
  );
}
