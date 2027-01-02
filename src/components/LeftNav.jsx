import { useEffect } from 'react'
import { animate, motion, useMotionTemplate, useMotionValue, useReducedMotion } from 'framer-motion'
import PlaylistPanel from './PlaylistPanel'
import ExploreByPanel from './ExploreByPanel'
import SetBuilderPanel from './SetBuilderPanel'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { HOLD_S, START_S, popIn, unfold } from '../lib/unfold'
import { useLandingPhase } from '../lib/useLandingPhase'
import { usePushKey } from '../lib/usePushKey'
import {
  C,
  PF_SURFACE, PF_MODULE, ON_ACCENT, CARVED, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM,
} from './import/tokens'

// Icon rail — floating rounded card (Figma node 799-4821): brand pinned top, nav icons
// centered, profile pinned bottom. The nav icons are raised circles (PF_MODULE + PF_SHADOW_RAISED_SM)
// standing off the rail surface; the active one fills orange and sinks in
// (PF_SHADOW_RECESSED_SM), with its glyph carved into the face.
const RAIL_INSET = 10
const RAIL_W = 93
const RAIL_GAP = 10
const RAIL_GUTTER = 7 // extruded-frame width around the inset channel — matches the search bar's 7px gutter
const CIRCLE = 54     // was 60 — trimmed so the buttons sit inside the channel with room for the frame
const GLYPH = 22      // was 25 — icons come down with the buttons
const GAP = 20
const PANEL_W = 374
const PANEL_LEFT = RAIL_INSET + RAIL_W + RAIL_GAP // map card's left edge (113) — panel overlays the map

const RAIL_BG = '#0F0F0F'
const PANEL_BG = PF_SURFACE // the chrome's inset/well color (#1a1a1a) — rows sit in it like keys in a tray
const BORDER = '#222224'
const ACCENT = '#E85D2C'
const FONT = "'DM Sans', system-ui, -apple-system, sans-serif"

// Rail hover micro-interactions (Framer Motion), same recipe as the toolbar glyphs: each button owns the
// trigger via whileHover on the motion.button, and the glyph's own motion sub-elements read the resulting
// "rest"/"hover" variant through context. Everything animated is a transform, so nothing reflows the
// button, and it layers on top of the existing colour/shadow hover + active states rather than replacing
// them. prefers-reduced-motion drops the whileHover entirely (see RailButton), so the transforms never
// fire while the colour hover states stay intact.
const ICON_SPRING = { type: 'spring', stiffness: 400, damping: 15 }
// Symmetric scale-pulse tween shared by the mini-bar's maximize glyph (matches the toolbar's recipe).
const PULSE_TWEEN = { duration: 0.4, ease: 'easeInOut' }

// Brand mark — the product's four-dot diamond. It used to be a pre-rendered glass-circle button PNG,
// which read as a clickable control on the rail; now it's just the four dots, sitting directly on the
// capsule so they read as a mark, not a button. Each dot wears the same raised-key material as the nav
// keys (PF_MODULE face + PF_SHADOW_RAISED_SM) so it matches them rather than the grey glyphs on them.
// Purely decorative (no onClick). Keeps the CIRCLE footprint so the rail's top/bottom rhythm is unchanged.
const BRAND_DOT = 8   // dot diameter
const BRAND_REACH = 9 // mark centre → dot centre (the diamond's radius)

function BrandDots() {
  // N / W / E / S around an empty centre — the brandmark's diamond.
  const dots = [
    `translate(-50%, calc(-50% - ${BRAND_REACH}px))`, // top
    `translate(calc(-50% - ${BRAND_REACH}px), -50%)`, // left
    `translate(calc(-50% + ${BRAND_REACH}px), -50%)`, // right
    `translate(-50%, calc(-50% + ${BRAND_REACH}px))`, // bottom
  ]
  return (
    <div role="img" aria-label="Drift" style={{ width: CIRCLE, height: CIRCLE, position: 'relative', flexShrink: 0 }}>
      {dots.map((transform, i) => (
        <span
          key={i}
          style={{
            position: 'absolute', top: '50%', left: '50%',
            width: BRAND_DOT, height: BRAND_DOT, borderRadius: '50%',
            background: PF_MODULE, boxShadow: PF_SHADOW_RAISED_SM, transform,
          }}
        />
      ))}
    </div>
  )
}

