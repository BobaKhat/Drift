import { useCallback, useContext, useLayoutEffect, useSyncExternalStore } from 'react'
import { getBezierPath, useStore, useInternalNode, Position } from '@xyflow/react'
import { getNodeScale, getTier, HEAD_CIRCLE_BUMP, BuildContext } from './TrackNode'
import { ORPHAN_CORAL, ORPHAN_INACTIVE } from './import/tokens'
import { WIRE_COLORS } from '../lib/compatibility'
import { flowPop } from '../lib/flowPop'
import { publishWire } from '../lib/flowWires'

// Latched chain wire. A smooth bezier that exits the source socket and enters the target socket
// along their cardinal directions — matching the sweeping S-curves in the Figma wire components.
//
// The wire anchors (React Flow handles) all sit at the node CENTER so their measured bounds don't
// drift as nodes counter-scale during zoom. That means the raw endpoints we're handed are node
// centers — so here we push each endpoint OUT to the boundary socket dot, along the edge's
// cardinal, by the node's half-size × its live counter-scale (× the head size-bump). This lands the
// wire exactly on the orange socket dot instead of running through the card/pill body.
//
// Each wire is colored by the compatibility tier of its source→target transition (Decision Log #30):
// green strong / amber mild / red weak. The tier is computed once per chain change in DriftMap and
// handed down through edge `data.tier`; the glow underlay matches it. Green is kept as the default
// only for the rare edge that mounts before its tier is attached.
export const WIRE_STRONG = WIRE_COLORS.strong

// —— Flow mode (Slice 10) ————————————————————————————————————————————————————————
// In Flow ON every chain wire becomes a uniform dark cable and bright comet pulses glide head→tail along
// it. The pulses move at a CONSTANT physical speed and are launched at a CONSTANT physical spacing, both
// independent of chain length — so adding songs never speeds the pulses up (the old fixed-total-sweep
// scheme did), it just lets a longer chain hold more pulses in flight at once. Every wire samples the same
// marching wave at its own cumulative distance (`flowTiming`), so pulses hand off across wire boundaries.
// Cable and comets are drawn by StarfieldLayer, on the GPU; this file publishes each wire's shape to it (see
// flowWires).
export const FLOW_SPEED = 340        // canvas units / second — the constant pulse pace (song positions are canvas units)
export const FLOW_SPACING = 1500     // canvas units between consecutive pulses; a chain N spacings long shows ~N pulses
export const FLOW_PULSE_LEN = 240    // canvas-unit length of the bright comet dash (the rest of a spacing is the dark gap)
export const FLOW_PERIOD_S = FLOW_SPACING / FLOW_SPEED
// On-screen diameter (CSS px) of the album disc StarfieldLayer draws for each chain song in flow. Shrinks as
// you zoom out — ~25px at the overview, a touch over the map's normal circle nodes so a 20+ song set doesn't
// pile up — and grows to a readable cover zoomed in. Shared so the wires end exactly at the disc's rim.
export const flowDiscPx = (zoom) => Math.min(76, Math.max(20, 57 * Math.sqrt(zoom)))

// How far outside a planet's rim still counts as pointing at it, in screen px.
export const FLOW_HIT_SLOP = 6

// Half-size of the node along the socket's axis (width for E/W, height for N/S), scaled the same
// way the node's DOM is: counter-scale × the circle-tier head bump. Returned in flow units, which
// the viewport transform then multiplies by zoom — matching the dot's on-screen offset.
function boundaryOffset(position, node, scale, isHead, tier) {
  const w = node?.measured?.width ?? 32
  const h = node?.measured?.height ?? 32
  const bump = isHead && tier === 'circle' ? HEAD_CIRCLE_BUMP : 1
  const s = scale * bump
  switch (position) {
    case Position.Right:  return { x:  (w / 2) * s, y: 0 }
    case Position.Left:   return { x: -(w / 2) * s, y: 0 }
    case Position.Top:    return { x: 0, y: -(h / 2) * s }
    case Position.Bottom: return { x: 0, y:  (h / 2) * s }
    default:              return { x: 0, y: 0 }
  }
}

// Flow ON hides the DOM node and draws a round disc instead, so the wire ends at the disc's rim. The disc is
// sized in screen px (flowDiscPx), hence ÷ zoom to get flow units.
function discOffset(position, zoom, pop) {
  const r = (flowDiscPx(zoom) / 2 / zoom) * pop
  switch (position) {
    case Position.Right:  return { x: r, y: 0 }
    case Position.Left:   return { x: -r, y: 0 }
    case Position.Top:    return { x: 0, y: -r }
    case Position.Bottom: return { x: 0, y: r }
    default:              return { x: 0, y: 0 }
  }
}

