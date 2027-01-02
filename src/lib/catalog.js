// What real music catalogues know about a song. SoundNet always answers with SOMETHING, even for a song that doesn't
// exist, and never says which song it used. So a hit only counts when a release by the same artist, with the same title, has
// the same length. Deezer is asked first (broad, quick, generous limits), iTunes only when Deezer can't settle it, because
// iTunes starts refusing after about 20 searches a minute.

export const LENGTH_TOLERANCE = 15 // seconds

// Accents folded, every script kept: "Rebūke" → "rebuke", "風" → "風".
const fold = (s) => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
const squash = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '')
const words = (s) => fold(s).replace(/['’`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const CREDIT = /\b(feat|ft|featuring|with|prod)\b/
// Words that describe the same recording, or a longer/shorter cut of it. The length check tells those apart.
const SAME_RECORDING = new Set('original extended radio club mix edit version album single remaster remastered explicit clean mono stereo deluxe bonus track full long short the a of from feat ft'.split(' '))

// "Syren (feat. X) - Adam Sellouk Remix" → { core: 'syren', version: ['adam', 'sellouk', 'remix'] }
export function splitTitle(title) {
  const extras = []
  const base = (title || '').replace(/[([{]([^)\]}]*)[)\]}]/g, (_, inner) => { extras.push(inner); return ' ' })
  const [head, ...tail] = base.split(/\s[-–—]\s/)
  const version = [...extras, ...tail]
    .filter((x) => !CREDIT.test(fold(x)))
    .flatMap(words)
    .filter((w) => !SAME_RECORDING.has(w) && !/^(19|20)\d\d$/.test(w))
  const core = head.replace(/\s(feat\.?|ft\.?|featuring)\s.*$/i, '')
  return { core: squash(core) || squash(title), version }
}

// 0–1, from how many letters have to change to turn one into the other.
export function likeness(a, b) {
  if (a === b) return 1
  if (!a || !b) return 0
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return 1 - row[b.length] / Math.max(a.length, b.length)
}

const artistNames = (artist) => (artist || '').split(/[,&/()]|\bfeat\.?\b|\bft\.?\b|\bvs\.?\b|\s[x×]\s/i).map(squash).filter(Boolean)

// 'exact' | 'near' (a small typo) | 'artist' (right artist, another title) | null
export function compareRelease(artist, title, release) {
  const names = [squash(artist), ...artistNames(artist)]
  const theirs = [squash(release.artist), ...artistNames(release.artist)]
  const artistScore = Math.max(0, ...names.flatMap((n) => theirs.map((t) => likeness(n, t))))
  if (artistScore < 0.75) return null

  const want = splitTitle(title), have = splitTitle(release.title)
  const sameVersion = want.version.length
    ? want.version.filter((w) => have.version.includes(w)).length >= want.version.length / 2
    : have.version.length === 0
  const titleScore = likeness(want.core, have.core)
  if (!sameVersion || titleScore < 0.75) return 'artist'
  return artistScore === 1 && titleScore === 1 ? 'exact' : 'near'
}

const bareQuery = (artist, title) => {
  const t = (title || '').replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\s[-–—]\s.*$/, '').trim()
  const version = splitTitle(title).version.join(' ')
  return `${artist.split(',')[0].trim()} ${t || title} ${version}`.replace(/\s+/g, ' ').trim()
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  if (data.error) throw new Error(data.error.message || 'catalogue error') // Deezer reports its limit this way, with a 200
  return data
}

async function search(source, artist, title) {
  const q = encodeURIComponent(bareQuery(artist, title))
  const found = source === 'Deezer'
    ? ((await getJson(`/api/deezer/search?q=${q}&limit=15`)).data ?? []).map((r) => ({ source, id: r.id, artist: r.artist?.name, title: r.title, duration: r.duration, preview: r.preview || null, art: r.album?.cover_xl || r.album?.cover_big || null }))
    : ((await getJson(`/api/itunes/search?term=${q}&entity=song&limit=15`)).results ?? []).map((r) => ({ source, id: r.trackId, artist: r.artistName, title: r.trackName, duration: r.trackTimeMillis != null ? r.trackTimeMillis / 1000 : null, preview: r.previewUrl || null, art: r.artworkUrl100?.replace('100x100bb', '600x600bb') || null }))
  return found.map((r) => ({ ...r, match: compareRelease(artist, title, r) })).filter((r) => r.match)
}