// The three glyphs draw in currentColor — RailButton sets it (grey, accent on hover, dark when active).
// Active glyphs also wear this filter, which carves them into the key: a shadow cast inside the shape from
// the top-left, and a thin lit lip just outside its bottom-right edge (same light direction as PF_SHADOW_*).
// Units are each glyph's own viewBox; the region is oversized so the lid lift and node pulse never clip.
const CARVE_ID = 'rail-glyph-carve'
const carve = (active) => (active ? `url(#${CARVE_ID})` : undefined)

function CarveFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <filter id={CARVE_ID} filterUnits="userSpaceOnUse" x="-6" y="-8" width="42" height="40" colorInterpolationFilters="sRGB">
        <feOffset in="SourceAlpha" dx="1" dy="1" />
        <feGaussianBlur stdDeviation="0.9" result="inset" />
        <feComposite in="SourceAlpha" in2="inset" operator="out" result="insetEdge" />
        <feFlood floodColor="#000" floodOpacity="0.6" />
        <feComposite in2="insetEdge" operator="in" result="shade" />
        <feOffset in="SourceAlpha" dx="0.9" dy="0.9" />
        <feGaussianBlur stdDeviation="0.35" result="lipEdge" />
        <feFlood floodColor="#fff" floodOpacity="0.35" />
        <feComposite in2="lipEdge" operator="in" result="lip" />
        <feMerge>
          <feMergeNode in="lip" />
          <feMergeNode in="SourceGraphic" />
          <feMergeNode in="shade" />
        </feMerge>
      </filter>
    </svg>
  )
}

// Crate/record-box glyph. The lid slats stay grey until active, when they join the carved glyph.
function PlaylistsIcon({ active }) {
  const lidFill = active ? 'currentColor' : '#989898'
  const crateBase = (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M8.3403 6.9274H16.6602C20.8776 6.9274 22.9876 6.9274 24.1726 8.16113C25.3576 9.39487 25.0776 11.2998 24.5201 15.111L23.9926 18.726C23.5551 21.7147 23.3363 23.2097 22.2151 24.1047C21.0939 24.9997 19.4401 24.9997 16.1314 24.9997H8.86904C5.56159 24.9997 3.90661 24.9997 2.78537 24.1047C1.66414 23.2097 1.44539 21.7147 1.0079 18.726L0.480405 15.111C-0.0783373 11.2998 -0.357084 9.39487 0.8279 8.16113C2.01288 6.9274 4.12285 6.9274 8.3403 6.9274ZM7.50031 19.9997C7.50031 19.4822 7.96655 19.0622 8.54154 19.0622H16.4589C17.0339 19.0622 17.5002 19.4822 17.5002 19.9997C17.5002 20.5172 17.0339 20.9372 16.4589 20.9372H8.54154C7.96655 20.9372 7.50031 20.5172 7.50031 19.9997Z"
      fill="currentColor"
    />
  )
  // The two stacked slats above the body read as the crate's lid. On hover they lift and tilt back as a
  // unit — "peeking inside." fill-box pins the pivot to the lid's own centre so the tilt reads locally.
  const lid = (
    <motion.g
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      variants={{ rest: { y: 0, rotate: 0 }, hover: { y: -3, rotate: -5 } }}
      transition={ICON_SPRING}
    >
      <path
        opacity="0.4"
        d="M8.13762 0H16.8625C17.1537 0 17.375 1.31548e-07 17.5712 0.0187499C18.9562 0.154998 20.0887 0.987486 20.57 2.10872H4.43018C4.91142 0.987486 6.04515 0.154998 7.43013 0.0187499C7.62388 1.31548e-07 7.84763 0 8.13762 0Z"
        fill={lidFill}
      />
      <path
        opacity="0.7"
        d="M5.38766 3.40387C3.65019 3.40387 2.22521 4.45386 1.75021 5.84509L1.72021 5.93258C2.22445 5.78692 2.73936 5.68118 3.26019 5.61634C4.61018 5.44384 6.31765 5.44384 8.30013 5.44384H16.915C18.8975 5.44384 20.605 5.44384 21.9549 5.61634C22.4799 5.68384 22.9974 5.78259 23.4949 5.93258L23.4662 5.84509C22.9912 4.45261 21.5662 3.40387 19.8275 3.40387H5.38766Z"
        fill={lidFill}
      />
    </motion.g>
  )

  return (
    <svg width="100%" height="100%" viewBox="0 0 25 25" fill="none" style={{ overflow: 'visible' }} xmlns="http://www.w3.org/2000/svg">
      <g filter={carve(active)}>
        {crateBase}
        {lid}
      </g>
    </svg>
  )
}

