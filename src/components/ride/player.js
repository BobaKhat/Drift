import { resolvePreview } from '../../lib/preview'

// Plays a set's 30-second previews back to back for the ride, each one fetched a song ahead so there is no gap.
// Separate from audioEngine, which loads one song at a time. A song with no preview rides on a silent clock.
const LEN = 30, TUCK = 0.3 // the next song starts a hair early, over the last one's tail

export function createPlayer(songs, onChange) {
  const slots = songs.map(() => null) // { a: audio element, silent, p: resolves once one of the two is known }
  const st = { song: 0, playing: false, done: false }
  let ctx = null, analyser = null
  let run = 0, waiting = true, t0 = 0, held = 0, dead = false

  const load = (i) => {
    if (!songs[i]) return null
    if (!slots[i]) { const slot = slots[i] = { a: null, silent: false }; slot.p = attach(slot, i, false) }
    return slots[i]
  }
  async function attach(slot, i, force) {
    let url = null
    try { url = await resolvePreview(songs[i].track, { force }) } catch { /* same as having none */ }
    if (dead) return
    if (!url) { slot.a = null; slot.silent = true; return }
    const a = new Audio()
    a.crossOrigin = 'anonymous'; a.preload = 'auto'
    a.onended = () => tick()
    a.onerror = () => { // a stored link can expire: ask for a fresh one once, then ride in silence
      if (dead || slot.a !== a) return
      slot.p = force ? Promise.resolve(Object.assign(slot, { a: null, silent: true })) : attach(slot, i, true)
      if (st.song === i && st.playing) start(i, 0)
    }
    a.src = url; slot.a = a
  }

  async function start(i, from) {
    const mine = ++run, slot = load(i)
    slots.forEach((s, k) => { if (k !== i) s?.a?.pause() })
    Object.assign(st, { song: i, playing: true, done: false })
    waiting = true; held = from; onChange()
    await slot.p
    if (mine !== run || dead) return
    load(i + 1)
    const { a } = slot
    if (a) {
      if (ctx && !a.wired) { a.wired = true; ctx.createMediaElementSource(a).connect(analyser) }
      a.currentTime = from
      a.play().catch((e) => { if (e.name === 'NotAllowedError' && mine === run) { st.playing = false; onChange() } })
    }
    t0 = performance.now(); waiting = false; onChange()
  }
  const len = () => { const d = slots[st.song]?.a?.duration; return Number.isFinite(d) ? d : LEN }
  const time = () => {
    const a = slots[st.song]?.a
    return waiting ? held : a ? a.currentTime : held + (st.playing ? (performance.now() - t0) / 1000 : 0)
  }
  const progress = () => (st.done ? 1 : Math.min(1, time() / (len() - TUCK)))
  function tick() {
    if (!st.playing || waiting || progress() < 1) return
    if (st.song < songs.length - 1) start(st.song + 1, 0)
    else { pause(); st.done = true; onChange() }
  }
  function pause() { run++; held = time(); waiting = true; st.playing = false; slots[st.song]?.a?.pause(); onChange() }

  return {
    st, tick, pause, progress, time,
    isSilent: (i) => !!slots[i]?.silent,
    left: () => Math.max(0, len() - TUCK - time()),
    play() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext
        ctx = new AC(); analyser = ctx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.15 // as audioEngine
        analyser.connect(ctx.destination)
      }
      ctx.resume(); start(st.song, time())
    },
    go(i) { if (songs[i]) start(i, 0) },
    get analyser() { return analyser },
    dispose() { dead = true; run++; slots.forEach((s) => { if (s?.a) { s.a.pause(); s.a.onerror = null; s.a.removeAttribute('src') } }); ctx?.close() },
  }
}
