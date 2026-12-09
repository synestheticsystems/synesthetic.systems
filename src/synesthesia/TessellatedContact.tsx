import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildContactTessellation,
  type IslandId,
  type Pt,
} from './contactTessellation';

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
  const [activeIsland, setActiveIsland] = useState<IslandId | null>(null);
  const [hoveredIsland, setHoveredIsland] = useState<IslandId | null>(null);
  const [submitState, setSubmitState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');

  const [dims, setDims] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const pw = Math.min(376, Math.max(292, vw - 32));
    const ph = Math.min(412, Math.max(344, vh - 126));
    return { vw, vh, pw, ph };
  });

  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pw = Math.min(376, Math.max(292, vw - 32));
      const ph = Math.min(412, Math.max(344, vh - 126));
      setDims({ vw, vh, pw, ph });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const mesh = useMemo(() => buildContactTessellation(dims.pw, dims.ph), [dims.pw, dims.ph]);

  // Anchor the 5 freestanding triangle islands in the lower-right corner above the toggle polygon
  const marginRight = Math.max(22, Math.round(dims.vw * 0.038));
  const marginBottom = Math.max(26, Math.round(dims.vh * 0.044)) + 56;
  const panelLeft = Math.max(16, dims.vw - marginRight - dims.pw);
  const panelTop = Math.max(16, dims.vh - marginBottom - dims.ph);

  const polyRefs = useRef<(SVGPolygonElement | null)[]>([]);
  const progressRef = useRef(0);
  const rippleIslandRef = useRef<IslandId | null>(null);
  const rippleBornMsRef = useRef(0);
  const triggerRippleRef = useRef<((island: IslandId) => void) | null>(null);

  useEffect(() => {
    if (open) setMounted(true);
    else {
      setAssembled(false);
      setActiveIsland(null);
      setHoveredIsland(null);
    }
  }, [open]);

  useEffect(() => {
    if (!mounted) return;

    let animId = 0;
    let running = false;
    const startMs = performance.now();
    const fromP = progressRef.current;
    const toP = open ? 1 : 0;
    const totalDurationMs = reducedMotion ? 1 : (open ? 820 : 540);

    const paintFrame = (nowMs: number, masterP: number) => {
      progressRef.current = masterP;
      const { vw, vh } = dims;
      const tris = mesh.triangles;

      const ripAge = (nowMs - rippleBornMsRef.current) * 0.001;
      const ripEnv = !reducedMotion && ripAge >= 0 && ripAge < 0.34
        ? Math.sin(ripAge * 34) * Math.exp(-ripAge * 11) * 2.6
        : 0;
      const ripIsland = rippleIslandRef.current;

      for (let i = 0; i < tris.length; i++) {
        const poly = polyRefs.current[i];
        if (!poly) continue;
        const tri = tris[i];

        const span = 1 - tri.stagger;
        const localRaw = open
          ? Math.max(0, Math.min(1, (masterP - tri.stagger) / Math.max(0.2, span)))
          : Math.max(0, Math.min(1, masterP / Math.max(0.2, span)));

        const inv = 1 - localRaw;
        const flyAmt = reducedMotion ? 0 : inv * inv * inv * (open ? inv : 1);

        let worldCx = panelLeft + tri.centroid[0];
        let worldCy = panelTop + tri.centroid[1];

        // Subtle crystalline facet pulse when typing into an island or hovering close/send!
        if (ripEnv !== 0 && tri.island === ripIsland && masterP > 0.98) {
          worldCx += Math.cos(tri.ripplePhase) * ripEnv;
          worldCy += Math.sin(tri.ripplePhase * 1.3) * ripEnv;
        }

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
      const nowMs = performance.now();
      const elapsed = nowMs - startMs;
      const t = Math.min(1, elapsed / totalDurationMs);
      const nextP = fromP + (toP - fromP) * t;
      paintFrame(nowMs, nextP);

      const ripStillActive = !reducedMotion && (nowMs - rippleBornMsRef.current) < 350;
      if (t < 1 || ripStillActive) {
        if (t >= 1 && open) setAssembled(true);
        animId = requestAnimationFrame(tick);
      } else {
        running = false;
        if (open) {
          setAssembled(true);
        } else {
          setMounted(false);
        }
      }
    };

    triggerRippleRef.current = (island: IslandId) => {
      if (reducedMotion) return;
      rippleIslandRef.current = island;
      rippleBornMsRef.current = performance.now();
      if (!running) {
        running = true;
        animId = requestAnimationFrame(tick);
      }
    };

    running = true;
    animId = requestAnimationFrame(tick);
    return () => {
      running = false;
      triggerRippleRef.current = null;
      cancelAnimationFrame(animId);
    };
  }, [dims, mesh, mounted, open, panelLeft, panelTop, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const pulseIsland = useCallback((island: IslandId) => {
    triggerRippleRef.current?.(island);
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    pulseIsland('send');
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
      setErrorText('relay unreachable');
    }
  }, [honeypot, message, pulseIsland, senderEmail, senderName, submitState]);

  if (!mounted) return null;

  const { bounds } = mesh;

  return (
    <div className="tess-contact-stage" aria-hidden={!open}>
      {/* Fullscreen SVG stage: 5 freestanding pure-triangle sculptures with open WebGPU space between them */}
      <svg
        className="tess-contact-svg"
        viewBox={`0 0 ${dims.vw} ${dims.vh}`}
        shapeRendering="geometricPrecision"
        aria-hidden="true"
      >
        <g>
          {mesh.triangles.map((tri, idx) => {
            const isHighlighted = activeIsland === tri.island || hoveredIsland === tri.island;
            const fill = submitState === 'sent'
              ? tri.fillSent
              : (isHighlighted ? tri.fillActive : tri.fillIdle);
            const stroke = isHighlighted ? tri.strokeActive : tri.strokeIdle;
            return (
              <polygon
                key={idx}
                ref={el => { polyRefs.current[idx] = el; }}
                fill={fill}
                stroke={stroke}
                strokeWidth={isHighlighted ? '1.1' : '0.9'}
                strokeLinejoin="round"
              />
            );
          })}
        </g>
      </svg>

      {/* Transparent interactive targets mapped 1:1 onto the 5 freestanding triangle islands */}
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
        {/* Hit target over the water-tight 20-triangle origami close cross inlay (zero text glyph!) */}
        <button
          type="button"
          className="tess-island-hit tess-close-hit"
          style={{
            left: `${bounds.close.left - 4}px`,
            top: `${bounds.close.top - 4}px`,
            width: `${bounds.close.width + 8}px`,
            height: `${bounds.close.height + 8}px`,
          }}
          onMouseEnter={() => { setHoveredIsland('close'); pulseIsland('close'); }}
          onMouseLeave={() => setHoveredIsland(prev => (prev === 'close' ? null : prev))}
          onFocus={() => setActiveIsland('close')}
          onBlur={() => setActiveIsland(prev => (prev === 'close' ? null : prev))}
          onClick={onClose}
          aria-label="Close contact form"
        />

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

          {/* Island 1: Freestanding `name` triangle shard */}
          <div
            className="tess-island-field"
            style={{
              left: `${bounds.name.left}px`,
              top: `${bounds.name.top}px`,
              width: `${bounds.name.width}px`,
              height: `${bounds.name.height}px`,
            }}
            onMouseEnter={() => setHoveredIsland('name')}
            onMouseLeave={() => setHoveredIsland(prev => (prev === 'name' ? null : prev))}
          >
            <input
              type="text"
              className="tess-input"
              placeholder="name"
              value={senderName}
              onFocus={() => { setActiveIsland('name'); pulseIsland('name'); }}
              onBlur={() => setActiveIsland(prev => (prev === 'name' ? null : prev))}
              onChange={e => {
                setSenderName(e.target.value);
                pulseIsland('name');
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={120}
              aria-label="Your name"
            />
          </div>

          {/* Island 2: Freestanding `email` triangle shard */}
          <div
            className="tess-island-field"
            style={{
              left: `${bounds.email.left}px`,
              top: `${bounds.email.top}px`,
              width: `${bounds.email.width}px`,
              height: `${bounds.email.height}px`,
            }}
            onMouseEnter={() => setHoveredIsland('email')}
            onMouseLeave={() => setHoveredIsland(prev => (prev === 'email' ? null : prev))}
          >
            <input
              type="email"
              required
              className="tess-input"
              placeholder="email"
              value={senderEmail}
              onFocus={() => { setActiveIsland('email'); pulseIsland('email'); }}
              onBlur={() => setActiveIsland(prev => (prev === 'email' ? null : prev))}
              onChange={e => {
                setSenderEmail(e.target.value);
                pulseIsland('email');
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={180}
              aria-label="Your email address"
            />
          </div>

          {/* Island 3: Freestanding `message` multi-scale crystal vessel */}
          <div
            className="tess-island-field"
            style={{
              left: `${bounds.message.left}px`,
              top: `${bounds.message.top}px`,
              width: `${bounds.message.width}px`,
              height: `${bounds.message.height}px`,
            }}
            onMouseEnter={() => setHoveredIsland('message')}
            onMouseLeave={() => setHoveredIsland(prev => (prev === 'message' ? null : prev))}
          >
            <textarea
              required
              className="tess-textarea"
              placeholder="message"
              value={message}
              onFocus={() => { setActiveIsland('message'); pulseIsland('message'); }}
              onBlur={() => setActiveIsland(prev => (prev === 'message' ? null : prev))}
              onChange={e => {
                setMessage(e.target.value);
                pulseIsland('message');
                if (submitState === 'sent' || submitState === 'error') setSubmitState('idle');
              }}
              maxLength={4000}
              aria-label="Message"
            />
          </div>

          {/* Subtle status inside the lower-left triangulated footer chassis */}
          <span
            className={`tess-status ${submitState === 'error' ? 'is-error' : ''}`}
            style={{
              left: `${bounds.name.left}px`,
              top: `${Math.round(bounds.send.top + bounds.send.height * 0.34)}px`,
            }}
            role="status"
          >
            {submitState === 'sending' && 'sending…'}
            {submitState === 'sent' && 'sent'}
            {submitState === 'error' && errorText}
          </span>

          {/* Island 4: Freestanding `send` terracotta wing sculpture */}
          <button
            type="submit"
            className="tess-island-hit tess-send-hit"
            style={{
              left: `${bounds.send.left}px`,
              top: `${bounds.send.top}px`,
              width: `${bounds.send.width}px`,
              height: `${bounds.send.height}px`,
            }}
            disabled={submitState === 'sending'}
            onMouseEnter={() => { setHoveredIsland('send'); pulseIsland('send'); }}
            onMouseLeave={() => setHoveredIsland(prev => (prev === 'send' ? null : prev))}
            onFocus={() => setActiveIsland('send')}
            onBlur={() => setActiveIsland(prev => (prev === 'send' ? null : prev))}
            aria-label="Send message"
          >
            <span className="tess-send-label">{submitState === 'sent' ? 'sent' : 'send'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
