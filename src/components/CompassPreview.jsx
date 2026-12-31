import { useEffect, useRef } from 'react'
import { PRESETS } from '../lib/presets'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { PF_SHADOW_RECESSED } from './import/tokens'

const FONT    = "'DM Sans', system-ui, -apple-system, sans-serif"
const ACCENT1 = '#E85D2C'
const ACCENT2 = '#4B6AE5'
// "You are here" sonar blip — accent orange, glowing and rippling on the SAME beat the Flow-mode
// wire strobe uses (driftFlowGlowPulse: a quick flare, then a rest), so it reads as part of the same
// instrument family. The ripple is what sets it apart from the strobe's traveling comet.
const BLIP = ACCENT1
const DIAL  = 66   // half the map box in SVG units: ±66 = the four pole/edge midpoints, 0,0 = centre
const BLIP_MAX = 63 // clamp the blip just inside the square's edges when panned to the map's rim

// The compass is drawn as inline SVG + CSS (see the render). It used to reference Figma MCP asset
// URLs (https://www.figma.com/api/mcp/asset/…), but those are temporary and expire — once dead every
// <img> 404'd, showing broken-image icons + white boxes where the crosshair/rings should be. Self-
// contained rendering keeps the compass alive forever.
const BRACKET = '1.5px solid rgba(255,255,255,0.25)' // corner HUD L-shape
// Softly-rounded joint on each corner bracket — matched to the Journey pill's brackets by radius-to-stroke
// ratio (Journey: 4px radius on a 1px stroke; this stroke is 1.5px → 6px keeps the same roundness).
const BRACKET_RADIUS = 6
const sectorTrans = { transition: 'opacity 300ms ease' }

// Pill shell — FLAT, not neomorphic. The compass pole labels are pure visual communication (you don't act
// on them), so they match the map's axis pills: a flat dark fill + hairline, no bevel/shadow. Neomorphism
// is reserved for tools you press.
const pillShell = {
  position: 'absolute',
  display: 'inline-flex', alignItems: 'center',
  background: '#0f0f0f',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 100,
}
// 12px in both mounts (Explore By panel + map toolbar) so the two compasses read as one component
// at one scale — the toolbar copy used to render its pills at 14.
const pillText = {
  fontFamily: FONT, fontSize: 12, fontWeight: 510,
  lineHeight: 'normal', whiteSpace: 'nowrap', position: 'relative',
}