// One lazy lookup per song, shared by every wording the cascade tries.
export function openCatalog(artist, title) {
  const cache = {}
  const from = (source) => (cache[source] ??= search(source, artist, title).then((releases) => ({ releases }), (err) => ({ releases: [], failed: err.message })))
  const nonLatin = !/[a-z0-9]/i.test(fold(title))

  // Judge a length SoundNet came back with:
  //   { verdict: 'confirmed', release }   a real release of this song has this length
  //   { verdict: 'length', release }      the song is real, but every release of it has another length (nearest one given)
  //   { verdict: 'unknown' }              no catalogue has this song, so nothing backs the answer up
  //   { verdict: 'unchecked' }            no catalogue could be reached
  // `partial: true` on 'length' and 'unknown' means one catalogue didn't answer (iTunes does that in a big import), so the other
  // one's no isn't final: the song should be asked about again.
  async function check(duration) {
    let nearest = null, failures = 0
    for (const source of ['Deezer', 'iTunes']) {
      const { releases, failed } = await from(source)
      if (failed) failures += 1
      const songs = releases.filter((r) => r.match !== 'artist')
      if (duration == null && songs.length) return { verdict: 'confirmed', release: songs[0] }
      const off = (r) => Math.abs((r.duration ?? Infinity) - duration)
      const best = [...songs].sort((a, b) => off(a) - off(b) || (a.match === 'exact' ? -1 : 1))[0]
      if (best && off(best) <= LENGTH_TOLERANCE) {
        const twins = songs.filter((r) => r !== best && r.match === best.match && Math.abs(r.duration - best.duration) <= 3).map((r) => r.id)
        return { verdict: 'confirmed', release: { ...best, twins } }
      }
      // Catalogues often list a Japanese title, say, in Latin letters. The same artist and the very same length is enough.
      const translated = nonLatin && releases.find((r) => off(r) <= 2)
      if (translated) return { verdict: 'confirmed', release: translated }
      if (best && best.duration != null && (!nearest || off(best) < off(nearest))) nearest = best
    }
    const partial = failures === 1
    if (nearest) return { verdict: 'length', release: nearest, partial }
    return { verdict: failures === 2 ? 'unchecked' : 'unknown', partial }
  }

  // A length that isn't this song's may be another version's: "Opus" when "Opus - Four Tet Remix" was asked for. Its title, or
  // null. Only reads what check() already fetched.
  async function otherVersion(duration) {
    const { core } = splitTitle(title)
    for (const source of ['Deezer', 'iTunes']) {
      const hit = (await from(source)).releases.find((r) => r.match === 'artist' && Math.abs((r.duration ?? Infinity) - duration) <= 3 && splitTitle(r.title).core === core)
      if (hit) return hit.title
    }
    return null
  }

  // The catalogue's own spelling, for when SoundNet doesn't get on with the one we were given.
  async function spelling() {
    for (const source of ['Deezer', 'iTunes']) {
      const { releases } = await from(source)
      const r = releases.find((x) => x.match === 'exact') ?? releases.find((x) => x.match === 'near')
      if (r) return { artist: r.artist, title: r.title }
    }
    return null
  }

  from('Deezer') // start now, alongside SoundNet
  return { check, otherVersion, spelling }
}

// Deezer's tempo for one of its releases, or null. It only has one for some songs.
export async function deezerTempo(id) {
  try {
    const { bpm, preview } = await getJson(`/api/deezer/track/${id}`)
    return { bpm: bpm > 0 ? bpm : null, preview: preview || null }
  } catch {
    return { bpm: null, preview: null }
  }
}
