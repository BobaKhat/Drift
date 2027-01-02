import { supabase } from './supabase'
import { getAudioFeatures } from './soundnet'
import { getVerifiedItunesMatch } from './itunes'
import { openCatalog, LENGTH_TOLERANCE } from './catalog'
import { settleTempo } from './tempo'

// Parses "Artist – Title" or "Artist - Title" into { artist, title }
export function parseTrackString(input) {
  const match = input.match(/^(.+?)\s[–\-]\s(.+)$/)
  if (!match) throw new Error(`Cannot parse track: "${input}"`)
  return { artist: match[1].trim(), title: match[2].trim() }
}

// Parse a "Artist – Title" string, then analyze. Thin wrapper over analyzeTrackParts.
export async function analyzeTrack(trackString, opts = {}) {
  const { artist, title } = parseTrackString(trackString)
  return analyzeTrackParts(artist, title, opts)
}

// —— Query variation generators ——————————————————————————————————————————————————
// Each transform addresses a common SoundNet miss pattern. The two levers that consistently
// help are taking the primary artist (SoundNet expects one artist; Spotify oEmbed returns
// "Artist1, Artist2") and stripping version/collab noise off the title. Diacritic folding is a
// last resort only: the probe (scripts/probe-output.json) found SoundNet matches accented
// spellings FAST but stalls 42–45s on folded ones, so it sits in the final tier (Tier 5),
// fired only after every accented variation has already missed.

// Primary artist: the text before the first comma, in its original case. Nothing else is
// split off (no feat./&/slash handling) — a comma is the only reliable multi-artist delimiter
// Spotify emits, and over-splitting risks dropping a real part of a single artist's name.
function primaryArtist(artist) {
  return artist.split(',')[0].trim()
}

// Tier 3 title: drop a "(feat. …)" / "(ft. …)" / "(featuring …)" parenthetical (anywhere in the
// title), preserving case, diacritics, and any version suffix. Narrower than Tier 4 on purpose —
// it removes only the collaboration credit, not the mix/edit descriptor.
function stripFeat(title) {
  return title.replace(/\s*\((?:feat\.?|ft\.?|featuring)\b[^)]*\)/gi, '').trim()
}

// Tier 4 title: drop everything from the first " - " onward. This strips the trailing version
// descriptor DJ catalogs append after a hyphen — "Extended Mix", "Radio Edit", "Original Mix",
// "<Artist> Remix", etc. — leaving the base title. Case and diacritics are preserved.
function stripAfterDash(title) {
  return title.replace(/\s-\s.*$/, '').trim()
}

// Tier 5 artist: fold diacritics to ASCII. NFKD splits an accented character into its base letter
// plus a combining mark, then we remove the combining marks (Unicode range U+0300–U+036F), so
// "Rebūke" → "Rebuke", "Tiësto" → "Tiesto". Last-resort only (see the probe note above).
function stripDiacritics(str) {
  return str.normalize('NFKD').replace(/[̀-ͯ]/g, '')
}

// Ordered retry variations (Tiers 2–5; Tier 1 is the unmodified original, prepended in
// runCascade). Each label is a STABLE identifier persisted to tracks.resolved_via, so it names
// the transform, not a slot number. Deduplication against the original (and prior variants)
// happens in runCascade so identical queries never consume rate-limit budget.
//
//   Tier 2: primary artist + full title
//   Tier 3: primary artist + title with "(feat. …)" removed
//   Tier 4: primary artist + title with everything after " - " removed (version suffix)
//   Tier 5: primary artist with diacritics folded to ASCII + Tier 4 title — ONLY when folding
//           actually changes the artist string (see gate below).
function buildRetryVariations(artist, title) {
  const aPrimary = primaryArtist(artist)
  const tNoFeat  = stripFeat(title)
  const tNoDash  = stripAfterDash(title)     // Tier 4 title, reused by Tier 5
  const aFolded  = stripDiacritics(aPrimary)
  const variations = [
    { label: 'tier2_primary_artist',  artist: aPrimary, title            },
    { label: 'tier3_strip_feat',      artist: aPrimary, title: tNoFeat    },
    { label: 'tier4_strip_version',   artist: aPrimary, title: tNoDash    },
  ]
  // Tier 5 gate: only fold diacritics when doing so actually changes the primary artist string
  // (i.e. it contains non-ASCII characters that NFKD collapses — "Rebūke" → "Rebuke"). If folding
  // is a no-op the query would be byte-identical to Tier 4, so firing it buys nothing and — per the
  // probe note above — risks a 45s stall on the folded spelling. No diacritics → no Tier 5 → the
  // cascade ends at Tier 4 and the track is marked unresolved immediately.
  if (aFolded !== aPrimary) {
    variations.push({ label: 'tier5_fold_diacritics', artist: aFolded, title: tNoDash })
  }
  return variations
}