// Linked-nodes glyph — two node dots joined by an S-curve wire.
//
// Rebuilt from the original single combined path into separate elements so the wire can connect on hover:
// the wire is a stroked path (matched to the original's stroke weight 2.14 and S-curve via quadratic
// corners), and the two nodes are r5.25 circles at the original centres. Rest appearance matches the old
// glyph except that the wire now stops ~3px short of the right node — the "disconnected" state.
function SetCreationIcon({ active }) {
  // Wire centreline: emerges from the left node (start tucked at x8, inside it), sweeps up through the
  // x=15 bend, and runs to the right node's edge (19.5, 5.25). Quadratic controls at the original sharp
  // corners give the broad rounded turns of the source art.
  const WIRE_D = 'M8 15.75 L11.79 15.75 Q15 15.75 15 12.6 L15 8.4 Q15 5.25 18.21 5.25 L19.5 5.25'
  const STROKE_W = 2.14
  const wireProps = { stroke: 'currentColor', strokeWidth: STROKE_W, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }

  // Rail glyph. At rest the wire only reaches ~halfway to the right node — it stops around the top of the
  // vertical with an upward hook, a big obvious "disconnected" gap (strokeDashoffset 0.48 hides the last
  // ~48% of the path, near the right node). On hover it draws that whole stretch to the node over ~300ms
  // (offset → 0) and, once it has arrived, the right node fires one scale pulse — a "connection made"
  // beat (delay ≈ the wire's travel time so it lands on arrival, not at the start of hover). The wire
  // sits under the nodes, so its tucked start (inside the left node) and its arrival under the right
  // node's edge stay hidden — which also masks the spring's tiny dashoffset overshoot at either end.
  // pathLength=1 normalises the dash maths to the path's own length regardless of its geometry.
  const content = (
    <>
      {/* The glyph inherits its rest/hover variant from the button (so hover draws the wire). When Set
          Builder mode is ACTIVE the BUTTON is pinned to the "hover" variant (see RailButton's
          pinActiveHover) — the wire stays connected the whole time and the node fires its one pulse.
          Clicking OUT drops the button back to "rest", so the wire RETRACTS along the same spring: a
          clean reverse of the connect draw. Nothing here sets its own `animate`, or hover would stop
          propagating from the button. */}
      <motion.path
        d={WIRE_D} {...wireProps}
        pathLength="1" strokeDasharray="1 1"
        variants={{ rest: { strokeDashoffset: 0.48 }, hover: { strokeDashoffset: 0 } }}
        transition={{ type: 'spring', duration: 0.42, bounce: 0.12 }}
      />
      <circle cx="5.25" cy="15.75" r="5.25" fill="currentColor" />
      <motion.circle
        cx="24.75" cy="5.25" r="5.25" fill="currentColor"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        variants={{ rest: { scale: 1 }, hover: { scale: [1, 1.15, 1] } }}
        transition={{ duration: 0.32, delay: 0.25, ease: 'easeOut' }}
      />
    </>
  )

  return (
    <svg width="100%" height="100%" viewBox="0 0 30 21" fill="none" style={{ overflow: 'visible' }} xmlns="http://www.w3.org/2000/svg">
      <g filter={carve(active)}>{content}</g>
    </svg>
  )
}

