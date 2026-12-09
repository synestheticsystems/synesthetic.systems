import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildContactTessellation, type Pt } from './contactTessellation';

const DEFAULT_CONTACT_ENDPOINT =
  (import.meta.env.VITE_CONTACT_ENDPOINT as string | undefined)
  || 'https://synesthetic-contact.idp.to/api/contact';

function rayDistanceOffscreen(
  ox: number,
  oy: number,
  cosA: number,
  sinA: number,
  vw: number,
  vh: number,
  margin: number,
): number {
  let best = Infinity;
  if (cosA > 1e-4) best = Math.min(best, (vw + margin - ox) / cosA);
  else if (cosA < -1e-4) best = Math.min(best, (-margin - ox) / cosA);

  if (sinA > 1e-4) best = Math.min(best, (vh + margin - oy) / sinA);
  else if (sinA < -1e-4) best = Math.min(best, (-margin - oy) / sinA);

  return Number.isFinite(best) && best > 0 ? best : Math.max(vw, vh) + margin;
}

interface TessellatedContactProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
}

export function TessellatedContact({ open, onClose, reducedMotion }: TessellatedContactProps) {
  const [mounted, setMounted] = useState(open);
  const [assembled, setAssembled] = useState(false);
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitState, setSubmitState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');

  const [dims, setDims] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const pw = Math.min(368, Math.max(288, vw - 36));
    const ph = Math.min(404, Math.max(336, vh - 124));
    return { vw, vh, pw, ph };
  });

  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pw = Math.min(368, Math.max(288, vw - 36));
      const ph = Math.min(404, Math.max(336, vh - 124));
      setDims({ vw, vh, pw, ph });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const mesh = useMemo(() => buildContactTessellation(dims.pw, dims.ph), [dims.pw, dims.ph]);

  // Panel anchor in bottom-right corner right above the geometric contact toggle button
  const marginRight = Math.max(22, Math.round(dims.vw * 0.038));
  const marginBottom = Math.max(26, Math.round(dims.vh * 0.044)) + 56;
  const panelLeft = Math.max(18, dims.vw - marginRight - dims.pw);
  const panelTop = Math.max(18, dims.vh - marginBottom - dims.ph);

  const polyRefs = useRef<(SVGPolygonElement | null)[]>([]);
  const progressRef = useRef(0);

  useEffect(() => {
    if (open) setMounted(true);
    else setAssembled(false);
  }, [open]);

  useEffect(() => {
    if (!mounted) return;

    let animId = 0;
    const startMs = performance.now();
    const fromP = progressRef.current;
    const toP = open ? 1 : 0;
    const totalDurationMs = reducedMotion ? 1 : (open ? 820 : 540);

    const paintAt = (masterP: number) => {
      progressRef.current = masterP;
      const { vw, vh } = dims;
      const tris = mesh.triangles;

      for (let i = 0; i < tris.length; i++) {
        const poly = polyRefs.current[i];
        if (!poly) continue;
        const tri = tris[i];

        // Per-triangle staggered 0..1 convergence progress
        const span = 1 - tri.stagger;
        const localRaw = open
          ? Math.max(0, Math.min(1, (masterP - tri.stagger) / Math.max(0.2, span)))
          : Math.max(0, Math.min(1, masterP / Math.max(0.2, span)));

        // Smooth quartic deceleration as flying shards lock edge-to-edge into the corner
        const inv = 1 - localRaw;
        const flyAmt = reducedMotion ? 0 : inv * inv * inv * (open ? inv : 1);

        const worldCx = panelLeft + tri.centroid[0];
        const worldCy = panelTop + tri.centroid[1];

        const cosA = Math.cos(tri.launchAngle);
        const sinA = Math.sin(tri.launchAngle);
        const edgeDist = rayDistanceOffscreen(worldCx, worldCy, cosA, sinA, vw, vh, 95);
        const travel = (edgeDist + tri.launchOvershoot) * flyAmt;

        const curCx = worldCx + cosA * travel;
        const curCy = worldCy + sinA * travel;
        const angle = tri.launchSpin * flyAmt;
        const scale = 1 + (tri.launchScale - 1) * flyAmt;
        const cosR = Math.cos(angle) * scale;
        const sinR = Math.sin(angle) * scale;

        const xf = (pt: Pt): string => {
          const dx = pt[0] - tri.centroid[0];
          const dy = pt[1] - tri.centroid[1];
          const wx = curCx + dx * cosR - dy * sinR;
          const wy = curCy + dx * sinR + dy * cosR;
          return `${wx.toFixed(1)},${wy.toFixed(1)}`;
        };

        poly.setAttribute('points', `${xf(tri.a)} ${xf(tri.b)} ${xf(tri.c)}`);
        const fade = reducedMotion ? masterP : Math.min(1, localRaw * 2.4);
        poly.style.opacity = fade.toFixed(3);
      }
    };

    const tick = () => {
      const elapsed = performance.now() - startMs;
      const t = Math.min(1, elapsed / totalDurationMs);
      const nextP = fromP + (toP - fromP) * t;
      paintAt(nextP);

      if (t < 1) {
        animId = requestAnimationFrame(tick);
      } else {
        if (open) {
          setAssembled(true);
        } else {
          setMounted(false);
        }
      }
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [dims, mesh, mounted, open, panelLeft, panelTop, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypot) {
      setSubmitState('sent');
      return;
    }
    if (!senderEmail.trim() || !message.trim() || submitState === 'sending') return;

    setSubmitState('sending');
    setErrorText('');
    try {
      const res = await fetch(DEFAULT_CONTACT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: senderName.trim(),
          email: senderEmail.trim(),
          message: message.trim(),
          website: honeypot,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(detail || `HTTP ${res.status}`);
      }
      setSubmitState('sent');
      setMessage('');
    } catch {
      setSubmitState('error');
      setErrorText('Relay unreachable — try again in a moment.');
    }
  }, [honeypot, message, senderEmail, senderName, submitState]);

  if (!mounted) return null;

  return (
    <div className="tess-contact-stage" aria-hidden={!open}>
      {/* Fullscreen SVG flight stage so multi-sized triangles fly in from off-screen in ALL 360° directions */}
      <svg
        className="tess-contact-svg"
        viewBox={`0 0 ${dims.vw} ${dims.vh}`}
        shapeRendering="geometricPrecision"
        aria-hidden="true"
      >
        <g>
          {mesh.triangles.map((tri, idx) => (
            <polygon
              key={idx}
              ref={el => { polyRefs.current[idx] = el; }}
              fill={
                submitState === 'sent' && tri.zone === 'send'
                  ? 'rgba(52, 186, 134, 0.92)'
                  : tri.fill
              }
              stroke={tri.stroke}
              strokeWidth="0.9"
              strokeLinejoin="bevel"
            />
          ))}
        </g>
      </svg>

      {/* Interactive form controls aligned directly inside the recessed tessellated crystal wells */}
      <section
        className={`tess-contact-panel ${assembled && open ? 'is-assembled' : ''}`}
        style={{
          left: `${panelLeft}px`,
          top: `${panelTop}px`,
          width: `${dims.pw}px`,
          height: `${dims.ph}px`,
        }}
        aria-label="Contact Synesthetic Systems"
      >
        <div className="tess-header">
          <span className="tess-title">contact · synesthetic systems</span>
          <button
            type="button"
            className="tess-close-btn"
            onClick={onClose}
            aria-label="Close contact form"
          >
            ×
          </button>
        </div>

        <form className="tess-form" onSubmit={handleSubmit}>
          <input
            type="text"
            name="company_website"
            value={honeypot}
            onChange={e => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            className="sr-only"
            aria-hidden="true"
          />

          <div
            className="tess-well tess-well-identity"
            style={{
              top: `${Math.round(dims.ph * 0.155)}px`,
              height: `${Math.round(dims.ph * 0.24)}px`,
            }}
          >
            <input
              type="text"
              className="tess-input tess-input-name"
              placeholder="name (optional)"
              value={senderName}
              onChange={e => {
                setSenderName(e.target.value);
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={120}
              aria-label="Your name"
            />
            <div className="tess-well-divider" />
            <input
              type="email"
              required
              className="tess-input tess-input-email"
              placeholder="your@email"
              value={senderEmail}
              onChange={e => {
                setSenderEmail(e.target.value);
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={180}
              aria-label="Your email address"
            />
          </div>

          <div
            className="tess-well tess-well-message"
            style={{
              top: `${Math.round(dims.ph * 0.435)}px`,
              height: `${Math.round(dims.ph * 0.33)}px`,
            }}
          >
            <textarea
              required
              className="tess-textarea"
              placeholder="message…"
              value={message}
              onChange={e => {
                setMessage(e.target.value);
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={4000}
              aria-label="Message"
            />
          </div>

          <div
            className="tess-footer"
            style={{
              top: `${Math.round(dims.ph * 0.79)}px`,
              height: `${Math.round(dims.ph * 0.165)}px`,
            }}
          >
            <span className={`tess-status ${submitState === 'error' ? 'is-error' : ''}`} role="status">
              {submitState === 'sending' && 'transmitting…'}
              {submitState === 'sent' && 'sent · thank you'}
              {submitState === 'error' && errorText}
            </span>
            <button
              type="submit"
              className="tess-send-btn"
              disabled={submitState === 'sending'}
            >
              {submitState === 'sent' ? 'sent' : 'transmit'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
