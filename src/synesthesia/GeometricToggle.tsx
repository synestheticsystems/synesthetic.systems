import { useEffect, useRef } from 'react';

type Pt = [number, number];
type Rgb = [number, number, number];

interface GeoForm {
  points: Pt[]; // Always 6 vertices for seamless topological morphing
  color: Rgb;
}

// Flat, unlit mineral cool pigments for Idle / Start
const COOL_PIGMENTS: Rgb[] = [
  [44, 182, 125],  // viridian
  [42, 168, 184],  // glacier teal
  [70, 122, 208],  // mineral cobalt
  [62, 198, 150],  // seafoam jade
  [92, 118, 212],  // slate indigo
  [52, 194, 136],  // emerald
];

// Flat, unlit warm pigments for Live / Active
const WARM_PIGMENTS: Rgb[] = [
  [217, 98, 72],   // terracotta
  [217, 150, 58],  // burnt ochre
  [222, 83, 68],   // vermilion
  [226, 132, 54],  // warm amber
  [214, 108, 76],  // persimmon
  [218, 112, 98],  // mineral coral
];

// Flat, unlit mineral dusk/amethyst pigments for Contact Idle
const CONTACT_IDLE_PIGMENTS: Rgb[] = [
  [132, 104, 198], // mineral amethyst
  [104, 128, 206], // periwinkle slate
  [158, 102, 178], // twilight orchid
  [92, 154, 192],  // fjord slate
  [144, 116, 188], // muted iris
  [118, 108, 204], // dusk indigo
];

function pick<T>(arr: readonly T[], excludeIndex = -1): { item: T; index: number } {
  let idx = Math.floor(Math.random() * arr.length);
  if (arr.length > 1 && idx === excludeIndex) idx = (idx + 1) % arr.length;
  return { item: arr[idx], index: idx };
}

function rotatePoint(x: number, y: number, angle: number): Pt {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [24 + x * c - y * s, 24 + x * s + y * c];
}

/**
 * Generates a crisp, flat, non-play-button oblique triangle (6 vertices with
 * collinear midpoints). Apex orientation explicitly avoids the East-pointing
 * media-play cone so it always reads as deliberately strange geometry.
 */
function randomCoolShape(
  lastColorIdx: number,
  palette: readonly Rgb[] = COOL_PIGMENTS,
): { form: GeoForm; colorIdx: number } {
  // Forbidden play-button cone: [-72 deg, +72 deg] around 0 rad (pointing right).
  // Apex always points unmistakably up, left, or down-left—never like a play icon.
  const minAngle = (72 * Math.PI) / 180;
  const span = ((360 - 144) * Math.PI) / 180;
  const apexAngle = minAngle + Math.random() * span;

  const apexR = 16.5 + Math.random() * 2.5;
  const wingSpread = 2.05 + Math.random() * 0.42;
  const asym = (Math.random() - 0.5) * 0.38;
  const r1 = 13.5 + Math.random() * 3.5;
  const r2 = 12.5 + Math.random() * 4.0;

  const v0: Pt = [24 + Math.cos(apexAngle) * apexR, 24 + Math.sin(apexAngle) * apexR];
  const v1: Pt = [24 + Math.cos(apexAngle + wingSpread + asym) * r1, 24 + Math.sin(apexAngle + wingSpread + asym) * r1];
  const v2: Pt = [24 + Math.cos(apexAngle - wingSpread + asym) * r2, 24 + Math.sin(apexAngle - wingSpread + asym) * r2];

  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
  const points: Pt[] = [v0, mid(v0, v1), v1, mid(v1, v2), v2, mid(v2, v0)];
  const { item: color, index: colorIdx } = pick(palette, lastColorIdx);
  return { form: { points, color }, colorIdx };
}

/**
 * Generates a fresh contrasting 6-vertex asymmetric geometric polygon in a warm
 * flat pigment—never a standard stop square or record circle.
 */