export default function CompassPreview({ presetKey, locked = false, live = false }) {
  const p = PRESETS[presetKey] ?? PRESETS.vibe
  const { activeQuadrant: storeQuadrant, vibePosRef } = usePlaylistStore()
  const activeQuadrant = locked ? null : storeQuadrant

  // Live "you are here" sonar blip (toolbar compass only). The map writes the viewport centre into
  // vibePosRef every frame; this rAF loop reads it and moves the blip imperatively, so tracking the
  // pan costs no React re-renders. The blip is clamped to the dial so it never escapes the compass,
  // and stays hidden until the map has reported a real position (p.active).
  const blipRef = useRef(null)
  useEffect(() => {
    if (!live || !vibePosRef) return undefined
    let raf = 0
    const tick = () => {
      const el = blipRef.current
      const pos = vibePosRef.current
      if (el && pos) {
        // Clamp to the square map bounds per axis, so the blip stays inside the box at the map's rim.
        const dx = Math.max(-BLIP_MAX, Math.min(BLIP_MAX, pos.x * DIAL))
        const dy = Math.max(-BLIP_MAX, Math.min(BLIP_MAX, pos.y * DIAL))
        el.setAttribute('transform', `translate(${dx} ${dy})`)
        el.style.opacity = pos.active ? '1' : '0'
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [live, vibePosRef])

  // Active quadrant dims non-active sectors; null = all visible (panel before any pan)
  const qOp = (q) => activeQuadrant == null ? 1 : activeQuadrant === q ? 1 : 0.12

  // Axis pill text color — accent when pole is in active quadrant, gray when it's the opposite
  const yHighColor = activeQuadrant == null || activeQuadrant === 'TR' || activeQuadrant === 'TL' ? ACCENT1 : '#848484'
  const yLowColor  = activeQuadrant == null || activeQuadrant === 'BR' || activeQuadrant === 'BL' ? ACCENT1 : '#848484'
  const xHighColor = activeQuadrant == null || activeQuadrant === 'TR' || activeQuadrant === 'BR' ? ACCENT2 : '#848484'
  const xLowColor  = activeQuadrant == null || activeQuadrant === 'TL' || activeQuadrant === 'BL' ? ACCENT2 : '#848484'

  return (
    <div style={{
      position: 'relative',
      height: 275,
      borderRadius: 30,
      background: '#1a1a1a',
      overflow: 'hidden',
      flexShrink: 0,
      // Recessed instrument SCREEN — the same recessed-well token the deck's BPM/Camelot/disc readouts use,
      // so the compass reads as a gauge sunk into its raised host card (not a flat diagram, not a menu).
      // Kept the #1a1a1a map-surface fill so it still reads as a small window onto the map.
      boxShadow: PF_SHADOW_RECESSED,
    }}>
      {/* Line grid — the same 1px ruling the map uses (GRID_LINE @0.035, 22px cells), so the compass
          backdrop reads as a small window onto the map rather than its own dotted texture. */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
        backgroundSize: '22px 22px',
      }} />

      {/* Backgrind grid — inner rounded border */}
      <div style={{
        position: 'absolute', left: '50%', top: '50%',
        transform: 'translate(-50%, -50%)',
        width: '100%', height: 275,
        borderRadius: 20, border: '1px solid #282828',
        pointerEvents: 'none',
      }} />

      {/* ── Corner brackets (CSS L-shapes; self-contained) ────────────── */}
      {[
        { k: 'tl', s: { left: 20, top: 20, borderTop: BRACKET, borderLeft: BRACKET, borderTopLeftRadius: BRACKET_RADIUS } },
        { k: 'tr', s: { right: 20, top: 20, borderTop: BRACKET, borderRight: BRACKET, borderTopRightRadius: BRACKET_RADIUS } },
        { k: 'bl', s: { left: 20, bottom: 20, borderBottom: BRACKET, borderLeft: BRACKET, borderBottomLeftRadius: BRACKET_RADIUS } },
        { k: 'br', s: { right: 20, bottom: 20, borderBottom: BRACKET, borderRight: BRACKET, borderBottomRightRadius: BRACKET_RADIUS } },
      ].map(({ k, s }) => (
        <div key={k} style={{ position: 'absolute', width: 20, height: 20, pointerEvents: 'none', ...s }} />
      ))}

      {/* ── Map preview: four rectangular quadrants, a square boundary, the crosshair axes, pole dots
          at the axis ends, and the centre — a miniature of the ACTUAL map (a box the crosshair splits
          into four quadrant cells), not a radar diamond. All inline SVG so the compass never depends on
          external (expiring) image assets. Centred on (50%, 137.5px); viewBox units == px. */}
      <svg
        viewBox="-85 -85 170 170" width="170" height="170"
        style={{ position: 'absolute', left: '50%', top: 137.5, transform: 'translate(-50%, -50%)', pointerEvents: 'none', overflow: 'visible' }}
      >
        {/* Quadrant cells — the four map regions (faint fill; dim when another quadrant is active) */}
        <rect x="0"   y="-66" width="66" height="66" fill="rgba(255,255,255,0.035)" opacity={qOp('TR')} style={sectorTrans} />
        <rect x="0"   y="0"   width="66" height="66" fill="rgba(255,255,255,0.035)" opacity={qOp('BR')} style={sectorTrans} />
        <rect x="-66" y="0"   width="66" height="66" fill="rgba(255,255,255,0.035)" opacity={qOp('BL')} style={sectorTrans} />
        <rect x="-66" y="-66" width="66" height="66" fill="rgba(255,255,255,0.035)" opacity={qOp('TL')} style={sectorTrans} />
        {/* Map boundary — the square the four quadrants tile (the actual map's bounds) */}
        <rect x="-66" y="-66" width="132" height="132" rx="6" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
        {/* Crosshair axes — split the box into the four quadrants, meeting the pole dots at the edges */}
        <line x1="0" y1="-66" x2="0" y2="66" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <line x1="-66" y1="0" x2="66" y2="0" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        {/* Pole dots (bullseye: colored ring + centre) — energy poles orange, mood poles blue */}
        {[
          { cx: 0, cy: -66, c: ACCENT1 },
          { cx: 0, cy: 66, c: ACCENT1 },
          { cx: -66, cy: 0, c: ACCENT2 },
          { cx: 66, cy: 0, c: ACCENT2 },
        ].map(({ cx, cy, c }, i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r="4.6" fill="#1a1a1a" stroke={c} strokeWidth="1.4" />
            <circle cx={cx} cy={cy} r="1.8" fill={c} />
          </g>
        ))}
        {/* Centre bullseye */}
        <circle r="5.5" fill="#1a1a1a" stroke={ACCENT1} strokeWidth="1.4" />
        <circle r="2.2" fill={ACCENT1} />
      </svg>

      {/* ── Active quadrant fill — semi-transparent accent rectangle over the active map cell ──── */}
      {activeQuadrant && (() => {
        // The square spans ±66px from the dial centre (50%, 137.5px): top edge 71.5px, bottom 203.5px,
        // sides at 50% ± 66px. Each quadrant is the rectangle from the centre out to one corner.
        const T = 71.5, B = 203.5, S = 66
        const fills = {
          TR: `polygon(50% 137.5px, calc(50% + ${S}px) 137.5px, calc(50% + ${S}px) ${T}px, 50% ${T}px)`,
          TL: `polygon(50% 137.5px, 50% ${T}px, calc(50% - ${S}px) ${T}px, calc(50% - ${S}px) 137.5px)`,
          BR: `polygon(50% 137.5px, 50% ${B}px, calc(50% + ${S}px) ${B}px, calc(50% + ${S}px) 137.5px)`,
          BL: `polygon(50% 137.5px, calc(50% - ${S}px) 137.5px, calc(50% - ${S}px) ${B}px, 50% ${B}px)`,
        }
        return (
          <div style={{
            position: 'absolute', inset: 0,
            background: ACCENT1,
            opacity: 0.18,
            clipPath: fills[activeQuadrant],
            pointerEvents: 'none',
          }} />
        )
      })()}

      {/* ── "You are here" sonar blip ─────────────────────────────────────
          A pulsing core + expanding ping rings marking the viewport centre over the shaded quadrant,
          like a sonar contact. Its own SVG (same viewBox/placement as the dial) rendered AFTER the
          quadrant fill so it sits on top of the shading. Positioned imperatively by the rAF loop above
          (transform on the <g>); the pulse/ping are CSS keyframes (see index.css). */}
      {live && (
        <svg
          viewBox="-85 -85 170 170" width="170" height="170"
          style={{ position: 'absolute', left: '50%', top: 137.5, transform: 'translate(-50%, -50%)', pointerEvents: 'none', overflow: 'visible', zIndex: 2 }}
        >
          <g ref={blipRef} style={{ opacity: 0, transition: 'opacity 250ms ease' }}>
            {/* Expanding ripple rings — ping outward on the Flow beat, then rest (the sonar part). */}
            <circle className="compass-blip-ripple" r="4" fill="none" stroke={BLIP} strokeWidth="1.5" />
            <circle className="compass-blip-ripple compass-blip-ripple--2" r="4" fill="none" stroke={BLIP} strokeWidth="1.5" />
            {/* Soft accent glow — blurred halo that flares bright then fades on driftFlowGlowPulse. */}
            <circle className="compass-blip-glow" r="5" fill={BLIP} />
            {/* Core — the steady accent dot that breathes gently on the beat. */}
            <circle className="compass-blip-core" r="2.8" fill={BLIP} />
          </g>
        </svg>
      )}

      {/* ── Axis pills ────────────────────────────────────────────────── */}
      {/* Top — yHigh (orange) */}
      <div style={{ ...pillShell, left: '50%', top: 10, transform: 'translateX(-50%)', padding: '10px 25px' }}>
        <span style={{ ...pillText, color: yHighColor, transition: 'color 300ms ease' }}>{p.yHigh}</span>
      </div>
      {/* Bottom — yLow (orange) */}
      <div style={{ ...pillShell, left: '50%', top: 228, transform: 'translateX(-50%)', padding: '10px 25px' }}>
        <span style={{ ...pillText, color: yLowColor, transition: 'color 300ms ease' }}>{p.yLow}</span>
      </div>
      {/* Right — xHigh (blue) */}
      <div style={{ ...pillShell, right: 10, top: '50%', transform: 'translateY(-50%)', padding: '10px 15px' }}>
        <span style={{ ...pillText, color: xHighColor, transition: 'color 300ms ease' }}>{p.xHigh}</span>
      </div>
      {/* Left — xLow (blue) */}
      <div style={{ ...pillShell, left: 10, top: '50%', transform: 'translateY(-50%)', padding: '10px 15px' }}>
        <span style={{ ...pillText, color: xLowColor, transition: 'color 300ms ease' }}>{p.xLow}</span>
      </div>
    </div>
  )
}
