import { deezerTempo } from './catalog'

// Tempo, second opinion. SoundNet's BPM is right most of the time, but it can land on double the real tempo (190 for a
// 95 BPM song) or somewhere else entirely (119 for 124). Deezer has its own tempo for about a third of songs. When the two
// disagree, the song's own 30-second preview has the deciding vote: measure how strongly the audio repeats at each
// tempo. On 98 songs with a known tempo, the right one beat a wrong one 97% of the time. See settleTempo at the bottom.

const FRAME = 512 // ~46 ms at 11 kHz
const HOP = 128 // ~12 ms, fine enough to tell 2 BPM apart once several beats are compared

// Radix-2 FFT, in place.
function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k)
        const a = i + k, b = a + len / 2
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
      }
    }
  }
}

// How much new sound starts at each moment: the rise in every frequency band, added up, minus its local average.
export async function onsetEnvelope(samples) {
  const bins = FRAME / 2
  const win = Float32Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME))
  const frames = Math.max(0, Math.floor((samples.length - FRAME) / HOP))
  const env = new Float32Array(frames)
  let prev = new Float32Array(bins)
  const re = new Float32Array(FRAME), im = new Float32Array(FRAME)
  for (let f = 0; f < frames; f++) {
    if (f % 250 === 249) await new Promise((r) => setTimeout(r)) // let the map draw: this runs while songs are landing
    for (let i = 0; i < FRAME; i++) { re[i] = samples[f * HOP + i] * win[i]; im[i] = 0 }
    fft(re, im)
    const mag = new Float32Array(bins)
    let rise = 0
    for (let b = 1; b < bins; b++) {
      mag[b] = Math.log1p(100 * Math.hypot(re[b], im[b]))
      if (f && mag[b] > prev[b]) rise += mag[b] - prev[b]
    }
    env[f] = rise
    prev = mag
  }
  const out = new Float32Array(frames), R = 43
  let sum = 0
  for (let i = 0; i < Math.min(R, frames); i++) sum += env[i]
  for (let f = 0; f < frames; f++) {
    if (f + R < frames) sum += env[f + R]
    if (f - R - 1 >= 0) sum -= env[f - R - 1]
    out[f] = Math.max(0, env[f] - sum / (Math.min(frames - 1, f + R) - Math.max(0, f - R) + 1))
  }
  return out
}

// Strength of the beat at `bpm`: how alike the audio is to itself 1, 2, 3, 4 and 8 beats later (0–1).
export function beatStrength(env, fps, bpm) {
  const at = (lag) => {
    const l0 = Math.floor(lag), t = lag - l0, n = env.length - l0 - 1
    if (n < fps * 4) return 0
    let s = 0, e = 0, g = 0
    for (let i = 0; i < n; i++) { const y = env[i + l0] * (1 - t) + env[i + l0 + 1] * t; s += env[i] * y; e += env[i] * env[i]; g += y * y }
    return s / (Math.sqrt(e * g) || 1)
  }
  let best = 0
  for (let d = -0.012; d <= 0.0121; d += 0.003) {
    const beat = (60 * fps) / (bpm * (1 + d))
    best = Math.max(best, (at(beat) + at(beat * 2) + at(beat * 3) + at(beat * 4) + at(beat * 8)) / 5)
  }
  return best
}

export const RATE = 11025
export const fpsOf = (rate) => rate / HOP

async function listen(url) {
  if (!url || typeof OfflineAudioContext === 'undefined') return null
  try {
    const bytes = await (await fetch(url, { signal: AbortSignal.timeout(8000) })).arrayBuffer()
    const audio = await new OfflineAudioContext(1, RATE, RATE).decodeAudioData(bytes) // resampled to RATE as it decodes
    const env = await onsetEnvelope(audio.getChannelData(0))
    return (bpm) => beatStrength(env, fpsOf(RATE), bpm)
  } catch {
    return null // nothing to listen to: SoundNet's tempo stands
  }
}

const close = (a, b, by = 0.03) => Math.abs(a / b - 1) < by

// The same beat can be counted at x, 2x or x/2. Pick the count nearest to what SoundNet said.
const nearestCount = (bpm, ours) =>
  [bpm / 2, bpm, bpm * 2].filter((x) => x >= 60 && x <= 200)
    .sort((a, b) => Math.abs(Math.log(a / ours)) - Math.abs(Math.log(b / ours)))[0] ?? bpm

// The tempo to keep. `theirs` is Deezer's (or null), `strengthAt` measures the preview at a tempo (or null).
//   within 3%          → SoundNet's, they agree
//   half or double     → the lower one. They are the same beat counted two ways, and in every such case in the library the
//                        lower was the one people use (Roar 90 not 180, Animals 95 not 190).
//   otherwise          → SoundNet's, unless the preview clearly sides with Deezer: a real beat there, 1.5x stronger
// With no Deezer tempo SoundNet's stands. Letting the preview overrule it alone was tried: it was wrong about as often as right.
export function chooseTempo(ours, theirs, strengthAt = null) {
  if (!ours || !theirs) return ours
  if (close(ours, theirs) || close(ours * 2, theirs)) return ours
  if (close(ours, theirs * 2)) return Math.round(theirs)
  if (!strengthAt) return ours
  const heard = strengthAt(theirs)
  return heard >= 0.3 && heard >= strengthAt(ours) * 1.5 ? Math.round(nearestCount(theirs, ours)) : ours
}

// → { bpm, source }: 'soundnet' when its tempo stands, 'checked' when a second opinion changed it.
export async function settleTempo(bpm, release) {
  const keep = { bpm, source: 'soundnet' }
  if (!bpm || release?.source !== 'Deezer') return keep
  // The same recording is usually on Deezer several times, and often only one of them has a tempo.
  let theirs = null, preview = null
  for (const id of [release.id, ...(release.twins ?? [])].slice(0, 4)) {
    const found = await deezerTempo(id)
    preview ??= found.preview
    theirs = found.bpm
    if (theirs) break
  }
  if (!theirs) return keep
  const sameBeat = [1, 2, 0.5].some((k) => close(bpm, theirs * k))
  const settled = chooseTempo(bpm, theirs, sameBeat ? null : await listen(preview))
  return settled === bpm ? keep : { bpm: settled, source: 'checked' }
}
