import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { C, FONT } from './tokens'

// The two formats Orion reads, shown one after the other: songs written out, then Spotify links.
const EXAMPLES = [
  ['Daft Punk – One More Time', 'ODESZA – Say My Name'],
  ['https://open.spotify.com/track/0DiWol3AO6WpXZgp0goxAV', 'https://open.spotify.com/track/1LeItUMezKA1HdCHxYICed'],
]
const TICK_MS = 30
const LINE_TICKS = 24   // ~0.7s to write a line, whatever its length
const GAP_TICKS = 8     // beat between the two lines
const HOLD_TICKS = 62   // ~1.9s to read the finished pair
const FADE_TICKS = 12
const ROUND_TICKS = LINE_TICKS * 2 + GAP_TICKS + HOLD_TICKS + FADE_TICKS

// Example text that writes itself in the empty box. Decoration only: the box's label says the same in words.
// With reduced motion it's a still example of each format.
function PhantomText() {
  const [still] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (still) return undefined
    const t = setInterval(() => setTick((n) => (n + 1) % (ROUND_TICKS * EXAMPLES.length)), TICK_MS)
    return () => clearInterval(t)
  }, [still])

  let lines = [EXAMPLES[0][0], EXAMPLES[1][0]]
  let fading = false
  if (!still) {
    const at = tick % ROUND_TICKS
    const written = (text, from) => text.slice(0, Math.ceil(text.length * Math.min(1, Math.max(0, (at - from) / LINE_TICKS))))
    const pair = EXAMPLES[Math.floor(tick / ROUND_TICKS)]
    lines = [written(pair[0], 0), written(pair[1], LINE_TICKS + GAP_TICKS)]
    fading = at >= ROUND_TICKS - FADE_TICKS
  }
  return (
    <div aria-hidden style={{
      position: 'absolute', inset: 0, padding: 13, pointerEvents: 'none', overflow: 'hidden',
      fontFamily: FONT, fontSize: 14, lineHeight: '21px', color: '#989898', whiteSpace: 'pre', textOverflow: 'ellipsis',
      opacity: fading ? 0 : 1, transition: fading ? `opacity ${FADE_TICKS * TICK_MS}ms ease` : 'none',
    }}>
      {lines.map((l, i) => <div key={i} style={{ height: 21, overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</div>)}
    </div>
  )
}

// Consecutive lines with the same flag, joined, so a 500-song paste is a handful of blocks rather than 500.
function toRuns(text, flagged) {
  const runs = []
  text.split('\n').forEach((line, i) => {
    const bad = flagged.has(i)
    const last = runs[runs.length - 1]
    if (last && !bad && !last.bad) last.lines.push(line)
    else runs.push({ bad, start: i, lines: [line] })
  })
  return runs
}

// The tracklist box. A textarea can't style single lines, so an invisible copy of the text sits behind it with the
// same wrapping and scroll position, and the lines in `flagged` (0-based) get an amber band there.
// ref.showLine(i) scrolls to a line and selects it, ready to be retyped.
const TracklistField = forwardRef(function TracklistField({ value, onChange, flagged, height, ...rest }, ref) {
  const box = useRef(null)
  const copy = useRef(null)

  // Match the textarea's inner width (its scrollbar takes room once the list is long) and scroll position.
  const sync = () => {
    if (!box.current || !copy.current) return // the observer can fire once more as the screen closes
    copy.current.style.width = `${box.current.clientWidth}px`
    copy.current.style.transform = `translateY(${-box.current.scrollTop}px)`
  }
  useLayoutEffect(sync)
  useEffect(() => {
    const seen = new ResizeObserver(sync)
    seen.observe(box.current)
    return () => seen.disconnect()
  }, [])

  useImperativeHandle(ref, () => ({
    showLine(i) {
      const lines = value.split('\n')
      const from = lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0)
      const band = copy.current.querySelector(`[data-line="${i}"]`)
      box.current.focus({ preventScroll: true })
      box.current.setSelectionRange(from, from + lines[i].length)
      if (band) box.current.scrollTop = band.offsetTop - box.current.clientHeight / 2
    },
  }), [value])

  return (
    <div style={{ position: 'relative', height, overflow: 'hidden', borderRadius: 10 }}>
      <div aria-hidden style={{ position: 'absolute', inset: 1, overflow: 'hidden', borderRadius: 9, pointerEvents: 'none' }}>
        <div ref={copy} style={{
          position: 'relative', padding: '12px 0', fontFamily: FONT, fontSize: 14, lineHeight: '21px',
          color: 'transparent', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
        }}>
          {/* The zero-width space gives an empty last line its height. */}
          {toRuns(value, flagged).map(({ bad, start, lines }) => (
            <div key={start} data-line={bad ? start : undefined} style={{
              padding: '0 12px',
              ...(bad ? { background: 'rgba(224,163,62,0.22)', boxShadow: `inset 3px 0 0 ${C.amber}` } : {}),
            }}>
              {`${lines.join('\n')}\u200b`}
            </div>
          ))}
        </div>
      </div>
      {!value && <PhantomText />}
      <textarea
        {...rest}
        ref={box}
        className="drift-scrollbar drift-field"
        value={value}
        onChange={onChange}
        onScroll={sync}
        // Keep the browser out of this field. Left to its defaults, autofill/history can drop stray,
        // unrelated text in here (e.g. "Convert liters to gallons…"), which then imports as a bogus
        // line and surfaces in the loading card's current-track readout. The paste box only ever
        // wants exactly what the user pastes — no autocomplete, autocorrect, autocap, or spellcheck.
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        style={{ position: 'relative', display: 'block', height: '100%', lineHeight: '21px' }}
      />
    </div>
  )
})

export default TracklistField
