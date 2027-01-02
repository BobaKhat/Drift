import { createPacer } from './rateLimit'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// "-11 dB" → -11, bare number passthrough, null on failure
function parseLoudness(raw) {
  if (raw == null) return null
  if (typeof raw === 'number') return raw
  const n = parseFloat(String(raw))
  return isNaN(n) ? null : n
}

// "6:20" → 380, "1:04:12" → 3852, bare number passthrough, null on failure
function parseDuration(raw) {
  if (raw == null) return null
  if (typeof raw === 'number') return raw
  const parts = String(raw).split(':').map(Number)
  if (parts.some(isNaN)) return null
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return null
}

// SoundNet via RapidAPI (track-analysis.p.rapidapi.com)
// Vite dev proxy at /api/soundnet strips CORS. For production, add a Vercel Function.
// CRITICAL: SoundNet returns HTTP 200 on misses — check for `error` key in body.

// How SoundNet behaves, measured 2027-01-01:
//   • a song it already knows comes back in under a second (120 of 123 answers)
//   • a new one takes 15–60s, and it only works on about three of those at a time
//   • while it's full, it answers 200 + "Failed to pull track data" at once, for songs that do exist as well
//   • hanging up doesn't free it: it finishes the song anyway, and the abandoned request still counts. Hang up on a few and
//     it starts refusing with 429 for ~30s. So wait for slow answers, and never have more than five requests open
//     (see the lanes in import.js).
const pace = createPacer(350)
let restUntil = 0 // after a 429 every request waits this out together

const REST_MS = 31000
const SOUNDNET_TIMEOUT_MS = 75000 // slowest real answer measured: 61s

// Errors carry a `kind`:
//   'miss'       → 200 with an error body: too busy, or it doesn't know this wording
//   'timeout'    → still working on it after SOUNDNET_TIMEOUT_MS
//   'rate-limit' → 429 again after resting
//   'transport'  → network failure     'http' → any other bad status
function soundnetError(message, kind) {
  const err = new Error(message)
  err.kind = kind
  return err
}

async function request(url) {
  for (let attempt = 1; ; attempt++) {
    while (Date.now() < restUntil) await sleep(restUntil - Date.now())
    await pace()
    let res
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(SOUNDNET_TIMEOUT_MS) })
    } catch (err) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') throw soundnetError('SoundNet is still working on it', 'timeout')
      if (attempt === 3) throw soundnetError(`SoundNet fetch failed: ${err.message}`, 'transport')
      await sleep(2000 * attempt)
      continue
    }
    if (res.status === 429) {
      restUntil = Math.max(restUntil, Date.now() + REST_MS)
      if (attempt === 3) throw soundnetError('SoundNet rate limit hit', 'rate-limit')
      continue
    }
    if (!res.ok) throw soundnetError(`SoundNet HTTP ${res.status}`, 'http')
    return res
  }
}

export async function getAudioFeatures(artist, title) {
  // Every query parameter goes through encodeURIComponent() so special characters are escaped
  // explicitly: spaces → %20 (not the '+' URLSearchParams emits), '&' → %26, ',' → %2C, and
  // diacritics → their UTF-8 %-escapes (e.g. 'ū' → %C5%AB). This removes any dependence on the
  // upstream decoder treating '+' as a space.
  const qs = `artist=${encodeURIComponent(artist)}&song=${encodeURIComponent(title)}`
  const url = `/api/soundnet/pktx/analysis?${qs}`

  const data = await (await request(url)).json()
  if (data.error) throw soundnetError(`SoundNet miss: ${data.error}`, 'miss')

  // Normalize field names from SoundNet response to Drift schema:
  //   tempo → bpm  |  happiness → mood (valence)
  const missing = []
  const pick = (key, val) => {
    if (val == null) missing.push(key)
    return val ?? null
  }

  return {
    bpm:              pick('bpm',             data.tempo),
    energy:           pick('energy',          data.energy),
    mood:             pick('mood',            data.happiness),
    danceability:     pick('danceability',    data.danceability),
    acousticness:     pick('acousticness',    data.acousticness),
    instrumentalness: pick('instrumentalness',data.instrumentalness),
    speechiness:      pick('speechiness',     data.speechiness),
    loudness:         pick('loudness',        parseLoudness(data.loudness)),
    liveness:         pick('liveness',        data.liveness),
    key:              pick('key',             data.key),
    camelot:          pick('camelot',         data.camelot),
    duration:         parseDuration(data.duration),
    popularity:       data.popularity ?? null,
    missing_features: missing.length ? missing : null,
    status:           missing.length ? 'partial' : 'analyzed',
  }
}
