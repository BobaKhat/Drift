import { supabase } from './supabase'
import { getVerifiedItunesMatch, lookupItunesPreview } from './itunes'
// Demo tracks' iTunes track IDs, keyed by "name|artist" (same pattern as restingFigures). The demo rows
// are served from Supabase, not this JSON, so the ID can't ride on the track object — it's looked up here
// by name/artist at play time. Imports / non-demo tracks aren't in the map and fall through to their URL.
import ITUNES_IDS from '../data/itunesIds.json'

// Lazy resolver + cache for a track's 30-second preview URL (Slice 13, Decision #76). Mirrors the
// album-art model: a preview is looked up at most once, persisted to Supabase (tracks.preview_url),
// and reused for the rest of the session. Resolving lazily (only the open deck + the next chain song
// ever look one up) is far cheaper than a bulk backfill across the 160+ song library.

// Session cache keyed by track id. Stores `null` too — a track resolved with no preview shouldn't be
// re-fetched (its play button stays disabled for the session).
const previewCache = new Map() // id -> url | null

// Registered by usePlaylistStore so a lazy preview lookup can also push newly-discovered album art
// into the live `activeTracks` state — self-healing art with no separate backfill pass.
let onArtResolved = null
export function setArtResolvedHandler(fn) { onArtResolved = fn }

// Registered by usePlaylistStore so a fresh preview URL (e.g. a force re-resolve of an expired Deezer
// token) is pushed back into the live `activeTracks` state. Without this the stale in-memory
// track.preview_url short-circuits resolvePreview on the next play — and the once-per-session error
// retry has already been spent — so a re-resolved track would silently fail on its second play.
let onPreviewResolved = null
export function setPreviewResolvedHandler(fn) { onPreviewResolved = fn }

// Best-effort persist. Wrapped so a missing preview_url column or unreachable Supabase never breaks
// playback — the in-memory cache still serves the current session. On a successful write of a real
// URL, notifies the registered handler so the live state replaces any stale URL without a reload.
async function persist(id, url) {
  if (!id) return
  try {
    const { error } = await supabase.from('tracks').update({ preview_url: url }).eq('id', id)
    if (!error && url) onPreviewResolved?.(id, url)
  } catch {
    /* ignore — playback works from the cache regardless */
  }
}

// Best-effort art write-back: the SAME verified result that resolved playback also carries album
// art, so a track with a null album_art_url gets it for free. Only fires when the caller had no art
// yet (never overwrites an existing cover). Notifies the registered handler on success so the UI
// updates without a reload.
async function persistArt(id, url) {
  if (!id || !url) return
  try {
    const { error } = await supabase.from('tracks').update({ album_art_url: url }).eq('id', id)
    if (!error) onArtResolved?.(id, url)
  } catch {
    /* ignore — art backfill is best-effort, playback already succeeded */
  }
}

// Resolve a track's preview URL. Order: `force` skips every cache (used to refresh an expired Deezer
// token); otherwise the stored tracks.preview_url, then the session cache, then a fresh iTunes→Deezer
// lookup (which is persisted + cached). Returns a URL, or null when the track has no preview.
export async function resolvePreview(track, { force = false } = {}) {
  if (!track) return null
  // Hard block: preview_blocked flags a track whose preview was confirmed (by listening) to be the
  // WRONG audio — a mismatch the artist/title/duration verification couldn't catch. Return null before
  // any cache read or lookup so the deck greys the play button out permanently. Without this, nulling
  // preview_url alone doesn't stick: the lazy lookup below just re-resolves the same wrong preview and
  // re-persists it on the next play. Checked even under `force` — a blocked track must never resolve.
  if (track.preview_blocked) return null
  // Fresh-at-play-time (demo library): re-resolve a FRESH preview URL by iTunes track ID every play, since
  // the stored URL expires. The ID comes from the track row if present, else the bundled name|artist map.
  // The stored preview_url is the fallback below (and a full search if that's gone too).
  const itunesId = track.itunes_id ?? ITUNES_IDS[`${track.name}|${track.artist}`]
  if (itunesId) {
    const fresh = await lookupItunesPreview(itunesId)
    if (fresh) return fresh
  }
  if (!force) {
    if (track.preview_url) return track.preview_url
    if (previewCache.has(track.id)) return previewCache.get(track.id)
  }
  const { albumArtUrl, previewUrl: url } = await getVerifiedItunesMatch(track.artist, track.name, {
    album: track.album ?? null,
    duration: track.duration ?? null,
  })
  previewCache.set(track.id, url)
  await persist(track.id, url)
  if (!track.album_art_url && albumArtUrl) await persistArt(track.id, albumArtUrl)
  return url
}

// "Look again" on the cleanup screen: a fresh lookup for a song that's missing its preview, its cover or both. Saves only what
// was missing and turned up, so a miss never costs the song what it already has. Returns the song as it is now.
export async function findMissing(track) {
  const { albumArtUrl, previewUrl } = await getVerifiedItunesMatch(track.artist, track.name, {
    album: track.album ?? null,
    duration: track.duration ?? null,
  })
  const found = { ...track }
  if (!track.preview_url && previewUrl) {
    found.preview_url = previewUrl
    previewCache.set(track.id, previewUrl)
    await persist(track.id, previewUrl)
  }
  if (!track.album_art_url && albumArtUrl) {
    found.album_art_url = albumArtUrl
    await persistArt(track.id, albumArtUrl)
  }
  return found
}
