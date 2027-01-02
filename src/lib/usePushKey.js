import { useEffect, useRef, useState } from 'react'
import { animate, useMotionValue, useReducedMotion } from 'framer-motion'

// The motion every small key shares: hover bounces it up, a press goes straight in with no spring, and it comes
// straight back out. Keys that can stay active (rail, deck play, compass chevron, playlist dots) pass that state
// as `on` and stay in with it; momentary ones (zoom, recenter, minimize, close) pass false and are only in while pressed.
//
// Returns a `scale` motion value for `style`, so the component's own rest/hover variants stay free to drive its
// glyph. Spread `handlers` on the key, and swap raised → recessed shadow on `sunk`.
export const PUSH_IN = { duration: 0.08, ease: 'easeOut' }
export const PUSH_OUT = { duration: 0.16, ease: 'easeOut' }
export const PUSH_SCALE = 0.95
const HOVER_SPRING = { type: 'spring', stiffness: 500, damping: 15, mass: 0.6 } // the app's "clicky" spring
const PRESS_MIN_MS = 160 // a quick tap still holds in this long, so it reads as a press

export function usePushKey(on, { hoverScale = 1.1, disabled = false } = {}) {
  const reduce = useReducedMotion()
  const [hover, setHover] = useState(false)
  // Hover growth, separate from `hover`: a press ends it until the pointer leaves and returns. Otherwise
  // switching a key off would bounce it up to hover size under a pointer that never left.
  const [grow, setGrow] = useState(false)
  const [pressed, setPressed] = useState(false)
  const downAt = useRef(0)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])

  const sunk = !disabled && (on || pressed)
  const target = reduce || disabled ? 1 : sunk ? PUSH_SCALE : grow ? hoverScale : 1
  const scale = useMotionValue(target)
  const wasSunk = useRef(sunk)
  useEffect(() => {
    const transition = reduce ? { duration: 0 } : sunk ? PUSH_IN : wasSunk.current ? PUSH_OUT : HOVER_SPRING
    wasSunk.current = sunk
    const run = animate(scale, target, transition)
    return () => run.stop()
  }, [target, sunk, reduce, scale])

  const release = () => {
    clearTimeout(timer.current)
    const held = performance.now() - downAt.current
    timer.current = setTimeout(() => setPressed(false), Math.max(0, PRESS_MIN_MS - held))
  }
  const handlers = {
    onPointerEnter: () => { setHover(true); if (!sunk) setGrow(true) },
    onPointerLeave: () => { setHover(false); setGrow(false); if (pressed) release() },
    onPointerDown: () => {
      clearTimeout(timer.current)
      downAt.current = performance.now()
      setPressed(true)
      setGrow(false)
    },
    onPointerUp: release,
    onPointerCancel: release,
  }
  return { scale, sunk, hover, grow, handlers }
}
