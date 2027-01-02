// Design tokens lifted from the Figma "Component toolkit" + import frames.
// Shared across all import-flow and panel UI so the bento/gadget aesthetic stays
// consistent. DM Sans is the single typeface across the whole app (map HUD included).

export const C = {
  panel: '#0F0F0F',        // Containers/Panels — modal & panel backgrounds
  card: '#141416',         // Containers/Cards,Tiles,Buttons — buttons, wells, tiles
  bg2: '#141415',          // Background/2 — map surface
  border: '#222224',       // Containers/Border
  textPrimary: '#FFFFFF',  // Text/Primary
  textSecondary: '#848484',// Text/Secondary
  iconPrimary: '#808080',  // Icons/Primary
  accent1: '#E85D2C',      // accent/1 — orange (CTA, progress, active state)
  accent2: '#4B6AE5',      // accent/2 — blue (secondary emphasis)
  // Reconciliation status — approximating Wire Compatibility/Strong + Mild
  green: '#5FB87A',
  amber: '#E0A33E',
  red: '#E5564B',
}

// Orphan / disconnected treatment on the MAP (Decision Log #35, #36). At rest orphans are muted and
// quiet — a dark-gray dashed border + dark-gray wires (ORPHAN_INACTIVE) so they recede. On group
// hover they light up in warm coral (ORPHAN_CORAL), distinct from the head's orange and the
// green/amber/red compatibility wires. (The panel's Disconnected section uses accent-2 blue, per
// Figma — that's separate from this map treatment.)
export const ORPHAN_CORAL = '#FF7A5C'
export const ORPHAN_INACTIVE = '#363636'

// Tinted fill behind the orange-outlined primary buttons (from Figma).
// Also the "active / selected" background across the app — the app-wide active-state design system
// mirrors the Flow toggle ON knob: accent-orange icon/label fill + a 1.5px accent-orange ring + this
// dark tinted background. Inactive/default states stay gray with no ring.
export const ACCENT1_FILL = 'rgba(20,20,22,0.2)'

// "Selected" shader (Figma node 913-12) — the unified active/selected treatment across the icon
// rail, the Explore By rows, and the Flow toggle. Decoded from the source SVG: a translucent DARK
// glass fill (#141416 @ 20%, i.e. ACCENT1_FILL) over a 4px backdrop blur so the chip reads as frosted
// dark glass, a thin accent-orange ring, and a solid-black drop shadow (dx/dy 4, blur 5). No gloss or
// sheen — the disc is flat glass. Only the ring and the glyph/label are orange; each surface paints
// its own glyph/label accent-orange.
// `fill` is the dark glass for EVERY selected surface, including ones whose Figma export tints the fill
// with the accent (the Explore By dot, node 748-2483, is drawn orange @ 20% there). Deliberate: the
// accent belongs to the ring and the glyph/label, and a neutral fill is what lets one shader cover the
// rail, the rows, the Flow knob and the search icon without each reading as a different material.
export const SELECTED = {
  fill: ACCENT1_FILL,                     // #141416 @ 20% — translucent dark glass
  border: '#E85D2C',                      // accent/1 ring
  blur: 'blur(2px)',                      // GLASS radius 2 — matches the stack badge's frost
  drop: '4px 4px 5px 0px #000000',        // dx/dy 4, blur 5, solid black — same hard drop as the badge
  // Flat glass, to match the Slice-14 stack badge (StackBadge): NO gloss. `sheen` and `rim` are kept as
  // transparent no-ops so every consumer that composes `sheen, fill` / `drop, rim` still emits valid CSS
  // but now renders exactly like the badge — flat frosted fill + accent ring + hard black drop, nothing
  // else. (They used to carry a top-highlight sheen + beveled rim; removed on request for the flat look.)
  sheen: 'linear-gradient(rgba(255,255,255,0), rgba(255,255,255,0))',
  rim: 'inset 0 0 0 0 rgba(0,0,0,0)',
  // Hover just lengthens the drop a touch (a subtle lift); the flat glass + ring stay put, so hovering a
  // selected chip never reintroduces gloss.
  hoverSheen: 'linear-gradient(rgba(255,255,255,0), rgba(255,255,255,0))',
  hoverDrop: '5px 5px 8px 0px #000000',
}