// Filter/sliders glyph — three tracks, each with a round handle.
//
// Rebuilt from the original single combined path into separate elements so each handle can move on its
// own: three full-width track lines (stroke weight 1.89, round caps, matched to the source) with three
// r3.68 handle circles at the original knob centres, drawn on top. At rest it matches the old glyph (the
// handles cover the tracks exactly where the source had its knobs); on slide the continuous track shows
// through behind them.
function ExploreIcon({ active }) {
  const TRACK_W = 1.89
  const R = 3.6797
  const ROWS = [3.6797, 11.9937, 20.3203] // track centre-lines / handle rows
  // On hover the handles slide horizontally by different amounts, started ~50ms apart (top → middle →
  // bottom) so they ripple rather than move in unison, then spring back together on leave.
  const HANDLES = [
    { cx: 17.4624, cy: 3.6797, dx: 3, delay: 0 },
    { cx: 5.89998, cy: 11.9937, dx: -2, delay: 0.05 },
    { cx: 14.15, cy: 20.3203, dx: 4, delay: 0.1 },
  ]
  const content = (
    <>
      {ROWS.map((y, i) => (
        <line key={`t${i}`} x1="0.945" y1={y} x2="24.055" y2={y} stroke="currentColor" strokeWidth={TRACK_W} strokeLinecap="round" />
      ))}
      {HANDLES.map((h, i) => (
        <motion.circle
          key={`h${i}`}
          cx={h.cx} cy={h.cy} r={R} fill="currentColor"
          variants={{ rest: { x: 0 }, hover: { x: h.dx, transition: { ...ICON_SPRING, delay: h.delay } } }}
          transition={ICON_SPRING}
        />
      ))}
    </>
  )
  return (
    <svg width="100%" height="100%" viewBox="0 0 25 24" fill="none" style={{ overflow: 'visible' }} xmlns="http://www.w3.org/2000/svg">
      <g filter={carve(active)}>{content}</g>
    </svg>
  )
}

const NAV_ITEMS = [
  { id: 'playlists', label: 'Playlists', Icon: PlaylistsIcon },
  { id: 'sets', label: 'Path Builder', Icon: SetCreationIcon },
  { id: 'explore', label: 'Explore By', Icon: ExploreIcon },
]

