// Precompute the Deck's RESTING figures for the demo library. For each demo track with a reachable preview:
// decode it, take the two loudest 4-second windows, run the loudest through the eigenmode drive at the
// REST params (see chladniPlate.js), and store the top-mode distribution. Near-duplicate figures (cosine
// > SIM) are diversified by switching one track to its 2nd-loudest window; if that still collides it is
// dropped so the Deck falls back to the shape-picker. Tracks with no reachable preview get no entry (they
// also fall back). Output: src/data/restingFigures.json.
//
//   npm run precompute:resting
//
// Changing the REST params in chladniPlate.js (sharpen / top / order bias) changes every song's resting
// identity, so re-run this after any such change.
import fs from 'fs'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import path from 'path'
import {
  MODES, MODE_COUNT, N_MUSIC, F_REF, TILT, REST_SHARPEN, REST_TOPK, REST_ORDER_BIAS,
} from '../src/components/chladniPlate.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(ROOT, 'src/data/demoLibrary.json')
const OUT = path.join(ROOT, 'src/data/restingFigures.json')
const FS = 44100, N = 4096, HOP = 4096
const SIM = 0.999   // "near-duplicate" threshold for the window-swap / fallback resolution
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'

const db = JSON.parse(fs.readFileSync(LIB, 'utf8'))
const seen = new Set()
const tracks = db.playlists.flatMap(p => p.tracks || []).filter(t => t.preview_url)
  .filter(t => { const k = t.name + '|' + t.artist; if (seen.has(k)) return false; seen.add(k); return true })
console.error(`${tracks.length} unique demo tracks with a preview URL`)

function goertzel(x, off, f) {
  const w = 2 * Math.PI * f / FS, cw = Math.cos(w), sw = Math.sin(w), c = 2 * cw
  let s1 = 0, s2 = 0
  for (let n = 0; n < N; n++) { const win = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (N - 1)); const s0 = x[off + n] * win + c * s1 - s2; s2 = s1; s1 = s0 }
  const re = s1 - s2 * cw, im = s2 * sw; return Math.sqrt(re * re + im * im) * (2 / N)
}
function ffmpegDecode(buf) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', String(FS), '-f', 'f32le', 'pipe:1'])
    const chunks = []; ff.stdout.on('data', d => chunks.push(d)); ff.on('error', reject)
    ff.on('close', c => c === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('ffmpeg ' + c)))
    ff.stdin.on('error', () => {}); ff.stdin.end(buf)
  })
}
async function fetchBuf(url, tries = 3) {
  for (let a = 0; a < tries; a++) { try { const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA } }); if (r.ok) return Buffer.from(await r.arrayBuffer()) } catch {} ; await new Promise(r => setTimeout(r, 300 * (a + 1))) }
  return null
}
// raw per-mode energies for the loudest and 2nd-loudest (non-overlapping) 4s windows
function windows(x) {
  const frames = []
  for (let off = 0; off + N <= x.length; off += HOP) {
    const mags = new Float64Array(N_MUSIC); let loud = 0
    for (let i = 0; i < N_MUSIC; i++) { const m = goertzel(x, off, MODES[i].freq); mags[i] = m; loud += m }
    frames.push({ mags, loud })
  }
  if (!frames.length) return null
  const F = frames.length, win = Math.max(1, Math.round(4 * FS / HOP))
  const pre = [0]; for (let i = 0; i < F; i++) pre.push(pre[i] + frames[i].loud)
  const winSum = (s) => pre[Math.min(s + win, F)] - pre[s]
  let b1 = 0, v1 = -1; for (let s = 0; s + win <= F; s++) { const v = winSum(s); if (v > v1) { v1 = v; b1 = s } }
  let b2 = -1, v2 = -1; for (let s = 0; s + win <= F; s++) { if (s + win <= b1 || s >= b1 + win) { const v = winSum(s); if (v > v2) { v2 = v; b2 = s } } }
  const avg = (start) => { if (start < 0) return null; const a = new Float64Array(N_MUSIC); for (let s = start; s < Math.min(start + win, F); s++) for (let i = 0; i < N_MUSIC; i++) a[i] += frames[s].mags[i] / win; return a }
  return { loud1: avg(b1), loud2: avg(b2) }
}
// REST drive → { shares:[[modeIdx, share]…], vec:dense }
function drive(raw) {
  if (!raw) return null
  const rawAmp = new Float64Array(MODE_COUNT)
  for (let i = 0; i < N_MUSIC; i++) { const r = raw[i] * Math.pow(MODES[i].freq / F_REF, TILT); rawAmp[i] = Math.pow(r, REST_SHARPEN) / (1 + REST_ORDER_BIAS * (MODES[i].n + MODES[i].m)) }
  const cut = [...rawAmp].sort((a, b) => b - a)[REST_TOPK - 1]
  let sum = 0; for (let i = 0; i < MODE_COUNT; i++) { if (rawAmp[i] >= cut && rawAmp[i] > 0) sum += rawAmp[i]; else rawAmp[i] = 0 }
  if (sum <= 0) return null
  const vec = new Float64Array(MODE_COUNT), shares = []
  for (let i = 0; i < MODE_COUNT; i++) if (rawAmp[i] > 0) { vec[i] = rawAmp[i] / sum; shares.push([i, +(rawAmp[i] / sum).toFixed(4)]) }
  shares.sort((a, b) => b[1] - a[1])
  return { shares, vec }
}
function cos(a, b) { let d = 0, na = 0, nb = 0; for (let i = 0; i < MODE_COUNT; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] } return d / (Math.sqrt(na * nb) || 1) }

