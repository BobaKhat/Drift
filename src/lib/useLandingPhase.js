import { useEffect, useState } from 'react'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { OPEN_AFTER_MS } from './unfold'

// Where the chrome is in its entrance: 'folded' → 'opening' → 'open'. It starts opening the moment the user first
// lands on the map: loaded, with no welcome/import screen over it. It never folds again, so opening the import
// flow later doesn't replay it.
//
// The map's first second is its busiest (placing every song, reading colours off every cover), and springs that
// run through that visibly skip. So it waits for a short run of quick frames first, but never longer than
// MAX_WAIT_MS. Every caller watches the same frames, so the bars and the rail still start together.
const CALM_MS = 120
const SLOW_FRAME_MS = 25
const MAX_WAIT_MS = 1500

export function useLandingPhase() {
  const { loading, importState } = usePlaylistStore()
  const [phase, setPhase] = useState('folded')
  useEffect(() => {
    if (phase !== 'folded' || loading || importState !== null) return
    let raf, first, last, calmSince
    const tick = (now) => {
      first ??= now
      if (last === undefined || now - last > SLOW_FRAME_MS) calmSince = now
      last = now
      if (now - calmSince >= CALM_MS || now - first >= MAX_WAIT_MS) setPhase('opening')
      else raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [phase, loading, importState])
  useEffect(() => {
    if (phase !== 'opening') return
    const t = setTimeout(() => setPhase('open'), OPEN_AFTER_MS)
    return () => clearTimeout(t)
  }, [phase])
  return phase
}
