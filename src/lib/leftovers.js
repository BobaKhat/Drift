import { splitTitle } from './catalog'
import { songIssues } from './songCheck'

// A leftover is a song from an import that isn't on the map yet:
//   { key, u }             no usable data. `u` is what import.js knows about it (kind, artist, title, url...)
//   { key, track, why }    ready to go on the map, but something about it needs a yes first
// plus `out: true` once the person leaves it out. Left-out songs are kept so that can be undone later.
export const missingItem = (u) => ({ key: `u:${u.originalText}`, u })
export const heldItem = (track, warning, key = `t:${track.id}`) => {
  const { _meta, ...row } = track
  return { key, track: row, why: warning ? 'We couldn’t double-check this one' : null }
}

const isVersion = (u) => u.kind === 'version' || u.kind === 'unconfirmed'

// Which group of the cleanup screen it belongs in: 'version', 'none' (no data) or 'extra' (no audio or cover).
export function groupOf({ u, track, why }) {
  if (u) return isVersion(u) ? 'version' : 'none'
  return why || songIssues(track)?.match ? 'version' : 'extra'
}

const seconds = (fmt) => { const [m, s] = fmt.split(':').map(Number); return m * 60 + s }

// Why it's waiting, in plain words: { why, lengths }.
export function reasonFor({ u, track, why }) {
  if (track) {
    const issues = songIssues(track)
    return { why: why ?? issues?.match ?? [issues?.audio, issues?.cover].filter(Boolean).join(', ').replace(', No', ' or').replace(' album cover', ' cover') }
  }
  if (u.kind === 'noanswer') return { why: 'The music data service didn’t answer in time' }
  if (u.kind === 'url') return { why: 'Spotify didn’t tell us which song this is' }
  if (u.kind === 'dead') return { why: 'This link doesn’t open a song' }
  if (u.kind === 'unparseable') return { why: 'We couldn’t read this line' }
  if (u.kind === 'unconfirmed') return { why: 'We found data, but can’t tell if it’s for this song' }
  if (u.kind !== 'version') return { why: 'We couldn’t find data for this song' }

  const found = u.soundnetDurationFmt, real = u.referenceDurationFmt
  const lengths = found && real
    ? u.referenceSource === 'Spotify' ? `Yours is ${real}, this one is ${found}` : `${u.referenceSource} lists it at ${real}, this one is ${found}`
    : null
  if (u.foundTitle) {
    const original = !splitTitle(u.foundTitle).version.length && splitTitle(u.title).version.length
    const asked = /remix/i.test(u.title) ? 'remix' : 'version you asked for'
    return { why: original ? `We found the original, not the ${asked}` : `We found “${u.foundTitle}”`, lengths }
  }
  return { why: lengths ? `We only found a ${seconds(found) < seconds(real) ? 'shorter' : 'longer'} version` : 'We only found a different version', lengths }
}