// —— decode + window-energy for every reachable track (concurrency 6)
const cache = {}
let idx = 0, ok = 0, fail = 0
async function worker() {
  while (idx < tracks.length) {
    const t = tracks[idx++]; const key = t.name + '|' + t.artist
    try { const buf = await fetchBuf(t.preview_url); if (!buf) { fail++; continue }
      const pcm = await ffmpegDecode(buf); const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
      const w = windows(x); if (w) { cache[key] = w; ok++ } else fail++
    } catch { fail++ }
    if ((ok + fail) % 25 === 0) console.error(`  decoded ${ok + fail}/${tracks.length} (ok ${ok})`)
  }
}
await Promise.all(Array.from({ length: 6 }, worker))
console.error(`decoded ${ok}, unreachable ${fail}`)

// —— drive the loudest window, then resolve near-duplicates
const keys = Object.keys(cache)
const kept = []        // { key, vec }
const out = {}
let swapped = 0, dropped = 0
for (const key of keys) {
  let d = drive(cache[key].loud1)
  if (!d) { continue }
  let collides = kept.find(k => cos(k.vec, d.vec) > SIM)
  if (collides) {              // try the 2nd-loudest window
    const d2 = drive(cache[key].loud2)
    if (d2 && !kept.find(k => cos(k.vec, d2.vec) > SIM)) { d = d2; swapped++ }
    else { dropped++; continue }   // still a near-duplicate → no profile → Deck uses the shape-picker
  }
  kept.push({ key, vec: d.vec }); out[key] = d.shares
}

fs.writeFileSync(OUT, JSON.stringify(out))

// —— report
const nm = (i) => `(${MODES[i].n},${MODES[i].m})`
const dom = {}; for (const k in out) dom[nm(out[k][0][0])] = (dom[nm(out[k][0][0])] || 0) + 1
const vecs = Object.values(out).map(sh => { const a = new Float64Array(MODE_COUNT); for (const [i, s] of sh) a[i] = s; return a })
let p98 = 0, p99 = 0, p999 = 0
for (let i = 0; i < vecs.length; i++) for (let j = i + 1; j < vecs.length; j++) { const c = cos(vecs[i], vecs[j]); if (c > 0.98) p98++; if (c > 0.99) p99++; if (c > 0.999) p999++ }
console.error(`\n=== ${Object.keys(out).length} resting figures (sharpen ${REST_SHARPEN} / top ${REST_TOPK} / bias ${REST_ORDER_BIAS}) ===`)
console.error('dominant mode:', Object.entries(dom).sort((a, b) => b[1] - a[1]).map(([m, c]) => `${m}:${c}`).join('  '))
console.error(`near-duplicates resolved: ${swapped} via 2nd window, ${dropped} dropped to shape-picker`)
console.error(`residual pairs — >0.98: ${p98}, >0.99: ${p99}, >0.999: ${p999}`)
console.error(`wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)}KB)`)
