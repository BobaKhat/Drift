import { useEffect } from 'react'

// Smooth zoom for mouse wheels. A trackpad streams tiny deltas every frame, but a wheel sends one big step
// per notch and React Flow applies each instantly, so the map (and the Flow-mode stars behind it) lurches.
// This holds a notch back and replays it as a run of small wheel events over the next few frames. Replaying
// events, rather than animating the viewport ourselves, keeps React Flow's own cursor anchoring, zoom limits,
// pan clamp and move start/end bracket exactly as they are; its zoom is exponential in delta, so the pieces
// multiply out to the same final zoom.
const GLIDE_S = 0.085    // time constant: ~two thirds of a notch lands in this long, all of it in ~4x
const MAX_PENDING = 1200 // px of delta that can queue up, so a hard spin doesn't coast forever

const replayed = new WeakSet()

// Notched wheel, or a smooth source? Browsers don't say, so go by each platform's fingerprint. Guessing
// "wheel" for a trackpad only adds a slight ease; its two-axis, integer deltas normally pass straight through.
function isNotched(e, gapMs) {
  if (e.deltaX !== 0 || e.deltaY === 0) return false
  if (e.deltaMode !== 0) return true                                        // Firefox: lines, not pixels
  const wd = Math.abs(e.wheelDeltaY || 0), dy = Math.abs(e.deltaY)
  if (wd && wd % 120 === 0 && Math.abs(wd - dy * 3) > 1) return true         // Chrome/Edge: 120 per notch
  if (!Number.isInteger(dy) && gapMs > 12) return true                      // macOS mice: 4.0002…, accelerated
  return dy >= 40 && gapMs > 30                                             // a big step out of nowhere
}

export function useSmoothWheelZoom(wrapperRef) {
  useEffect(() => {
    const root = wrapperRef.current
    if (!root) return undefined
    let pending = 0, raf = 0, last = 0, lastEvent = 0, at = null, gliding = false

    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      let d = pending * (1 - Math.exp(-dt / GLIDE_S))
      if (Math.abs(pending) < 0.5) d = pending
      pending -= d
      const pane = root.querySelector('.react-flow__pane')
      if (pane && d) {
        const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, view: window, deltaY: d, deltaMode: 0, ...at })
        replayed.add(ev); pane.dispatchEvent(ev)
      }
      if (pane && pending) raf = requestAnimationFrame(step)
      else { pending = 0; gliding = false }
    }

    const onWheel = (e) => {
      if (replayed.has(e)) return
      const gap = e.timeStamp - lastEvent; lastEvent = e.timeStamp
      // Pinch / ctrl-zoom is already smooth; panels floating over the map keep their own scrolling.
      if (e.ctrlKey || !e.target.closest?.('.react-flow__renderer') || e.target.closest('.nowheel')) return
      if (!isNotched(e, gap)) return
      e.preventDefault(); e.stopPropagation()
      const dy = e.deltaY * (e.deltaMode === 1 ? 25 : e.deltaMode === 2 ? 500 : 1) // to px, at React Flow's own rates
      if (pending * dy < 0) pending = 0 // reversing direction answers immediately
      pending = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, pending + dy))
      at = { clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY }
      if (!gliding) { gliding = true; last = performance.now(); raf = requestAnimationFrame(step) }
    }

    root.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => { root.removeEventListener('wheel', onWheel, { capture: true }); cancelAnimationFrame(raf) }
  }, [wrapperRef])
}
