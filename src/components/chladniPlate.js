// —— Free-edge circular-plate eigenmode physics (ported from the standalone Chladni project's
// sim/plate.js). The eigensolver, the solved mode table, and the forced-plate driving/selection tuning
// constants. Pure JS — no THREE, no DOM. The DeckVisualizer imports MODES/MODE_COUNT/N_MUSIC/F_REF +
// the constants and drives the plate continuously from the live spectrum (see the frame loop there).
//
// This REPLACES the deck's old approach (a hash-picked pair of parametric Bessel modes, held for the
// song). Here the figure is never chosen or held: every frame each real eigenmode's amplitude is set
// from how much audio energy sits at its resonant frequency, so the figure morphs with the music the
// way sand on a real plate reorganises as the frequencies shaking it change.

// —— FORCED-PLATE DRIVING. The mode table is a real EIGENVALUE SOLVE for a free-edge circular plate
// (see solveModes), so the resonances derive from the material and geometry below rather than a chosen
// reference frequency. Every frame each mode's amplitude is set from the audio energy at its resonant
// frequency, and the modes are summed into the displacement field (GLSL, in DeckVisualizer).
//
// PLATE — the physical plate the resonances come from. Bending stiffness D = E·h³ / (12·(1−ν²)); a
//         mode's frequency is f = (λ² / (2π·a²))·√(D / (ρ·h)) where λ is the dimensionless eigenvalue
//         solved for that mode. Steel, 16 cm across, 1.2 mm thick.
const PLATE = {
  radius: 0.08,       // m — sized so the spread-selected (n,m) set lands in ~400 Hz–16 kHz
  thickness: 0.0012,  // m
  E: 200e9,           // Pa, steel
  nu: 0.30,
  rho: 7850,          // kg/m³
}

// Q  — resonance sharpness, derived from steel's loss factor η: a resonator's Q is 1/η. Q_SCALE is a
//      deliberate detune: the physically correct Q gives bands far narrower than one FFT bin, so Q_SCALE
//      broadens them if needed.
// SHARPEN — a contrast exponent applied to each mode's raw energy before normalisation, so the dominant
//      mode dominates rather than every mode ringing faintly at once.
// TOP_K — after sharpening, only the K strongest modes survive; the rest are zeroed before normalising,
//      so the plate rings in a few sharp figures rather than a smear.
// TOPK_HYST — hysteresis on that set so modes don't flicker at the boundary: a mode already in the set
//      holds until it drops below TOPK_HYST × the K-th threshold, while an outsider must exceed the
//      threshold outright to enter.
// TILT — a pink-noise correction. Music has a ~1/f energy slope, so bass dominates every track; multiply
//      each mode's band energy by (freq/F_REF)^TILT before SHARPEN to cancel that bias.
// SMOOTH_TAU — how fast the mode DISTRIBUTION (the relative weights that decide the figure's SHAPE)
//      chases the FFT. Slow on purpose: sand takes 1–2 s to cross a cell, so the figure's identity must
//      change gradually or it smears. This is the RISING rate; falling weights use RELEASE_TAU.
// RELEASE_TAU — the FALLING-edge time constant for the distribution (ASYMMETRIC smoothing). A faster
//      release clears a mode that just lost its energy before the next one piles on.
// DIST_FLOOR — after smoothing, any mode below DIST_FLOOR × the current max share is zeroed and the
//      survivors renormalised — keeping the smooth crossfade between winners while cutting the ghost tail.
// DRIVE_TAU — how fast the overall LEVEL (scales the whole amplitude vector → the figure's INTENSITY)
//      chases the drive. Fast, so a drop hits immediately even though the shape eases over ~SMOOTH_TAU.
// LEVEL_TAU — time constant of the ROLLING baseline the drive level is measured against (tracked in the
//      LOG domain — a geometric mean — because rawSum spans ~5 orders of magnitude), so a drop drives
//      the plate harder and a breakdown lets it fall quiet.
const ETA = 1e-4
const Q_SCALE = 1.0
export const Q = Q_SCALE / ETA
export const SHARPEN = 12.0
export const TOP_K = 2
export const TOPK_HYST = 0.6
export const TILT = 0.15
export const SMOOTH_TAU = 1.2
export const RELEASE_TAU = 0.20
export const RELEASE_ON = true
export const DIST_FLOOR = 0.04
export const DRIVE_TAU = 0.15
export const LEVEL_TAU = 4.0
export const DRIVE_EPS = 1e-6   // seed the rolling drive baseline only from a frame whose rawSum exceeds this

