import ITUNES_IDS from '../data/itunesIds.json'

// What Orion isn't sure of, or couldn't find, about a song on the map. Read from what the import saved on its row:
//   match: its data may belong to another version. Either someone pressed "Use it anyway" (user_accepted_version), or
//          it was only found with the version cut off its title (resolved_via tier 4, see pipeline.js)
//   audio: no 30-second preview
//   cover: no album art
const CUT_VERSION = 'tier4_strip_version'
// What tier 4 cuts isn't always another version: these name the song itself.
const SAME_SONG = /^(original( mix| version)?$|from )/i

const cutFrom = (title) => title?.match(/\s-\s(.*)$/)?.[1]?.trim() ?? ''
const mainTitle = (title) => title.replace(/\s-\s.*$/, '').trim()

function matchDoubt(track) {
  if (track.resolved_via === CUT_VERSION) {
    const cut = cutFrom(track.name)
    if (cut && !SAME_SONG.test(cut)) return `Found as “${mainTitle(track.name)}”, not the “${cut}”`
  }
  return track.user_accepted_version ? 'Added without a confirmed match' : null
}

// Demo songs have no stored preview when they're looked up fresh on every play (see preview.js).
const hasAudio = (t) => !t.preview_blocked && !!(t.preview_url || t.itunes_id || ITUNES_IDS[`${t.name}|${t.artist}`])

// → { match, audio, cover }, each the reason in plain words or null, or null when there's nothing to say.
export function songIssues(track) {
  const match = matchDoubt(track)
  const audio = hasAudio(track) ? null : track.preview_blocked ? 'The preview we had was the wrong song' : 'No audio preview'
  const cover = track.album_art_url ? null : 'No album cover'
  return match || audio || cover ? { match, audio, cover } : null
}

// Imported before the match was written down, so nobody can say how good it is.
export const matchUnknown = (t) => !t.resolved_via && !t.user_accepted_version && t.source !== 'demo'

// What a new song has to be cleared of before it goes on the map by itself.
export const needsCheck = (track, warning = null) => !!warning || !!songIssues(track)
