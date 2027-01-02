import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { PRESETS, PRESET_KEYS } from '../lib/presets'
import {
  PF_MODULE, ON_ACCENT, CARVED, PF_SHADOW_RAISED, PF_SHADOW_RAISED_LG, PF_SHADOW_RECESSED,
} from './import/tokens'
import CompassPreview from './CompassPreview'

const FONT    = "'DM Sans', system-ui, -apple-system, sans-serif"
const ACCENT1 = '#E85D2C'
const TEXT_SEC = '#848484'
// Portfolio card-lift easing (motion.ts --ease-lift) — a slight overshoot on the hover rise.
const EASE_LIFT = 'cubic-bezier(0.34, 1.4, 0.64, 1)'
// Same glyph spring the icon-rail icons use (LeftNav ICON_SPRING) so the preset icons animate as one family.
const ICON_SPRING = { type: 'spring', stiffness: 400, damping: 15 }

// ——— Preset icons ————————————————————————————————————————————————————————————————
// One glyph per preset. Each takes `color` so the row can grey it at rest and tint it accent on hover /
// dark on active (ghost), matching the label. Drawn at 24×24 at the rail's glyph weight so they read as
// one family with the nav icons. The motion.* sub-elements carry rest/hover VARIANTS only (no own
// `animate`) — exactly like the rail glyphs — so they inherit the rest↔hover context from the row's
// motion.button and play their micro-animation on hover. overflow:visible so swings/pulses never clip.
const ICO = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', style: { flexShrink: 0, display: 'block', overflow: 'visible' } }

// Vibe = energy × mood, the overall feel → an equaliser. On hover the bars dance like a live meter.
const EQ_BARS = [
  { x: 2.5,  h: 9,  keys: [1, 1.5, 0.7, 1.3, 1] },
  { x: 8,    h: 15, keys: [1, 0.6, 1.15, 0.5, 1] },
  { x: 13.5, h: 7,  keys: [1, 1.7, 0.9, 1.4, 1] },
  { x: 19,   h: 12, keys: [1, 0.7, 1.3, 0.6, 1] },
]
function VibeIcon({ color }) {
  return (
    <svg {...ICO}>
      {EQ_BARS.map((b, i) => (
        <motion.rect
          key={i}
          x={b.x} y={20.5 - b.h} width={3} height={b.h} rx={1.5} fill={color}
          style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
          variants={{ rest: { scaleY: 1 }, hover: { scaleY: b.keys, transition: { duration: 0.9, repeat: Infinity, ease: 'easeInOut', delay: i * 0.08 } } }}
        />
      ))}
    </svg>
  )
}

// Dancefloor = bpm × danceability → a disco ball. On hover it sways on its string and the mirror tiles
// twinkle (the shimmer of light over the floor).
const DISCO_TILES = [
  { x: 9.1,  y: 6.3,  delay: 0 },
  { x: 13.9, y: 10.1, delay: 0.3 },
  { x: 6.3,  y: 13.6, delay: 0.6 },
  { x: 13.6, y: 15.8, delay: 0.45 },
  { x: 9.2,  y: 12.9, delay: 0.15 },
]
function DancefloorIcon({ color }) {
  return (
    <svg {...ICO}>
      {/* String */}
      <path d="M12 1 V3.4" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      {/* Ball + facets sway together around the hang point (12, 1) in viewBox units. */}
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 1px' }}
        variants={{ rest: { rotate: 0 }, hover: { rotate: [0, 7, -7, 5, -5, 0], transition: { duration: 1.9, repeat: Infinity, ease: 'easeInOut' } } }}
      >
        <circle cx="12" cy="13" r="8.2" stroke={color} strokeWidth="1.6" />
        {/* Facet grid — chords that terminate exactly on the ball, so no clip is needed. */}
        <path d="M4.84 9 H19.16 M4.84 17 H19.16 M8 5.84 V20.16 M16 5.84 V20.16" stroke={color} strokeWidth="1" opacity="0.5" />
        {/* Mirror tiles — twinkle on hover. */}
        {DISCO_TILES.map((t, i) => (
          <motion.rect
            key={i}
            x={t.x} y={t.y} width={2} height={2} rx={0.4} fill={color}
            variants={{ rest: { opacity: 0.5 }, hover: { opacity: [0.5, 1, 0.25, 1, 0.5], transition: { duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: t.delay } } }}
          />
        ))}
      </motion.g>
    </svg>
  )
}

