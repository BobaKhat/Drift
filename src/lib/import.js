import { parseTrackString, analyzeTrackParts } from './pipeline'
import { isSpotifyTrackUrl, resolveSpotifyUrl, spotifyCollectionType, spotifyTrackId } from './oembed'

// Import orchestration: parse a pasted blob, resolve each line, analyze, and split results
// into mapped (plotted), warnings (version-mismatch flagged), and unresolved (shown on
// reconciliation).

// Two automatic passes. Pass 1 (runImport): every track, tier 1 (original artist+title) only, no
// cascade — a short 10s SoundNet timeout, concurrency 3; hits render on the map as they land, so the
// deadline is kept tight to render fast. Pass 2 (runImportPass2): the tier 2-5 cascade over every
// Pass-1 miss, same concurrency 3 but a MUCH longer 60s timeout — it's background and non-blocking,
// so a slow tail costs only wall-clock, and SoundNet's fallback search takes ~42-60s to answer
// whether it hits or misses (a 10s ceiling rejected every fallback before it could return). Hits plot
// in place as they resolve while the user keeps exploring. Anything still unresolved after Pass 2
// goes to the reconciliation panel; the per-track Retry (retryUnresolved) remains a manual escape
// hatch. PAIR_DELAY is the pacer gap between scheduled units.
const SWEEP_CONCURRENCY = 3
const SWEEP_TIMEOUT_MS = 10000
// Pass 2 per-request deadline. Long enough to let SoundNet's slow fallback search finish (it grinds
// ~30-60s regardless of outcome; 58s measured on a hit); Pass 2 runs in the background so this only extends wall-clock.
const PASS2_TIMEOUT_MS = 75000
const PAIR_DELAY = 300

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Display label for the loading readout: "Artist – Title" once parsed, else the raw URL for a
// Spotify link that hasn't resolved (its artist/title aren't on the entry yet).
const labelFor = (entry) =>
  entry.artist && entry.title ? `${entry.artist} – ${entry.title}` : (entry.title || entry.originalText)

// One line, tagged by detected format. A link to a whole playlist/album/artist is its own kind of unreadable
// (`collection` names it), so the paste screen can say what to do instead.
function parseLine(line) {
  if (isSpotifyTrackUrl(line)) return { type: 'spotify', url: line, originalText: line }
  const collection = spotifyCollectionType(line)
  if (collection) return { type: 'unparseable', collection, originalText: line }
  try {
    const { artist, title } = parseTrackString(line)
    return { type: 'text', artist, title, originalText: line }
  } catch {
    return { type: 'unparseable', originalText: line }
  }
}

// Same song pasted twice: same Spotify track id (the ?si= token differs per copy), or same artist + title.
const dedupeKey = (e) =>
  e.type === 'spotify' ? `id:${spotifyTrackId(e.url)}`
    : e.type === 'text' ? `${e.artist}|${e.title}`.toLowerCase()
      : `raw:${e.originalText}`

const parseLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).map(parseLine)

// One entry per distinct non-empty line.
export function parseInput(text) {
  const seen = new Set()
  return parseLines(text).filter((e) => {
    const key = dedupeKey(e)
    return !seen.has(key) && seen.add(key)
  })
}

// What a paste holds, for the paste screen's live count. `songs` is how many will be looked up; the rest is
// what it should warn about. `unreadable` lists the bad lines as { line: 0-based index in `text`, collection:
// 'playlist' | 'album' | 'artist' for a whole-collection link, else undefined } so the screen can mark them.
export function summarizePaste(text) {
  const songs = parseInput(text).filter((e) => e.type !== 'unparseable').length
  const unreadable = []
  let readable = 0
  text.split('\n').forEach((raw, line) => {
    if (!raw.trim()) return
    const entry = parseLine(raw.trim())
    if (entry.type === 'unparseable') unreadable.push({ line, collection: entry.collection })
    else readable += 1
  })
  return { songs, duplicates: readable - songs, unreadable }
}

