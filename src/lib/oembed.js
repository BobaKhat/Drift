import { createPacer } from './rateLimit'

// Resolves a pasted Spotify track URL to { artist, title }, proxied through /api/spotify
// (see vite.config.js) to dodge browser CORS.
//
// Approach: fetch the lightweight EMBED endpoint (open.spotify.com/embed/track/{id}, ~10KB)
// and read the structured JSON Spotify ships in its <script id="__NEXT_DATA__"> blob. This is
// far more reliable than scraping the full track page's Open Graph tags:
//   - the embed payload is ~15x smaller and purpose-built to be fetched
//   - artist/title come from real JSON (entity.name + entity.artists[]), not regex over HTML,
//     so multi-artist tracks, remixes, umlauts and apostrophes all parse correctly
//   - Spotify's plain oEmbed JSON is NOT usable here: it returns only the title, no artist.
//
// Requests are paced AND the importer calls this strictly sequentially, so no burst can occur.
const pace = createPacer(250)

// Tolerant of Spotify's localized share links (open.spotify.com/intl-de/track/…),
// http or https, and the ?si= share token that "Copy link" appends.
const TRACK_URL = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]+)/i

export function isSpotifyTrackUrl(line) {
  return TRACK_URL.test(line.trim())
}

export const spotifyTrackId = (url) => TRACK_URL.exec(url)?.[1] ?? null

// 'playlist' | 'album' | 'artist' for a link to a whole collection (which can't be imported), else null.
const COLLECTION_URL = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(playlist|album|artist)[/:]/i
export const spotifyCollectionType = (line) => COLLECTION_URL.exec(line)?.[1].toLowerCase() ?? null

// Pull { artist, title, ogImage, duration } out of the embed page's __NEXT_DATA__ JSON.
// ogImage is the og:image URL from the same HTML — no extra fetch needed.
// duration is in seconds (Spotify stores it as milliseconds in the entity payload).
function parseEmbed(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)
  if (!m) throw new Error('embed payload missing (throttled?)')

  const entity = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity
  const title = entity?.name || entity?.title || ''
  const artist =
    (entity?.artists || []).map((a) => a?.name).filter(Boolean).join(', ') ||
    entity?.subtitle ||
    ''

  // og:image attribute order varies — handle both orderings
  const ogMatch =
    html.match(/<meta\s[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/) ??
    html.match(/<meta\s[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/)
  const ogImage = ogMatch?.[1] ?? null

  // Spotify stores duration in milliseconds on the entity object
  const durationMs = entity?.duration ?? entity?.duration_ms ?? null
  const duration = durationMs != null ? Math.round(durationMs / 1000) : null

  return { artist, title, ogImage, duration }
}

// Spotify's embed endpoint intermittently hangs or returns a 504 from behind our proxy. A plain
// fetch has no deadline, so a hung request would block the whole (sequential) import forever instead
// of failing over to a retry. Abort each attempt after this long so a stall becomes a caught error.
const EMBED_TIMEOUT_MS = 6000

const decode = (s) => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent

// The normal song page, as a second way to name a song when the embed won't: og:title is the title and
// og:description reads "Artist, Artist · Album · Song · 2013".
function parseSongPage(html) {
  const meta = (key) => {
    const m = html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))
    return m ? decode(m[1]) : null
  }
  const parts = (meta('og:description') ?? '').split(' · ')
  return {
    artist: parts.includes('Song') ? parts[0] : '',
    title: meta('og:title') ?? '',
    ogImage: meta('og:image'),
    duration: Number(meta('music:duration')) || null,
  }
}

// Single embed fetch with a hard timeout — an abort (stall) rejects with an AbortError, which the
// retry loop treats the same as a 504/HTTP error.
async function fetchEmbed(id, path = 'embed/track') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), EMBED_TIMEOUT_MS)
  try {
    return await fetch(`/api/spotify/${path}/${id}`, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// —— TEMP DIAGNOSTIC (import oEmbed regression) ————————————————————————————————————————————————
// The 257-track run failed 100% at oEmbed, but a 3-track run resolves fine and Spotify's embed
// endpoint doesn't 429 under an 80-request burst — so the failure is volume-dependent and starts
// PAST the first few tracks. This logs at two levels so the real 257 run shows exactly where and how
// it breaks:
//   • full request URL + status + full body for the first 3 tracks (per the original ask), and
//   • a one-line status/exception for EVERY track (`[oembed-status]`), so the onset of 429s / stalls
//     / empty bodies is visible however deep into the run it begins.
// `_trackSeq` is the 1-based index of each track across the whole run. Remove once diagnosed.
// Diagnostic only — no behaviour change (the body is read once and reused; the throws are unchanged).
let _trackSeq = 0

export async function resolveSpotifyUrl(url) {
  const id = url.match(TRACK_URL)?.[1]
  if (!id) throw new Error(`Not a Spotify track URL: ${url}`)

  const seq = ++_trackSeq
  const fullDump = seq <= 3 // first three tracks get the full-body dump

  // Retry rather than dropping the track into the unresolved bucket when the embed request fails
  // transiently: a 504 (gateway timeout), a request that stalls past EMBED_TIMEOUT_MS (AbortError),
  // a 429 throttle, or a throttled/partial body. Wait 1s between attempts before giving up. The second attempt
  // reads the normal song page instead. Only that page's 404 proves the link is dead (err.kind 'dead').
  let lastErr
  for (let attempt = 1; attempt <= 3; attempt++) {
    await pace()
    const songPage = attempt === 2
    const path = songPage ? 'track' : 'embed/track'
    const reqUrl = `/api/spotify/${path}/${id}`
    try {
      const res = await fetchEmbed(id, path)
      // Read the body once, up front, so the diagnostic can dump it even on a 429/error status
      // (the checks below still throw exactly as before — this only moves the read earlier).
      const body = await res.text()
      // One-line status for EVERY track — this is what reveals where throttling begins in a big run.
      console.log(`[oembed-status] #${seq} attempt ${attempt} status=${res.status} ok=${res.ok} bodyLength=${body.length} hasNextData=${/__NEXT_DATA__/.test(body)}`)
      if (fullDump) {
        console.log(`[oembed-diag #${seq}] url=${reqUrl} inputUrl=${url} contentType=${res.headers.get('content-type') ?? 'n/a'}`)
        console.log(`[oembed-diag #${seq}] full body ↓\n${body}`)
      }
      if (res.status === 429) throw new Error('Spotify throttled (429)')
      if (songPage && res.status === 404) throw Object.assign(new Error('no song at this link'), { kind: 'dead' })
      if (!res.ok) throw new Error(`Spotify embed HTTP ${res.status}`)

      const { artist, title, ogImage, duration } = songPage ? parseSongPage(body) : parseEmbed(body)
      if (!artist || !title) throw new Error('could not resolve Spotify link')
      console.log(`[oembed] resolved: artist="${artist}" title="${title}" duration=${duration ?? 'null'} ogImage=${ogImage ?? 'null'}`)
      return { artist, title, ogImage, duration }
    } catch (err) {
      console.log(`[oembed-status] #${seq} attempt ${attempt} EXCEPTION name=${err.name} message=${err.message}`)
      lastErr = err.name === 'AbortError' ? new Error(`Spotify embed timed out (>${EMBED_TIMEOUT_MS}ms)`) : err
      if (err.kind === 'dead') throw err
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000))
    }
  }
  throw lastErr
}
