// A true spectrum reading for the deck's dot meter: how many of `rows` dots each column lights, bass first.
//
// Works the way a studio spectrum analyser does:
//  - Columns are equal steps in PITCH (a third of an octave or so each), and a column's reading is the total sound
//    power between its two edges, so nothing is skipped or counted twice.
//  - Rows are equal steps in decibels, the way loudness is heard.
//  - Every column shares ONE scale, so a taller column really is stronger than a shorter one. The scale's top follows
//    the loudest recent moment, so quiet and loud recordings both fill the panel, but it never touches their shape.
//  - Music naturally gets weaker as it gets higher. TILT_DB levels that out, as analysers do by default; without it
//    the treble columns would look dead on every song.

const LO_HZ = 40
const HI_HZ = 14000
const TILT_DB = 1         // per octave, on a column's total power: a 4 dB/octave slope in analyser terms (3 to 4.5 is usual)
const ROW_DB = 5          // loudness between one dot and the next
const TOP_FALL_DB_S = 3   // how quickly the top of the scale comes back down after a loud moment
const TOP_MIN_DB = -45    // below this the scale stops following, so faint hiss isn't blown up to look like music
const ATTACK_S = 0.01
const RELEASE_S = 0.12
const STICKY = 0.6        // rows a level must move before its dot changes, so none flicker on a boundary

// Reads the sound power in each column, in dB. `fast` is a short FFT that keeps up with quick sounds; `fine` is a long
// one that can tell low notes apart. Columns too narrow for the fast one use the fine one.
export function createBandReader(columns) {
  const edge = (i) => LO_HZ * (HI_HZ / LO_HZ) ** (i / columns)
  const tilt = Array.from({ length: columns }, (_, c) => TILT_DB * Math.log2(Math.sqrt(edge(c) * edge(c + 1)) / 1000))
  const out = new Float32Array(columns)
  const power = new Map() // analyser → this frame's power per FFT bin

  const load = (analyser) => {
    let p = power.get(analyser)
    if (!p) {
      p = { db: new Float32Array(analyser.frequencyBinCount), sum: new Float64Array(analyser.frequencyBinCount + 1) }
      power.set(analyser, p)
    }
    analyser.getFloatFrequencyData(p.db)
    // Running total, so the power between any two frequencies is one subtraction.
    for (let k = 0; k < p.db.length; k++) p.sum[k + 1] = p.sum[k] + 10 ** (p.db[k] / 10)
    return p
  }
  // Total power below `hz`. Bin k is centred on k × width and spans half a bin either side; a part-covered bin counts
  // in proportion.
  const below = (p, width, hz) => {
    const x = Math.min(p.db.length, Math.max(0, hz / width + 0.5))
    const k = Math.min(p.db.length - 1, Math.floor(x))
    return p.sum[k] + (p.sum[k + 1] - p.sum[k]) * (x - k)
  }

  return (fast, fine) => {
    const fastWidth = fast.context.sampleRate / fast.fftSize
    const fineWidth = fine.context.sampleRate / fine.fftSize
    const f = load(fast)
    const n = fine === fast ? f : load(fine)
    for (let c = 0; c < columns; c++) {
      const lo = edge(c)
      const hi = edge(c + 1)
      const useFine = hi - lo < 4 * fastWidth
      const total = useFine ? below(n, fineWidth, hi) - below(n, fineWidth, lo) : below(f, fastWidth, hi) - below(f, fastWidth, lo)
      out[c] = 10 * Math.log10(Math.max(1e-12, total)) + tilt[c]
    }
    return out
  }
}

export function createSpectrumMeter(columns, rows) {
  const read = createBandReader(columns)
  const levels = new Float32Array(columns) // in rows
  const lit = new Uint8Array(columns)
  let top = TOP_MIN_DB

  // Advance by dt seconds and return the lit-dot counts. Pass nothing while no song is playing and it falls to zero.
  return (dt, fast, fine) => {
    const db = fast ? read(fast, fine ?? fast) : null
    if (db) top = Math.max(TOP_MIN_DB, top - TOP_FALL_DB_S * dt, ...db)
    const up = 1 - Math.exp(-dt / ATTACK_S)
    const down = 1 - Math.exp(-dt / RELEASE_S)
    for (let c = 0; c < columns; c++) {
      const target = db ? Math.min(rows, Math.max(0, rows + (db[c] - top) / ROW_DB)) : 0
      levels[c] += (target - levels[c]) * (target > levels[c] ? up : down)
      if (Math.abs(levels[c] - lit[c]) > STICKY) lit[c] = Math.round(levels[c])
    }
    return lit
  }
}
