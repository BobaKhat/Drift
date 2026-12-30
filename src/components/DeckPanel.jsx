import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { useAudio } from '../store/useAudioStore'
import DeckVisualizer from './DeckVisualizer'
import { resolvePreview } from '../lib/preview'
import { FEATURE_POLES, getFeatureValue, resolvePreset } from '../lib/presets'
import {
  C, FONT, SELECTED,
  PF_SURFACE, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED, PF_SHADOW_RECESSED_SM,
} from './import/tokens'
import { CAMELOT_WHEEL, WIRE_COLORS, scoreCompatibility } from '../lib/compatibility'
import { camelotColor } from '../lib/camelot'
import { useAlbumColor } from './useAlbumColor'

// Deck View (Slice 12, Figma node 748:2359) — a right-side bento panel that opens on a song click
// and overlays the map, keeping the user in map context (Decision Log #6, #58–68). Slice 13 adds
// 30-second preview playback (play/pause button + spinning disc, progress ring, live counter) via
// the shared audio engine (see useAudioStore). Slice 14 fills the hero tile with the raymarched
// metaball visualizer (DeckVisualizer) and makes the VU meter reactive — both run on the analyser
// while playing and on cached track features (BPM/energy/mood) while idle (Decision #77). Data tiles
// come from the cached `tracks` row in Supabase (Decision Log #87); preview URLs are resolved once
// and cached to tracks.preview_url on first play.

// Responsive width: narrower on smaller screens, wider on large monitors (gives the map more room).
const PANEL_W = 'clamp(320px, 28vw, 420px)'
const PAGE_INSET = 10        // matches the map's inset so the deck lines up with the map's right edge

const ACCENT = C.accent1     // orange — BPM ring, progress ring
const ACCENT2 = C.accent2    // blue — Camelot ring, Energy slider
const CARD = C.card          // #141416 — now only the vinyl label on the disc; tiles use TILE_BG
const SUB = C.textSecondary  // #848484
// Monospace stack for the Compatible-Keys relationship diagram — Camelot codes align cleanly in mono.
const MONO = "ui-monospace, 'SF Mono', Menlo, monospace"

const labelStyle = { fontFamily: FONT, fontSize: 12, fontWeight: 500, color: SUB }
// Every bento tile is a raised portfolio-neomorphic MODULE (PF_MODULE + PF_SHADOW_RAISED): the face sits a
// step above the panel's PF_SURFACE ground, with the cast + chamfer baked into one shadow. No borders — the
// bevel is the edge. Same design system as the SetBuilder / Explore By / Playlists panels.
const TILE_BG = PF_MODULE
const TILE_SHADOW = PF_SHADOW_RAISED
// Dark readout screens sunk INTO the tiles (disc platter, BPM/Camelot circles, Compatible-Keys well, slider
// tracks). A near-black face so album art / numbers / the LED field read against it, dropped below the tile
// face with the PF recessed shadow.
const SCREEN = '#0d0d0f'

// —— Responsive spacing + type ————————————————————————————————————————————————————————
// The visualizer holds an aspect-ratio floor (never a thin strip) that tracks the responsive width;
// the data tiles absorb the vertical squeeze by shrinking their rows and scaling type with vh
// (clamped ≥13px). Spacing mirrors the Figma proportions: ~20px panel gutter, ~15px inside tiles.
const VIS_MIN = 'clamp(175px, 15vw, 230px)'          // hero min-height, ≈16:9 of the panel width
const DISC_W = 'clamp(126px, 11.3vw, 176px)'         // playback-disc width (square = row-1 height)
const BENTO1 = `minmax(108px, ${DISC_W})`            // disc-height band, capped vs width so
                                                      // the square disc never crowds the circles
// DO NOT grow this to buy space. It looks free — the extra height nominally comes out of the
// visualizer's 1fr above — but only while that 1fr still has slack. On a short window the visualizer
// is already pinned at VIS_MIN, and then every pixel added here is taken out of BENTO1 instead: the
// disc row, and with it the BPM/Camelot pill and its circles. Measured at 1600×760, raising this to
// 138px shrank the pill from 94.9px to 91.4px and its circles from 78.9px to 75.4px.
// Any extra room the tiles below need has to be found INSIDE them (see F_COUNT), not here.
const BENTO2 = 'minmax(84px, 120px)'
const GAP = 'clamp(8px, 1vh, 12px)'                   // gaps between tiles
const PAD_OUT = 'clamp(14px, 1.8vh, 20px)'            // panel edge → tiles (Figma ~20px gutter)
const PAD = 'clamp(13px, 1.6vh, 16px)'                // inside each tile, VERTICAL — compresses with height
// Horizontal padding inside a tile is FIXED at the Figma 15px, not clamped: side gutters have no
// reason to track viewport height, and letting them drift 13–16px meant the deck's left/right text
// edges didn't line up between tiles. Applies to every tile except the three whose insets are set by
// their own geometry: the visualizer (bleeds to its edges), the vinyl disc (square, no padding) and
// the BPM/Camelot pill (PAD_PILL, sized to keep the circles ≥50px).
const PAD_X = 15
const PAD_PILL = 'clamp(8px, 1vh, 12px)'              // BPM/Camelot pill — keeps circles ≥50px
const F_NUM = 'clamp(1.25rem, 2.6vh, 1.75rem)'          // BPM/Camelot numbers (20–28px)
// Compatible-keys count. Was clamp(1.5rem, 3.4vh, 2.25rem) → 24–36px. Reduced because it is the ONLY
// slack inside that tile, and the tile has to find ~6px somewhere to lift the "compatible keys" label
// (and NextUp's matching "Add to a set") off the badges. The alternative — a taller BENTO2 row — steals
// from the BPM/Camelot pill on short windows; see the note there. Shrinking the number is contained:
// nothing outside this tile moves.
const F_COUNT = 'clamp(1.375rem, 2.8vh, 1.75rem)'       // compatible-keys count (22–28px)
const F_TILE_LABEL = 'clamp(0.8125rem, 1.4vh, 0.875rem)'// tile labels (13–14px)
const F_TRACK_NAME = 18                                  // track title — fixed, never scales
const F_TRACK_SUB = 13                                   // artist — fixed, never scales
const F_SLIDER_VAL = 'clamp(0.75rem, 1.5vh, 0.875rem)'  // slider value (12–14px) — quieter than the track

// —— Small shared pieces ————————————————————————————————————————————————————————————
function MusicNote({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
      <path d="M9 17V5l11-2v12" stroke={SUB} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="6" cy="17" r="3" fill={SUB} />
      <circle cx="17" cy="15" r="3" fill={SUB} />
    </svg>
  )
}

function Thumb({ url, size, radius }) {
  const [failed, setFailed] = useState(false)
  // `size` may be a number (px) or a CSS length string (e.g. a clamp()); the fallback glyph uses a
  // fixed size when it can't derive one from a numeric size.
  const noteSize = typeof size === 'number' ? Math.round(size * 0.42) : 24
  return (
    <div style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', flexShrink: 0, background: '#222224' }}>
      {url && !failed ? (
        <img src={url} alt="" draggable={false} onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <MusicNote size={noteSize} />
        </div>
      )}
    </div>
  )
}

// A soft tinted pill (the "Strong Match" / BPM-delta chip style from Figma) — tier-colored.
function TintPill({ text, color }) {
  return (
    <span style={{
      // 1px vertical (not 2): NextUp is the only consumer, and its row is height-critical — see the
      // note on the tile. The horizontal padding carries the pill shape; the vertical was slack.
      display: 'inline-flex', alignItems: 'center', padding: '1px 6px', borderRadius: 5,
      background: `${color}33`, fontFamily: FONT, fontSize: 10, fontWeight: 500, color, whiteSpace: 'nowrap',
    }}>
      {text}
    </span>
  )
}