// Circular icon button — a raised key whose glyph tints orange on hover; active fills orange and
// sinks in, glyph carved dark into it.
function RailButton({ label, Icon, isActive, onClick, pinActiveHover }) {
  // `key.grow` is hover that a press ends until the pointer leaves, so clicking an ACTIVE icon to close its panel
  // lets the glyph close too (e.g. the crate lid) instead of holding it open under the pointer.
  const key = usePushKey(isActive)
  // Reduced motion keeps the glyph transforms from firing; the colour/shadow hover state is unaffected.
  const reduce = useReducedMotion()

  // Portfolio key material (DESIGN_SYSTEM §6, .btn .btn-ghost): a raised module key (PF_MODULE +
  // PF_SHADOW_RAISED_SM) that KEEPS its surface on hover and only tints its glyph accent (ghost — the
  // tint lives on the glyph via `glyphColor` below). While its panel is open it fills accent
  // and presses IN (→ PF_SHADOW_RECESSED_SM), the glyph carved into the face (see CarveFilter). Its size
  // comes from usePushKey: bounces up on hover, presses straight in, stays in.
  const style = {
    scale: key.scale,
    width: CIRCLE,
    height: CIRCLE,
    padding: 0,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    cursor: onClick ? 'pointer' : 'default',
    background: isActive ? ACCENT : PF_MODULE,
    boxShadow: key.sunk ? PF_SHADOW_RECESSED_SM : PF_SHADOW_RAISED_SM,
    transition: 'background 180ms ease',
  }

  // The glyph's open ("hover") vs closed ("rest") variant, driven through `animate` from our OWN hover
  // state rather than framer's whileHover gesture. That gesture is the whole reason the crate lid used to
  // stick open: framer applies/removes whileHover only on pointerenter/leave, so flipping the prop while
  // the pointer already sits on the icon does NOT drop the variant until you move off and back. Deriving
  // the variant from state re-evaluates on every render, so a panel close animates the glyph shut immediately
  // even under the still-hovering cursor.
  //  • pinActiveHover + isActive → open the whole time the panel is open.
  //  • key.grow (and not reduced-motion) → the inactive-icon peek preview.
  const open = (pinActiveHover && isActive) || (key.grow && !reduce)
  // Dark on the active fill (like the Flow knob), accent on hover (the ghost tint), grey at rest. Colour only — so it also works
  // under reduced motion — while the glyph's rest/hover ANIMATION variant stays gated by `open` (reduce-aware) below.
  const glyphColor = isActive ? ON_ACCENT : key.grow || key.sunk ? ACCENT : '#808080'

  return (
    // motion.button carries the "rest"/"hover" variant context the glyph reads (its sub-animations); the key's
    // own size is the separate `scale` value in its style.
    <motion.button
      title={label}
      onClick={onClick}
      {...key.handlers}
      initial="rest"
      animate={open ? 'hover' : 'rest'}
      style={style}
    >
      <span style={{ width: GLYPH, height: GLYPH, display: 'flex', color: glyphColor, transition: 'color 180ms ease' }}>
        <Icon active={isActive} />
      </span>
    </motion.button>
  )
}

// Collapsed Set Builder — a thin bottom tab (Slice 9 final #5). Clicking anywhere re-expands the
// panel, giving the user the whole map while staying in build mode.
function SetBuilderMiniBar({ onExpand }) {
  const reduce = useReducedMotion()
  return (
    // motion.button owns the hover trigger (whileHover) for the whole bar; the glyph reads the
    // resulting "rest"/"hover" variant, same recipe as the icon-rail buttons.
    <motion.button
      initial="rest" animate="rest" whileHover={reduce ? undefined : 'hover'}
      onClick={onExpand}
      title="Expand Path Builder"
      style={{
        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'none', border: 'none', padding: '0 6px', cursor: 'pointer',
      }}
    >
      <span style={{ fontFamily: FONT, fontSize: 16, fontWeight: 600, color: '#fff' }}>Path Builder</span>
      {/* The minimize key in its ON state, so it wears the selected look: accent fill, pushed in, dark glyph
          carved into it. */}
      <span style={{ width: 30, height: 30, borderRadius: '50%', background: ACCENT, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: PF_SHADOW_RECESSED_SM }}>
        {/* universal maximize = square outline (restores the panel). Hover swells it a touch — a hint of
            the panel growing back. */}
        <motion.svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ filter: CARVED }}
          variants={{ rest: { scale: 1 }, hover: { scale: [1, 1.18, 1], transition: PULSE_TWEEN } }}
        >
          <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" stroke={ON_ACCENT} strokeWidth="1.6" />
        </motion.svg>
      </span>
    </motion.button>
  )
}

