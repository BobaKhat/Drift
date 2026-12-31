// Entrance for the map's floating chrome (search, toolbar, icon rail): each pops in as a single round key, then unfolds
// from it like an accordion. Widths are animated for real, not scaled, so the pill ends and shadows stay true.
// `phase` is 'folded' → 'opening' → 'open' (see useLandingPhase).
export const BAR_H = 70 // both bars' height, so also the diameter of the key they unfold from

const POP = { type: 'spring', stiffness: 420, damping: 20, mass: 0.7 }
const UNFOLD = { type: 'spring', stiffness: 190, damping: 17, mass: 0.9 } // ~7% overshoot, one visible settle
const FADE = { duration: 0.18, ease: 'easeOut' }

export const START_S = 0.05
export const HOLD_S = 0.16   // the key sits alone for a beat before it opens
const PLEAT_S = 0.055 // between neighbouring folds
export const OPEN_AFTER_MS = 1900 // everything has settled by then

// The key itself.
export const popIn = (phase, reduce, lag = 0) => ({
  initial: reduce ? false : { opacity: 0, scale: 0.4 },
  animate: phase !== 'folded' ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.4 },
  transition: reduce ? { duration: 0 } : { ...POP, delay: START_S + lag, opacity: { ...FADE, delay: START_S + lag } },
})

// Anything that grows out of it: `from` → `to`, `fold` counting outward from the key. Clipped sideways until
// it's open (only sideways: shadows above and below must not be cut). Spread before `style`, and merge `clip`
// into that style.
export const unfold = (phase, reduce, { from, to, fold = 0, lag = 0 }) => {
  const delay = START_S + HOLD_S + lag + fold * PLEAT_S
  return {
    initial: reduce ? false : from,
    animate: phase === 'folded' ? from : to,
    transition: reduce || phase === 'open' ? { duration: 0 } : { ...UNFOLD, delay, opacity: { ...FADE, delay } },
  }
}
export const clip = (phase) => ({ overflowX: phase === 'open' ? 'visible' : 'clip' })
