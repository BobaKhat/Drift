import { animate, motionValue } from 'framer-motion'

// Hover "pop" for the Flow-mode planets. The planets are WebGL (StarfieldLayer) while their wires are SVG
// (WireEdge), so the scale lives here, one framer motion value per song: the sky reads it every frame to size
// the disc and glow, and the song's wires subscribe so they stay attached to the rim as it springs.
const POP_SCALE = 1.45
const POP_SPRING = { type: 'spring', stiffness: 480, damping: 11, mass: 0.6 } // clear overshoot, quick settle
const REST_SPRING = { type: 'spring', stiffness: 420, damping: 22, mass: 0.6 }

const values = new Map()

export function flowPop(id) {
  let v = values.get(id)
  if (!v) values.set(id, (v = motionValue(1)))
  return v
}

// Reduced motion still marks the hovered song, it just steps to size instead of springing.
export function setFlowPop(id, popped, reduced = false) {
  const v = flowPop(id)
  const to = popped ? POP_SCALE : 1
  if (reduced) { v.stop(); v.set(to) } else animate(v, to, popped ? POP_SPRING : REST_SPRING)
}
