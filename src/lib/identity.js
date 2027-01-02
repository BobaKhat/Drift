// Per-browser identity for personal data — NOT auth. 'demo' is a shared, permanent bucket every
// visitor can read (Demo 1 / Demo 2); this id is what tags a browser's OWN imports so they never
// collide with 'demo' or another visitor's data. A fresh/incognito browser has no stored id yet,
// so it generates a new one on the spot with nothing owned under it — which is exactly what keeps
// anonymous visitors scoped to demo-only.
const USER_ID_KEY = 'drift:user_id'
const SAW_DEMO_KEY = 'drift:saw_demo'
const LAST_PLAYLIST_KEY = 'drift:last_playlist'

export function getUserId() {
  let id = localStorage.getItem(USER_ID_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(USER_ID_KEY, id)
  }
  return id
}

// Tracks whether THIS browser has previously chosen "explore the demo library" from the welcome
// screen, so a returning visitor skips straight back to it instead of re-seeing welcome — without
// that, the welcome check (scoped to the user's own rows) would never find demo's shared rows.
export function hasSeenDemo() {
  return localStorage.getItem(SAW_DEMO_KEY) === 'true'
}

export function markSeenDemo() {
  localStorage.setItem(SAW_DEMO_KEY, 'true')
}

// The playlist this browser had open last, so a refresh comes back to it (and to the path saved on it)
// instead of always landing on the first one.
export function getLastPlaylistId() {
  return localStorage.getItem(LAST_PLAYLIST_KEY)
}

export function rememberPlaylist(id) {
  localStorage.setItem(LAST_PLAYLIST_KEY, id)
}

// This browser's own playlist edits: { names: { [id]: name }, hidden: [id], removed: { [playlistId]: [trackId] }, kept: [trackId] }. They live here, not in Supabase,
// because the anon key can't update or delete playlist rows (see supabase/schema.sql), so a rename sent there
// matches 0 rows and silently does nothing. Nothing is lost by it: a playlist is only ever listed for the browser
// whose USER_ID_KEY owns it. Demo playlists are shared rows, so this also keeps edits to them private.
const PLAYLIST_EDITS_KEY = 'drift:playlist_edits'

function getPlaylistEdits() {
  try {
    const edits = JSON.parse(localStorage.getItem(PLAYLIST_EDITS_KEY))
    return { names: edits?.names ?? {}, hidden: edits?.hidden ?? [], removed: edits?.removed ?? {}, kept: edits?.kept ?? [] }
  } catch {
    return { names: {}, hidden: [], removed: {}, kept: [] }
  }
}

const savePlaylistEdits = (edits) => localStorage.setItem(PLAYLIST_EDITS_KEY, JSON.stringify(edits))

export function applyPlaylistEdits(playlists) {
  const { names, hidden, removed } = getPlaylistEdits()
  return playlists.filter((p) => !hidden.includes(p.id))
    .map((p) => ({ ...p, name: names[p.id] ?? p.name, count: Math.max(0, p.count - (removed[p.id]?.length ?? 0)) }))
}

export function savePlaylistName(id, name) {
  const edits = getPlaylistEdits()
  savePlaylistEdits({ ...edits, names: { ...edits.names, [id]: name } })
}

export function hidePlaylist(id) {
  const edits = getPlaylistEdits()
  savePlaylistEdits({ ...edits, hidden: [...new Set([...edits.hidden, id])] })
}

export function unhidePlaylists(ids) {
  const edits = getPlaylistEdits()
  savePlaylistEdits({ ...edits, hidden: edits.hidden.filter((id) => !ids.includes(id)) })
}

// Songs taken out of a playlist (`removed`), and songs the person looked at and is happy with (`kept`, see songCheck.js).
export const getRemovedSongs = (playlistId) => new Set(getPlaylistEdits().removed[playlistId])

export function setSongsRemoved(playlistId, trackIds, isRemoved) {
  const edits = getPlaylistEdits()
  const gone = new Set(edits.removed[playlistId])
  trackIds.forEach((id) => (isRemoved ? gone.add(id) : gone.delete(id)))
  savePlaylistEdits({ ...edits, removed: { ...edits.removed, [playlistId]: [...gone] } })
}

export const getKeptSongs = () => getPlaylistEdits().kept

export function setSongKept(trackId, isKept) {
  const edits = getPlaylistEdits()
  const kept = edits.kept.filter((id) => id !== trackId)
  if (isKept) kept.push(trackId)
  savePlaylistEdits({ ...edits, kept })
  return kept
}

// Songs from an import that aren't on the map yet, per playlist, until the person decides on each (see lib/leftovers.js).
const LEFTOVERS_KEY = 'drift:leftovers'

export function getLeftovers() {
  try { return JSON.parse(localStorage.getItem(LEFTOVERS_KEY)) ?? {} } catch { return {} }
}

export function saveLeftovers(leftovers) {
  try { localStorage.setItem(LEFTOVERS_KEY, JSON.stringify(leftovers)) } catch (err) { console.error('[drift] saving the leftover songs failed:', err) }
}