// Analyze a single parsed entry → { track, warning? } | { unresolved }.
// _meta from analyzeTrackParts threads through here so callers get retry info.
// opts.timeoutMs / opts.v1Only / opts.skipV1 pick the pass behaviour: pass 1 runs V1-only on a short
// timeout, pass 2 runs the V2–V4 cascade (skipV1) on a long one. Both share this same resolution path.
async function processEntry(entry, { timeoutMs, v1Only = false, skipV1 = false, retryV1 = false, forceRefresh = false } = {}) {
  // `kind` splits the unresolved reasons so the UI can tell a transient URL-resolution
  // failure apart from a genuine SoundNet miss (both used to collapse into "couldn't be found"):
  //   'url'         — Spotify wouldn't say which song the link is (transient: throttle/timeout/504)
  //   'dead'        — the link doesn't open a song at all
  //   'noanswer'    — SoundNet timed out or was busy, so the song may well exist (trying again can work)
  //   'nodata'      — resolved fine, and SoundNet answered that it has no audio data for it (genuine miss)
  //   'version'     — SoundNet only has it at a different length
  //   'unparseable' — the pasted line isn't a URL or "Artist – Title"
  try {
    if (entry.type === 'unparseable') {
      return { unresolved: { originalText: entry.originalText, artist: '', title: '', kind: 'unparseable', reason: "couldn't read this line", triedVariations: 0 } }
    }

    let { artist, title, artUrl: spotifyArtUrl = null, duration: spotifyDuration = null } = entry
    if (entry.type === 'spotify') {
      // oEmbed resolution is its own failure mode (transient) — surface it as kind 'url',
      // not as a SoundNet miss, so the retry copy and reconciliation summary stay accurate.
      const unnamed = (kind) => ({ unresolved: { originalText: entry.originalText, url: entry.url, artist: '', title: '', kind, reason: "couldn't resolve URL", triedVariations: 0 } })
      let r
      try {
        r = await resolveSpotifyUrl(entry.url)
      } catch (err) {
        return unnamed(err.kind === 'dead' ? 'dead' : 'url')
      }
      artist = r.artist
      title = r.title
      spotifyArtUrl = r.ogImage
      spotifyDuration = r.duration ?? null
      if (!artist || !title) return unnamed('url')
      // Kept on the entry so that whatever happens next, the row can show the song instead of its link.
      entry = { ...entry, artist, title, artUrl: spotifyArtUrl, duration: spotifyDuration }
      console.log(`[import] spotifyArtUrl=${spotifyArtUrl ?? 'null'} spotifyDuration=${spotifyDuration ?? 'null'}`)
    }

    const track = await analyzeTrackParts(artist, title, { spotifyArtUrl, spotifyDuration, timeoutMs, v1Only, skipV1, retryV1, forceRefresh })

    // SoundNet misses are stored as 'unanalyzed' by the pipeline (it caught all variations).
    if (!track || track.status === 'unanalyzed') {
      // A cascade that found a SoundNet hit but rejected every one on the duration guard is a
      // version mismatch ('version'), not an empty result ('nodata'). durationReject carries the
      // searched-vs-matched detail + both durations for the reconciliation panel.
      const dr = track?._meta?.durationReject ?? null
      const kind = dr ? 'version' : track?._meta?.noAnswer ? 'noanswer' : 'nodata'
      return {
        unresolved: {
          originalText: entry.originalText,
          url: entry.url,
          artist,
          title,
          artUrl: spotifyArtUrl ?? track?.album_art_url ?? null,
          duration: spotifyDuration,
          kind,
          reason: kind,
          // The panel prefills with the ORIGINAL artist/title (above). The variation list is
          // carried through only as hover detail so the user can see what was already tried.
          variations: track?._meta?.variations ?? [],
          // Distinct queries actually attempted, including the original (up to 4). Counting the
          // distinct set — not retriedCount — means a comma track whose V3/V4 dedup away still
          // shows the primary-artist split was tried, and a V4-reaching track can report 4.
          triedVariations: track?._meta?.variations?.length ?? 0,
          // Version-mismatch detail (kind 'version' only): searched vs matched, both durations.
          ...(dr
            ? {
                searchedArtist: dr.searchedArtist,
                searchedTitle: dr.searchedTitle,
                matchedArtist: dr.matchedArtist,
                matchedTitle: dr.matchedTitle,
                soundnetDurationFmt: dr.soundnetDurationFmt,
                referenceDurationFmt: dr.referenceDurationFmt,
                referenceSource: dr.referenceSource,
              }
            : {}),
        },
      }
    }

    // Surface version mismatch warning so the reconciliation panel can flag it.
    const warning = track._meta?.versionWarning
      ? { originalText: entry.originalText, ...track._meta.versionWarning }
      : null

    return { track, warning }
  } catch (err) {
    return {
      unresolved: {
        originalText: entry.originalText,
        url: entry.url,
        artist: entry.artist || '',
        title: entry.title || '',
        artUrl: entry.artUrl ?? null,
        duration: entry.duration ?? null,
        kind: 'noanswer', // something broke on the way, which says nothing about the song
        reason: err.message || 'no answer',
        triedVariations: 0,
      },
    }
  }
}

