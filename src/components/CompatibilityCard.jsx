import { useRef, useEffect, useLayoutEffect } from 'react'
import { scoreCompatibility, TEMPO_SCALE_LABEL, WIRE_COLORS } from '../lib/compatibility'
import { camelotColor } from '../lib/camelot'
import { C, FONT, RADIUS } from './import/tokens'

// The compatibility card (Decision Log #31, Figma node 880:4853). Appears in a fixed bottom-right
// corner when the user clicks a wire on the map, and is dismissed by clicking elsewhere (handled by
// the map's pane-click). Only one is ever mounted. It reads the same scoreCompatibility() the wires
// do, so the verdict always matches the wire's color.
//
// Layout mirrors the Figma card: a color-dotted tier verdict, then a three-column strip
// (BPM · Key · Relation) split by faint vertical dividers. The key labels are the one place Camelot
// hue colors are used outside the Deck View (Decision Log #32 exception); everything else is gray.

// The card's title is a descriptor of the transition, not a pass/fail verdict — it informs rather
// than judges (a weak match is a "Distinct Key Change," not a failure). The color dot alone carries
// the tier (green / amber / softened coral). It names whichever side set the tier, key or tempo, so two songs in the same key
// are never told their key changes.
const VERDICT_TITLE = {
  strong: { both: 'Smooth Harmonic Blend', key: 'Smooth Harmonic Blend', tempo: 'Smooth Tempo Match' }, // tempo: a key is unknown
  mild: { key: 'Noticeable Key Shift', tempo: 'Noticeable Tempo Shift', both: 'Key and Tempo Shift' },
  weak: { key: 'Distinct Key Change', tempo: 'Big Tempo Jump', both: 'Key and Tempo Change' },
}
const RELATION_LABEL = { same: 'Same', adjacent: 'Adjacent', parallel: 'Parallel', distant: 'Distant', unknown: 'Key unknown' }

// Faint vertical divider between columns (Figma Line 30) — a 39px hairline, brightest at its middle.
function Divider() {
  return (
    <div style={{
      width: 1, height: 39, flexShrink: 0,
      background: 'linear-gradient(to bottom, rgba(255,255,255,0) 0%, rgba(255,255,255,0.18) 50%, rgba(255,255,255,0) 100%)',
    }} />
  )
}

const labelStyle = { fontFamily: FONT, fontSize: 12, fontWeight: 500, color: C.textSecondary, whiteSpace: 'nowrap' }
const valueStyle = { fontFamily: FONT, fontSize: 14, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap' }

function Column({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
      <span style={labelStyle}>{label}</span>
      <span style={valueStyle}>{children}</span>
    </div>
  )
}

// Position the card near a point (the cursor), offset so it doesn't sit under the pointer, flipped to the
// other side and clamped so it never leaves the viewport. Measures the card's own box so the flip is exact.
const OFFSET = 16, MARGIN = 12
function placeAt(el, x, y) {
  if (!el) return
  const w = el.offsetWidth || 235
  const h = el.offsetHeight || 120
  let left = x + OFFSET
  if (left + w > window.innerWidth - MARGIN) left = x - OFFSET - w
  left = Math.max(MARGIN, Math.min(left, window.innerWidth - w - MARGIN))
  let top = y + OFFSET
  if (top + h > window.innerHeight - MARGIN) top = y - OFFSET - h
  top = Math.max(MARGIN, Math.min(top, window.innerHeight - h - MARGIN))
  el.style.left = `${left}px`
  el.style.top = `${top}px`
}

// `pinned` = click-to-pin: the card parks in the bottom-right corner (its classic home) until dismissed.
// `followRef` = hover: the card tracks the cursor each frame (imperatively, so grazing never re-renders the map).
export default function CompatibilityCard({ sourceTrack, targetTrack, pinned = false, followRef = null }) {
  const { tier, cause, bpmDelta, tempoScale, keyRelationship, sourceKey, targetKey } = scoreCompatibility(sourceTrack, targetTrack)
  const color = WIRE_COLORS[tier]
  const known = keyRelationship !== 'unknown'
  const bpmText = bpmDelta == null ? '—' : `${bpmDelta >= 0 ? '+' : '−'}${Math.abs(Math.round(bpmDelta))}`
  const rootRef = useRef(null)

  // Hover only: place before first paint (no top-left flash) from the live cursor. Pinned is parked by CSS.
  useLayoutEffect(() => {
    if (!pinned && followRef?.current) placeAt(rootRef.current, followRef.current.x, followRef.current.y)
  }, [pinned, followRef])

  // Hover: keep following the cursor each frame until it pins or unmounts.
  useEffect(() => {
    if (pinned || !followRef) return undefined
    let raf = 0
    const tick = () => {
      const p = followRef.current
      if (p) placeAt(rootRef.current, p.x, p.y)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [pinned, followRef])

  return (
    <div
      ref={rootRef}
      onClick={(e) => e.stopPropagation()} // clicks on a pinned card never dismiss it
      style={{
        position: 'fixed', zIndex: 7, minWidth: 235, width: 'max-content', boxSizing: 'border-box',
        // Pinned parks in the bottom-right corner (its classic home); a hover preview rides the cursor,
        // placed imperatively via left/top above.
        ...(pinned ? { right: 20, bottom: 20 } : { left: 0, top: 0 }),
        // Hover preview is pointer-transparent so it never steals the cursor from the wire it's tracking;
        // a pinned card is interactive (it stays put and absorbs its own clicks).
        pointerEvents: pinned ? 'auto' : 'none',
        display: 'flex', flexDirection: 'column', gap: 15,
        padding: '15px 20px', borderRadius: RADIUS.well,
        // FLAT content card, not neomorphic: this is a readout you can't act on (it just reports the
        // transition's BPM/key/relation), and neomorphism is reserved for tools you press. A flat fill +
        // hairline + soft ambient drop lets it float legibly over the map without reading as a control.
        background: C.card,
        border: `1px solid ${C.border}`,
        boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
        fontFamily: FONT,
      }}
    >
      {/* Descriptor title — color dot carries the tier, the words inform (no "Strong/Mild/Weak Match"). */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0 }} />
        <span style={{ fontFamily: FONT, fontSize: 16, fontWeight: 600, color, whiteSpace: 'nowrap' }}>
          {VERDICT_TITLE[tier][cause]}
        </span>
      </div>

      {/* BPM · Key · Relation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Column label={`BPM${TEMPO_SCALE_LABEL[tempoScale] ?? ''}`}>{bpmText}</Column>
        <Divider />
        <Column label="Key">
          {known ? (
            <>
              <span style={{ color: camelotColor(sourceKey) }}>{sourceKey}</span>
              <span style={{ color: '#fff' }}>{' → '}</span>
              <span style={{ color: camelotColor(targetKey) }}>{targetKey}</span>
            </>
          ) : (
            <span style={{ color: C.textSecondary }}>
              {sourceKey ?? '—'} → {targetKey ?? '—'}
            </span>
          )}
        </Column>
        <Divider />
        <Column label="Relation">{RELATION_LABEL[keyRelationship]}</Column>
      </div>
    </div>
  )
}
