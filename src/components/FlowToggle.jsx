import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { usePlaylistStore } from '../store/usePlaylistStore'
import {
  C, FONT, SELECTED,
  PF_SURFACE, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM,
} from './import/tokens'

// The Flow toggle (Decision Log #48–52). Functional as of Slice 10: it flips the map between the
// build view (Flow OFF) and the present view (Flow ON — only the chain lit, uniform dark wires with a
// traveling strobe). It appears in the toolbar area once the chain has a head, and slides a knob
// inside a recessed track between the two states.
//
// The pill and track are the portfolio's two levels (PF_*): a raised MODULE slab with a recessed WELL cut
// into it — the same material as the toolbar, search bar and rail.
//
// Two knob states, cross-faded as the knob slides. OFF = a raised grey module knob in the well (PF_MODULE
// + PF_SHADOW_RAISED_SM), grey glyph. ON = the app's accent-RING "selected" chip (same as the icon-rail
// active key + the search-bar icon): a 1.5px accent border over translucent dark glass + drop, accent glyph.
// The glyph is ONE element riding on top of both, so it can animate between states instead of dissolving.
// Slides RIGHT (Off) → LEFT (Flow). "Off" stays gray; "Flow" lights accent, so everything naming the live
// state is accent and everything naming the idle one is gray.

const W = 136
const H = 70
const EDGE = 9   // gap between the disc and the pill edge it rests against (Figma: knob inset 9)
const DISC = 52  // knob diameter (Figma node 913-12)
const TRACK = 8  // the well's inset from the pill edge — also what the labels centre against

const KNOB_TOP = (H - DISC) / 2         // disc vertically centered (equal top/bottom gap)
const KNOB_LEFT_ON = EDGE                // disc EDGE px from the left
const KNOB_LEFT_OFF = W - EDGE - DISC    // disc EDGE px from the right

// Each label is centered in the empty half of the TRACK — between the knob's disc and the far end of the
// well. The well, not the pill: the track is inset TRACK px, so centering against the pill's outer edge
// (as this used to) measured 8px of slab the label can't occupy and pushed it that much toward the outer
// curve. Both land 26.5px either side of the toggle's midline, so the pair reads symmetric.
// OFF: knob on the right, so "Off" centers between the track's left end and the disc's left side.
// ON:  knob on the left,  so "Flow" centers between the disc's right side and the track's right end.
const LABEL_OFF_X = (TRACK + (W - EDGE - DISC)) / 2     // midpoint of [track-left, disc-left]
const LABEL_FLOW_X = ((EDGE + DISC) + (W - TRACK)) / 2  // midpoint of [disc-right, track-right]

const CLICKY_SPRING = { type: 'spring', stiffness: 500, damping: 15, mass: 0.6 } // the app's key press
const SLIDE_SPRING = { type: 'spring', stiffness: 380, damping: 26, mass: 0.8 }   // knob travel: a touch of overshoot
const NONE = { duration: 0 }

// The Orion constellation — the app's namesake, and what Flow does to a set: loose stars become a figure.
// OFF: seven unconnected stars, tilted. ON: the sky rights itself as the knob slides and one line runs
// through the stars, each flaring as it is reached, the belt joining last. Listed in the order the line
// visits them (Saiph → Alnitak → Betelgeuse → Bellatrix → Mintaka → Rigel); `at` is how far along it sits.
const STARS = [
  { x: 8, y: 24.4, r: 1.8, at: 0 },
  { x: 10.2, y: 16.2, r: 1.5, at: 0.16 },
  { x: 5.5, y: 4.6, r: 2.5, at: 0.38 },
  { x: 20.4, y: 5.6, r: 1.9, at: 0.66 },
  { x: 17.8, y: 12.2, r: 1.5, at: 0.79 },
  { x: 22.8, y: 22.8, r: 2.5, at: 1 },
]
const BELT_STAR = { x: 14, y: 14.2, r: 1.5 }
const FIGURE_D = `M${STARS.map((p) => `${p.x} ${p.y}`).join(' L')}`
const BELT_D = `M${STARS[1].x} ${STARS[1].y} L${STARS[4].x} ${STARS[4].y}`
const DRAW_DELAY = 0.1 // let the knob get moving first
const DRAW_S = 0.55

function ConstellationIcon({ on, hover, reduce }) {
  const line = (delay, duration) => (reduce ? NONE : on
    ? { pathLength: { delay, duration, ease: 'linear' }, opacity: { delay, duration: 0.05 } }
    : { pathLength: { duration: 0.22, ease: 'easeIn' }, opacity: { delay: 0.18, duration: 0.06 } })
  const lineProps = { stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }
  const star = (p, i, delay) => (
    <motion.circle
      key={i} cx={p.x} cy={p.y} r={p.r} fill="currentColor"
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      initial={false}
      // ON: flare as the line arrives. OFF + hover: a quick twinkle across the loose stars, hinting there's
      // a figure in them (the lines themselves wait for the click, so the reveal isn't spent on hover).
      animate={reduce ? { scale: 1 } : on ? { scale: [1, 1.7, 1] } : hover ? { scale: [1, 1.4, 1] } : { scale: 1 }}
      transition={reduce ? NONE : on ? { delay, duration: 0.36, ease: 'easeOut' } : hover ? { delay: i * 0.045, duration: 0.34 } : { duration: 0.15 }}
    />
  )
  return (
    <motion.svg
      width="100%" height="100%" viewBox="0 0 28 28" fill="none" aria-hidden="true"
      initial={false} animate={{ rotate: on ? 0 : 24 }} transition={reduce ? NONE : SLIDE_SPRING}
      style={{ overflow: 'visible' }}
    >
      <motion.path d={FIGURE_D} {...lineProps} initial={false}
        animate={{ pathLength: on ? 1 : 0, opacity: on ? 0.75 : 0 }} transition={line(DRAW_DELAY, DRAW_S)} />
      <motion.path d={BELT_D} {...lineProps} initial={false}
        animate={{ pathLength: on ? 1 : 0, opacity: on ? 0.75 : 0 }} transition={line(DRAW_DELAY + DRAW_S, 0.14)} />
      {STARS.map((p, i) => star(p, i, DRAW_DELAY + p.at * DRAW_S))}
      {star(BELT_STAR, STARS.length, DRAW_DELAY + DRAW_S + 0.07)}
    </motion.svg>
  )
}