// —— Fast V1-only import sweep ————————————————————————————————————————————————————————————
// Every parsed entry, V1 (original artist+title) only, on the short 10s SoundNet timeout, at
// concurrency 3. Hits stream out through onTrack the moment they resolve so the caller can plot
// them on the map as they land; onProgress reports {current,total,name} after each entry.
//
// Returns { mapped, warnings, unresolved }:
//   mapped     — track rows that resolved on V1 (already emitted via onTrack)
//   warnings   — version-mismatch warnings among those hits
//   unresolved — every entry that didn't resolve on tier 1, handed to runImportPass2 for the
//                automatic tier 2-5 pass: a genuine SoundNet miss (kind 'nodata'), a duration-guard
//                rejection (kind 'version'), an unparseable line ('unparseable'), or an unresolved
//                Spotify link ('url'). Pass 2 re-attempts the nodata/version ones; url/unparseable
//                pass straight through to the reconciliation panel (recoverable via per-track Retry).
export async function runImport(text, { onTrack = () => {}, onProgress = () => {} } = {}) {
  const entries = parseInput(text)
  const total = entries.length
  const mapped = []
  const warnings = []
  const unresolved = []
  let done = 0

  for (let i = 0; i < entries.length; i += SWEEP_CONCURRENCY) {
    const batch = entries.slice(i, i + SWEEP_CONCURRENCY)
    await Promise.all(
      batch.map(async (entry) => {
        const result = await processEntry(entry, { timeoutMs: SWEEP_TIMEOUT_MS, v1Only: true })
        if (result.track) {
          mapped.push(result.track)
          if (result.warning) warnings.push(result.warning)
          onTrack(result.track)
        } else {
          unresolved.push(result.unresolved)
        }
        done += 1
        onProgress({ current: done, total, name: labelFor(entry) })
      }),
    )
    if (i + SWEEP_CONCURRENCY < entries.length) await sleep(PAIR_DELAY)
  }

  console.log(`[drift] import (tier 1 only) — hits:${mapped.length} / ${total} | unresolved:${unresolved.length}`)
  return { mapped, warnings, unresolved }
}

// —— Automatic Pass 2: tier 2-5 cascade over Pass-1 misses ————————————————————————————————————
// Runs after the Pass-1 sweep, over the entries that missed tier 1. Same concurrency as Pass 1
// (SWEEP_CONCURRENCY) but a much longer per-request deadline (PASS2_TIMEOUT_MS = 60s) so SoundNet's
// slow fallback search can actually answer. Each entry goes through processEntry with skipV1:true so
// ONLY tiers 2-5 fire — tier 1 already ran and missed in Pass 1, and
// skipV1 dedups it out of the cascade. Hits stream through onTrack so the map fills in place while the
// user explores. The stored Pass-1 miss is an 'unanalyzed' row, so analyzeTrackParts' cache check
// falls through and the cascade genuinely re-runs (no forceRefresh needed); resolved rows UPDATE in
// place, never insert or delete.
//
// What gets a second go, and how:
//   'nodata' / 'version' — SoundNet answered, so only the variations (tiers 2-5) can help
//   'noanswer'           — the variations, then the original name again, which pass 1 never got an answer for
//   'url'                — the link again from the start, then every tier
// 'dead' links and 'unparseable' lines can't be helped, so they pass through untouched in `skipped`.
//
// Anything still without an answer waits ~30s (SoundNet's rate-limit penalty, and time for it to finish a song it was
// slow on, which it then returns in under a second) and gets one final, short go at its original name. Only then is
// it left for the person to look at.
//
// Returns { resolved, stillUnresolved, skipped, warnings, attempted }:
//   resolved        — count newly resolved (already emitted via onTrack)
//   stillUnresolved — targets that still didn't resolve
//   skipped         — dead/unparseable entries never attempted (pass straight through)
//   warnings        — version-mismatch warnings among the Pass-2 hits
const PENALTY_MS = 30000
const LAST_GO = { v1Only: true, timeoutMs: 15000 }

// A leftover turned back into something processEntry can look up.
const toEntry = (u) =>
  u.url && !u.title
    ? { type: 'spotify', url: u.url, originalText: u.originalText }
    : { type: 'text', url: u.url, artist: u.artist, title: u.title, artUrl: u.artUrl, duration: u.kind === 'noanswer' ? u.duration : null, originalText: u.originalText }

