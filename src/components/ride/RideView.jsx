import { forwardRef, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { usePushKey } from '../../lib/usePushKey'
import { C, FONT, ON_ACCENT, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM } from '../import/tokens'
import { createScene, RETURN } from './scene'
import { createPlayer } from './player'

// The ride (2027-01-01): your set from behind a comet, 30 seconds of music per wire. Opens from the constellation,
// flies in, and pulls back out to it at the end or on close. Covers the whole window; Orion waits underneath.
// songs: [{ id, name, artist, art, color, x, y, track }] in set order, x/y as the map lays them out.

const FADE = 0.45
const MUTED = '#9A9A9A', FLOATING = '#B9BCC8' // second-line text on the bar, and over open space
const PLAY = 'M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.400l-11-6.8A.8.8 0 0 0 8 5.2z'
const PAUSE = 'M7 5h3.4v14H7zM13.6 5H17v14h-3.4z'
const NEXT = 'M6 5.6v12.8a.7.7 0 0 0 1.1.6l8.9-6.300a.8.8 0 0 0 0-1.300L7.100 5a.7.7 0 0 0-1.100.6zM17 5h2.200v14H17z'
const Icon = ({ d, flip, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: 'block', transform: flip ? 'scaleX(-1)' : undefined }}><path d={d} /></svg>
)

function Key({ label, on = false, disabled = false, onClick, size = 44, children }) {
  const { scale, sunk, hover, handlers } = usePushKey(on, { disabled })
  return (
    <motion.button
      type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} {...handlers}
      style={{
        scale, width: size, height: size, padding: 0, border: 0, borderRadius: '50%', flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.35 : 1,
        background: on ? C.accent1 : PF_MODULE, color: on ? ON_ACCENT : hover ? C.accent1 : C.iconPrimary,
        boxShadow: sunk ? PF_SHADOW_RECESSED_SM : PF_SHADOW_RAISED_SM,
      }}
    >{children}</motion.button>
  )
}

// Shows once you've taken the camera: the way back to letting it drive.
const AutoCameraKey = forwardRef(function AutoCameraKey({ onClick }, ref) {
  const { scale, sunk, handlers } = usePushKey(false)
  return (
    <motion.button
      ref={ref} type="button" onClick={onClick} {...handlers} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
      style={{
        scale, pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 9, height: 42, padding: '0 20px 0 16px', border: 0, borderRadius: 100, cursor: 'pointer',
        background: PF_MODULE, color: C.accent1, fontFamily: FONT, fontSize: 14, fontWeight: 600, boxShadow: sunk ? PF_SHADOW_RECESSED_SM : PF_SHADOW_RAISED_SM,
      }}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.600-5.900M4 4v4.500h4.500" /><circle cx="12" cy="12" r="1.800" fill="currentColor" stroke="none" /></svg>
      Auto camera
    </motion.button>
  )
})

const line = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

