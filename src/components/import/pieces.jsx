import { useState } from 'react'
import { C, FONT, RADIUS, PF_MODULE, ON_ACCENT, PF_SURFACE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM } from './tokens'

// Shared presentational primitives for the import flow, on the portfolio neomorphic system (PF_*):
// a raised module modal, raised keys that press/ghost-tint, and recessed wells for fields.

// Floating modal shell over the map. Uses the slide-out PANEL surface (PF_SURFACE) + the panels' hairline
// border, so every import pop-up reads as the same material as the panels, plus the PF raised bevel and a
// big ambient drop so it clearly floats off the busy map behind it.
export function ModalCard({ width, children, style }) {
  return (
    <div
      style={{
        position: 'relative',
        width,
        maxWidth: 'calc(100vw - 140px)',
        background: PF_SURFACE,
        border: `1px solid ${C.border}`,
        borderRadius: RADIUS.card,
        padding: 30,
        boxShadow: `${PF_SHADOW_RAISED}, 0 24px 60px rgba(0,0,0,0.5)`,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: FONT,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

// Editorial modal shell — the FLAT counterpart to ModalCard, for the first-run presentational screens
// (Welcome, Mapping your music). A raised neomorphic slab reads as a control panel, which is the wrong
// register for a hero or a status screen; this is a flat, frosted pane floating over the dimmed map
// instead — same token family (surface tint, hairline, DM Sans, radius), just no raised bevel: the blur
// lets the map read through, and a single soft ambient drop gives the float. Neomorphism stays on the
// controls INSIDE (the CTAs, fields, bars). The in-flow control screens (paste steps, reconcile) keep
// the raised ModalCard — only the presentational screens use this.
export function EditorialCard({ width, children, style }) {
  return (
    <div
      style={{
        position: 'relative',
        width,
        maxWidth: 'calc(100vw - 140px)',
        padding: 40,
        background: 'rgba(18,18,20,0.62)',
        backdropFilter: 'blur(18px)',
        WebkitBackdropFilter: 'blur(18px)',
        border: '1px solid rgba(255,255,255,0.06)',
        borderRadius: 24,
        boxShadow: '0 32px 72px rgba(0,0,0,0.58)',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: FONT,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

const basePill = {
  height: 60,
  borderRadius: RADIUS.pill,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: FONT,
  fontSize: 16,
  fontWeight: 500,
  cursor: 'pointer',
  border: 'none',
  padding: '0 30px',
  whiteSpace: 'nowrap',
  transition: 'color 150ms ease, background 150ms ease, box-shadow 150ms ease, transform 150ms ease, opacity 150ms ease',
}

// Hero / primary CTA (Explore the demo library / Map my music / Done). The portfolio's SOLID action:
//   • DISABLED  — a dim raised module key, grey text, no accent — reads as "not yet".
//   • GHOST     — a raised GREY module key with accent TEXT (surface stays grey); lifts on hover.
//   • ENABLED   — fills accent with dark label (.btn-solid), raised; lifts a touch on hover.
export function PrimaryButton({ children, onClick, disabled, ghost, style }) {
  const [hover, setHover] = useState(false)
  const lift = hover && !disabled
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        ...basePill,
        ...(disabled
          ? { background: PF_MODULE, color: C.textSecondary, boxShadow: PF_SHADOW_RAISED_SM, cursor: 'not-allowed', opacity: 0.5 }
          : ghost
            ? { background: PF_MODULE, color: C.accent1, boxShadow: lift ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM, transform: lift ? 'translateY(-1px)' : 'translateY(0)' }
            : { background: C.accent1, color: ON_ACCENT, boxShadow: lift ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM, transform: lift ? 'translateY(-1px)' : 'translateY(0)' }),
        ...style,
      }}
    >
      {children}
    </button>
  )
}

// Secondary button (Paste your tracklist / Back). Portfolio GHOST: a raised module key whose label tints
// accent on hover, surface unchanged; lifts a touch.
export function SecondaryButton({ children, onClick, disabled, style }) {
  const [hover, setHover] = useState(false)
  const lift = hover && !disabled
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        ...basePill,
        background: PF_MODULE,
        boxShadow: lift ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM,
        color: lift ? C.accent1 : C.textSecondary,
        transform: lift ? 'translateY(-1px)' : 'translateY(0)',
        opacity: disabled ? 0.4 : 1,
        ...style,
      }}
    >
      {children}
    </button>
  )
}

// Input/textarea field (paste box, playlist-name field). A recessed WELL (PF_SURFACE + PF_SHADOW_RECESSED_SM)
// carved into the module modal — the portfolio's field treatment.
export const wellStyle = {
  background: PF_SURFACE,
  boxShadow: PF_SHADOW_RECESSED_SM,
  borderRadius: RADIUS.well,
  color: C.textPrimary,
  fontFamily: FONT,
  fontSize: 14,
  padding: 12,
  outline: 'none',
  resize: 'none',
  width: '100%',
}

// Small inline action key for the retry / version rows — the app's raised ghost key (PF_MODULE surface +
// accent label, lifting on hover), replacing the old transparent outline buttons so every control reads as
// a tactile key.
export function RowActionButton({ onClick, disabled, busy, quiet, children, style }) {
  const [hover, setHover] = useState(false)
  const lift = hover && !disabled && !busy
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        height: 36, padding: '0 14px', borderRadius: RADIUS.pill, border: 'none',
        background: PF_MODULE,
        boxShadow: lift ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM,
        transform: lift ? 'translateY(-1px)' : 'translateY(0)',
        color: quiet ? C.textSecondary : C.accent1, fontFamily: FONT, fontSize: 13, fontWeight: 500,
        opacity: disabled ? 0.45 : 1,
        cursor: busy ? 'wait' : disabled ? 'not-allowed' : 'pointer',
        whiteSpace: 'nowrap', flexShrink: 0,
        transition: 'box-shadow 160ms ease, transform 160ms ease',
        ...style,
      }}
    >
      {children}
    </button>
  )
}
