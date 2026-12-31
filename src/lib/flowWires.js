// Live geometry of the Flow-mode wires, keyed by edge id. WireEdge (SVG) owns each wire's shape and publishes
// it here; StarfieldLayer (WebGL) reads it every frame to draw the comets travelling along it. The comets used
// to be blurred, animated SVG strokes, which the browser re-rasterised every frame: 120fps fell to ~40.
//   p   — the cubic bezier's four points, flat [x0,y0 … x3,y3], in canvas units
//   len — the wire's nominal length, cum — total length of the wires before it (canvas units)
export const flowWires = new Map()

export function publishWire(id, path, timing) {
  const p = path.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number)
  if (p.length !== 8) return undefined
  const wire = { p, ...timing }
  flowWires.set(id, wire)
  return () => { if (flowWires.get(id) === wire) flowWires.delete(id) }
}