// —— Rail entrance ————————————————————————————————————————————————————————————————————————————
// On landing the rail opens from its middle: a round key wearing the brand mark pops in, the capsule extends up
// and down from it (the mark parting in two, one riding to each end), the recessed well opens in the space
// that leaves, then the nav keys pop in one at a time. Shares its clock with the search bar and toolbar.
// The extension is barely underdamped: it's as tall as the window, so even a small overshoot is a lot of
// pixels, and there are only RAIL_INSET of them to spare at each end.
const EXTEND = { type: 'spring', stiffness: 190, damping: 21.5, mass: 0.9 }
const WELL_LAG = 0.26 // after the capsule starts extending
const KEYS_LAG = 0.44
const KEY_STEP = 0.1
const WELL_H = NAV_ITEMS.length * CIRCLE + (NAV_ITEMS.length - 1) * GAP + 2 * RAIL_GUTTER
const RAIL_PAD = 16
const FOLDED_PAD = (RAIL_W - CIRCLE) / 2 // centres both marks in the round key, so they read as one

function IconRail({ activePanel, togglePanel }) {
  const phase = useLandingPhase()
  const reduce = useReducedMotion()
  // 0 = round key, 1 = full height. Driven as a progress rather than a pixel height so it stays right at any
  // window size, including through a resize.
  const extend = useMotionValue(reduce ? 1 : 0)
  useEffect(() => {
    if (phase === 'folded') return undefined
    if (reduce || phase === 'open') { extend.set(1); return undefined }
    const run = animate(extend, 1, { ...EXTEND, delay: START_S + HOLD_S })
    return () => run.stop()
  }, [phase, reduce, extend])
  const height = useMotionTemplate`calc(${RAIL_W}px + (100% - ${RAIL_W}px) * ${extend})`
  const padding = useMotionTemplate`calc(${FOLDED_PAD}px + ${RAIL_PAD - FOLDED_PAD}px * ${extend}) 0`

  return (
    <div style={{ position: 'fixed', left: RAIL_INSET, top: RAIL_INSET, bottom: RAIL_INSET, width: RAIL_W, zIndex: 20, display: 'flex', alignItems: 'center', pointerEvents: 'none' }}>
      {/* Floating icon rail — now on the portfolio's neomorphic material (bobokhat.com): a raised MODULE
          capsule (PF_MODULE + PF_SHADOW_RAISED, bevel baked into the one shadow — no separate rim overlay)
          with the brand marks on it, and the three nav keys in a recessed WELL (PF_SURFACE +
          PF_SHADOW_RECESSED_SM). Same solid-container → sunken-well → raised-keys pattern as before, just
          lifted to the lighter/warmer portfolio palette. box-sizing:border-box keeps the footprint at
          RAIL_W, so PANEL_LEFT (the panel offset) is unchanged. */}
      <motion.div
        {...popIn(phase, reduce)}
        style={{
          position: 'relative',
          width: RAIL_W,
          height,
          flexShrink: 0,
          boxSizing: 'border-box',
          padding,
          background: PF_MODULE,
          borderRadius: 999, // fully rounded (capsule) ends
          boxShadow: PF_SHADOW_RAISED,
          pointerEvents: phase === 'folded' ? 'none' : 'auto',
        }}
      >
        {/* Brand marks — the four dots sitting directly on the capsule, one at each end. */}
        <div style={{ position: 'relative', height: '100%' }}>
          <div style={{ position: 'absolute', top: 0, left: FOLDED_PAD }}><BrandDots /></div>
          <div style={{ position: 'absolute', bottom: 0, left: FOLDED_PAD }}><BrandDots /></div>
        </div>

        {/* Nav keys — grouped in the recessed well (PF_SURFACE floor + PF_SHADOW_RECESSED_SM lip), the
            keys rising out of it. RAIL_GUTTER padding frames them like the portfolio rail's p-1. */}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.nav
            {...unfold(phase, reduce, { from: { height: CIRCLE, opacity: 0 }, to: { height: WELL_H, opacity: 1 }, lag: WELL_LAG })}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: GAP,
              boxSizing: 'border-box', flexShrink: 0,
              padding: RAIL_GUTTER, borderRadius: 999,
              background: PF_SURFACE, boxShadow: PF_SHADOW_RECESSED_SM,
            }}
          >
            {NAV_ITEMS.map((item, i) => (
              <motion.div key={item.id} {...popIn(phase, reduce, HOLD_S + KEYS_LAG + i * KEY_STEP)}>
                <RailButton
                  label={item.label}
                  Icon={item.Icon}
                  isActive={activePanel === item.id}
                  onClick={() => togglePanel(item.id)}
                  pinActiveHover
                />
              </motion.div>
            ))}
          </motion.nav>
        </div>
      </motion.div>
    </div>
  )
}