// Cascade: ask SoundNet for the original name (Tier 1), then up to 5 other wordings, and stop at the first answer that a
// music catalogue backs up.
//
// What SoundNet's answers are worth, measured 2027-01-01:
//   • a 'miss' is NOT "this song doesn't exist". "Major Lazer, MØ, DJ Snake – Lean On (feat. …)" misses in 0.3s while
//     "Major Lazer – Lean On" hits, and the same wording can miss now and hit a few minutes later. So: next wording.
//   • a timeout means it is analyzing the song for the first time (15–60s). Asked again later, it answers at once.
//   • a hit proves nothing by itself. Two invented songs both came back with full data. So every hit is checked against
//     the lengths of that song's real releases (see catalog.js), or Spotify's when the import was a link.
//
// Per hit:
//   length matches → accept
//   the song is real but no release has that length → reject, remembered as a 'version' the person can choose to keep
//   no catalogue has the song → reject, remembered as 'unconfirmed', which the person can also choose to keep
//   no catalogue could be reached → accept, flagged for a check
//
// A timeout ends the go: that wording is still being worked on. It is handed back in `slow`, and the next go (`slowBefore`)
// tries the other wordings first.
//
// Returns { features, release, resolvedVia, variationIndex, retriedCount, variations, rejected, noAnswer, slow }. Does NOT touch
// Supabase: the caller owns caching, so failed wordings aren't stored.
async function runCascade(artist, title, { spotifyDuration = null, acceptVersion = false, slowBefore = [] } = {}) {
  const catalog = openCatalog(artist, title)
  const keyOf = (step) => `${step.artist}|${step.title}`.toLowerCase()
  const slow = new Set(slowBefore)
  const all = [{ label: 'tier1_full', artist, title }, ...buildRetryVariations(artist, title)]
  const steps = [...all.filter((s) => !slow.has(keyOf(s))), ...all.filter((s) => slow.has(keyOf(s)))]
  const tried = new Set()
  const variations = []
  let rejected = null // the first hit that couldn't be confirmed
  let noAnswer = false // a wording ended without any answer, so the song may well be there
  let addedSpelling = false

  for (let i = 0; i < steps.length || !addedSpelling; i++) {
    if (i === steps.length) {
      // Last resort: the way Deezer or iTunes spells it. Catches typos that SoundNet can't see past.
      addedSpelling = true
      const known = await catalog.spelling()
      if (!known) break
      steps.push({ label: 'tier6_catalog_name', ...known })
    }
    const step = steps[i]
    const key = keyOf(step)
    if (tried.has(key)) continue
    tried.add(key)
    variations.push({ artist: step.artist, title: step.title })

    let features
    try {
      features = await getAudioFeatures(step.artist, step.title)
    } catch (err) {
      console.log(`[drift]   ${step.label} "${step.artist}" – "${step.title}": ${err.message}`)
      if (err.kind === 'miss') continue
      noAnswer = true
      if (err.kind === 'timeout') slow.add(key)
      break // more questions wouldn't help right now
    }

    const accept = (release = null, unchecked = false) => ({
      features, release, unchecked, usedArtist: step.artist, usedTitle: step.title, resolvedVia: step.label,
      variationIndex: i + 1, retriedCount: variations.length - 1, variations,
    })
    if (acceptVersion) return accept()

    const length = features.duration
    const check = await catalog.check(length)
    let final = !check.partial // a catalogue that didn't answer may still know this song
    if (spotifyDuration != null && length != null) {
      // The link says exactly which recording this is, so its length decides.
      if (Math.abs(length - spotifyDuration) <= LENGTH_TOLERANCE) return accept(check.verdict === 'confirmed' ? check.release : null)
      check.verdict = 'length'
      check.release = { duration: spotifyDuration, source: 'Spotify' }
      final = true
    }
    if (check.verdict === 'confirmed') return accept(check.release)
    if (check.verdict === 'unchecked') return accept(null, true)

    console.log(`[drift]   ${step.label} hit of ${fmtDuration(length)} not accepted (${check.verdict}${check.release ? `: ${check.release.source} has ${fmtDuration(check.release.duration)}` : ''})`)
    if (!final) noAnswer = true // so the next round asks again
    // A real song at another length says more than an answer nothing backs up, so it wins.
    if (!rejected || (rejected.kind === 'unconfirmed' && check.verdict === 'length')) {
      rejected = {
        kind: check.verdict === 'length' ? 'version' : 'unconfirmed',
        searchedArtist: artist, searchedTitle: title,
        matchedArtist: step.artist, matchedTitle: step.title,
        soundnetDurationFmt: fmtDuration(length),
        referenceDurationFmt: check.release ? fmtDuration(check.release.duration) : null,
        referenceSource: check.release?.source ?? null,
        foundTitle: check.verdict === 'length' ? await catalog.otherVersion(length) : null, // the version this looks like, if a catalogue lists it
      }
    }
  }

  return { features: null, resolvedVia: null, variationIndex: null, retriedCount: Math.max(0, variations.length - 1), variations, rejected, noAnswer, slow: [...slow] }
}