// —— DECK-SCALE READABILITY. The standalone visualizer fills a canvas; Orion's deck tile is only ~200px,
// where a high-order figure's fine mesh (many rings × many spokes) aliases into noise. Gently bias the
// drive toward lower-order modes so the common figures read as legible rings / spokes / simple rosettes
// rather than fine lattices: each mode's raw energy is divided by (1 + DECK_ORDER_BIAS·(n+m)) BEFORE the
// TOP_K selection, so a busy mode has to be substantially louder than a simple one to win. Mild + tunable
// — raise it for simpler figures, set it to 0 to restore the full-canvas (unbiased) catalogue.
export const DECK_ORDER_BIAS = 0.06

// —— RESTING-FIGURE params. The resting figure (shown while the deck is paused) is the preview's loudest
// section run through the drive at these GENTLER settings than the live path (which uses SHARPEN / TOP_K /
// DECK_ORDER_BIAS). A LOW sharpen keeps the distribution broad, so each song's secondary modes survive and
// distinguish it — at the live sharpen (12) every figure collapses onto one of a few common modes and
// hundreds of tracks look identical. A full-library collision sweep settled these at sharpen 2 / top 6 /
// bias 0 (≈5× fewer near-identical pairs than 3/6, still legible at tile size); no order bias, so higher
// modes aren't suppressed into the (0,1) ring. CHANGING THESE CHANGES EVERY SONG'S RESTING IDENTITY — the
// figures are precomputed offline with them (`npm run precompute:resting`), so re-run that after any change.
export const REST_SHARPEN = 2
export const REST_TOPK = 6
export const REST_ORDER_BIAS = 0

// —— THE MODE TABLE, from a free-edge circular-plate EIGENVALUE SOLVE. For a free edge the mode shapes
// are W(r) = J_n(λ·r/a) + c·I_n(λ·r/a) — a Bessel J plus a modified Bessel I — and the two free-edge
// conditions (zero radial bending moment and zero Kelvin–Kirchhoff shear at the rim r = a) form a 2×2
// system with a non-trivial solution only where its determinant vanishes. We root-find that determinant
// in λ for n = 0..12, keep the first SIX roots of each (skipping the λ = 0 rigid-body solutions by
// scanning from λ > 1), and turn each λ into a frequency via the PLATE above.
//
// Built ONCE at module load, then constant. Verified against Leissa (Vibration of Plates, ν = 0.3):
// computed λ² of 9.00 / 5.36 / 12.44 / 38.44 for (0,1)/(2,1)/(3,1)/(0,2) against Leissa's
// 9.08 / 5.36 / 12.4 / 38.5 — all within ~1%.
function solveModes() {
  const { radius: a, thickness: h, E, nu, rho } = PLATE

  // Bessel J_n and modified Bessel I_n by ascending series (double precision).
  const bJ = (n, x) => { let t = 1; const g = x / 2; for (let i = 1; i <= n; i++) t *= g / i; let s = t; const g2 = g * g; for (let m = 1; m < 200; m++) { t *= -g2 / (m * (n + m)); s += t; if (Math.abs(t) < 1e-18 * Math.abs(s) && m > n) break } return s }
  const bI = (n, x) => { let t = 1; const g = x / 2; for (let i = 1; i <= n; i++) t *= g / i; let s = t; const g2 = g * g; for (let m = 1; m < 300; m++) { t *= g2 / (m * (n + m)); s += t; if (Math.abs(t) < 1e-18 * Math.abs(s) && m > n) break } return s }
  const dJ = (n, x) => n === 0 ? -bJ(1, x) : 0.5 * (bJ(n - 1, x) - bJ(n + 1, x))
  const dI = (n, x) => n === 0 ? bI(1, x) : 0.5 * (bI(n - 1, x) + bI(n + 1, x))

  // The free-edge determinant at λ = x (= k·a), with the J:I mode-shape mix c read off the same 2×2.
  // Divided by cosh(x) to tame I_n's exponential growth without moving the zeros.
  const om = 1 - nu
  const det = (n, x) => {
    const J = bJ(n, x), Jp = dJ(n, x), I = bI(n, x), Ip = dI(n, x)
    const x2 = x * x, n2 = n * n
    const a11 = (nu - 1) * x * Jp - (x2 - n2 * om) * J
    const a12 = (nu - 1) * x * Ip + (x2 + n2 * om) * I
    const a21 = -x * (x2 + om * n2) * Jp + om * n2 * J
    const a22 = x * (x2 - om * n2) * Ip + om * n2 * I
    const c = Math.abs(a12) > Math.abs(a22) ? -a11 / a12 : -a21 / a22
    return { d: (a11 * a22 - a12 * a21) / Math.cosh(x), c }
  }

  // Bending stiffness and the λ²→Hz factor (biharmonic plate, ω ∝ λ²).
  const D = E * h ** 3 / (12 * (1 - nu * nu))
  const fscale = Math.sqrt(D / (rho * h)) / (2 * Math.PI * a * a)

  const out = []
  for (let n = 0; n <= 12; n++) {
    const step = 0.002
    let px = 1.0, pd = det(n, px).d
    let found = 0
    for (let x = 1.0 + step; x <= 30 && found < 6; x += step) {
      const cur = det(n, x).d
      if ((pd < 0) !== (cur < 0)) {                 // sign change → a root in [px, x]; bisect
        let lo = px, hi = x, flo = pd
        for (let it = 0; it < 80; it++) {
          const mid = 0.5 * (lo + hi), fm = det(n, mid).d
          if ((flo < 0) !== (fm < 0)) hi = mid; else { lo = mid; flo = fm }
        }
        const lam = 0.5 * (lo + hi), c = det(n, lam).c
        // Peak of |W(r)| over the plate, so the field can be normalised to ~±1.
        let peak = 0
        for (let i = 0; i <= 400; i++) { const r = i / 400; peak = Math.max(peak, Math.abs(bJ(n, lam * r) + c * bI(n, lam * r))) }
        out.push({ n, m: found + 1, lambda: lam, c, peak, freq: lam * lam * fscale, phi: Math.random() * Math.PI * 2 })
        found++
      }
      px = x; pd = cur
    }
  }
  return out.sort((p, q) => p.freq - q.freq)
}