export default function LeftNav() {
  const { activePanel, togglePanel, setBuilderMinimized, toggleSetBuilderMinimized } = usePlaylistStore()

  const panel = NAV_ITEMS.find((p) => p.id === activePanel)
  const minimized = activePanel === 'sets' && setBuilderMinimized

  return (
    <>
      <CarveFilter />
      <IconRail activePanel={activePanel} togglePanel={togglePanel} />

      {/* Slide-out panel — floating card overlaying the map's left edge. When the Set Builder is
          minimized (#5) it shrinks to a thin bottom tab so the map is fully visible. */}
      {/* Clip frame — pinned at the MAP'S LEFT BORDER, clipping only its left edge, so the panel inside is
          a true DRAWER that slides out from behind the border (a pure slide, no fade). A 374px panel can't
          be fully hidden on-screen, so rather than translating it off-screen (which made it slide in from
          the screen edge) we tuck it behind this clip and slide the full width into view. clip-path clips
          the LEFT only; the other sides are extended so the panel's drop shadow isn't cut. */}
      <div
        style={{
          position: 'fixed',
          left: PANEL_LEFT,
          top: minimized ? 'auto' : RAIL_INSET,
          bottom: RAIL_INSET,
          height: minimized ? 60 : undefined,
          width: PANEL_W,
          zIndex: 15,
          clipPath: 'inset(-48px -48px -48px 0)',
          pointerEvents: 'none',
        }}
      >
      <div
        aria-hidden={activePanel === null}
        style={{
          position: 'absolute',
          inset: 0,
          background: PANEL_BG,
          border: `1px solid ${BORDER}`,
          borderRadius: 20,
          boxShadow: '4px 4px 5px 0px rgba(0,0,0,0.5)',
          // Slide the full panel width out from behind the border's clip — pure transform, no fade.
          transform: activePanel ? 'translateX(0)' : 'translateX(-100%)',
          transition: 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)',
          // Pre-promote to a compositor layer so the slide runs off the main thread — unaffected by the
          // store update (map re-render + panel mount) the same click kicks off; else the first frames drop.
          willChange: 'transform',
          backfaceVisibility: 'hidden',
          pointerEvents: activePanel ? 'auto' : 'none',
          display: 'flex',
          flexDirection: 'column',
          padding: minimized ? '0 16px' : '28px 22px',
        }}
      >
        {minimized ? (
          <SetBuilderMiniBar onExpand={toggleSetBuilderMinimized} />
        ) : panel && panel.id === 'explore' ? (
          <ExploreByPanel />
        ) : panel && panel.id === 'sets' ? (
          <SetBuilderPanel />
        ) : panel && panel.id === 'playlists' ? (
          <PlaylistPanel />
        ) : panel ? (
          <>
            <div
              style={{
                fontFamily: FONT,
                fontSize: 9,
                letterSpacing: '0.20em',
                color: C.textSecondary,
                marginBottom: 20,
                textTransform: 'uppercase',
              }}
            >
              {panel.label}
            </div>
            <div
              style={{
                fontFamily: FONT,
                fontSize: 10,
                letterSpacing: '0.06em',
                color: C.textSecondary,
              }}
            >
              Coming soon
            </div>
          </>
        ) : null}
      </div>
      </div>
    </>
  )
}