export const FONT = "'DM Sans', system-ui, -apple-system, sans-serif"
// Monospace accent face — the ORION brand mark and panel headings.
export const MONO = "ui-monospace, 'SF Mono', Menlo, monospace"

export const RADIUS = {
  card: 20,
  well: 10,
  pill: 100,
}

// —— Portfolio neomorphic system (bobokhat.com) — the app's ONE neomorphic system ————————————————————
// The look/feel Orion migrated to, component by component (icon rail first); the old colder `NEO_*` set it
// replaced has been fully removed. The bevel is BAKED INTO a single box-shadow (no separate edge overlay),
// so a raised surface needs only its shadow token, no rim <div>. Single top-left light source. Pattern:
// solid container → recessed well → raised keys; a key swaps raised→recessed on press/active. Values mirror
// the portfolio's dark-mode tokens (its globals.css): PF_SURFACE is the page/well ground, PF_MODULE the
// raised cards/keys.
export const PF_SURFACE = '#1a1a1a'   // page / recessed-well ground (= the map grid surface)
export const PF_MODULE  = '#242424'   // raised cards / keys / capsules
// Anything sitting ON a solid accent fill (glyph or label) is dark, never white: ~4.5:1 vs ~3.5:1.
export const ON_ACCENT  = PF_MODULE
// Carves a dark label/glyph into a pushed-in coloured key: a lit lip along its bottom-right edge. CSS-filter
// version of the rail's CarveFilter, minus the inner shade (invisible on shapes this dark).
export const CARVED     = 'drop-shadow(0.8px 0.8px 0.6px rgba(255,255,255,0.35))'
// Same idea for a WHITE glyph on a dark fill, where the cut shows as a shadow on the top-left edge instead.
export const CARVED_LIGHT = 'drop-shadow(-0.8px -0.8px 0.6px rgba(0,0,0,0.5))'
export const PF_SHADOW_RAISED      = '6px 6px 14px rgba(0,0,0,0.55), -4px -4px 10px rgba(255,255,255,0.035), inset 1.5px 1.5px 2px rgba(255,255,255,0.12), inset -1.5px -1.5px 3px rgba(0,0,0,0.4)'
// "Lifted higher" raised shadow — the hover peak for card/row lifts (deeper, farther drop). Only the
// outer cast grows; the inner bevel is unchanged. Mirrors the portfolio's --shadow-raised-overshoot.
export const PF_SHADOW_RAISED_LG   = '7.5px 7.5px 17px rgba(0,0,0,0.58), -5px -5px 12px rgba(255,255,255,0.038), inset 1.5px 1.5px 2px rgba(255,255,255,0.12), inset -1.5px -1.5px 3px rgba(0,0,0,0.4)'
export const PF_SHADOW_RAISED_SM   = '3px 3px 7px rgba(0,0,0,0.55), -2px -2px 5px rgba(255,255,255,0.035), inset 1px 1px 1px rgba(255,255,255,0.12), inset -1px -1px 1.5px rgba(0,0,0,0.4)'
export const PF_SHADOW_RECESSED    = 'inset 4px 4px 9px rgba(0,0,0,0.5), inset -3px -3px 7px rgba(255,255,255,0.03), inset 1px 1px 2px rgba(0,0,0,0.35)'
export const PF_SHADOW_RECESSED_SM = 'inset 2px 2px 4.5px rgba(0,0,0,0.5), inset -1.5px -1.5px 3.5px rgba(255,255,255,0.03), inset 0.5px 0.5px 1px rgba(0,0,0,0.35)'
export const PF_WELL_RIM = 'rgba(255,255,255,0.07)'
