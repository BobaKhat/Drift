import { parseTrackString, analyzeTrackParts, findAnalyzedTrack } from './pipeline'
import { isSpotifyTrackUrl, resolveSpotifyUrl, spotifyCollectionType, spotifyTrackId } from './oembed'

// Import orchestration: parse a pasted blob, resolve each line, analyze, and split results
// into mapped (plotted), warnings (version-mismatch flagged), and unresolved (shown on
// reconciliation).

// How an import gets through SoundNet (its habits are described in soundnet.js). Songs it knows answer at once; new ones take
// up to a minute, and while it's busy with a few of those it says no to everything else.
//   Pass 1 (runImport): songs the library already has land first, without asking SoundNet. Then every other song. Anything still unanswered after a few seconds keeps waiting on the side, so
//     the songs that are ready land on the map right away.
//   Pass 2 (runImportPass2): come back for the rest, round after round, for as long as that keeps finding songs. It runs in
//     the background while the map is already usable.
// Whatever is left goes to the results screen.
const LANES = 2
const HELD = 3 // slow songs waiting on the side. LANES + HELD must stay under SoundNet's limit of six open requests.
const SLOW_AFTER_MS = 4000
const LOOKUP_LANES = 6 // library lookups, which don't touch SoundNet

// `feeding` is for a queue that is still being filled: it says whether more may come.
async function sweep(queue, work, feeding = () => false) {
  const held = new Set()
  const lane = async () => {
    while (queue.length || feeding()) {
      if (!queue.length) { await sleep(100); continue }
      const job = work(queue.shift())
      const isSlow = await Promise.race([job.then(() => false), sleep(SLOW_AFTER_MS).then(() => true)])
      if (!isSlow) continue
      if (held.size < HELD) { held.add(job); job.finally(() => held.delete(job)) }
      else await job
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))
  await Promise.all(held)
}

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

// Which song a link is. A typed song passes straight through. → { entry } with artist and title, or { unresolved }.
async function nameEntry(entry) {
  if (entry.type !== 'spotify' || (entry.artist && entry.title)) return { entry }
  const unnamed = (kind) => ({ unresolved: { originalText: entry.originalText, url: entry.url, artist: '', title: '', kind, reason: "couldn't resolve URL", triedVariations: 0 } })
  try {
    const r = await resolveSpotifyUrl(entry.url)
    if (!r.artist || !r.title) return unnamed('url')
    // Kept on the entry so that whatever happens next, the row can show the song instead of its link.
    return { entry: { ...entry, artist: r.artist, title: r.title, artUrl: r.ogImage, duration: r.duration ?? null } }
  } catch (err) {
    return unnamed(err.kind === 'dead' ? 'dead' : 'url')
  }
}

// Analyze a single parsed entry → { track, warning? } | { unresolved }.
// _meta from analyzeTrackParts threads through here so callers get retry info.
async function processEntry(entry, { forceRefresh = false } = {}) {
  // `kind` splits the unresolved reasons so the UI can tell a transient URL-resolution
  // failure apart from a genuine SoundNet miss (both used to collapse into "couldn't be found"):
  //   'url'         — Spotify wouldn't say which song the link is (transient: throttle/timeout/504)
  //   'dead'        — the link doesn't open a song at all
  //   'noanswer'    — SoundNet timed out or was busy, so the song may well exist (trying again can work)
  //   'nodata'      — SoundNet missed on every wording. Often passes, so it is asked again before anyone sees it
  //   'version'     — a real song, but SoundNet's data is for a recording of another length
  //   'unconfirmed' — SoundNet answered, but no music catalogue has this song, so the data may be made up
  //   'unparseable' — the pasted line isn't a URL or "Artist – Title"
  try {
    if (entry.type === 'unparseable') {
      return { unresolved: { originalText: entry.originalText, artist: '', title: '', kind: 'unparseable', reason: "couldn't read this line", triedVariations: 0 } }
    }

    const named = await nameEntry(entry)
    if (named.unresolved) return named
    entry = named.entry
    const { artist, title, artUrl: spotifyArtUrl = null, duration: spotifyDuration = null } = entry

    const track = await analyzeTrackParts(artist, title, { spotifyArtUrl, spotifyDuration, slowBefore: entry.slow, forceRefresh })

    // SoundNet misses are stored as 'unanalyzed' by the pipeline (it caught all variations).
    if (!track || track.status === 'unanalyzed') {
      const { rejected = null, noAnswer = false, variations = [], slow = [] } = track?._meta ?? {}
      const kind = rejected?.kind ?? (noAnswer ? 'noanswer' : 'nodata')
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
          pending: noAnswer, // some wording never got an answer, so asking again may still settle it
          slow,
          variations,
          triedVariations: variations.length,
          // Searched vs. found, and both lengths, for 'version' and 'unconfirmed'.
          ...(rejected ?? {}),
        },
      }
    }

    // Surface version mismatch warning so the song waits for a yes on the cleanup screen.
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