// —— SELECTION. The solver yields ~76 modes. The physical filter is the USABLE AUDIO WINDOW: a mode the
// FFT can never drive (below ~400 Hz or above ~16 kHz) is inert, so we keep every mode inside it. Because
// f ∝ λ² the high-(n,m) modes climb out of the band fast, so the window alone does most of the culling.
// Past `count` we fall back to farthest-point spread sampling in normalised (n,m) space, seeded from the
// four corners, to keep bullseyes (low n, low m), many-spoked stars (high n, low m), rings (low n, high m)
// and fine mesh (high n, high m) all represented.
function selectSpread(modes, count) {
  const pool = modes.filter((m) => m.freq >= 400 && m.freq <= 16000)
  const maxN = Math.max(...modes.map((m) => m.n))
  const maxM = Math.max(...modes.map((m) => m.m))
  const nm = (a) => [a.n / maxN, (a.m - 1) / (maxM - 1)]
  const dist = (a, b) => { const [x1, y1] = nm(a), [x2, y2] = nm(b); return Math.hypot(x1 - x2, y1 - y2) }
  const chosen = []
  for (const [cn, cm] of [[0, 1], [maxN, 1], [0, maxM], [maxN, maxM]]) {
    let best = null, bd = Infinity
    for (const p of pool) { const d = Math.hypot(p.n - cn, p.m - cm); if (d < bd) { bd = d; best = p } }
    if (best && !chosen.includes(best)) chosen.push(best)
  }
  while (chosen.length < count && chosen.length < pool.length) {
    let best = null, bd = -1
    for (const p of pool) {
      if (chosen.includes(p)) continue
      let dmin = Infinity
      for (const c of chosen) dmin = Math.min(dmin, dist(p, c))
      if (dmin > bd) { bd = dmin; best = p }
    }
    if (!best) break
    chosen.push(best)
  }
  return chosen.sort((a, b) => a.freq - b.freq)
}

const ALL_MODES = solveModes()
export const MODES = selectSpread(ALL_MODES, 48)   // the MUSIC set — the 400 Hz–16 kHz filter lives in selectSpread
export const N_MUSIC = MODES.length                // music drives ONLY these; the FFT selection iterates N_MUSIC
// The (2,1) 244 Hz mode sits below the 400 Hz window, so it's absent from the music set. Append it so the
// field can still show it when a neighbouring mode's interference calls for it; music never drives it (the
// FFT band loop stops at N_MUSIC). Appended LAST, so MODES[0] (the TILT reference) and the music set are
// untouched.
MODES.push(...ALL_MODES.filter((m) => m.n === 2 && m.m === 1))
export const MODE_COUNT = MODES.length             // field / uModes / uAmp / state arrays (N_MUSIC + extras)
export const F_REF = MODES[0].freq                 // lowest MUSIC resonance — the TILT reference (cancels in the normalisation)
