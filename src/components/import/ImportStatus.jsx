import { useState } from 'react'
import { usePlaylistStore } from '../../store/usePlaylistStore'
import { C, FONT, PF_MODULE, PF_SHADOW_RAISED } from './tokens'
import { SongMenuRow } from '../SongListRow'

// Non-blocking import status chip. It floats over the bottom of the map; the chip BODY never intercepts
// pointer events (the map stays interactive), but its CARET is a real control — click it to expand the
// newest-mapped songs in a floating menu above the chip. The caret is also what earns the chip its
// neomorphic (raised) treatment: it's now a tool you press, not just a readout. Everything reads off one
// monotonic counter (importMapped = songs actually on the map, out of importTotal = songs pasted), so the
// number never resets.
//   mapping — "Mapping your music · N of TOTAL"        (N = songs plotted so far)
//   done    — "N of TOTAL mapped"                      (held briefly, then the chip dismisses)
// Renders nothing when no import is in flight (importPhase === null).
export default function ImportStatus() {
  const { importPhase, importTotal, importMapped, recentMapped } = usePlaylistStore()
  const [open, setOpen] = useState(false)
  if (!importPhase || importTotal <= 0) return null

  const isDone = importPhase === 'done'
  const canExpand = recentMapped.length > 0 // the caret only appears once there's something to show

  // label = the primary phrase; detail = the count, kept in the secondary tone while mapping.
  // On completion the whole message IS the count, so it takes the primary tone and drops the label.
  const label = isDone ? null : 'Mapping your music'
  const detail = isDone
    ? `${importMapped} of ${importTotal} mapped`
    : `${importMapped} of ${importTotal}`

  return (
    <div
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 28,
        transform: 'translateX(-50%)',
        // Above the reconciliation scrim (z 50) so the completion read stays visible even when a
        // leftover-misses panel opens at the same moment.
        zIndex: 60,
        pointerEvents: 'none', // only the caret + the expanded menu opt back in
      }}
    >
      {/* Expanded "just mapped" menu — the app's flat floating-menu idiom (PF_MODULE + hairline + soft
          drop), opening UPWARD above the chip since the chip sits at the screen's bottom edge. */}
      {open && canExpand && (
        <div
          className="drift-scrollbar"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 10px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 300,
            maxHeight: 272,
            overflowY: 'auto',
            background: PF_MODULE,
            borderRadius: 14,
            border: '1px solid rgba(255,255,255,0.06)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ fontFamily: FONT, fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.textSecondary, padding: '12px 14px 8px' }}>
            Just mapped
          </div>
          {recentMapped.map((t, i) => (
            <SongMenuRow key={t.id} track={t} isLast={i === recentMapped.length - 1} />
          ))}
        </div>
      )}

      {/* The chip itself — stays pointer-transparent so clicking its body still reaches the map. */}
      <div
        className="drift-status-chip"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          height: 40,
          padding: canExpand ? '0 8px 0 18px' : '0 18px',
          borderRadius: 100,
          background: PF_MODULE,
          boxShadow: PF_SHADOW_RAISED,
          fontFamily: FONT,
          whiteSpace: 'nowrap',
        }}
      >
        <span
          className="drift-status-dot"
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            // Green on completion; accent orange while working.
            background: isDone ? C.green : C.accent1,
            boxShadow: `0 0 8px ${isDone ? C.green : C.accent1}`,
            flexShrink: 0,
          }}
        />
        {label && <span style={{ fontSize: 13, fontWeight: 500, color: C.textPrimary }}>{label}</span>}
        <span
          style={{
            fontSize: 13,
            fontWeight: isDone ? 500 : 400,
            color: isDone ? C.textPrimary : C.textSecondary,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {label ? `· ${detail}` : detail}
        </span>

        {/* Caret — the one interactive part of the chip: toggles the newest-mapped menu. */}
        {canExpand && <CaretButton open={open} onToggle={() => setOpen((v) => !v)} />}
      </div>
    </div>
  )
}

// Disclosure caret. Grey at rest, tints accent on hover / while open; the chevron points UP (the menu
// expands upward) and flips DOWN to collapse. It's the chip's only pointer-interactive element.
function CaretButton({ open, onToggle }) {
  const [hover, setHover] = useState(false)
  const lit = hover || open
  return (
    <button
      onClick={onToggle}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      aria-label={open ? 'Hide recently mapped songs' : 'Show recently mapped songs'}
      style={{
        pointerEvents: 'auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 24,
        height: 24,
        borderRadius: '50%',
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
        flexShrink: 0,
        padding: 0,
      }}
    >
      <svg
        width="12" height="8" viewBox="0 0 12 8" fill="none"
        style={{ transform: open ? 'rotate(0deg)' : 'rotate(180deg)', transition: 'transform 220ms ease' }}
      >
        <path d="M1 1.5L6 6L11 1.5" stroke={lit ? C.accent1 : C.textSecondary} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ transition: 'stroke 160ms ease' }} />
      </svg>
    </button>
  )
}
