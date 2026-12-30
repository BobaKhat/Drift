import { useState } from 'react'
import { usePlaylistStore } from '../../store/usePlaylistStore'
import { C, FONT, MONO, RADIUS, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM } from './tokens'
import { PrimaryButton } from './pieces'

// Ghost secondary CTA — a raised module key (one step smaller than the primary) whose label tints accent
// on hover (portfolio ghost), surface unchanged; lifts a touch for feedback.
function GhostCTA({ children, onClick, style }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        height: 52,
        borderRadius: RADIUS.pill,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: FONT,
        fontSize: 14,
        fontWeight: 500,
        color: hover ? C.accent1 : C.textSecondary,
        cursor: 'pointer',
        background: PF_MODULE,
        border: 'none',
        boxShadow: hover ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM,
        transform: hover ? 'translateY(-1px)' : 'translateY(0)',
        padding: '0 24px',
        whiteSpace: 'nowrap',
        transition: 'color 150ms ease, box-shadow 150ms ease, transform 150ms ease',
        ...style,
      }}
    >
      {children}
    </button>
  )
}

// Welcome / empty-state card — the one screen a brand-new user meets first. DELIBERATELY off the
// neomorphic module system the rest of the deck uses: an embossed, pressable-looking slab reads as a
// control panel, which is the wrong register for a hero. Instead this is an EDITORIAL hero — a flat,
// frosted panel floating over the dimmed map (same tokens: surface tint, accent, font, radius; just no
// raised bevel). Neomorphism stays where it belongs — on the CONTROLS: the two CTAs are still tactile
// keys (the primary a solid-accent key, the secondary a ghost one), so the handoff into the app is
// seamless. The in-flow import modals keep the raised ModalCard; only this first-touch screen is editorial.
export default function WelcomeCard() {
  const { loadDemo, goImportStep } = usePlaylistStore()

  return (
    <div
      style={{
        position: 'relative',
        width: 570,
        maxWidth: 'calc(100vw - 140px)',
        padding: '46px 44px 48px',
        // Flat frosted hero panel — NOT a raised module. The blur lets the dimmed map read through, so it
        // floats as a pane of glass rather than a slab; a single soft ambient drop gives the float, with no
        // neomorphic bevel. Same surface family as the panels, just one hairline and a gentle translucency.
        background: 'rgba(18,18,20,0.62)',
        backdropFilter: 'blur(18px)',
        WebkitBackdropFilter: 'blur(18px)',
        border: '1px solid rgba(255,255,255,0.06)',
        borderRadius: 24,
        boxShadow: '0 32px 72px rgba(0,0,0,0.58)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        fontFamily: FONT,
      }}
    >
      {/* Brand eyebrow — a tracked monospace mark with a small accent cue, so Orion signs the hero. */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9, fontFamily: MONO, fontSize: 12, fontWeight: 500, letterSpacing: '3.5px', textTransform: 'uppercase', color: C.textSecondary }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.accent1, boxShadow: '0 0 9px rgba(232,93,44,0.8)' }} />
        Orion
      </div>

      {/* Tagline — the hero statement. Larger + tighter than a system heading because this is editorial, not a label. */}
      <h1 style={{ fontFamily: FONT, fontSize: 40, fontWeight: 700, color: C.textPrimary, lineHeight: 1.06, letterSpacing: '-0.018em', textAlign: 'center', textWrap: 'balance', margin: '18px 0 0' }}>
        Explore your music in space
      </h1>

      {/* Subtitle */}
      <p style={{ fontFamily: FONT, fontSize: 16, fontWeight: 400, color: '#9b9b9b', textAlign: 'center', maxWidth: 360, margin: '16px 0 0' }}>
        See your music the way it feels
      </p>

      {/* Primary CTA — SOLID accent key (tactile): the one action that matters, anchoring the hero. */}
      <PrimaryButton onClick={loadDemo} style={{ width: 330, marginTop: 34 }}>
        Explore the demo library
      </PrimaryButton>

      {/* Caption tucked under the primary CTA */}
      <p style={{ fontFamily: FONT, fontSize: 12, fontWeight: 400, color: C.textSecondary, textAlign: 'center', margin: '10px 0 0' }}>
        No account needed — see Orion in action instantly
      </p>

      {/* Divider — tight above (closes the primary section), open below (into the secondary) */}
      <div style={{ display: 'flex', gap: 20, alignItems: 'center', justifyContent: 'center', width: '100%', marginTop: 32 }}>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
        <span style={{ fontFamily: FONT, fontSize: 13, color: C.textSecondary, whiteSpace: 'nowrap' }}>or bring your own</span>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
      </div>

      {/* Secondary CTA — ghost, lighter */}
      <GhostCTA onClick={() => goImportStep('steps')} style={{ width: 330, marginTop: 22 }}>
        Paste your tracklist
      </GhostCTA>
    </div>
  )
}