export default function FlowToggle() {
  const { buildMode, chain, flowMode, toggleFlowMode } = usePlaylistStore()
  const reduce = useReducedMotion()
  const [hover, setHover] = useState(false)

  // Only in build mode, once a head exists (Decision Log edge case: no Flow without a chain head).
  if (!buildMode || chain.length < 1) return null

  const on = flowMode
  return (
    <motion.div
      onClick={toggleFlowMode}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      initial="rest" animate="rest" whileTap={reduce ? undefined : 'press'}
      role="switch"
      aria-checked={on}
      title={on ? 'Flow on' : 'Flow off'}
      style={{
        position: 'relative', width: W, height: H, flexShrink: 0, overflow: 'hidden',
        borderRadius: 100, background: PF_MODULE,
        boxShadow: PF_SHADOW_RAISED,
        cursor: 'pointer', userSelect: 'none',
      }}
    >
      {/* Recessed track/well the knob rides in — the toolbar's tray at a smaller scale. The knob's own
          9px EDGE inset gives it the same kind of gutter the tray buttons get from their 7px padding. */}
      <div style={{
        position: 'absolute', inset: TRACK, borderRadius: 100,
        background: PF_SURFACE, boxShadow: PF_SHADOW_RECESSED_SM,
      }} />

      {/* Labels — both mounted; each slides out from behind the knob as it uncovers its half of the track,
          and tucks back toward it on the way out. "Flow" carries the accent so the lit state reads as one
          unit (ring + glyph + label); "Off" stays gray, like the knob it names. */}
      <Label x={LABEL_OFF_X} show={!on} from={12} reduce={reduce}>Off</Label>
      <Label x={LABEL_FLOW_X} show={on} from={-12} reduce={reduce} color={C.accent1}>Flow</Label>

      {/* Knob — one box that springs right (Off) ↔ left (Flow) and presses in under the pointer. The two
          surfaces are stacked and cross-fade during the slide; the glyph sits above both. */}
      <motion.div
        initial={false} animate={{ x: on ? KNOB_LEFT_ON : KNOB_LEFT_OFF }} transition={reduce ? NONE : SLIDE_SPRING}
        style={{ position: 'absolute', top: KNOB_TOP, left: 0, width: DISC, height: DISC, pointerEvents: 'none' }}
      >
        <motion.div
          variants={{ rest: { scale: 1 }, press: { scale: 0.9 } }} transition={CLICKY_SPRING}
          style={{ position: 'absolute', inset: 0 }}
        >
          {/* OFF — a raised grey module knob riding in the well. */}
          <div style={{
            ...KNOB_BASE,
            background: PF_MODULE,
            boxShadow: PF_SHADOW_RAISED_SM,
            opacity: on ? 0 : 1, transition: FADE,
          }} />
          {/* ON — the accent-ring "selected" chip (icon-rail active key / search icon): a 1.5px accent
              border over translucent dark glass + drop. */}
          <div style={{
            ...KNOB_BASE,
            background: `${SELECTED.sheen}, ${SELECTED.fill}`,
            border: `1.5px solid ${SELECTED.border}`,
            boxShadow: `${SELECTED.drop}, ${SELECTED.rim}`,
            backdropFilter: SELECTED.blur, WebkitBackdropFilter: SELECTED.blur,
            opacity: on ? 1 : 0, transition: FADE,
          }} />
          <div style={KNOB_BASE}>
            <span style={{ ...GLYPH_BOX, color: on ? C.accent1 : hover ? '#B4B4B4' : C.iconPrimary, transition: 'color 240ms ease' }}><ConstellationIcon on={on} hover={hover} reduce={reduce} /></span>
          </div>
        </motion.div>
      </motion.div>
    </motion.div>
  )
}

// Centred on `x` by the outer span; the inner one owns the motion so the two transforms don't collide.
function Label({ x, show, from, reduce, color, children }) {
  return (
    <span style={{ ...LABEL_BASE, left: x, ...(color && { color }) }}>
      <motion.span
        initial={false} animate={{ opacity: show ? 1 : 0, x: show ? 0 : from }}
        transition={reduce ? NONE : show ? { ...SLIDE_SPRING, delay: 0.08 } : { duration: 0.14, ease: 'easeIn' }}
        style={{ display: 'block' }}
      >
        {children}
      </motion.span>
    </span>
  )
}

const FADE = 'opacity 240ms ease'
const LABEL_BASE = {
  position: 'absolute', top: '50%', transform: 'translate(-50%, -50%)',
  fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.textSecondary,
  whiteSpace: 'nowrap', pointerEvents: 'none',
}
const KNOB_BASE = {
  position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: '50%',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
}
const GLYPH_BOX = { width: 32, height: 32, display: 'flex' }