// —— Reactive VU meter (Slice 14, Decision Log #68, Figma 748:2433) ———————————————————
// The recessed pill well + green→red gradient from Slice 12, now animated. While a preview plays the
// bar pulses on the KICK (see below); idle, it pulses at the track's BPM — a decaying kick each
// (60 / BPM)s beat — from cached data (Decision #77). Width + brightness are mutated directly on the
// fill node inside a rAF loop (no setState at 60fps); the loop only runs while the deck is open.
//
// The bar is driven by ONSET DETECTION, not by level. Two earlier attempts failed, and both failures
// are instructive enough to be worth recording, because both look reasonable on paper:
//
//  1. Broadband level (mean of bins 0–79, mapped 0.15 + mean/255 * 1.1). On a limited master that
//     band's mean sits ~180–220/255, so the mapping ran past 1.0 and the bar sat clamped at its 97%
//     ceiling. Dead.
//  2. Kick-band level (peak of 20–170Hz, rescaled off a raised floor). Better, but still not a pulse:
//     that band carries the sustained BASSLINE as well as the kick, so on four-on-the-floor material
//     the level never dips between hits. There is nothing for the bar to fall toward, and no amount of
//     attack/release tuning can manufacture a pulse from a signal that doesn't have one. Measured on
//     Levels/126bpm: ~30 mean-crossings/min against ~126 kicks/min — it tracked song dynamics, not beats.
//
// The fix is to stop asking "how much low end is there" and ask "how much MORE than a moment ago".
// That's spectral flux: the frame-to-frame RISE in band energy. A droning sub, however loud, has a
// frame delta of ~0; the attack of a kick is a sharp positive step. Only rises count — the decay side
// clamps to zero — so the signal spikes on each transient and collapses between them by construction.
//
// (Note it must be the frame DERIVATIVE, not the excess over a slow running average. A baseline EMA
// lags through any loud section, leaving energy persistently above it, and the bar parks high all over
// again — measured at mean 72% of the well, 2 pulses in 10s. Same trap as #2, one level up.)
//
// Verified on Levels/126bpm: the bar now makes ~225 upward moves/min against ~286 low-band onsets/min
// in the audio, resting at ~14% of the well and peaking ~75%, never touching the ceiling.
const KICK_LO_HZ = 20
const KICK_HI_HZ = 170
const FLUX_DECAY = 0.995  // adaptive gain bleeds down, so a quiet passage re-sensitises the bar
const MIN_FLUX = 1.5      // don't divide by ~0 and amplify frame noise into a strobe
const REST = 0.12         // resting width between hits — a dead-flat 0 reads as broken, not idle

// With flux, the target is already a transient: near zero between hits, spiking on each. So attack is
// FAST (snap to the hit) and release is slow (a visible decay tail) — the classic VU shape, which is
// right here precisely because the input is now a transient rather than a level.
const ATTACK = 0.60
const RELEASE = 0.12

// —— Dot-matrix face. The meter is an LED panel: a fixed lattice of lamps, lit left→right by the
// level. Built as a CSS mask rather than a grid of DOM nodes — MET_COLS × MET_ROWS is ~72 lamps, and
// mutating 72 element styles every frame at 60fps to animate one number would be absurd. With the mask,
// the rAF loop still writes exactly ONE property (the fill's width), same as the old solid bar; the
// lattice is a static paint on top.
const MET_COLS = 24
const MET_ROWS = 3
const METER_GRADIENT = 'linear-gradient(90deg, #1ED460 0%, #FF9512 52%, red 100%)'
// Meter geometry. WELL_H is the tile's 48px height minus its 8px top/bottom padding — the well stretches
// to fill it. The radii are derived from it rather than hand-typed, because a right end of WELL_H/2 is a
// true semicircle AND is the largest value that won't trip CSS's radius-overlap scaling (see the well).
const TILE_H = 48
const TILE_PAD_Y = 8
const WELL_H = TILE_H - TILE_PAD_Y * 2   // 32
const WELL_R_LEFT = 5                    // must stay ≤ WELL_H/2, or the left end becomes a pill too
// A dot per lattice cell, tiled. Stops at 30%/36% of the cell's radius leave a clear gutter between
// lamps — without the gap they merge and it's just the old continuous bar with dents in it.
const DOT_MASK = (() => {
  const img = 'radial-gradient(circle at 50% 50%, #000 0 30%, transparent 36%)'
  const size = `${(100 / MET_COLS).toFixed(4)}% ${(100 / MET_ROWS).toFixed(4)}%`
  return {
    WebkitMaskImage: img, maskImage: img,
    WebkitMaskSize: size, maskSize: size,
    WebkitMaskRepeat: 'repeat', maskRepeat: 'repeat',
  }
})()

// —— Glass cover. A pane sitting over the lamps, lit by a single source above the panel. Three
// stacked gradients do the work: a specular highlight across the top third (the reflection), a weak
// bounce off the bottom edge, and a darkening at the extreme left/right where a real pane is thicker
// and refracts more. The inset box-shadow is the pane's own edge — a bright top lip and a shadow
// under the bottom one. The tiny backdrop blur is what actually sells it: the lamps beneath diffuse
// very slightly through the glass instead of reading as flat CSS dots.
const GLASS = {
  position: 'absolute', inset: 0, pointerEvents: 'none', borderRadius: 'inherit',
  backdropFilter: 'blur(0.5px)', WebkitBackdropFilter: 'blur(0.5px)',
  background: [
    'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.09) 34%, rgba(255,255,255,0) 50%)',
    'linear-gradient(0deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 28%)',
    // Edge darkening lands exactly on the well's rounded left end; at 0.40 it crushed that corner back
    // into the tile behind it, undoing the contrast the border is there to provide.
    'linear-gradient(90deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0) 7%, rgba(0,0,0,0) 93%, rgba(0,0,0,0.18) 100%)',
  ].join(','),
  boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.30), inset 0 -2px 3px rgba(0,0,0,0.55)',
}

// —— Wear on the pane. A flawless pane is the thing that reads as CG, so the glass gets a few years
// of use: hairline scratches and a haze of dust/smudge. Both are inline SVG data URIs — procedural,
// so there's no texture asset to ship, and deterministic, so the wear doesn't crawl between renders.
//
// The scratches are hand-placed rather than random: real wear isn't uniform noise. A couple of long
// shallow passes (a sleeve wiped across the panel), a few short nicks, and two faint arcs — the swirl
// a cloth leaves. They're drawn in white and screened on, because a scratch isn't a dark mark: it's a
// facet that catches the light, which is also why the layer is masked to fade toward the bottom. Up
// in the specular band they glint; down in the shadow they nearly vanish. That correlation with the
// highlight is what makes them read as damage IN the glass rather than dirt drawn on top of it.
const SCRATCHES = (() => {
  const line = (x1, y1, x2, y2, w, o) =>
    `<line x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}' stroke='white' stroke-width='${w}' stroke-opacity='${o}' stroke-linecap='round'/>`
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 48' preserveAspectRatio='none'>` +
    // No single dominant scratch. The wear is carried by a scatter of micro-scratches instead — one
    // long gouge across the panel pulls the eye and starts to look like a crack, especially over the
    // lit lamps on the left where there's nothing to hide it. A few of these are a touch brighter
    // than the rest so the field still has depth rather than reading as uniform texture.
    line(120, 31, 189, 26, 0.5, 0.5) +     // the one long-ish stroke, kept to the dark right side
    line(88, 22, 96, 21, 0.6, 0.62) +      // short bright nick in the specular band
    line(150, 8, 163, 17, 0.45, 0.5) +
    // Micro-scratches: short, shallow, scattered. Individually almost nothing.
    line(24, 14, 30, 12, 0.3, 0.34) +
    line(38, 30, 44, 32, 0.3, 0.26) +
    line(52, 11, 57, 14, 0.3, 0.3) +
    line(46, 38, 55, 34, 0.3, 0.26) +
    line(66, 19, 72, 17, 0.3, 0.32) +
    line(74, 35, 80, 37, 0.3, 0.24) +
    line(99, 12, 106, 10, 0.3, 0.3) +
    line(108, 40, 115, 38, 0.3, 0.24) +
    line(128, 15, 133, 12, 0.3, 0.3) +
    line(137, 36, 145, 38, 0.3, 0.22) +
    line(158, 28, 164, 26, 0.3, 0.28) +
    line(171, 39, 177, 35, 0.3, 0.26) +
    line(176, 13, 183, 15, 0.3, 0.28) +
    line(31, 25, 37, 27, 0.3, 0.26) +
    line(191, 21, 196, 24, 0.3, 0.24) +
    line(17, 33, 22, 31, 0.28, 0.24) +
    line(28, 41, 34, 39, 0.28, 0.2) +
    line(43, 20, 48, 18, 0.28, 0.28) +
    line(58, 27, 63, 29, 0.28, 0.24) +
    line(62, 42, 68, 40, 0.28, 0.2) +
    line(70, 9, 76, 11, 0.28, 0.26) +
    line(83, 33, 89, 31, 0.28, 0.22) +
    line(93, 40, 98, 42, 0.28, 0.2) +
    line(104, 24, 110, 22, 0.28, 0.26) +
    line(113, 17, 118, 19, 0.28, 0.24) +
    line(122, 43, 128, 41, 0.28, 0.2) +
    line(131, 24, 136, 22, 0.28, 0.26) +
    line(143, 30, 149, 28, 0.28, 0.22) +
    line(147, 42, 152, 40, 0.28, 0.2) +
    line(155, 15, 160, 13, 0.28, 0.26) +
    line(164, 34, 170, 36, 0.28, 0.22) +
    line(180, 30, 185, 28, 0.28, 0.24) +
    line(185, 42, 190, 40, 0.28, 0.2) +
    line(193, 33, 198, 31, 0.28, 0.22) +
    line(9, 20, 14, 22, 0.28, 0.22) +
    // A second, finer pass — thinner and fainter still, so they fill in the gaps between the ones
    // above without competing with them. Density is what sells wear; brightness is what ruins it.
    line(14, 27, 18, 26, 0.25, 0.2) +
    line(21, 37, 26, 38, 0.25, 0.18) +
    line(33, 9, 38, 8, 0.25, 0.22) +
    line(35, 17, 39, 19, 0.25, 0.18) +
    line(50, 24, 55, 23, 0.25, 0.2) +
    line(54, 43, 59, 42, 0.25, 0.16) +
    line(64, 33, 69, 32, 0.25, 0.2) +
    line(67, 13, 71, 15, 0.25, 0.22) +
    line(78, 26, 83, 25, 0.25, 0.18) +
    line(80, 15, 85, 14, 0.25, 0.2) +
    line(91, 34, 96, 36, 0.25, 0.18) +
    line(97, 30, 101, 29, 0.25, 0.2) +
    line(102, 17, 107, 16, 0.25, 0.22) +
    line(111, 28, 116, 27, 0.25, 0.18) +
    line(116, 9, 121, 11, 0.25, 0.2) +
    line(124, 35, 129, 34, 0.25, 0.18) +
    line(134, 43, 139, 42, 0.25, 0.16) +
    line(139, 19, 144, 18, 0.25, 0.22) +
    line(152, 36, 157, 35, 0.25, 0.18) +
    line(160, 42, 165, 41, 0.25, 0.16) +
    line(167, 22, 172, 21, 0.25, 0.2) +
    line(174, 27, 179, 29, 0.25, 0.18) +
    line(182, 19, 187, 18, 0.25, 0.2) +
    line(188, 37, 193, 36, 0.25, 0.16) +
    line(196, 13, 199, 15, 0.25, 0.18) +
    // The swirl a cloth leaves, very faint.
    `<path d='M60 6 Q104 20 141 10' fill='none' stroke='white' stroke-width='0.35' stroke-opacity='0.14'/>` +
    `<path d='M24 42 Q70 30 118 41' fill='none' stroke='white' stroke-width='0.3' stroke-opacity='0.1'/>` +
    `</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
})()

// Dust and smudge: fractal noise, kept very low so it grimes the pane without becoming visible
// texture. This is the layer that stops the glass looking freshly unwrapped.
const GRIME = (() => {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 48'>` +
    `<filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' seed='7'/>` +
    `<feColorMatrix type='saturate' values='0'/></filter>` +
    `<rect width='120' height='48' filter='url(%23g)'/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/%2523/g, '%23')}")`
})()

