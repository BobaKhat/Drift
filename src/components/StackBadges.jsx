import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { C, PF_MODULE, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM } from './import/tokens'
import { SongMenuRow } from './SongListRow'

// —— Stack badge + proximity popover (Slice 14) ————————————————————————————————————————
// When songs overlap at pill tier and above, one representative renders in place and this badge
// floats above it showing how many songs share that spot. Clicking it opens the popover listing
// every song in the cluster. Both are pixel-built from Figma (badge 748:3517, popover 748:3483).

const FONT = "'DM Sans', system-ui, -apple-system, sans-serif"
const ACCENT1 = '#E85D2C'
// Shared motion springs, mirrored from the map toolbar / rail keys: CLICKY drives the key's magnify/press,
// ICON drives the glyph's own micro-animation.
const CLICKY_SPRING = { type: 'spring', stiffness: 500, damping: 15, mass: 0.6 }
const ICON_SPRING = { type: 'spring', stiffness: 400, damping: 15 }

// Screen-px the badge floats ABOVE the representative node's centre. The badge lives in the pane's
// ViewportPortal counter-scaled to a constant screen size, so this offset is a constant screen
// distance too — it clears the node body at both pill and card tiers. Shared with the popover
// anchor math and the wire-drag hit test so all three agree on where the badge sits.
export const BADGE_FLOAT = 56

// Badge (Figma 748:3517): translucent glass fill, 1px accent ring, accent count, hard black drop. A
// fixed-diameter circle for single-digit counts — height == min-width with a full-round radius, so it's
// a true circle, not the oval that asymmetric padding produced; larger counts grow into a pill of the
// same height. Sized ~¾ of the original.
const BADGE_SIZE = 42
// On-screen badge radius (the badge is counter-scaled to a constant screen size), used by the wire-drag
// layer to stop a dragged wire at the badge's outer edge instead of its centre.
export const BADGE_RADIUS = BADGE_SIZE / 2
export function StackBadge({ count, onOpen }) {
  const [hover, setHover] = useState(false)
  return (
    <div
      data-stack-badge=""
      onPointerDown={(e) => { e.stopPropagation() }}
      onClick={(e) => { e.stopPropagation(); onOpen?.(e) }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        boxSizing: 'border-box',
        height: BADGE_SIZE, minWidth: BADGE_SIZE, padding: '0 8px',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: BADGE_SIZE / 2,
        background: 'rgba(20,20,22,0.2)',
        border: `1px solid ${ACCENT1}`,
        boxShadow: hover
          ? `4px 4px 5px 0px rgba(0,0,0,1), 0 0 12px 1px rgba(232,93,44,0.55)`
          : `4px 4px 5px 0px rgba(0,0,0,1)`,
        backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)',
        color: ACCENT1, fontFamily: FONT, fontWeight: 600, fontSize: 24, lineHeight: 1,
        whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none',
        transition: 'box-shadow 140ms ease',
      }}
    >
      {count}
    </div>
  )
}

// Close (X) glyph — a motion.path that spins a quarter-turn and brightens on hover, driven by the button's
// rest/hover variant context (framer propagation), the same idiom as the toolbar glyphs.
function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ overflow: 'visible' }}>
      <motion.path
        d="M1 1L11 11M11 1L1 11"
        strokeWidth="1.6"
        strokeLinecap="round"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        variants={{ rest: { rotate: 0, stroke: '#808080' }, hover: { rotate: 90, stroke: '#ffffff' } }}
        transition={ICON_SPRING}
      />
    </svg>
  )
}

// X close button — the app's tactile key: magnifies on hover and springs down on tap (CLICKY_SPRING, like
// the play/rail keys), while its surface presses from raised (PF_SHADOW_RAISED_SM) into a recessed well
// (PF_SHADOW_RECESSED_SM). The glyph spins via the shared hover variant. Gated on reduced-motion.
function CloseButton({ onClose }) {
  const reduce = useReducedMotion()
  const [press, setPress] = useState(false)
  return (
    <motion.button
      onClick={(e) => { e.stopPropagation(); onClose?.() }}
      onPointerDown={() => setPress(true)}
      onPointerUp={() => setPress(false)}
      onPointerLeave={() => setPress(false)}
      initial="rest"
      animate="rest"
      whileHover={reduce ? undefined : 'hover'}
      whileTap={reduce ? undefined : { scale: 0.9 }}
      variants={{ rest: { scale: 1 }, hover: { scale: 1.08 } }}
      transition={CLICKY_SPRING}
      style={{
        width: 28, height: 28, borderRadius: 8, flexShrink: 0, padding: 0, border: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        background: PF_MODULE,
        boxShadow: press ? PF_SHADOW_RECESSED_SM : PF_SHADOW_RAISED_SM,
        transition: 'box-shadow 120ms ease',
      }}
    >
      <CloseIcon />
    </motion.button>
  )
}

// Popover (Figma 748:3483, reworked Slice 14): a raised neomorphic panel — shadows define every edge,
// no CSS border. Fixed 320px wide; the HEADER stays pinned while the SONG LIST is the scroll region,
// capped so the whole panel never exceeds 380px (2–3 songs size it to content). Rows are the shared
// SongCardRow, identical to the Set Builder panel list. Positioned by the map (left/top set
// imperatively so it stays glued to the badge); the map owns dismissal + per-mode row behavior.
export const StackPopover = function StackPopover({ innerRef, songs, tiers, onSelect, onClose }) {
  return (
    <div
      ref={innerRef}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', zIndex: 7,
        width: 320, maxHeight: 380, boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        // The app's floating-MENU treatment, same as the search dropdown: a flat PF_MODULE panel with a
        // hairline border and a soft drop, rather than a raised bevel. Rows go edge-to-edge inside it.
        background: PF_MODULE, borderRadius: 16,
        border: `1px solid ${C.border}`,
        boxShadow: '0 8px 32px rgba(0,0,0,0.65)',
      }}
    >
      {/* Pinned header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexShrink: 0, padding: '12px 14px' }}>
        <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 14, color: C.textSecondary }}>
          {songs.length} Songs In Proximity
        </span>
        <CloseButton onClose={onClose} />
      </div>
      {/* Hairline divider between the header and the list */}
      <div style={{ height: 1, background: 'rgba(255,255,255,0.06)', width: '100%', flexShrink: 0 }} />
      {/* Scrollable song list — seamless hover rows with hairline separators (search-dropdown idiom) */}
      <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {songs.map((song, i) => (
          <SongMenuRow
            key={song.id}
            track={{ ...song, album_art_url: song.albumArtUrl }}
            highlight={tiers?.[song.id]}
            isLast={i === songs.length - 1}
            onClick={(e) => { e.stopPropagation(); onSelect?.(song) }}
          />
        ))}
      </div>
    </div>
  )
}