// —— Pass 1 ————————————————————————————————————————————————————————————————————————————————
// Hits stream out through onTrack the moment they resolve so the caller can plot them on the map as they land;
// onProgress reports { current, total, name } after each entry. Returns { mapped, warnings, unresolved }.
export async function runImport(text, { onTrack = () => {}, onProgress = () => {} } = {}) {
  const entries = parseInput(text)
  const total = entries.length
  const mapped = []
  const warnings = []
  const unresolved = []
  let done = 0

  const landed = (track, entry, warning = null) => {
    mapped.push(track)
    onTrack(track, warning, entry.originalText)
    settle(entry)
  }
  const settle = (entry) => {
    done += 1
    onProgress({ current: done, total, name: labelFor(entry) })
  }

  // Look every song up in the library while the first new ones are already on their way to SoundNet.
  const toAsk = []
  const lookup = [...entries]
  let looking = true
  const check = async () => {
    while (lookup.length) {
      let entry = lookup.shift()
      const named = entry.type === 'unparseable' ? { entry } : await nameEntry(entry)
      if (named.unresolved) { unresolved.push(named.unresolved); settle(entry); continue }
      entry = named.entry
      const known = entry.type === 'unparseable' ? null : await findAnalyzedTrack(entry.artist, entry.title).catch(() => null)
      if (known) landed(known, entry)
      else toAsk.push(entry)
    }
  }
  const checking = Promise.all(Array.from({ length: LOOKUP_LANES }, check)).finally(() => { looking = false })

  await sweep(toAsk, async (entry) => {
    const result = await processEntry(entry)
    if (result.track) {
      if (result.warning) warnings.push(result.warning)
      landed(result.track, entry, result.warning)
    } else {
      unresolved.push(result.unresolved)
      settle(entry)
    }
  }, () => looking)
  await checking

  console.log(`[drift] import pass 1 — hits:${mapped.length} / ${total} | unresolved:${unresolved.length}`)
  return { mapped, warnings, unresolved }
}

// —— Pass 2 ————————————————————————————————————————————————————————————————————————————————
// Rounds over every song that still might have an answer, with a rest before each so SoundNet can finish what it's working
// on. It ends when nothing is left, or when two rounds in a row found nothing. Everything else, e.g. dead links, passes straight
// through in `skipped`.
//
// Returns { resolved, stillUnresolved, skipped, warnings, attempted }. Hits are emitted through onTrack as they land.
const REST_BETWEEN_ROUNDS_MS = 15000

const mightStillWork = (u) => u.kind === 'noanswer' || u.kind === 'nodata' || u.kind === 'url' || !!u.pending

// A leftover turned back into something processEntry can look up.
const toEntry = (u) =>
  u.url && !u.title
    ? { type: 'spotify', url: u.url, originalText: u.originalText }
    : { type: 'text', url: u.url, artist: u.artist, title: u.title, artUrl: u.artUrl, duration: u.duration, slow: u.slow, originalText: u.originalText }

export async function runImportPass2(unresolved, { onTrack = () => {}, onProgress = () => {} } = {}) {
  const targets = unresolved.filter(mightStillWork)
  const skipped = unresolved.filter((u) => !mightStillWork(u))
  const total = targets.length
  const warnings = []
  let done = 0

  const attempt = async (u) => {
    const result = await processEntry(toEntry(u))
    if (result.track) {
      if (result.warning) warnings.push(result.warning)
      onTrack(result.track, result.warning, u.originalText)
      done += 1
      onProgress({ current: done, total, name: labelFor(u) })
      return null
    }
    // Something the person can choose to keep beats a later "no answer".
    const canKeep = u.kind === 'version' || u.kind === 'unconfirmed'
    return canKeep && !result.unresolved.soundnetDurationFmt ? { ...u, pending: result.unresolved.pending } : result.unresolved
  }

  let left = targets
  const settled = []
  for (let emptyRounds = 0; left.length && emptyRounds < 2;) {
    await sleep(REST_BETWEEN_ROUNDS_MS * (emptyRounds ? 2 : 1))
    const misses = []
    await sweep([...left], async (u) => {
      const miss = await attempt(u)
      if (miss) misses.push(miss)
    })
    emptyRounds = misses.length < left.length ? 0 : emptyRounds + 1
    settled.push(...misses.filter((u) => !mightStillWork(u)))
    left = misses.filter(mightStillWork)
  }
  left = [...settled, ...left]

  console.log(`[drift] import pass 2 — resolved:${total - left.length} / ${total} | still unresolved:${left.length}`)
  return { resolved: total - left.length, stillUnresolved: left, skipped, warnings, attempted: total }
}

// Retry, one song. forceRefresh because a stored row must not be handed back as the answer; analyzeTrackParts updates that row
// in place. An instant "no" mostly means SoundNet is busy, so it gets a second go before the person hears about it.
// `edit` is { artist, title } when the person typed a name; without it the leftover is tried again as it was, which for
// an unnamed link means opening the link again. Returns { track, warning } or { unresolved } with whatever was
// learned on the way, e.g. the name behind a link.
export async function retryUnresolved(u, edit = null) {
  const entry = edit ? { type: 'text', url: u.kind === 'dead' ? undefined : u.url, originalText: u.originalText, ...edit } : toEntry(u)
  const first = await processEntry(entry, { forceRefresh: true })
  if (first.track || first.unresolved.kind !== 'nodata') return first
  await sleep(REST_BETWEEN_ROUNDS_MS)
  return processEntry(toEntry(first.unresolved), { forceRefresh: true })
}

// "Use it anyway" ('version' and 'unconfirmed' rows): look the song up again and take SoundNet's first answer as it is, the one
// that couldn't be confirmed, and stamp user_accepted_version on the stored row. Returns the analyzed track, or
// null if SoundNet returns nothing this time (transient miss).
export async function acceptVersion(artist, title) {
  const track = await analyzeTrackParts(artist, title, { acceptVersion: true, forceRefresh: true })
  if (!track || track.status === 'unanalyzed') return null
  return track
}

// A song already on the map, looked up under the name the person typed for it. A stored answer is fine here.
// Returns { track } or { unresolved }, as processEntry does.
export const findSong = (artist, title) => processEntry({ type: 'text', originalText: `${artist} – ${title}`, artist, title })