function MeterTile({ track, open }) {
  const { engine } = useAudio()
  const fillRef = useRef(null)
  const glowRef = useRef(null)
  const stRef = useRef({ level: 0.55, freq: null, prev: 0, fluxMax: 0 })

  useEffect(() => {
    if (!open) return
    const st = stRef.current
    // Re-arm the detector for this track. The baseline and the adaptive gain are both learned from
    // the audio, so carrying them across a song change would mis-calibrate the bar — a loud track's
    // gain would leave the next one looking dead until it bled back down.
    st.prev = 0
    st.fluxMax = 0
    let raf
    const tick = () => {
      raf = requestAnimationFrame(tick)
      // The meter's OWN 2048-point analyser, not the visualizer's 256-point one — see audioEngine.
      // Falls back to the shared analyser if the high-res tap failed to build, so the bar degrades
      // to the old (coarse) behaviour rather than freezing.
      const an = engine.meterAnalyser ?? engine.analyser
      let target
      if (engine.getSnapshot().playing && an) {
        if (!st.freq || st.freq.length !== an.frequencyBinCount) st.freq = new Uint8Array(an.frequencyBinCount)
        an.getByteFrequencyData(st.freq)
        // Resolve the kick band from Hz against the LIVE analyser config rather than hardcoding bin
        // indices — bin width is sampleRate/fftSize, so the right bins depend on a setting that lives
        // in audioEngine.js. At today's fftSize 256 (~172Hz/bin) the whole kick band is bin 0; if the
        // FFT is ever widened to 2048 (~21.5Hz/bin) this resolves to bins 0–7 with no edit here.
        const binHz = an.context.sampleRate / an.fftSize
        let lo = Math.floor(KICK_LO_HZ / binHz)
        const hi = Math.min(an.frequencyBinCount - 1, Math.max(lo, Math.floor(KICK_HI_HZ / binHz)))
        // Drop bin 0 whenever the band is wide enough to spare it: it holds DC offset and subsonic
        // rumble, which are not the kick but WILL hold the energy up and flatten the pulse. Only keep
        // it if the band collapsed to a single bin (the coarse fallback analyser, where bin 0 IS the
        // kick band and excluding it would leave nothing to read).
        if (hi > lo) lo = Math.max(lo, 1)

        // Mean, not peak — the baseline needs a stable measure of the band, and a single hot bin
        // would make it jitter. The transient is recovered from the delta below, not from the peak.
        let sum = 0
        for (let i = lo; i <= hi; i++) sum += st.freq[i]
        const energy = sum / (hi - lo + 1)

        // The onset itself: how much the band ROSE since last frame. A droning sub sits flat frame to
        // frame and contributes nothing; a kick's attack is a sharp positive step.
        const flux = Math.max(0, energy - st.prev)
        st.prev = energy

        // Adaptive gain: normalise against the loudest recent transient, decaying so the bar
        // re-sensitises in quiet passages. This is what replaces the hand-tuned KICK_FLOOR — a soft
        // acoustic kick and a slammed EDM kick both fill the bar, without a magic constant per genre.
        st.fluxMax = Math.max(flux, st.fluxMax * FLUX_DECAY)
        const norm = st.fluxMax > MIN_FLUX ? Math.min(1, flux / st.fluxMax) : 0
        target = REST + norm * (1 - REST)
      } else {
        const bpm = track?.bpm > 0 ? track.bpm : 120
        const p = ((performance.now() / 1000) * bpm) / 60 % 1
        target = 0.52 + 0.2 * Math.pow(1 - p, 2.4)
      }
      st.level += (target - st.level) * (target > st.level ? ATTACK : RELEASE)
      const el = fillRef.current
      if (el) {
        // Quantise to whole lamp columns. A lamp is on or off — a partially-covered dot would fade in
        // at its edge and give away that this is a swept bar behind a mask rather than a real panel.
        const lvl = Math.min(1, Math.max(0, st.level))
        const cols = Math.round(lvl * MET_COLS)
        const clip = `inset(0 ${(100 - (cols / MET_COLS) * 100).toFixed(3)}% 0 0)`
        el.style.clipPath = clip
        el.style.filter = `brightness(${(0.8 + st.level * 0.55).toFixed(3)})`
        // The bloom tracks the same lamp columns, so the glow can never lead or lag the lamps it's
        // supposed to be coming from.
        if (glowRef.current) glowRef.current.style.clipPath = clip
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // track.id (not just bpm) so the detector re-arms on every song change — two tracks can share a
    // BPM, and the learned baseline/gain must not carry across.
  }, [open, track?.id, track?.bpm, engine])

  return (
    <div style={{
      // Slim accent strip (fixed ~40px), not a full grid row — leaves the BPM/Camelot pill the rest
      // of the column height so the circles fill their pill.
      flex: '0 0 auto', height: TILE_H, borderRadius: TILE_H / 2, position: 'relative',
      background: TILE_BG, boxShadow: TILE_SHADOW,
      display: 'flex', alignItems: 'center', padding: `${TILE_PAD_Y}px 15px`,
    }}>
      {/* Recessed well. Rounded left end, pill right end — the scale reads left→right.
          The right radius is WELL_H / 2, NOT the usual 999px pill idiom, and that is load-bearing: when
          the radii on an edge exceed the box, CSS scales EVERY corner by one common factor. This box is
          32px tall, so a 999px right end asks for 1998px of radius in 32px of height → factor 0.016 →
          it drags the left corners down with it (a 14px left end rendered as 0.22px, i.e. square). The
          left corner was uncroppable for that reason alone; no radius applied to it could ever show. */}
      {/* The well recipe carries the recess; the border is gone with it (shadows are the edge). The floor
          stays #000 rather than taking a well's usual face: it isn't a surface here, it's the unlit-lamp
          field the gradient, glass, grime and bloom below are all tuned against, and lifting it toward the
          screens' #0d0d0f would light every dead lamp on the panel. */}
      <div style={{
        position: 'relative', flex: 1, alignSelf: 'stretch', overflow: 'hidden',
        borderRadius: `${WELL_R_LEFT}px ${WELL_H / 2}px ${WELL_H / 2}px ${WELL_R_LEFT}px`,
        background: '#000', boxShadow: PF_SHADOW_RECESSED_SM,
      }}>
        {/* Dot-matrix panel. The mask lives HERE, on a wrapper pinned to the well — not on the fill.
            That's the load-bearing detail: mask-size is relative to the element it's on, so masking
            the fill itself would make the lamp grid stretch and slide every frame as the level moves.
            Pinned to the well, the lattice is fixed and the fill just sweeps beneath it, which is what
            makes lamps light up in place like a real panel. */}
        <div style={{ position: 'absolute', inset: 3, ...DOT_MASK }}>
          {/* Lit lamps. The gradient spans the FULL well and is revealed by a clip — it is NOT a
              narrow element that grows. That distinction is the difference between a meter and a
              bug: painting the gradient on a width-animated element compresses the whole green→red
              ramp into whatever the level happens to be, so a 20%-full meter lights a RED lamp in
              column 5. (The old solid bar did exactly that; a smooth blur just hid it.) Anchored to
              the well, green sits at the left and red only ever lights near the top of the scale.
              The clip inset is quantised to whole lamp columns in the rAF loop. */}
          <div ref={fillRef} style={{
            position: 'absolute', inset: 0,
            background: METER_GRADIENT,
            clipPath: 'inset(0 36% 0 0)',
          }} />
        </div>
        {/* Cover glass. It covers the LAMPS — but not their bloom, which is painted over it below. */}
        <div style={GLASS}>
          {/* Grime first, scratches over it: a scratch is a fresh facet in the glass, so it cuts
              through the dirt rather than sitting under it. */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 'inherit',
            backgroundImage: GRIME, backgroundSize: '120px 48px',
            opacity: 0.045, mixBlendMode: 'screen',
          }} />
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 'inherit',
            backgroundImage: SCRATCHES, backgroundSize: '100% 100%',
            mixBlendMode: 'screen', opacity: 0.42,
            // Scratches only glint where light hits them — strong in the specular band up top,
            // nearly gone in the shadowed bottom.
            WebkitMaskImage: 'linear-gradient(180deg, #000 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.2) 100%)',
            maskImage: 'linear-gradient(180deg, #000 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.2) 100%)',
          }} />
        </div>
        {/* Bloom — the lamps' light AFTER it has come through the pane, which is why this is painted
            OVER the glass and not under it. Under the glass the pane's darkening and its reflection sat
            on top of the glow and held it back; the light a panel throws at you doesn't get dimmed by
            the very glass it just passed through. Screened over the cover, the glow washes across the
            reflections and the scratches — light spilling past the pane, exactly like a real one.

            The blur sits on the WRAPPER, one level above the mask and the clip, so it blurs content
            that is already dotted and already cut to the level. Both orderings matter: blurring the
            gradient before the mask would just re-dot a soft image (no spill between lamps), and
            blurring before the clip is what keeps the leading edge soft — put the clip on the blurred
            element itself and it slices the glow off with a hard vertical edge, which reads as a lit
            rectangle rather than light. */}
        <div aria-hidden="true" style={{
          position: 'absolute', inset: 3, pointerEvents: 'none',
          filter: 'blur(4px)', opacity: 1, mixBlendMode: 'screen',
        }}>
          <div style={{ position: 'absolute', inset: 0, ...DOT_MASK }}>
            <div ref={glowRef} style={{
              position: 'absolute', inset: 0,
              background: METER_GRADIENT, clipPath: 'inset(0 36% 0 0)',
            }} />
          </div>
        </div>
      </div>
    </div>
  )
}