// Texture = acoustic↔electronic × energy → layers (sonic density). On hover the stack fans apart.
function TextureIcon({ color }) {
  return (
    <svg {...ICO}>
      <motion.path d="M12 3 L20.5 8 L12 13 L3.5 8 Z" stroke={color} strokeWidth="1.7" strokeLinejoin="round"
        variants={{ rest: { y: 0 }, hover: { y: -2 } }} transition={ICON_SPRING} />
      <path d="M3.5 12 L12 17 L20.5 12" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <motion.path d="M3.5 15.5 L12 20.5 L20.5 15.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
        variants={{ rest: { y: 0 }, hover: { y: 2 } }} transition={ICON_SPRING} />
    </svg>
  )
}

// Vocal = vocal↔instrumental × melodic↔spoken → a bold microphone. On hover sound waves pulse out.
const VOCAL_WAVES = [
  { d: 'M6 6.5 a5 5 0 0 0 0 11', origin: '100% 50%' },  // left
  { d: 'M18 6.5 a5 5 0 0 1 0 11', origin: '0% 50%' },    // right
]
function VocalIcon({ color }) {
  return (
    <svg {...ICO}>
      {VOCAL_WAVES.map((w, i) => (
        <motion.path
          key={i}
          d={w.d} stroke={color} strokeWidth="1.4" strokeLinecap="round" fill="none"
          style={{ transformBox: 'fill-box', transformOrigin: w.origin }}
          variants={{ rest: { opacity: 0, scaleX: 0.2 }, hover: { opacity: [0, 0.9, 0], scaleX: [0.2, 1, 1.2], transition: { duration: 1.1, repeat: Infinity, ease: 'easeOut', delay: i * 0.18 } } }}
        />
      ))}
      <rect x="9" y="2.5" width="6" height="11" rx="3" fill={color} />
      <path d="M5.5 10.5 a6.5 6.5 0 0 0 13 0" stroke={color} strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <path d="M12 17 V21" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8.5 21 H15.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

const PRESET_ICONS = { vibe: VibeIcon, dancefloor: DancefloorIcon, texture: TextureIcon, vocal: VocalIcon }

// ——— Main panel ——————————————————————————————————————————————————————————————
export default function ExploreByPanel() {
  const { activePreset, setActivePreset } = usePlaylistStore()
  // One key rather than per-row flags — only one row can be under the cursor at a time.
  const [hoverKey, setHoverKey] = useState(null)
  const [pressKey, setPressKey] = useState(null)
  // Reduced motion drops the glyph animations (the colour/lift state still applies).
  const reduce = useReducedMotion()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 0 }}>
      {/* ——— Title ——— */}
      <div style={{ marginBottom: 18 }}>
        <h2 style={{
          margin: 0,
          fontFamily: FONT, fontSize: 24, fontWeight: 600,
          color: '#fff', lineHeight: 1.1,
        }}>
          Explore By
        </h2>
      </div>

      {/* ——— Scrollable body ——— */}
      {/* overflowY:auto forces overflow-x to auto too (CSS: a non-visible axis makes the visible one
          compute to auto), which clipped the rows' raised drop shadow on the right. A negative-margin /
          equal-padding bleed gives the clip room on every side while the rows stay put: ±20 horizontal for
          the side shadow, ±12 vertical so the TOP row's hover card-lift (translateY(-2px) + its raised
          highlight) isn't sheared off at the top edge. */}
      <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 0, flex: 1, minHeight: 0, overflowY: 'auto', margin: '-12px -20px', padding: '12px 20px' }}>

        {/* Preset rows */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          {PRESET_KEYS.map((key) => {
            const p = PRESETS[key]
            const active = activePreset === key
            const hover = hoverKey === key
            const sunk = active || pressKey === key // goes in on press, straight, and stays in
            const lift = hover && !sunk
            return (
              <motion.button
                key={key}
                onClick={() => setActivePreset(key)}
                onPointerEnter={() => setHoverKey(key)}
                onPointerLeave={() => { setHoverKey((k) => (k === key ? null : k)); setPressKey(null) }}
                onPointerDown={() => setPressKey(key)}
                onPointerUp={() => setPressKey(null)}
                // Drives the preset icon's rest↔hover variant (state-driven, like the rail buttons), so the
                // glyph plays its micro-animation while the row is hovered. Colour/lift stay inline below.
                initial="rest"
                animate={(!reduce && hover) ? 'hover' : 'rest'}
                style={{
                  position: 'relative',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '15px 15px 15px 30px',
                  height: 58,
                  borderRadius: 1000,
                  border: 'none',
                  // Two treatments on the portfolio material. INACTIVE is a raised module row (PF_MODULE +
                  // PF_SHADOW_RAISED, grey label/icon) that CARD-LIFTS on hover — rises a couple px to the
                  // deeper PF_SHADOW_RAISED_LG, label + icon tinting accent (ghost). ACTIVE matches
                  // the rail's selected key: the whole row fills accent and presses IN (PF_SHADOW_RECESSED, no
                  // ring, no hover lift) with a dark label + icon carved into it.
                  background: active ? ACCENT1 : PF_MODULE,
                  boxShadow: sunk ? PF_SHADOW_RECESSED : lift ? PF_SHADOW_RAISED_LG : PF_SHADOW_RAISED,
                  transform: lift ? 'translateY(-2px)' : 'translateY(0)',
                  cursor: 'pointer',
                  transition: `transform ${sunk ? '80ms ease-out' : `220ms ${EASE_LIFT}`}, box-shadow ${sunk ? '80ms ease-out' : '180ms ease'}, background 180ms ease`,
                  width: '100%',
                }}
              >
                <span style={{
                  fontFamily: FONT, fontSize: 16, fontWeight: 500,
                  color: active ? ON_ACCENT : (hover ? ACCENT1 : TEXT_SEC),
                  transition: 'color 180ms ease',
                  position: 'relative',
                  filter: active ? CARVED : undefined,
                }}>
                  {p.label}
                </span>
                {/* Indicator — the preset's own icon (replacing the old recessed circle / glass chip).
                    Grey at rest, tinting accent on hover/active (ghost), exactly like the label. */}
                {(() => {
                  const Icon = PRESET_ICONS[key]
                  return (
                    <span style={{ display: 'flex', filter: active ? CARVED : undefined }}>
                      <Icon color={active ? ON_ACCENT : (hover ? ACCENT1 : TEXT_SEC)} />
                    </span>
                  )
                })()}
              </motion.button>
            )
          })}
        </div>

        {/* Compass preview — the compass window is a RECESSED instrument screen, and a recess must sit in
            raised material ("recess only in raised material"), so it's hosted in a raised module card
            (PF_MODULE + PF_SHADOW_RAISED, 15px pad, r20) — same as the map-toolbar compass. marginBottom
            keeps the card's raised drop out of the scroll clip. */}
        <div style={{
          marginTop: 35,
          marginBottom: 8,
          padding: 15,
          borderRadius: 20,
          background: PF_MODULE,
          boxShadow: PF_SHADOW_RAISED,
          position: 'relative',
        }}>
          <CompassPreview presetKey={activePreset} locked />
        </div>
      </div>
    </div>
  )
}