// Live hover-pop scale of a song's planet (1 at rest). Only the hovered song's own wires re-render.
function useFlowPop(id) {
  const v = flowPop(id)
  return useSyncExternalStore(useCallback((cb) => v.on('change', cb), [v]), () => v.get())
}

export default function WireEdge({ id, source, target, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, data }) {
  // Subscribe to zoom so the boundary offset tracks the live counter-scale (few chain edges, so the
  // per-frame recompute during zoom is cheap).
  const zoom = useStore((s) => s.transform[2])
  const { onWireClick, onWireHover, onWireMove, onWireLeave, flowMode, flowTiming } = useContext(BuildContext)
  const scale = getNodeScale(zoom)
  const tier = getTier(zoom)
  const sNode = useInternalNode(source)
  const tNode = useInternalNode(target)

  const sPop = useFlowPop(source)
  const tPop = useFlowPop(target)

  const so = flowMode ? discOffset(sourcePosition, zoom, sPop) : boundaryOffset(sourcePosition, sNode, scale, sNode?.data?.isHead, tier)
  const to = flowMode ? discOffset(targetPosition, zoom, tPop) : boundaryOffset(targetPosition, tNode, scale, tNode?.data?.isHead, tier)

  const [path] = getBezierPath({
    sourceX: sourceX + so.x, sourceY: sourceY + so.y, sourcePosition,
    targetX: targetX + to.x, targetY: targetY + to.y, targetPosition,
    curvature: 0.35,
  })

  const timing = flowMode && !data?.orphan ? flowTiming?.[data?.flowIndex ?? 0] : null
  useLayoutEffect(() => (timing ? publishWire(id, path, timing) : undefined), [id, path, timing])

  // Orphan wires (Decision Log #35, #36, Slice 9 r2 #4): dashed and retained between disconnected
  // songs. At REST they're muted dark gray; on group hover (`data.bright`) they light up coral.
  // Non-interactive — orphans are re-wired on the map, not cut from it.
  if (data?.orphan) {
    // Orphans vanish completely in Flow ON — only the presented chain and its wires remain.
    return (
      <path
        d={path} fill="none" stroke={data.bright ? ORPHAN_CORAL : ORPHAN_INACTIVE} strokeWidth={2}
        strokeDasharray="6 6" strokeLinecap="round"
        strokeOpacity={flowMode ? 0 : (data.bright ? 0.95 : 0.85)}
        style={{ transition: 'stroke 180ms ease, stroke-opacity 180ms ease' }}
      />
    )
  }

  // Flow ON: StarfieldLayer draws the cable and its comet; only the click target is left here.
  if (flowMode) {
    return (
      <path
        d={path} fill="none" stroke="transparent" strokeWidth={20} strokeLinecap="round"
        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
        onClick={(e) => { e.stopPropagation(); onWireClick?.(source, target, e.clientX, e.clientY) }}
        onPointerEnter={(e) => onWireHover?.(source, target, e.clientX, e.clientY)}
        onPointerMove={(e) => onWireMove?.(e.clientX, e.clientY)}
        onPointerLeave={() => onWireLeave?.()}
      />
    )
  }

  // Connected chain wire. Cutting/rewiring is done by grabbing the socket dots directly (Slice 9 r3
  // #2); the wire's own body is a click target that opens the compatibility card (Decision Log #31).
  // Color = the compatibility tier of this transition (green/amber/red), with a matching glow.
  const color = WIRE_COLORS[data?.tier] ?? WIRE_STRONG
  return (
    <>
      {/* Soft glow underlay — matches the wire's compatibility color. */}
      <path d={path} fill="none" stroke={color} strokeWidth={5} strokeOpacity={0.18} strokeLinecap="round" />
      <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
      {/* Transparent wide hit path: opens the compatibility card. Its own pointerEvents override the
          edge group's, so it stays clickable even though the map isn't elementsSelectable. */}
      <path
        d={path} fill="none" stroke="transparent" strokeWidth={20} strokeLinecap="round"
        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
        onClick={(e) => { e.stopPropagation(); onWireClick?.(source, target, e.clientX, e.clientY) }}
        onPointerEnter={(e) => onWireHover?.(source, target, e.clientX, e.clientY)}
        onPointerMove={(e) => onWireMove?.(e.clientX, e.clientY)}
        onPointerLeave={() => onWireLeave?.()}
      />
    </>
  )
}