function randomWarmShape(lastColorIdx: number, lastKind: number): { form: GeoForm; colorIdx: number; kind: number } {
  const kind = (lastKind + 1 + Math.floor(Math.random() * 3)) % 4;
  const angle = Math.random() * Math.PI * 2;
  const jitter = () => (Math.random() - 0.5) * 3.2;

  let local: Pt[];
  if (kind === 0) {
    // Concave asymmetric dart / chevron
    local = [
      [0 + jitter(), -17],
      [9 + jitter(), -2],
      [16 + jitter(), 14],
      [0 + jitter(), 5],
      [-15 + jitter(), 13],
      [-8 + jitter(), -3],
    ];
  } else if (kind === 1) {
    // Pinched hourglass / twisted bowtie
    local = [
      [-14 + jitter(), -14],
      [14 + jitter(), -13],
      [4 + jitter(), 0],
      [15 + jitter(), 14],
      [-13 + jitter(), 14],
      [-4 + jitter(), 0],
    ];
  } else if (kind === 2) {
    // Notched oblique rhomboid / architectural key
    local = [
      [-10 + jitter(), -16],
      [15 + jitter(), -10],
      [10 + jitter(), 1],
      [16 + jitter(), 13],
      [-12 + jitter(), 15],
      [-7 + jitter(), -1],
    ];
  } else {
    // Cantilevered stepped wedge
    local = [
      [-14 + jitter(), -12],
      [8 + jitter(), -16],
      [16 + jitter(), -2],
      [4 + jitter(), 15],
      [-15 + jitter(), 11],
      [-11 + jitter(), 0],
    ];
  }

  const points = local.map(([x, y]) => rotatePoint(x, y, angle));
  const { item: color, index: colorIdx } = pick(WARM_PIGMENTS, lastColorIdx);
  return { form: { points, color }, colorIdx, kind };
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function pointsToAttr(pts: Pt[]): string {
  return pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
}

interface GeometricToggleProps {
  active: boolean;
  onToggle: () => void;
  reducedMotion: boolean;
  variant?: 'mic' | 'contact';
}

/**
 * Plain, unlit flat randomized geometric shape control (lower-left for live
 * microphone capture; lower-right for summoning the tessellated contact form).
 */
export function GeometricToggle({
  active,
  onToggle,
  reducedMotion,
  variant = 'mic',
}: GeometricToggleProps) {
  const idlePalette = variant === 'contact' ? CONTACT_IDLE_PIGMENTS : COOL_PIGMENTS;
  const polyRef = useRef<SVGPolygonElement>(null);
  const lastCoolIdx = useRef(-1);
  const lastWarmIdx = useRef(-1);
  const lastWarmKind = useRef(Math.floor(Math.random() * 4));

  const currentForm = useRef<GeoForm | null>(null);
  if (!currentForm.current) {
    const initial = variant === 'contact'
      ? (() => {
          const w = randomWarmShape(-1, lastWarmKind.current);
          const { item: col, index: cIdx } = pick(idlePalette, -1);
          lastWarmKind.current = w.kind;
          return { form: { points: w.form.points, color: col }, colorIdx: cIdx };
        })()
      : randomCoolShape(-1, idlePalette);
    lastCoolIdx.current = initial.colorIdx;
    currentForm.current = initial.form;
  }

  const prevActiveRef = useRef(active);

  useEffect(() => {
    const poly = polyRef.current;
    const fromForm = currentForm.current;
    if (!poly || !fromForm) return;

    // On initial mount, simply paint the starting cool polygon
    if (prevActiveRef.current === active) {
      poly.setAttribute('points', pointsToAttr(fromForm.points));
      poly.setAttribute('fill', `rgb(${fromForm.color[0]},${fromForm.color[1]},${fromForm.color[2]})`);
      return;
    }
    prevActiveRef.current = active;

    let targetForm: GeoForm;
    if (active) {
      const next = randomWarmShape(lastWarmIdx.current, lastWarmKind.current);
      lastWarmIdx.current = next.colorIdx;
      lastWarmKind.current = next.kind;
      targetForm = next.form;
    } else {
      const next = randomCoolShape(lastCoolIdx.current, idlePalette);
      lastCoolIdx.current = next.colorIdx;
      targetForm = next.form;
    }

    if (reducedMotion) {
      currentForm.current = targetForm;
      poly.setAttribute('points', pointsToAttr(targetForm.points));
      poly.setAttribute('fill', `rgb(${targetForm.color[0]},${targetForm.color[1]},${targetForm.color[2]})`);
      return;
    }

    const start = performance.now();
    const duration = 390;
    let animId = 0;

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / duration);
      const e = easeInOutCubic(raw);
      const blendedPts: Pt[] = fromForm.points.map((a, i) => {
        const b = targetForm.points[i];
        return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
      });
      const blendedCol: Rgb = [
        Math.round(fromForm.color[0] + (targetForm.color[0] - fromForm.color[0]) * e),
        Math.round(fromForm.color[1] + (targetForm.color[1] - fromForm.color[1]) * e),
        Math.round(fromForm.color[2] + (targetForm.color[2] - fromForm.color[2]) * e),
      ];
      currentForm.current = { points: blendedPts, color: blendedCol };
      poly.setAttribute('points', pointsToAttr(blendedPts));
      poly.setAttribute('fill', `rgb(${blendedCol[0]},${blendedCol[1]},${blendedCol[2]})`);
      if (raw < 1) animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animId);
  }, [active, idlePalette, reducedMotion]);

  const ariaLabel = variant === 'contact'
    ? (active ? 'Dismiss contact form' : 'Open contact form')
    : (active ? 'Stop listening and release resonance' : 'Begin listening to sound');

  return (
    <button
      type="button"
      className={`geo-toggle ${variant === 'contact' ? 'geo-toggle-contact' : ''}`}
      data-mic-toggle={variant === 'mic' ? 'true' : undefined}
      onClick={onToggle}
      aria-pressed={active}
      aria-label={ariaLabel}
    >
      <svg viewBox="0 0 48 48" className="geo-toggle-svg" shapeRendering="geometricPrecision" aria-hidden="true">
        <polygon ref={polyRef} />
      </svg>
    </button>
  );
}