// —— Track info bar (Decision Log #60) ————————————————————————————————————————————————
// Album-art gradient (Slice 12 #4): a left→right wash from the card color into the cover's dominant
// hue at ~35% toward the play-button side. The colour comes from the shared useAlbumColor hook (same
// extraction as the map's ambient glow and the Slice 14 visualizer); falls back to the plain card
// surface when no vivid color is available.
function PlayIcon({ color }) {
  return (
    // Larger glyph with rounded corners — the round stroke (same colour as the fill) softens the joins.
    <svg width="28" height="28" viewBox="0 0 16 16" fill="none" style={{ marginLeft: 4 }}>
      <path d="M4 3v10l8.5-5L4 3z" fill={color} stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

function PauseIcon({ color }) {
  return (
    // Two rounded vertical bars — same weight as the play glyph.
    <svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="4" y="3" width="3" height="10" rx="1.4" fill={color} />
      <rect x="9" y="3" width="3" height="10" rx="1.4" fill={color} />
    </svg>
  )
}

// Resolve (and cache/persist) the open track's preview URL when the deck opens, so the play button
// knows whether to enable and clicking it is instant. Returns 'loading' | 'ready' | 'none'.
function usePreviewStatus(track) {
  const [status, setStatus] = useState(track.preview_url ? 'ready' : 'loading')
  useEffect(() => {
    let cancelled = false
    if (track.preview_url) { setStatus('ready'); return }
    setStatus('loading')
    resolvePreview(track).then((url) => { if (!cancelled) setStatus(url ? 'ready' : 'none') })
    return () => { cancelled = true }
  }, [track.id, track.preview_url])
  return status
}

// mm:ss (e.g. 15 → "0:15", 90 → "1:30").
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Minimum time the play key stays pressed-in, so a quick tap still reads as a press (matches the map
// toolbar keys' PRESS_MIN_MS). If the pointer is released sooner, the recessed state holds out the rest.
const PLAY_PRESS_MIN_MS = 160
// Portfolio "clicky" press/magnify spring (motion.ts SPRING.snappy) — the same physics the standalone rail
// keys and compass chevron use: the key magnifies on hover and springs down on tap. Mirrors DriftMap/LeftNav.
const CLICKY_SPRING = { type: 'spring', stiffness: 500, damping: 15, mass: 0.6 }

// Track info bar (Figma 748:2362): recessed tile (radius 20, tile extrusion), a left→right album-art
// wash (color at ~35% on the album side, fading to #141414), and a play button filled with the
// album's color (white glyph). Falls back to the plain card + light play button when no color.
function TrackInfoBar({ track }) {
  const rgb = useAlbumColor(track.album_art_url)
  const { isPlaying, currentTrackId, toggle } = useAudio()
  const previewStatus = usePreviewStatus(track)
  const playing = isPlaying && currentTrackId === track.id
  const disabled = previewStatus === 'none'

  // Tactile press, same recipe as the toolbar's ToolButton + the clicky rail/chevron keys: the key
  // magnifies on hover and springs DOWN on tap (CLICKY_SPRING, framer whileHover/whileTap), while its
  // surface presses from raised into a recessed well with an accent ring (box-shadow swap, no reflow).
  // The box-shadow runs on local state + a min-hold timer so even a fast click shows the press.
  const reduce = useReducedMotion()
  const [pressed, setPressed] = useState(false)
  const pressDownAt = useRef(0)
  const pressTimer = useRef(0)
  useEffect(() => () => clearTimeout(pressTimer.current), [])
  const pressDown = () => {
    clearTimeout(pressTimer.current)
    pressDownAt.current = performance.now()
    setPressed(true)
  }
  const pressUp = () => {
    clearTimeout(pressTimer.current)
    const held = performance.now() - pressDownAt.current
    pressTimer.current = setTimeout(() => setPressed(false), Math.max(0, PLAY_PRESS_MIN_MS - held))
  }
  // Album-colour wash over the standard tile face: the tint is the tile's own accent and stays, only the
  // surface it fades into follows the other tiles up to TILE_BG. Left as a gradient rather than flattened
  // to TILE_BG — the wash is this tile's content, not its shadow treatment.
  const background = rgb ? `linear-gradient(90deg, rgba(${rgb}, 0.38) 0%, ${TILE_BG} 72%)` : TILE_BG
  // Play glyph is tinted with the album colour; the button itself is a recessed dark well (design-system inset).
  const playGlyph = rgb ? `rgb(${rgb})` : ACCENT
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12, padding: `${PAD} ${PAD_X}px`, borderRadius: 20, flexShrink: 0,
      background,
      boxShadow: TILE_SHADOW,
    }}>
      <Thumb url={track.album_art_url} size={'clamp(52px, 8vh, 70px)'} radius={15} />
      {/* Text truncates with ellipsis; the 60px play button (flex-shrink 0) reserves the right side. */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: FONT, fontSize: F_TRACK_NAME, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {track.name ?? 'Unknown'}
        </div>
        <div style={{ fontFamily: FONT, fontSize: F_TRACK_SUB, color: SUB, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 6 }}>
          {track.artist ?? ''}
        </div>
      </div>
      {/* Play/pause button (Slice 13). A raised portfolio-neomorphic key (PF_MODULE + PF_SHADOW_RAISED_SM) —
          the same material as the tiles, lifted a touch more by its own shadow so it reads as a control that
          sits proud of the now-playing module rather than part of it. Filled with the album-color glyph;
          toggles this track's 30-second preview. Dimmed + disabled when the track has no available preview. */}
      {/* Visible companion to the disabled/greyed play button so the empty state reads as intentional
          ("no preview for this track") rather than a broken control. Only rendered when disabled. */}
      {disabled && (
        <span style={{
          fontFamily: FONT, fontSize: F_TRACK_SUB, color: SUB, whiteSpace: 'nowrap', flexShrink: 0,
        }}>
          Preview unavailable
        </span>
      )}
      <motion.button
        type="button"
        onClick={disabled ? undefined : () => toggle(track)}
        onPointerDown={disabled ? undefined : pressDown}
        onPointerUp={disabled ? undefined : pressUp}
        onPointerLeave={disabled ? undefined : () => { if (pressed) pressUp() }}
        disabled={disabled}
        // The physics: magnify a touch on hover, spring DOWN on tap — the app's clicky-key feel. Gated on
        // reduced-motion (then the box-shadow press below is the only feedback). whileTap drives the scale;
        // the recessed well + ring ride the `pressed` state so a fast tap still flashes the sink.
        whileHover={disabled || reduce ? undefined : { scale: 1.08 }}
        whileTap={disabled || reduce ? undefined : { scale: 0.9 }}
        transition={CLICKY_SPRING}
        title={disabled ? 'Preview unavailable' : playing ? 'Pause' : 'Play'}
        aria-label={disabled ? 'Preview unavailable' : playing ? 'Pause' : 'Play'}
        style={{
          width: 60, height: 60, borderRadius: '50%', flexShrink: 0, marginLeft: 12, // 12px gap + 12 = 24 (doubled)
          background: PF_MODULE, display: 'flex', alignItems: 'center', justifyContent: 'center',
          // Presses from its raised rest into the recessed well + accent ring while held — same tactile
          // swap as the map toolbar keys. The ring is an INSET shadow, not a border, so the glyph never
          // nudges a half-pixel. Album-colour glyph is kept (not tinted accent) — that colour is this key's identity.
          boxShadow: pressed && !disabled
            ? `inset 0 0 0 1.5px ${SELECTED.border}, ${PF_SHADOW_RECESSED_SM}`
            : PF_SHADOW_RAISED_SM,
          transition: 'box-shadow 120ms ease',
          border: 'none', padding: 0,
          opacity: disabled ? 0.4 : 1, cursor: disabled ? 'default' : 'pointer',
        }}
      >
        {playing ? <PauseIcon color={playGlyph} /> : <PlayIcon color={playGlyph} />}
      </motion.button>
    </div>
  )
}

// —— Playback disc (Decision Log #61) — album art as a vinyl with a 0% orange progress ring —————
// Fully fluid: a square tile whose height fills the bento row (alignSelf stretch + aspect-ratio),
// with all internals (ring via SVG viewBox, art, spindle) sized in %, so it scales with the row.
//
// Interactive spin-to-scrub: grab the platter and drag around its center to scrub the preview —
// clockwise seeks forward, counter-clockwise reverses — with the disc following your finger 1:1. One
// full turn = SECONDS_PER_REV seconds, matching the idle spin rate so grabbing a spinning record
// feels continuous. Rotation is rAF-driven (not the old CSS keyframe) so idle spin and manual scrub
// share one transform with no snap on hand-off.
const SECONDS_PER_REV = 8 // seconds of audio per full disc revolution while scrubbing (= idle spin rate)

function PlaybackDisc({ track }) {
  const r = 47
  const circ = 2 * Math.PI * r
  const { isPlaying, currentTrackId, engine } = useAudio()
  const active = currentTrackId === track.id      // this track is the one loaded in the engine
  const playing = isPlaying && active

  const [time, setTime] = useState(0)
  const [scrubbing, setScrubbing] = useState(false) // drives the grab/grabbing cursor

  // Mirrors of props read inside the rAF loop / pointer handlers, kept fresh so those closures (which
  // otherwise capture stale values) always see the latest state.
  const playingRef = useRef(playing); playingRef.current = playing
  const activeRef = useRef(active); activeRef.current = active
  const rotationRef = useRef(0)      // current disc angle (deg), rAF-driven
  const scrubbingRef = useRef(false)
  const scrubTimeRef = useRef(0)     // target position (s) while dragging
  const wasPlayingRef = useRef(false)// whether playback was running when the grab started (→ resume on release)
  const lastAngleRef = useRef(0)     // last pointer angle (rad) around the platter center
  const artRef = useRef(null)
  const ringRef = useRef(null)

  // Preview length (≈30s), falling back to 30 before metadata loads.
  const durNow = () => (activeRef.current && engine.getDuration() > 0 ? engine.getDuration() : 30)

  // One rAF loop drives BOTH the idle spin and the scrub. It's owned by an effect keyed on
  // playing/scrubbing so React starts it and — crucially — CANCELS it on cleanup: managing the raf id
  // by hand left it stuck non-zero and permanently blocked a restart. Rotation is written straight to
  // the DOM (no per-frame React render); only the counter/ring `time` goes through state.
  useEffect(() => {
    if (!playing && !scrubbing) return undefined
    let raf = 0
    let last = 0
    const frame = (ts) => {
      const dt = last ? Math.min(ts - last, 100) : 16
      last = ts
      if (scrubbingRef.current) {
        // Just tell the worklet where the finger is; it glides its playhead there and resamples the
        // audio in between, so you hear the song follow the drag — forward, slowed, or reversed. The
        // <audio> element is paused during the gesture (the worklet is the sound source).
        engine.scrubTo(scrubTimeRef.current)
        setTime(scrubTimeRef.current)
      } else {
        if (playingRef.current) rotationRef.current += (dt / 8000) * 360 // 8s / turn
        setTime(engine.getCurrentTime())
      }
      if (artRef.current) artRef.current.style.transform = `rotate(${rotationRef.current}deg)`
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [playing, scrubbing, engine])

  // Stopping / switching songs makes this track inactive → reset ring, counter and angle to 0.
  useEffect(() => {
    if (!active) {
      scrubbingRef.current = false; setScrubbing(false)
      rotationRef.current = 0; setTime(0)
      if (artRef.current) artRef.current.style.transform = 'rotate(0deg)'
    }
  }, [active])

  // Pointer angle around the platter center (radians).
  const angleAt = (e) => {
    const rect = ringRef.current.getBoundingClientRect()
    return Math.atan2(e.clientY - (rect.top + rect.height / 2), e.clientX - (rect.left + rect.width / 2))
  }
  const onPointerDown = (e) => {
    if (!activeRef.current) return // nothing loaded yet — hit play first, then scrub
    e.preventDefault()
    try { ringRef.current.setPointerCapture(e.pointerId) } catch { /* unsupported */ }
    scrubbingRef.current = true; setScrubbing(true) // setScrubbing starts the rAF loop via its effect
    lastAngleRef.current = angleAt(e)
    scrubTimeRef.current = engine.getCurrentTime()
    wasPlayingRef.current = playingRef.current
    engine.beginScrub() // async: decode → worklet; frames scrub silently until it's live (~instant when cached)
  }
  const onPointerMove = (e) => {
    if (!scrubbingRef.current) return
    const a = angleAt(e)
    let d = a - lastAngleRef.current
    if (d > Math.PI) d -= 2 * Math.PI          // shortest-arc wrap so crossing the ±π seam isn't
    else if (d < -Math.PI) d += 2 * Math.PI    // read as a near-full turn the other way
    lastAngleRef.current = a
    rotationRef.current += (d * 180) / Math.PI                     // disc follows the finger 1:1
    scrubTimeRef.current = Math.max(0, Math.min(scrubTimeRef.current + (d / (2 * Math.PI)) * SECONDS_PER_REV, durNow()))
  }
  const endScrub = (e) => {
    if (!scrubbingRef.current) return
    scrubbingRef.current = false; setScrubbing(false)
    // Silence the worklet, seek the <audio> element to where we landed, and resume normal playback if
    // it was playing when the grab started.
    engine.endScrub(scrubTimeRef.current, wasPlayingRef.current)
    try { ringRef.current.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
  }

  const dur = durNow()
  const progress = Math.min(1, dur > 0 ? time / dur : 0)
  const dashoffset = circ * (1 - progress)

  return (
    <div style={{
      aspectRatio: '1 / 1', alignSelf: 'stretch', flexShrink: 0, borderRadius: 20, position: 'relative',
      background: TILE_BG, boxShadow: TILE_SHADOW,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {/* Ring group — 74% of the disc, square. Also the disc's recessed platter: the well is this circle
          rather than the whole tile (the tile is the raised module the platter is machined into) and
          rather than the art itself (the art is opaque and would hide it). What shows is the ring of
          floor between the art's edge and the platter rim, which is exactly where a real spindle well
          would read. This element is the scrub target: pointer drags rotate the art and seek the audio. */}
      <div
        ref={ringRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
        style={{
          position: 'relative', width: '74%', aspectRatio: '1 / 1',
          borderRadius: '50%', background: SCREEN, boxShadow: PF_SHADOW_RECESSED,
          cursor: active ? (scrubbing ? 'grabbing' : 'grab') : 'default',
          touchAction: 'none', userSelect: 'none',
        }}
      >
        {/* Progress ring: full faint track + an orange arc that fills clockwise with playback.
            Decorative + non-interactive so pointer drags always reach the platter handler. */}
        <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', pointerEvents: 'none' }}>
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="2.6" />
          <circle cx="50" cy="50" r={r} fill="none" stroke={ACCENT} strokeWidth="2.6"
            strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={dashoffset} />
        </svg>
        {/* Album art record, clipped to a circle inside the ring. rotationRef (rAF-driven) writes its
            transform directly: it spins ~8s/turn while playing, freezes when paused, follows the finger
            while scrubbing, and resets to 0° when the track goes inactive. */}
        <div ref={artRef} style={{
          position: 'absolute', inset: '7%', borderRadius: '50%', overflow: 'hidden', background: '#222224',
          transform: 'rotate(0deg)', willChange: 'transform',
        }}>
          {track.album_art_url
            ? <img src={track.album_art_url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MusicNote size={20} /></div>}
        </div>
        {/* Vinyl label + spindle hole. Non-interactive so a grab on the center still scrubs. */}
        <div style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
          width: '20%', aspectRatio: '1 / 1', borderRadius: '50%', background: CARD,
          border: '1px solid rgba(255,255,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          pointerEvents: 'none',
        }}>
          <div style={{ width: '24%', aspectRatio: '1 / 1', borderRadius: '50%', background: '#060606' }} />
        </div>
      </div>
      <div style={{ position: 'absolute', bottom: '5%', fontFamily: FONT, fontSize: 10, fontWeight: 600, color: SUB }}>
        {fmtTime(time)} / {fmtTime(dur)}
      </div>
    </div>
  )
}

// —— BPM + Camelot circles (Decision Log #62, #63) ————————————————————————————————————
// Circles are sized by HEIGHT: each takes the pill's inner height and derives its width from
// aspect-ratio, so they stay perfect circles instead of stretching to fill the cell width. They sit
// snug side-by-side, centered in the pill (justify-content: center), capped so they never overflow.
const CIRCLE_MAX = 84 // px — caps the circles at their regular-window size so they don't keep growing
                      // (and overflowing the narrower pill) at very wide/tall viewports

// A dark readout screen (SCREEN) sunk into the raised pill, not a module sitting on it — so the shadow is
// purely inset (PF_SHADOW_RECESSED) and the face drops below the tile rather than stepping above it. The
// accent ring stays a border: it's the Camelot/BPM colour coding, not part of the shader.
function StatCircle({ value, label, ringColor, ringWidth, valueColor }) {
  return (
    <div style={{
      height: '100%', maxHeight: CIRCLE_MAX, aspectRatio: '1 / 1', flexShrink: 0, borderRadius: '50%',
      border: `${ringWidth}px solid ${ringColor}`, background: SCREEN, boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      boxShadow: PF_SHADOW_RECESSED,
    }}>
      <div style={{ fontFamily: FONT, fontSize: F_NUM, fontWeight: 600, color: valueColor, lineHeight: 1 }}>{value}</div>
      <div style={{ fontFamily: FONT, fontSize: F_TILE_LABEL, fontWeight: 500, color: SUB, marginTop: 2 }}>{label}</div>
    </div>
  )
}

function BpmCamelot({ track }) {
  const bpm = track.bpm != null ? Math.round(track.bpm) : '—'
  const camelot = track.camelot ? String(track.camelot).replace(/\s+/g, '').toUpperCase() : null
  return (
    // Pill fills the column width (so it matches the VU meter below), holding the two circles centered
    // + snug. Overflow at wide viewports is prevented by the circle-size cap (CIRCLE_MAX), not a width cap.
    <div style={{
      flex: '1.6 1 0', minHeight: 0,
      display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'center',
      padding: PAD_PILL, borderRadius: 1000, boxSizing: 'border-box',
      background: TILE_BG, boxShadow: TILE_SHADOW,
    }}>
      <StatCircle value={bpm} label="BPM" ringColor={ACCENT} ringWidth={1} valueColor="#fff" />
      {/* Key value colored by the Slice 11 Camelot hue system (A/B variants share a hue); '—' → gray. */}
      <StatCircle value={camelot ?? '—'} label="Camelot" ringColor={ACCENT2} ringWidth={2} valueColor={camelotColor(camelot)} />
    </div>
  )
}

// —— Next Up (Decision Log #66) ———————————————————————————————————————————————————————
function NextUp({ track, nextTrack }) {
  const score = nextTrack ? scoreCompatibility(track, nextTrack) : null
  const tierColor = score ? WIRE_COLORS[score.tier] : null
  const tierLabel = score
    ? (score.tier === 'strong' ? 'Strong Match' : score.tier === 'mild' ? 'Mild Match' : 'Weak Match')
    : null
  const bpmText = score?.bpmDelta != null
    ? `${score.bpmDelta > 0 ? '+' : ''}${Math.round(score.bpmDelta)} BPM`
    : '— BPM'

  return (
    <div style={{
      flex: '260 1 0', minWidth: 0, height: '100%', minHeight: 0, overflow: 'hidden', boxSizing: 'border-box',
      borderRadius: 20, padding: `${PAD} ${PAD_X}px`,
      background: TILE_BG, boxShadow: TILE_SHADOW,
      // The padding was ALWAYS symmetric (16/16) — the badges hugged the bottom because the content
      // overran the tile and `overflow: hidden` clipped it straight through the bottom padding.
      // Measured: 102px of content in an 88px box, so the badges ended up 2px off the bottom edge
      // against 16px above the label. The 14px is reclaimed from the internal spacing below (NOT from
      // the tile's height — this row shares its band with the disc/visualizer, and growing it would
      // just move the squeeze onto them). `flex-start` pins the "NEXT UP" header to the tile's top
      // edge — the same anchor Compatible Keys uses for its header — so the block below can line its
      // art/name/artist row up with the top of that tile's recessed key box.
      display: 'flex', flexDirection: 'column', justifyContent: 'flex-start',
    }}>
      <div style={{ fontFamily: FONT, fontSize: 10, fontWeight: 500, color: SUB, letterSpacing: '0.04em' }}>NEXT UP</div>
      {nextTrack ? (
        // Top-anchored to the key box: marginTop 8 mirrors the Compatible Keys well's own marginTop,
        // and with identical header + padding on both tiles that lands the art/name/artist row's top
        // edge exactly on the top edge of the recessed key box next door. flex:1 + space-between then
        // lets the badge row settle back at the tile's content floor (its previous line) rather than
        // riding up directly under the names.
        <div style={{ marginTop: 8, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <Thumb url={nextTrack.album_art_url} size={25} radius={5} />
            {/* Both lines carry an explicit lineHeight because they'd otherwise inherit the app's
                base 24px leading — far too loose for 15px/13px type, and it made this block 67px
                against the empty state's 60px. Since both states are bottom-anchored, that 7px went
                straight into the top edge: the populated state started 7px higher than the empty one.
                1.25 brings the block to exactly 60px, so the two states occupy the same band. */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: FONT, fontSize: 15, fontWeight: 700, lineHeight: 1.25, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {nextTrack.name ?? 'Unknown'}
              </div>
              <div style={{ fontFamily: FONT, fontSize: 13, fontWeight: 500, lineHeight: 1.25, color: SUB, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>
                {nextTrack.artist ?? ''}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <TintPill text={bpmText} color={tierColor} />
            <TintPill text={`${nextTrack.camelot ?? '—'} | ${tierLabel}`} color={tierColor} />
          </div>
        </div>
      ) : (
        // Not in an active set chain — the V1 solo-browse state (Decision Log #66).
        //
        // Bottom-anchored (flex-end) to mirror Compatible Keys next door, so BOTH of this tile's rows
        // land on their neighbour's baselines:
        //   • the subtitle's last line sits on the content-box floor → level with the key badges
        //   • "Add to a set" sits one sub-stack above it            → level with "compatible keys"
        // For the second to hold, everything BELOW the heading (this gap + the 2-line subtitle) must
        // match the height of Compatible Keys' label→floor stack (its 20px paddingTop + 25.5px badge
        // row). 12px + a 33px subtitle does that, and 12px is also what lifts the heading off the
        // subtitle — the pair used to be jammed together at a 3px gap purely because the row was too
        // short to allow anything else.
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-end', gap: 6 }}>
          <div style={{ fontFamily: FONT, fontSize: 14, fontWeight: 600, color: SUB }}>Add to a set</div>
          <div style={{ fontFamily: FONT, fontSize: 11, color: SUB }}>Chain this song in the Path Builder to see what mixes next.</div>
        </div>
      )}
    </div>
  )
}

// —— Compatible Keys (Decision Log #65) ———————————————————————————————————————————————
// A mini relationship diagram (not a flat badge list) that shows HOW the keys relate: the current
// song's key anchors the center, its two wheel-adjacent keys flank it horizontally (strong Camelot
// transitions, green), and its parallel key hangs below (mild transition, amber). Connector lines
// carry the same colour as the key they reach, so the geometry itself reads the compatibility.
const KEY_STYLE = { fontFamily: MONO, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', padding: '0 3px' }
const GREEN = WIRE_COLORS.strong // #1EFFB8 — adjacent (strong)
const AMBER = WIRE_COLORS.mild   // #F7CB29 — parallel (mild)
const H_LINE = { width: 14, height: 1, background: 'rgba(30,255,184,0.4)' }  // green, adjacent connectors
const V_LINE = { width: 1, height: 14, background: 'rgba(247,203,41,0.4)' }  // amber, parallel connector

function CompatibleKeys({ track }) {
  const camelot = track.camelot ? String(track.camelot).replace(/\s+/g, '').toUpperCase() : null
  const wheel = camelot ? CAMELOT_WHEEL[camelot] : null
  // Current key rendered in its own Camelot colour (same hue as the Camelot circle above), with a
  // 0.5-alpha glow of that colour under it.
  const curColor = camelot ? camelotColor(camelot) : null
  const glow = curColor ? curColor.replace('hsl(', 'hsla(').replace(')', ', 0.5)') : null

  return (
    <div style={{
      // 25px narrower than the disc above it, so NextUp (flex:'260 1 0') absorbs the 25px and grows.
      // This deliberately breaks the vertical column the tile used to form with PlaybackDisc — both
      // were exactly DISC_W — so the bento's left edge still lines up but its right edge no longer does.
      //
      // The 147px floor is load-bearing, not defensive padding. DISC_W is an 11.3vw clamp, so on a
      // narrow window it shrinks faster than the key badges can: the widest possible key set (three
      // 3-char Camelot codes, e.g. 10A/12A/11B) needs ~117px, and with 30px of tile padding that means
      // the tile can never go below ~147 without clipping them. Below ~1550px the floor takes over and
      // the tile simply stops shrinking — NextUp gets whatever is left, which is less than the full
      // 25px there, but nothing is ever cut off. (The old DISC_W width already clipped those tracks on
      // narrow windows; this fixes that too.)
      flexGrow: 0, flexShrink: 0, width: `max(147px, calc(${DISC_W} - 25px))`, height: '100%', minHeight: 0, overflow: 'hidden', boxSizing: 'border-box',
      borderRadius: 20, padding: `${PAD} ${PAD_X}px`,
      background: TILE_BG, boxShadow: TILE_SHADOW,
      display: 'flex', flexDirection: 'column',
    }}>
      {/* Header rides on the tile surface, above the recess — matches "NEXT UP" next door. */}
      <div style={{ fontFamily: FONT, fontSize: 10, fontWeight: 500, color: SUB, letterSpacing: '0.04em' }}>COMPATIBLE KEYS</div>
      {/* Recessed inset well (same recipe as the search bar / slider wells) holding the diagram. */}
      <div style={{
        flex: 1, minHeight: 0, marginTop: 8,
        borderRadius: 10, background: SCREEN,
        boxShadow: PF_SHADOW_RECESSED_SM,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {wheel ? (
          // 5-column grid: [left]—[current]—[right] across row 1; the vertical line and parallel key
          // sit in column 3 (row 2/3), so they stay anchored under the current key regardless of how
          // wide the flanking codes are.
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, auto)', alignItems: 'center', justifyItems: 'center' }}>
            <span style={{ gridColumn: 1, gridRow: 1, ...KEY_STYLE, color: GREEN }}>{wheel.adjacent[0]}</span>
            <div style={{ gridColumn: 2, gridRow: 1, ...H_LINE }} />
            <span style={{ gridColumn: 3, gridRow: 1, fontFamily: MONO, fontSize: 14, fontWeight: 700, color: curColor, textShadow: `0 0 6px ${glow}`, whiteSpace: 'nowrap', padding: '0 3px' }}>{camelot}</span>
            <div style={{ gridColumn: 4, gridRow: 1, ...H_LINE }} />
            <span style={{ gridColumn: 5, gridRow: 1, ...KEY_STYLE, color: GREEN }}>{wheel.adjacent[1]}</span>
            <div style={{ gridColumn: 3, gridRow: 2, ...V_LINE }} />
            <span style={{ gridColumn: 3, gridRow: 3, ...KEY_STYLE, color: AMBER }}>{wheel.parallel}</span>
          </div>
        ) : (
          // Key-unknown empty state — a lone "—", matching the Camelot circle's unknown readout.
          <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 600, color: SUB }}>—</span>
        )}
      </div>
    </div>
  )
}

// —— Axis sliders (Decision Log #67) — read-only display ————————————————————————————————
// This tile sits in an `auto` row of the deck's non-scrolling grid, so ANY height it gains is taken
// straight out of the visualizer's 1fr and pushes the disc/BPM band (BENTO1) toward its 108px floor.
// The spacing below is therefore height-NEUTRAL by construction: SLIDER_PAD*2 + SLIDER_GAP sums to
// exactly what the old (asymmetric) top+bottom+gap summed to, at the clamp floor, the vh midpoint,
// and the ceiling alike:
//     old  top 20/2.6vh/28  +  bottom 13/1.6vh/16  +  gap 20/2.8vh/26  =  53 / 7.0vh / 70
//     new  pad 17/2.1vh/22  x2                     +  gap 19/2.8vh/26  =  53 / 7.0vh / 70
// The bug was that the old tile padded ~24px on top (sized to clear the floating value numbers) but
// only PAD (~14px) on the bottom, so the lower slider sat visibly nearer its edge than the upper one
// did to its. Equal padding puts both tracks the same distance from their respective edges — and the
// budget is reclaimed from the gap, not borrowed from neighbouring tiles.
// The gap gives up 5px and the padding absorbs it (2.5px per side), so the two sliders pull toward
// the tile's centre while its TOTAL height is unchanged — 2*PAD + GAP still sums to 53 / 7.0vh / 70,
// exactly as before. That matters because this tile sits in an `auto` grid row: growing it steals
// height from the visualizer's 1fr and squeezes the disc/BPM band, and shrinking it just leaves a
// hole. Height-neutral is the only way to move these two without disturbing anything else.
//
// The gap's floor can't follow all the way down: the lower slider's value number floats UP into the
// gap, so anything below its headroom (4px lead + line box, ~16px at small type) would collide with
// the upper slider's track. Hence the 16px floor — the full 5px shift lands from ~1080px up and
// tapers to 3px at a 600px window, where the number itself is the binding constraint.
const SLIDER_PAD = 'clamp(18.5px, 2.35vh, 24.5px)'
const SLIDER_GAP = 'clamp(16px, 2.3vh, 21px)'

// Every pole word that can ever land on each side of a track — low poles left, high poles right —
// across all four presets AND any custom axis pairing. "Electronic" and "Instrumental" are the
// current long poles, but nothing here hardcodes that.
const LOW_POLES = [...new Set(Object.values(FEATURE_POLES).map((p) => p.low))]
const HIGH_POLES = [...new Set(Object.values(FEATURE_POLES).map((p) => p.high))]

// Zero-height invisible twins of every pole word, rendered inside each label cell. A grid `auto`
// column sizes to the widest content across all its cells, so this locks each label column to the
// widest word in the vocabulary — measured with REAL font metrics — and the slider track ends up the
// same length on every preset. Previously the columns sized to whatever the ACTIVE preset's words
// were, so "Electronic/Acoustic" produced a visibly shorter track than "Chill/Intense".
//
// Done this way rather than as a hardcoded px min-width so it can't silently clip: change the type
// or add a feature to the vocabulary and the column re-measures itself.
function PoleSizer({ words }) {
  return (
    <span aria-hidden="true" style={{ display: 'block', height: 0, overflow: 'hidden', visibility: 'hidden' }}>
      {words.map((w) => <span key={w} style={{ display: 'block' }}>{w}</span>)}
    </span>
  )
}

// `value` positions the knob on a 0–100 scale; `display` is the number rendered above it. They
// differ for BPM, where the knob is normalised but the readout stays raw — see AxisSliders.
function ReadonlySlider({ value, display, color, leftLabel, rightLabel }) {
  const has = value != null && !Number.isNaN(value)
  const pct = has ? Math.max(0, Math.min(100, value)) : 0
  const shown = has ? Math.round(display ?? value) : '—'
  // Three grid cells rather than a self-contained row: the parent is a 3-column grid, so both
  // sliders share one auto-sized label column and their tracks stay flush with each other. A fixed
  // label width can't survive preset-driven labels — "Instrumental" and "Electronic" are far wider
  // than "Chill", and sizing the column for the longest would starve the track on every other preset.
  // Labels anchor to the OUTER edges (left cell left-aligned, right cell right-aligned) so a word's
  // starting edge is the same on every preset and the text doesn't shift when you switch presets.
  // The columns are a fixed width either way, so the track never changes length; this only decides
  // which side of the label column the ragged edge falls on.
  return (
    <>
      <span style={{ ...labelStyle, textAlign: 'left', whiteSpace: 'nowrap' }}>
        {leftLabel}
        <PoleSizer words={LOW_POLES} />
      </span>
      <div style={{ position: 'relative', height: 17 }}>
        {/* Recessed track well — the portfolio's progress-bar recipe (ScrollProgress): the groove is the
            SURFACE colour pushed in by the recessed shadow alone (PF_SURFACE + PF_SHADOW_RECESSED_SM), not a
            darker screen. The raised tile around it plays the role the portfolio's bg-module plate does. */}
        <div style={{ position: 'absolute', top: 3, bottom: 3, left: 0, right: 0, borderRadius: 100, background: PF_SURFACE, boxShadow: PF_SHADOW_RECESSED_SM }} />
        {/* Filled portion — a RAISED accent bar sitting proud in the groove, matching the portfolio fill
            (bg-accent + shadow-raised-sm), rather than the old inset bevel that read as pressed-in too. */}
        <div style={{ position: 'absolute', top: 3, bottom: 3, left: 0, width: `${pct}%`, borderRadius: 100, background: color, boxShadow: PF_SHADOW_RAISED_SM }} />
        {/* Knob — the raised accent cap riding the fill, same raised recipe. */}
        <div style={{ position: 'absolute', top: '50%', left: `${pct}%`, transform: 'translate(-50%,-50%)', width: 20, height: 20, borderRadius: '50%', background: color, boxShadow: PF_SHADOW_RAISED_SM }} />
        {/* Value above the knob — its centre is clamped ~16px inside the track so the number never
            pokes past the tile's padding at the extremes (0 / 100). `lineHeight: 1` is load-bearing:
            it's a single line, so the default ~1.3 line box is pure slack, and trimming it is what
            frees the ~4px per number that lets the padding go symmetric without growing the tile. */}
        <div style={{ position: 'absolute', bottom: 'calc(100% + 4px)', left: `clamp(16px, ${pct}%, calc(100% - 16px))`, transform: 'translateX(-50%)', fontFamily: FONT, fontSize: F_SLIDER_VAL, fontWeight: 700, lineHeight: 1, color, whiteSpace: 'nowrap' }}>{shown}</div>
      </div>
      <span style={{ ...labelStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>
        {rightLabel}
        <PoleSizer words={HIGH_POLES} />
      </span>
    </>
  )
}

// The two sliders follow the active Explore By preset rather than hardcoding Energy/Mood (Decision
// Log #67 — "switchable presets that swap both sliders"). Top slider = the preset's Y axis, bottom =
// its X axis, matching how the compass and map lay the axes out, so a song's position on the map and
// its slider readings describe the same two features. `resolvePreset` also covers the 'custom' key,
// where poles come from whichever features the user picked in the dropdowns.
function AxisSliders({ track }) {
  const { activePreset, customXFeature, customYFeature } = usePlaylistStore()
  const p = resolvePreset(activePreset, customXFeature, customYFeature)

  // getFeatureValue normalises everything to 0–100 (BPM's 60–180 raw range included), which is what
  // the knob position needs. The readout above the knob shows the RAW value for BPM — a knob at 55%
  // labelled "55" would be nonsense on a 126 BPM track — and the 0–100 value for every other feature.
  //
  // getFeatureValue also substitutes 50 for a missing feature. That's right for placing a song on the
  // map but wrong here: it would render absent data as a confident mid-scale reading. So check the raw
  // field first and pass null through, which ReadonlySlider renders as "—" on an empty track.
  const readout = (feature) => {
    const raw = track[feature]
    if (raw == null || Number.isNaN(raw)) return { value: null, display: null }
    return { value: getFeatureValue(track, feature), display: feature === 'bpm' ? raw : getFeatureValue(track, feature) }
  }

  return (
    <div style={{
      borderRadius: 20, padding: `${SLIDER_PAD} ${PAD_X}px`, flexShrink: 0,
      background: TILE_BG, boxShadow: TILE_SHADOW,
      // 3-column grid — [label | track | label] — so both rows share one label column width and the
      // two tracks line up however long the active preset's pole words are.
      display: 'grid', gridTemplateColumns: 'auto 1fr auto',
      alignItems: 'center', columnGap: 12, rowGap: SLIDER_GAP,
    }}>
      {/* Y axis (vertical on the map) — Chill→Intense on Vibe, Slow→Fast on Dancefloor, etc. */}
      <ReadonlySlider {...readout(p.yFeature)} color={ACCENT2} leftLabel={p.yLow} rightLabel={p.yHigh} />
      {/* X axis (horizontal on the map) — Dark→Bright on Vibe, Mellow→Groovy on Dancefloor, etc. */}
      <ReadonlySlider {...readout(p.xFeature)} color={ACCENT} leftLabel={p.xLow} rightLabel={p.xHigh} />
    </div>
  )
}

// —— Deck content ————————————————————————————————————————————————————————————————————
// The deck closes by clicking the song again (toggle), clicking the map, or pressing Esc — there is
// no explicit close button in the bar.
function DeckContent({ track, nextTrack, open }) {
  return (
    // Non-scrolling grid that always fills the panel height (Decision Log #6 — deck stays in map
    // context, no internal scroll). Rows use fr/min-max so the layout breathes with the viewport: the
    // visualizer hero (empty) absorbs the most slack, the two bento rows scale within a bounded band
    // (so the square disc + circles never overflow their width), and the text-driven track bar and
    // sliders stay at their content height. Fits without scroll at ~700px and without whitespace at
    // ~1080px.
    <div style={{
      flex: 1, minHeight: 0, overflow: 'hidden',
      display: 'grid',
      // Visualizer row has a real min (VIS_MIN, ~16:9) and grabs slack (1fr) — so it grows tall but
      // never collapses to a strip. The two bento rows are the compressible band (min→max), shrinking
      // first at short viewports; the text-driven bar + sliders stay at content height.
      // Rows: visualizer, track bar, disc row, sliders (auto), compatible/next (BENTO2).
      gridTemplateRows: `minmax(${VIS_MIN}, 1fr) auto ${BENTO1} auto ${BENTO2}`,
      // Pin the single column to the panel width (min 0) so long track names can't expand a row past
      // the panel and instead truncate with ellipsis (#3).
      gridTemplateColumns: 'minmax(0, 1fr)',
      gap: GAP, padding: PAD_OUT,
    }}>
      <DeckVisualizer track={track} open={open} />
      <TrackInfoBar track={track} />
      {/* Bento row 1: playback disc (left) beside the BPM/Camelot + meter column (right). */}
      <div style={{ display: 'flex', gap: GAP, minHeight: 0 }}>
        <PlaybackDisc track={track} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: GAP }}>
          <BpmCamelot track={track} />
          <MeterTile track={track} open={open} />
        </div>
      </div>
      <AxisSliders track={track} />
      {/* Bento row 2: Compatible Keys (left) + Next Up (right). */}
      <div style={{ display: 'flex', gap: GAP, minHeight: 0 }}>
        <CompatibleKeys track={track} />
        <NextUp track={track} nextTrack={nextTrack} />
      </div>
    </div>
  )
}

export default function DeckPanel() {
  const { deckTrackId, closeDeck, activeTracks, chain } = usePlaylistStore()
  const open = !!deckTrackId
  const track = useMemo(() => activeTracks.find((t) => t.id === deckTrackId) ?? null, [activeTracks, deckTrackId])

  // Keep the last-shown track rendered through the slide-out so the panel doesn't blank mid-close.
  const [shown, setShown] = useState(null)
  useEffect(() => { if (track) setShown(track) }, [track])
  const display = track ?? shown

  const tracksById = useMemo(() => Object.fromEntries(activeTracks.map((t) => [t.id, t])), [activeTracks])
  const nextTrack = useMemo(() => {
    if (!display) return null
    const i = chain.indexOf(display.id)
    if (i === -1 || i === chain.length - 1) return null
    return tracksById[chain[i + 1]] ?? null
  }, [display, chain, tracksById])

  // ESC closes the deck (map click / X button also close it).
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') closeDeck() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closeDeck])

  return (
    <div
      aria-hidden={!open}
      style={{
        position: 'fixed', top: PAGE_INSET, right: PAGE_INSET, bottom: PAGE_INSET,
        width: PANEL_W, maxWidth: `calc(100vw - ${PAGE_INSET * 2}px)`,
        background: PF_SURFACE, border: `1px solid ${C.border}`, borderRadius: 20,
        boxShadow: '-6px 4px 24px 0px rgba(0,0,0,0.5)',
        zIndex: 18, display: 'flex', flexDirection: 'column',
        transform: open ? 'translateX(0)' : `translateX(calc(100% + ${PAGE_INSET + 8}px))`,
        transition: 'transform 300ms ease-out',
        pointerEvents: open ? 'auto' : 'none',
        overflow: 'hidden',
      }}
    >
      {display && <DeckContent track={display} nextTrack={nextTrack} open={open} />}
    </div>
  )
}