export default function RideView({ songs, onCover, onClose }) {
  const host = useRef(null), dialog = useRef(null), tag = useRef(null), clock = useRef(null), player = useRef(null), view = useRef(null)
  const [, redraw] = useState(0)
  const [stage, setStage] = useState('open') // open → ride → return → gone
  const [hint, setHint] = useState(true)
  const [free, setFree] = useState(false) // you have the camera
  const [broken, setBroken] = useState(false)
  const reduce = useReducedMotion()
  const stageRef = useRef(stage); stageRef.current = stage
  const cb = useRef({}); cb.current = { onCover, onClose }

  useEffect(() => {
    const p = player.current = createPlayer(songs, () => { redraw((n) => n + 1); if (p.st.done) setStage('return') })
    const canvas = host.current.appendChild(document.createElement('canvas'))
    canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;cursor:grab'
    let scene = null
    try {
      scene = view.current = createScene(canvas, songs, {
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        live: () => ({ riding: stageRef.current === 'ride', song: p.st.song, p: p.progress(), playing: p.st.playing, analyser: p.analyser, time: p.time() }),
        onFree: (on) => { setFree(on); setHint(false) },
        onFrame: ({ x, y, r, side, show }) => {
          p.tick()
          const el = tag.current
          if (el) {
            el.style.opacity = show
            if (show) { el.style.transform = `translate(${x + side * (r + 24)}px, ${y}px) translate(${side < 0 ? -100 : 0}%, -50%)`; el.style.textAlign = side < 0 ? 'right' : 'left' }
          }
          if (clock.current) clock.current.textContent = `0:${String(Math.ceil(p.left())).padStart(2, '0')}`
        },
      })
      p.play()
    } catch (e) { console.error('[drift] ride failed to start:', e); setBroken(true) }
    const t = setTimeout(() => { setStage((s) => (s === 'open' ? 'ride' : s)); cb.current.onCover(true) }, FADE * 1000)
    return () => { clearTimeout(t); p.dispose(); scene?.dispose(); canvas.remove() }
  }, [songs])

  // Orion underneath can't be tabbed into or clicked while this covers it.
  useEffect(() => {
    const root = document.getElementById('root'), back = document.activeElement
    root.inert = true; dialog.current.focus()
    return () => { root.inert = false; back?.focus?.({ preventScroll: true, focusVisible: false }) }
  }, [])

  useEffect(() => { const t = setTimeout(() => setHint(false), 10000); return () => clearTimeout(t) }, [])
  useEffect(() => {
    if (stage !== 'return') return
    cb.current.onCover(false) // give the map's own sky the flight home to come back
    const t = setTimeout(() => setStage('gone'), reduce ? 0 : RETURN * 1000)
    return () => clearTimeout(t)
  }, [stage, reduce])
  useEffect(() => { if (stage === 'gone') { const t = setTimeout(() => cb.current.onClose(), FADE * 1000); return () => clearTimeout(t) } }, [stage])

  const p = player.current, st = p?.st ?? { song: 0, playing: false }
  const leave = () => { if (broken) return setStage('gone'); player.current.pause(); setStage('return') }
  const toggle = () => (player.current.st.playing ? player.current.pause() : player.current.play())
  // Caught before Orion's own shortcuts: undo, or Escape closing the deck, mustn't fire on the map underneath.
  useEffect(() => {
    const onKey = (e) => {
      e.stopPropagation()
      if (stageRef.current === 'return' || stageRef.current === 'gone') return
      const at = player.current.st.song
      if (e.key === 'Escape') leave()
      else if (e.key === 'ArrowRight') player.current.go(at + 1)
      else if (e.key === 'ArrowLeft') player.current.go(at - 1)
      else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggle() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const now = songs[st.song], next = songs[st.song + 1], silent = p?.isSilent(st.song)
  return createPortal(
    <motion.div
      ref={dialog} role="dialog" aria-modal="true" aria-label="Ride your set" tabIndex={-1}
      initial={{ opacity: 0 }} animate={{ opacity: stage === 'gone' ? 0 : 1 }} transition={{ duration: FADE }}
      style={{ position: 'fixed', inset: 0, zIndex: 70, overflow: 'hidden', outline: 'none', background: '#030308', fontFamily: FONT, color: C.textPrimary }}
    >
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {broken && <p style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', margin: 0, fontSize: 15 }}>This browser couldn't start the 3D view.</p>}
      <div ref={tag} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, pointerEvents: 'none', maxWidth: 240, textShadow: '0 1px 10px #000, 0 0 3px #000' }}>
        {next && (
          <>
            <div style={{ fontSize: 12, color: FLOATING }}>Next, in <span ref={clock} style={{ fontVariantNumeric: 'tabular-nums' }} /></div>
            <div style={{ ...line, fontSize: 15, fontWeight: 600, marginTop: 2 }}>{next.name}</div>
            <div style={{ ...line, fontSize: 13, color: FLOATING, marginTop: 1 }}>{next.artist}</div>
          </>
        )}
      </div>
      <AnimatePresence>
        {(stage === 'ride' || broken) && stage !== 'gone' && (
          <motion.div
            initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 30, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, pointerEvents: 'none' }}
          >
            <AnimatePresence mode="popLayout">
              {free && <AutoCameraKey key="auto" onClick={() => { view.current.follow(); dialog.current.focus() }} />}
              {hint && !broken && (
                <motion.div key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 3.6 } }} exit={{ opacity: 0 }} style={{ fontSize: 13, color: FLOATING, textShadow: '0 0 6px #000' }}>
                  Drag to look around, scroll to move closer or back
                </motion.div>
              )}
            </AnimatePresence>
            <div style={{
              pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 12, boxSizing: 'border-box',
              width: 'min(500px, calc(100vw - 32px))', padding: '12px 14px', borderRadius: 100, background: PF_MODULE, boxShadow: PF_SHADOW_RAISED,
            }}>
              {now.art
                ? <img src={now.art} alt="" width={48} height={48} style={{ borderRadius: '50%', flexShrink: 0 }} />
                : <span style={{ width: 48, height: 48, borderRadius: '50%', flexShrink: 0, background: now.color }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ ...line, fontSize: 15, fontWeight: 600 }}>{now.name}</div>
                <div style={{ ...line, fontSize: 13, color: silent ? C.amber : MUTED, marginTop: 2 }}>{silent ? 'No preview for this song' : now.artist}</div>
              </div>
              {window.innerWidth > 520 && <Key label="Previous song" disabled={!st.song} onClick={() => player.current.go(st.song - 1)}><Icon d={NEXT} flip /></Key>}
              <Key label={st.playing ? 'Pause' : 'Play'} on={st.playing} size={50} onClick={toggle}><Icon d={st.playing ? PAUSE : PLAY} size={21} /></Key>
              <Key label="Next song" disabled={!next} onClick={() => player.current.go(st.song + 1)}><Icon d={NEXT} /></Key>
              <Key label="Back to the map" onClick={leave}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
              </Key>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>,
    document.body,
  )
}
