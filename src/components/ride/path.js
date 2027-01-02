import * as THREE from 'three'

// The road through a set, shaped by the map: where a song sits there is where its star sits here, left/right and up/down, so
// brighter swings right, darker left, more intense climbs and calmer dives (with the Vibe preset). Depth only adds a little each
// song, enough that the road never runs into itself. Every wire lasts one song, so a big change of feeling is a faster stretch.
// Seen straight on from far away it is exactly the flat constellation.
export const R = 36         // star radius
const WRAP = R * 2.3, LOOP = R * 2.6 // the road rounds a star this far from its centre, like a slingshot; a full about-turn adds LOOP
const SPAN_X = 1700, SPAN_Y = 1050 // how far the set may reach either side of its middle
const DEEPER = 300          // depth each song adds
const SHORTEST = 700        // no wire is shorter than this, even between two songs in the same spot
const WIDE = 0.16           // how wide the road swings out of one turn and into the next, as a share of the wire
const STEP = 11           // distance between the points the road is drawn through
const LEAD = 140            // straight run-up before the first star

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const Y = V(0, 1, 0)
const across = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis)) // the part of v at right angles to axis

export function buildPath(songs) {
  const n = songs.length
  const mid = (k) => (Math.min(...songs.map((s) => s[k])) + Math.max(...songs.map((s) => s[k]))) / 2
  const mx = mid('x'), my = mid('y')
  const half = (k, m) => Math.max(...songs.map((s) => Math.abs(s[k] - m)), 1)
  const fit = Math.min(SPAN_X / half('x', mx), SPAN_Y / half('y', my), 1.2) // capped, so a set that barely moves isn't blown up into a wild one
  let z = 0
  const stars = songs.map((s, i) => {
    const x = (s.x - mx) * fit, y = (my - s.y) * fit
    if (i) { const p = songs[i - 1], flat = Math.hypot((s.x - p.x) * fit, (s.y - p.y) * fit); z -= Math.max(DEEPER, Math.sqrt(Math.max(0, SHORTEST ** 2 - flat ** 2))) }
    return V(x, y, z)
  })
  const ways = stars.slice(1).map((s, i) => s.clone().sub(stars[i]).normalize()) // heading of each wire
  const into = (i) => ways[i - 1] ?? ways[0] ?? V(0, 0, -1), outOf = (i) => ways[i] ?? into(i)

  // Control points: round each star on the outside of its turn, then swing wide across the gap to the next.
  const ctrl = [], apex = []
  stars.forEach((s, i) => {
    const a = into(i), b = outOf(i), turn = a.angleTo(b)
    const axis = a.clone().cross(b)
    if (axis.length() < 0.2) { axis.copy(across(Y, a)); if (axis.length() < 0.1) axis.set(1, 0, 0); if (i % 2) axis.negate() } // straight on, or straight back
    axis.normalize()
    const out = axis.clone().cross(a).negate().normalize(), steps = turn < 0.2 ? 0 : 2 * Math.ceil(turn / 1.2)
    for (let k = 0; k <= steps; k++) {
      if (k === steps / 2) apex.push(ctrl.length)
      ctrl.push(s.clone().addScaledVector(out.clone().applyAxisAngle(axis, steps ? (turn * k) / steps : 0), WRAP + LOOP * (turn / Math.PI)))
    }
    if (i === n - 1) return
    const next = stars[i + 1], L = s.distanceTo(next), c = outOf(i + 1)
    ctrl.push(s.clone().lerp(next, 0.33).addScaledVector(across(a, b), L * WIDE), s.clone().lerp(next, 0.67).addScaledVector(across(c, b), -L * WIDE))
  })
  const heading = into(n - 1)
  ctrl.push(ctrl.at(-1).clone().addScaledVector(heading, 600)) // one point past the last star, so its final lap starts smoothly
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal')
  const flatCurve = n > 1 ? new THREE.CatmullRomCurve3(stars, false, 'centripetal') : null

  const pts = [], flat = [], owner = [] // owner = the song whose wire a point belongs to
  const first = curve.getTangent(apex[0] / (ctrl.length - 1)), start = ctrl[apex[0]]
  for (let i = 0; i < 20; i++) { pts.push(start.clone().addScaledVector(first, -LEAD * (1 - i / 20))); flat.push(stars[0]); owner.push(0) }
  const marks = [] // index in pts where each song's stretch begins
  for (let i = 0; i < n - 1; i++) {
    marks.push(pts.length)
    // Evenly spaced along the wire, so the smoothing below treats every part of it alike.
    const fine = [], run = [0], count = (apex[i + 1] - apex[i]) * 48
    for (let k = 0; k <= count; k++) { fine.push(curve.getPoint((apex[i] + k / 48) / (ctrl.length - 1))); if (k) run.push(run[k - 1] + fine[k].distanceTo(fine[k - 1])) }
    const steps = Math.round(run[count] / STEP)
    for (let k = 0, j = 0; k < steps; k++) {
      const d = (run[count] * k) / steps
      while (run[j + 1] < d) j++
      pts.push(fine[j].clone().lerp(fine[j + 1], (d - run[j]) / (run[j + 1] - run[j] || 1)))
      flat.push(flatCurve.getPoint((i + k / steps) / (n - 1))); owner.push(i)
    }
  }
  // Iron out the points where one curve hands over to the next, easing off towards both ends of the road.
  for (let pass = 0; pass < 36; pass++) {
    const was = pts.map((p) => p.clone())
    for (let i = marks[0] + 1; i < pts.length - 1; i++) {
      const give = 0.5 * Math.min(1, (i - marks[0]) / 20, (pts.length - 1 - i) / 20)
      pts[i].multiplyScalar(1 - give).addScaledVector(was[i - 1], give / 2).addScaledVector(was[i + 1], give / 2)
    }
  }
  marks.push(pts.length)
  // The last song has no next star to travel to, so it is spent circling its own.
  const end = stars[n - 1], radial = ctrl[apex[n - 1]].clone().sub(end), r0 = radial.length()
  radial.normalize()
  const fwd = across(heading, radial).normalize()
  for (let k = 0; k <= 400; k++) {
    const a = (k / 400) * Math.PI * 2.2, g = Math.min(1, k / 260), r = r0 * (1 + 0.6 * g * g * (3 - 2 * g))
    pts.push(end.clone().addScaledVector(radial, Math.cos(a) * r).addScaledVector(fwd, Math.sin(a) * r)); flat.push(end); owner.push(n - 1)
  }
  const join = marks[n - 1]
  for (let pass = 0; pass < 30; pass++) for (let i = join - 14; i < join + 40; i++) pts[i].lerp(pts[i - 1].clone().add(pts[i + 1]).multiplyScalar(0.5), 0.5)

  const arc = [0]
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + pts[i].distanceTo(pts[i - 1]))
  const total = arc[arc.length - 1]
  const find = (s) => { let lo = 0, hi = arc.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arc[m] <= s) lo = m; else hi = m } return [lo, (s - arc[lo]) / (arc[hi] - arc[lo] || 1)] }
  const at = (s, out = V()) => {
    if (s <= 0) return out.copy(pts[0]).addScaledVector(pts[1].clone().sub(pts[0]).normalize(), s)
    const [i, t] = find(Math.min(s, total - 0.001))
    return out.lerpVectors(pts[i], pts[i + 1], t)
  }

  // Where the camera faces along the road. It chases the road's heading but only takes on part of its slope, so a climb rises
  // in front of you and a dive falls away, instead of every slope looking level. Yaw is chased as an angle, which keeps the
  // view upright through a straight drop and swings it the right way round a full about-turn.
  const view = [], dir = V()
  let yaw = null, pitch = 0, roll = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], ds = Math.max(0.01, a.distanceTo(b) / 2)
    dir.copy(b).sub(a).normalize()
    const level = Math.hypot(dir.x, dir.z), aim = Math.atan2(dir.x, dir.z)
    yaw ??= aim
    const turn = Math.atan2(Math.sin(aim - yaw), Math.cos(aim - yaw)) * Math.min(1, (ds / 75) * level)
    yaw += turn
    pitch += (Math.asin(Math.max(-1, Math.min(1, dir.y))) * 0.82 - pitch) * Math.min(1, ds / 90)
    roll += (Math.max(-0.3, Math.min(0.3, (-turn / ds) * 22)) - roll) * Math.min(1, ds / 90)
    view.push([yaw, pitch, roll])
  }
  const viewAt = (s) => { const [i, t] = find(Math.min(Math.max(s, 0), total - 0.001)); return view[i].map((v, k) => v + (view[i + 1][k] - v) * t) }

  // Song i, p = 0..1 of its 30 seconds → how far along the road. Slower by the stars, quicker in the open.
  const starts = marks.map((m) => arc[m])
  const travel = (i, p) => {
    const a = starts[i], b = starts[i + 1] ?? total - 2
    return a + (b - a) * (i === n - 1 ? p : p - (0.66 * Math.sin(2 * Math.PI * p)) / (2 * Math.PI))
  }
  return { stars, pts, flat, owner, arc, total, at, viewAt, travel, starts }
}
