import { useEffect, useRef } from 'react';
import type { AudioFeatures } from '../audio/analyzer';
import { buildLinkWordStrands, type WordmarkStrand } from './filamentText';
import { PROJECT_LINKS } from './types';

interface FilamentLinksBarProps {
  featuresRef: React.MutableRefObject<AudioFeatures>;
  reducedMotion: boolean;
}

interface LinkMesh {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  strands: WordmarkStrand[];
}

/**
 * Bottom-edge luminous-thread project links (`ankurah`, `tay`, `koinon group`)
 * positioned to the right of the lower-left microphone shape. Completely hidden
 * (`0` alpha, `0%` CPU) at rest; each link emerges smoothly out of the dark as
 * the cursor moves over its spot and dissolves back away as the cursor leaves.
 */
export function FilamentLinksBar({ featuresRef, reducedMotion }: FilamentLinksBarProps) {
  const anchorRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  useEffect(() => {
    let disposed = false;
    let frame = 0;
    let running = false;
    let lastTickMs = performance.now();

    const meshes: (LinkMesh | null)[] = PROJECT_LINKS.map(() => null);
    const currentPresence = new Float32Array(PROJECT_LINKS.length);
    const targetPresence = new Float32Array(PROJECT_LINKS.length);
    const hoveredFlags = new Array<boolean>(PROJECT_LINKS.length).fill(false);
    const focusedFlags = new Array<boolean>(PROJECT_LINKS.length).fill(false);

    let pointerX = -9999;
    let pointerY = -9999;

    const rebuildMeshes = () => {
      const compact = window.innerWidth < 640;
      const fontSize = compact ? 19 : 23;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      PROJECT_LINKS.forEach((spec, idx) => {
        const built = buildLinkWordStrands(spec.label, fontSize, spec.hueOffset);
        meshes[idx] = {
          ...built,
          centerX: built.width * 0.5,
          centerY: built.height * 0.5,
        };
        const canvas = canvasRefs.current[idx];
        const anchor = anchorRefs.current[idx];
        if (canvas) {
          canvas.width = Math.round(built.width * dpr);
          canvas.height = Math.round(built.height * dpr);
          canvas.style.width = `${built.width}px`;
          canvas.style.height = `${built.height}px`;
        }
        if (anchor) {
          anchor.style.width = `${built.width}px`;
          anchor.style.height = `${built.height}px`;
        }
      });
    };

    const recomputeTargets = () => {
      for (let i = 0; i < PROJECT_LINKS.length; i++) {
        if (focusedFlags[i] || hoveredFlags[i]) {
          targetPresence[i] = 1.0;
          continue;
        }
        const anchor = anchorRefs.current[i];
        if (!anchor || pointerX < -1000) {
          targetPresence[i] = 0;
          continue;
        }
        const rect = anchor.getBoundingClientRect();
        const dx = Math.max(rect.left - pointerX, 0, pointerX - rect.right);
        const dy = Math.max(rect.top - pointerY, 0, pointerY - rect.bottom);
        const dist = Math.hypot(dx, dy);
        // Emerge smoothly as cursor enters the link's ~88px spot along the bottom edge
        const revealRadius = 88;
        if (dist >= revealRadius) {
          targetPresence[i] = 0;
        } else {
          const u = 1 - dist / revealRadius;
          targetPresence[i] = u * u * (3 - 2 * u) * 0.92;
        }
      }
    };

    const drawLink = (idx: number, presence: number, timeSec: number, energy: number) => {
      const canvas = canvasRefs.current[idx];
      const mesh = meshes[idx];
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !mesh) return;

      const dpr = canvas.width / Math.max(1, mesh.width);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, mesh.width, mesh.height);

      if (presence <= 0.003 || mesh.strands.length === 0) return;

      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';

      const motionScale = reducedRef.current ? 0 : 1;
      const micro = motionScale * (0.34 + energy * 0.95);
      // Unwoven radial looseness when emerging/fading; locks taut at full hover
      const unweave = motionScale * Math.pow(1 - Math.min(1, presence), 1.65) * 7.5;
      const prom = Math.pow(presence, 1.15) * (0.76 + energy * 0.38);

      for (let i = 0; i < mesh.strands.length; i++) {
        const s = mesh.strands[i];
        const alpha = Math.min(0.95, s.alpha * prom);
        if (alpha < 0.005) continue;

        const mx = (s.ax + s.bx) * 0.5 - mesh.centerX;
        const my = (s.ay + s.by) * 0.5 - mesh.centerY;
        const len = Math.max(8, Math.hypot(mx, my));
        const ox = (mx / len) * unweave + Math.cos(s.phase) * unweave * 0.45;
        const oy = (my / len) * unweave + Math.sin(s.phase) * unweave * 0.45;

        const jx = Math.sin(timeSec * 2.1 + s.phase) * micro * 0.58 + ox;
        const jy = Math.cos(timeSec * 1.7 + s.phase * 1.3) * micro * 0.48 + oy;

        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width * (hoveredFlags[idx] ? 1.14 : 1.0);
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(s.ax + jx, s.ay + jy);
        ctx.quadraticCurveTo(s.cx + jx * 1.2, s.cy - jy * 1.05, s.bx - jx * 0.5 + ox * 1.4, s.by + jy * 0.75 + oy * 1.4);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.06, Math.max(0.001, (nowMs - lastTickMs) * 0.001));
      lastTickMs = nowMs;

      recomputeTargets();

      const f = featuresRef.current;
      const energy = Math.min(1, f.rms * 0.85 + f.echoLevel * 0.75 + f.transient * 0.5);
      const timeSec = nowMs * 0.001;
      let anyActive = false;

      for (let i = 0; i < PROJECT_LINKS.length; i++) {
        const target = targetPresence[i];
        const cur = currentPresence[i];
        const rate = target > cur ? 9.5 : 3.6;
        const next = reducedRef.current
          ? target
          : cur + (target - cur) * (1 - Math.exp(-dt * rate));
        currentPresence[i] = next < 0.002 && target === 0 ? 0 : next;

        drawLink(i, currentPresence[i], timeSec, energy);
        if (currentPresence[i] > 0.002 || target > 0.002) {
          anyActive = true;
        }
      }

      if (anyActive) {
        frame = requestAnimationFrame(tick);
      } else {
        running = false;
        frame = 0;
      }
    };

    const wake = () => {
      if (disposed || running) return;
      running = true;
      lastTickMs = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      pointerX = e.clientX;
      pointerY = e.clientY;
      recomputeTargets();
      for (let i = 0; i < PROJECT_LINKS.length; i++) {
        if (targetPresence[i] > 0.002 || currentPresence[i] > 0.002) {
          wake();
          break;
        }
      }
    };

    const onPointerLeaveWindow = () => {
      pointerX = -9999;
      pointerY = -9999;
      hoveredFlags.fill(false);
      recomputeTargets();
      if (currentPresence.some(v => v > 0.002)) wake();
    };

    const cleanups: (() => void)[] = [];
    PROJECT_LINKS.forEach((_, idx) => {
      const el = anchorRefs.current[idx];
      if (!el) return;
      const onEnter = () => { hoveredFlags[idx] = true; wake(); };
      const onLeave = () => { hoveredFlags[idx] = false; wake(); };
      const onFocus = () => { focusedFlags[idx] = true; wake(); };
      const onBlur = () => { focusedFlags[idx] = false; wake(); };
      el.addEventListener('pointerenter', onEnter);
      el.addEventListener('pointerleave', onLeave);
      el.addEventListener('focus', onFocus);
      el.addEventListener('blur', onBlur);
      cleanups.push(() => {
        el.removeEventListener('pointerenter', onEnter);
        el.removeEventListener('pointerleave', onLeave);
        el.removeEventListener('focus', onFocus);
        el.removeEventListener('blur', onBlur);
      });
    });

    document.fonts.load('250 23px "Inter Variable"').finally(() => {
      if (disposed) return;
      rebuildMeshes();
    });

    window.addEventListener('resize', rebuildMeshes);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeaveWindow);

    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      cleanups.forEach(fn => fn());
      window.removeEventListener('resize', rebuildMeshes);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeaveWindow);
    };
  }, [featuresRef]);

  return (
    <nav className="filament-links-bar" aria-label="Related projects">
      {PROJECT_LINKS.map((item, idx) => (
        <a
          key={item.id}
          ref={el => { anchorRefs.current[idx] = el; }}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className="filament-link"
          aria-label={item.label}
        >
          <canvas
            ref={el => { canvasRefs.current[idx] = el; }}
            className="filament-link-canvas"
            aria-hidden="true"
          />
        </a>
      ))}
    </nav>
  );
}