// Format seconds as M:SS for duration display
function fmtDuration(sec) {
  if (sec == null) return '?'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

// Escape SQL-LIKE metacharacters so a title containing % or _ (e.g. "50%") is matched literally by
// the ilike lookups below instead of being read as a wildcard — which would let one song's cache
// entry masquerade as another. Backslash is escaped first (it's ILIKE's default escape char).
function likeEscape(s) {
  return s.replace(/[\\%_]/g, '\\$&')
}

// Normalized cache lookup — case- and whitespace-insensitive to MATCH the DB's unique index on
// (lower(trim(artist)), lower(trim(name))). ilike gives case-insensitivity; trim() on the input
// mirrors the index's trim (stored values keep their display casing on purpose, so "Take Me to
// Church" and "Take Me To Church" resolve to the SAME row). Shared by the initial cache check and
// the insert-conflict recovery path so both agree with the index. .limit(1) tolerates any legacy
// duplicate rows that predate the index.
async function findCachedTrack(artist, title) {
  const { data: rows } = await supabase
    .from('tracks')
    .select('*')
    .ilike('artist', likeEscape(artist.trim()))
    .ilike('name', likeEscape(title.trim()))
    .limit(1)
  return rows?.[0] ?? null
}

// The stored song, if it was really analyzed. A stored MISS doesn't count: status 'unanalyzed', or no bpm or energy, the two
// things every real SoundNet answer has.
const isUsable = (row) => !!row && row.status !== 'unanalyzed' && row.bpm != null && row.energy != null

export async function findAnalyzedTrack(artist, title) {
  const row = await findCachedTrack(artist, title)
  return isUsable(row) ? row : null
}

// Core pipeline: cache check → SoundNet cascade → iTunes art+corroboration → Supabase upsert.
// Takes already-resolved artist/title so callers that resolved a Spotify URL (or have
// demo data) can reuse the same caching/dedup path without re-parsing a string.
//
// forceRefresh (per-track Retry / "Use this version"): skip the cache short-circuit and always run
// the cascade, then UPDATE the existing row in place. Bulk import leaves it false so cached hits
// stay fast. Cache hits otherwise require usable features (see the usableCache check below).
//
// Returns the Supabase row augmented with _meta: { versionWarning, retriedCount,
// variationIndex, resolvedVia, variations, rejected } for the reconciliation layer. _meta is
// NOT stored in the DB (but resolved_via IS a real column on the row itself).
export async function analyzeTrackParts(artist, title, { delayMs = 0, spotifyArtUrl = null, spotifyDuration = null, slowBefore = [], acceptVersion = false, forceRefresh = false } = {}) {
  // Look up any existing row. Normalized (lower+trim) to match the unique index, so a
  // case/whitespace variant of an already-imported song reuses the same row instead of duplicating.
  // We ALWAYS fetch it (even under forceRefresh) so a re-run UPDATEs that row in place rather than
  // inserting a duplicate — see the update-vs-insert branch below.
  const cached = await findCachedTrack(artist, title)

  // forceRefresh (Retry / "Use it anyway") always re-runs the lookup.
  const usableCache = isUsable(cached)
  if (!forceRefresh && usableCache) {
    console.log('[drift] cache hit:', cached.artist, '–', cached.name)
    return cached
  }
  if (forceRefresh && cached) {
    console.log('[drift] forced refresh — bypassing cache, re-running cascade for:', cached.artist, '–', cached.name)
  }

  // Stagger SoundNet calls to stay within rate limits — delay only on cache miss.
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))

  const cascade = await runCascade(artist, title, { spotifyDuration, slowBefore, acceptVersion })
  const features = cascade.features // null if nothing was accepted

  // Flag for a check, without holding the song back: nothing could be reached to confirm it.
  const versionWarning = cascade.unchecked
    ? {
        message: "Couldn't double-check this one",
        variationIndex: cascade.variationIndex,
        resolvedVia: cascade.resolvedVia,
        originalArtist: artist,
        originalTitle: title,
        matchedQuery: { artist: cascade.usedArtist, title: cascade.usedTitle },
      }
    : null

  // A tempo someone corrected by hand always stays. Otherwise SoundNet's gets a second opinion.
  const tempoLookup = !features
    ? null
    : cached?.bpm_source === 'corrected'
      ? { bpm: cached.bpm, source: 'corrected' }
      : settleTempo(features.bpm, cascade.release) // runs alongside the cover lookup below

  // Album art + 30-second preview (Slice 13) both come from ONE verified iTunes result — the match
  // that passes artist/title/duration verification (limit=10, see getVerifiedItunesMatch). Tying them
  // together means art and preview can never disagree: if the best candidate fails the duration check
  // and nothing else verifies, BOTH are null (no cover for a rejected preview).
  const [{ albumArtUrl: verifiedArt, previewUrl: verifiedPreview }, tempo] = await Promise.all([
    getVerifiedItunesMatch(artist, title, { album: cached?.album ?? null, duration: features?.duration ?? null }),
    tempoLookup,
  ])
  const featuresToStore = features ? { ...features, bpm: tempo.bpm, bpm_source: tempo.source } : {}

  // Art: the verified iTunes/Deezer cover, then a trustworthy Spotify-provided cover, then any cached
  // art. No loose limit=1 fallback — a wrong-result cover is worse than the placeholder. Uses
  // truthiness (not ??) so an empty-string art never wins over a real fallback. null → placeholder.
  let resolvedArt = null
  if (verifiedArt) resolvedArt = verifiedArt
  else if (spotifyArtUrl) resolvedArt = spotifyArtUrl
  else if (cascade.release?.art) resolvedArt = cascade.release.art // the release whose length confirmed this song
  else if (cached?.album_art_url) resolvedArt = cached.album_art_url

  // Preview: the verified iTunes/Deezer URL, then any cached URL. null → play button greyed out.
  const resolvedPreview = verifiedPreview ?? cascade.release?.preview ?? cached?.preview_url ?? null

  const track = {
    name: title,
    artist,
    album_art_url: resolvedArt,
    preview_url: resolvedPreview,
    ...(features ? featuresToStore : {}),
    // Which cascade tier resolved this track (tier1_full … tier5_fold_diacritics). Cached on the
    // row so we can see which query variant SoundNet actually matched. Only set on a hit.
    ...(features ? { resolved_via: cascade.resolvedVia } : {}),
    source: 'soundnet',
    analyzed_at: new Date().toISOString(),
    // A forced re-run that finds nothing must not throw away data the song already has.
    status: features ? (features.status ?? 'analyzed') : usableCache ? cached.status : 'unanalyzed',
    // Persisted override flag: set only when the user hit "Use this version" and a hit was accepted,
    // recording that they knowingly kept a match the duration guard would have rejected. NOT
    // underscore-prefixed, so it survives featuresToStore and is written to the DB (needs a
    // `user_accepted_version boolean` column on `tracks`).
    ...(acceptVersion && features ? { user_accepted_version: true } : {}),
  }

  // UPDATE existing row if one already exists (avoids duplicate inserts on retry).
  let savedRow
  if (cached) {
    const { data, error } = await supabase
      .from('tracks')
      .update(track)
      .eq('id', cached.id)
      .select()
      .single()
    if (error) throw new Error(`Supabase update failed: ${error.message}`)
    console.log('[drift] updated track id:', data.id)
    savedRow = data
  } else {
    const { data, error } = await supabase
      .from('tracks')
      .insert(track)
      .select()
      .single()
    if (error) {
      // The unique index on (lower(trim(artist)), lower(trim(name))) rejects a duplicate with
      // 23505. That means a concurrent import — or a case/whitespace variant that raced past the
      // cache lookup above — already inserted this song. Recover by returning the row that won the
      // race instead of failing the import. (A functional/expression index can't be a PostgREST
      // .upsert onConflict target, so we insert-then-recover rather than ON CONFLICT DO UPDATE.)
      if (error.code === '23505') {
        const existing = await findCachedTrack(artist, title)
        if (!existing) throw new Error(`Supabase insert conflicted but no existing row found: ${error.message}`)
        console.log('[drift] insert conflict, reusing existing track id:', existing.id)
        savedRow = existing
      } else {
        throw new Error(`Supabase insert failed: ${error.message}`)
      }
    } else {
      console.log('[drift] cached track id:', data.id)
      savedRow = data
    }
  }

  // Attach reconciliation metadata — not stored in Supabase.
  return {
    ...savedRow,
    _meta: {
      versionWarning,
      retriedCount: cascade.retriedCount,
      variationIndex: cascade.variationIndex,
      resolvedVia: cascade.resolvedVia,
      variations: cascade.variations,
      // Only when SoundNet answered but nothing it said could be confirmed: { kind: 'version' | 'unconfirmed', … }, so the
      // results screen can offer it instead of saying there's no data.
      rejected: cascade.rejected ?? null,
      noAnswer: cascade.noAnswer ?? false,
      slow: cascade.slow ?? [],
    },
  }
}