export async function runImportPass2(unresolved, { onTrack = () => {}, onProgress = () => {} } = {}) {
  const isTarget = (u) => u.kind !== 'dead' && u.kind !== 'unparseable'
  const targets = unresolved.filter(isTarget)
  const skipped = unresolved.filter((u) => !isTarget(u))
  const total = targets.length
  const warnings = []
  let done = 0

  const attempt = async (u, options) => {
    const result = await processEntry(toEntry(u), { timeoutMs: PASS2_TIMEOUT_MS, ...options })
    // The variations of a plain name all collapse into it, so this go may have asked nothing. Finding the song at
    // another length is still the best answer there is, and the one the person can act on.
    if (!result.track) return u.kind === 'version' && result.unresolved.kind === 'nodata' ? u : result.unresolved
    if (result.warning) warnings.push(result.warning)
    onTrack(result.track, u.originalText)
    return null
  }

  let left = []
  for (let i = 0; i < targets.length; i += SWEEP_CONCURRENCY) {
    const batch = targets.slice(i, i + SWEEP_CONCURRENCY)
    await Promise.all(
      batch.map(async (u) => {
        const miss = await attempt(u, u.kind === 'url' ? {} : { skipV1: true, retryV1: u.kind === 'noanswer' })
        if (miss) left.push(miss)
        done += 1
        onProgress({ current: done, total, name: labelFor(u) })
      }),
    )
    if (i + SWEEP_CONCURRENCY < targets.length) await sleep(PAIR_DELAY)
  }

  const canStillWork = (u) => u.kind === 'noanswer' || u.kind === 'url'
  if (left.some(canStillWork)) {
    await sleep(PENALTY_MS)
    const waiting = left.filter(canStillWork)
    left = left.filter((u) => !canStillWork(u))
    for (let i = 0; i < waiting.length; i += SWEEP_CONCURRENCY) {
      const misses = await Promise.all(waiting.slice(i, i + SWEEP_CONCURRENCY).map((u) => attempt(u, LAST_GO)))
      left.push(...misses.filter(Boolean))
    }
  }

  console.log(`[drift] import pass 2 — resolved:${total - left.length} / ${total} | still unresolved:${left.length}`)
  return { resolved: total - left.length, stillUnresolved: left, skipped, warnings, attempted: total }
}

// Manual per-track Retry gets a much longer SoundNet deadline than the bulk import (which
// stays at SOUNDNET_TIMEOUT_MS). The user is re-fetching one track on purpose, so it's worth
// waiting out a slow SoundNet response rather than treating it as a timeout "no exact match".
const RETRY_TIMEOUT_MS = 75000

// Re-analyze a single unresolved entry through the FULL tier cascade (Tier 1 → 5). The user may have
// edited the artist/title before retrying, and the edit itself is often the fix — so Tier 1 must fire
// on whatever string they submit (skipping it would dedup an unedited-shaped query down to zero fired
// variations, e.g. a no-comma/no-suffix title). The tradeoff: an UNEDITED retry re-fires the Tier 1
// that already missed during import before reaching the variations, but the deliberate long manual
// deadline absorbs that.
//
// forceRefresh is REQUIRED here: the import stored this track's miss as an 'unanalyzed' row, and even
// once features exist a Retry must re-run rather than be served the stale cached row — otherwise
// Retry is a silent no-op. analyzeTrackParts still UPDATEs that row in place (no new row, no delete).
// Returns the track row on success, else null.
//
// `edit` is { artist, title } when the person typed a name; without it the leftover is tried again as it was, which for
// an unnamed link means opening the link again. Returns { track, warning } or { unresolved } with whatever was
// learned on the way, e.g. the name behind a link.
export async function retryUnresolved(u, edit = null) {
  const entry = edit ? { type: 'text', url: u.kind === 'dead' ? undefined : u.url, originalText: u.originalText, ...edit } : toEntry(u)
  return processEntry(entry, { timeoutMs: RETRY_TIMEOUT_MS, forceRefresh: true })
}

// "Use this version" (reconciliation, version rows only): re-run the lookup on the ORIGINAL artist/
// title with acceptVersion, which accepts the first SoundNet hit as-is — the same match the duration
// guard rejected — and stamps user_accepted_version on the stored row. Returns the analyzed track, or
// null if SoundNet returns nothing this time (transient miss).
export async function acceptVersion(artist, title) {
  const track = await analyzeTrackParts(artist, title, { timeoutMs: RETRY_TIMEOUT_MS, acceptVersion: true, forceRefresh: true })
  if (!track || track.status === 'unanalyzed') return null
  return track
}
