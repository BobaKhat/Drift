import { useState } from 'react'
import { usePlaylistStore } from '../../store/usePlaylistStore'
import { C, FONT, RADIUS, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_SM } from './tokens'
import { EditorialCard, PrimaryButton } from './pieces'

function defaultName() {
  const d = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `Import – ${d}`
}

// Small inline action key for the retry / version rows — the app's raised ghost key (PF_MODULE surface +
// accent label, lifting on hover), replacing the old transparent outline buttons so every control reads as
// a tactile key.
function RowActionButton({ onClick, disabled, busy, quiet, children, style }) {
  const [hover, setHover] = useState(false)
  const lift = hover && !disabled && !busy
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        height: 36, padding: '0 14px', borderRadius: RADIUS.pill, border: 'none',
        background: PF_MODULE,
        boxShadow: lift ? PF_SHADOW_RAISED : PF_SHADOW_RAISED_SM,
        transform: lift ? 'translateY(-1px)' : 'translateY(0)',
        color: quiet ? C.textSecondary : C.accent1, fontFamily: FONT, fontSize: 13, fontWeight: 500,
        opacity: disabled ? 0.45 : 1,
        cursor: busy ? 'wait' : disabled ? 'not-allowed' : 'pointer',
        whiteSpace: 'nowrap', flexShrink: 0,
        transition: 'box-shadow 160ms ease, transform 160ms ease',
        ...style,
      }}
    >
      {children}
    </button>
  )
}

const canRetryAsIs = (u) => u.kind === 'noanswer' || u.kind === 'url' || u.kind === 'nodata'
const canKeep = (u) => u.kind === 'version' || u.kind === 'unconfirmed'

// Why a song isn't on the map, in plain words. `tried` is the person's last go from this screen, if any: 'again'
// (as it was) or 'typed' (with a name they gave).
function reasonFor(u, tried) {
  if (u.kind === 'noanswer') return tried ? 'Still no answer. Give it a minute and try again.' : 'The music data service didn’t answer in time'
  if (u.kind === 'url') return tried ? 'Spotify still isn’t answering. Give it a minute and try again.' : 'Spotify didn’t tell us which song this is'
  if (u.kind === 'dead') return 'This link doesn’t open a song'
  if (u.kind === 'unparseable') return 'We couldn’t read this line. Who’s it by, and what’s it called?'
  if (u.kind === 'version') {
    if (!u.soundnetDurationFmt || !u.referenceDurationFmt) return 'We only found a different version'
    // Only a Spotify link says which version is theirs. For a typed name it's the nearest release Deezer or iTunes lists.
    return u.referenceSource === 'Spotify'
      ? `We only found a ${u.soundnetDurationFmt} version. Yours is ${u.referenceDurationFmt}.`
      : `We found a ${u.soundnetDurationFmt} version, but ${u.referenceSource} lists it at ${u.referenceDurationFmt}`
  }
  if (u.kind === 'unconfirmed') return 'We found data, but can’t tell if it’s for this song. Is the name right?'
  return tried === 'typed' ? 'Nothing found under that name. Check the spelling.' : tried ? 'Still nothing for this song' : 'We couldn’t find audio data for this song'
}

function RowArt({ url }) {
  const box = { width: 44, height: 44, borderRadius: 6, flexShrink: 0 }
  return url
    ? <img src={url} alt="" draggable={false} style={{ ...box, objectFit: 'cover', display: 'block' }} />
    : <div aria-hidden style={{ ...box, background: 'rgba(255,255,255,0.06)', color: C.iconPrimary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>♪</div>
}

const rowCard = { background: C.card, border: `1px solid ${C.border}`, borderRadius: RADIUS.well, padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }
const oneLine = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

// Cover, title, artist: every row leads with which song it's about.
function RowSong({ artUrl, title, artist, children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <RowArt url={artUrl} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div title={title} style={{ ...oneLine, fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.textPrimary }}>{title}</div>
        {artist && <div title={artist} style={{ ...oneLine, fontFamily: FONT, fontSize: 12, color: C.textSecondary }}>{artist}</div>}
      </div>
      {children}
    </div>
  )
}

// A song that didn't make it: which one, why, and the one thing most likely to help. Trying again as-is comes first
// when nothing was wrong with the name; typing a name is there for when something was.
function UnresolvedRow({ entry, busy, tried, onRetry, onAccept }) {
  const nameless = entry.kind === 'unparseable' || entry.kind === 'dead'
  const [editing, setEditing] = useState(nameless)
  const [artist, setArtist] = useState(entry.artist)
  const [title, setTitle] = useState(entry.title)

  const startEdit = () => { setArtist(entry.artist); setTitle(entry.title); setEditing(true) }
  const ready = artist.trim() && title.trim()
  const search = (e) => { e.preventDefault(); if (ready && !busy) onRetry(entry, { artist: artist.trim(), title: title.trim() }) }

  const heading = entry.title || (entry.kind === 'unparseable' ? entry.originalText : 'Spotify link')
  const input = { flex: 1, minWidth: 0, fontSize: 13, padding: '8px 10px' }

  return (
    <div style={rowCard}>
      <RowSong artUrl={entry.artUrl} title={heading} artist={entry.artist}>
        {!editing && (
          <>
            <RowActionButton quiet onClick={startEdit} disabled={busy}>Edit name</RowActionButton>
            {canRetryAsIs(entry) && <RowActionButton onClick={() => onRetry(entry)} busy={busy}>Try again</RowActionButton>}
            {canKeep(entry) && <RowActionButton onClick={() => onAccept(entry)} busy={busy}>Use it anyway</RowActionButton>}
          </>
        )}
      </RowSong>
      <div aria-live="polite" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontFamily: FONT, fontSize: 12, lineHeight: '17px', color: C.amber }}>
        <span style={busy ? { color: C.textSecondary } : undefined}>
          {busy ? 'Looking it up. This can take a minute.' : reasonFor(entry, tried)}
        </span>
        {entry.url && entry.kind !== 'dead' && (
          <a href={entry.url} target="_blank" rel="noreferrer" style={{ color: C.textSecondary, textDecoration: 'underline', textUnderlineOffset: 3, whiteSpace: 'nowrap' }}>
            Open in Spotify
          </a>
        )}
      </div>
      {editing && (
        <form onSubmit={search} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artist" aria-label="Artist" className="drift-field" style={input} />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" className="drift-field" style={input} />
          {!nameless && <RowActionButton quiet onClick={() => setEditing(false)} disabled={busy}>Cancel</RowActionButton>}
          <RowActionButton onClick={search} disabled={!ready} busy={busy}>Search</RowActionButton>
        </form>
      )}
    </div>
  )
}

// A song that IS on the map, but that nothing could confirm, e.g. because Deezer and iTunes were both unreachable.
function VersionWarningRow({ w }) {
  const found = w.matchedQuery?.title ? `“${w.matchedQuery.title}” by ${w.matchedQuery.artist}` : 'a different name'
  const lengths = w.soundnetDurationFmt && w.itunesDurationFmt ? ` It’s ${w.soundnetDurationFmt} long, yours is ${w.itunesDurationFmt}.` : ''
  return (
    <div style={rowCard}>
      <RowSong title={w.originalTitle ?? w.originalText} artist={w.originalArtist} />
      <span style={{ fontFamily: FONT, fontSize: 12, lineHeight: '17px', color: C.textSecondary }}>{`On your map, matched to ${found}.${lengths}`}</span>
    </div>
  )
}

// Final-misses panel. By the time this shows, the mapped tracks are already linked and plotted on the
// live map — the import sweep wrote them as they landed. So this panel's job is narrow: report the hit
// count, let the user rename the auto-created playlist, and give the leftover misses a place to be
// retried (each retry runs the V2–V4 cascade and, on success, links + plots live). It only appears
// when something's left to sort out; a fully-resolved import shows no panel.
export default function ReconciliationCard() {
  const { reconciliation, finishReconcile, retry, acceptVersion, playlists, importPlaylistId } = usePlaylistStore()

  // Prefill the rename field with the imported playlist's current name. Not the active playlist's: the user may
  // have switched away while the import ran.
  const currentName = playlists.find((p) => p.id === importPlaylistId)?.name
  const [name, setName] = useState(() => currentName || defaultName())

  const mappedCount = reconciliation?.mappedCount ?? 0
  const unresolved = reconciliation?.unresolved ?? []
  const warnings = reconciliation?.warnings ?? []

  const [busy, setBusy] = useState(() => new Set())
  const [tried, setTried] = useState({}) // originalText → 'again' | 'typed'
  const run = async (u, how, action) => {
    const key = u.originalText
    setBusy((prev) => new Set(prev).add(key))
    try { await action() } catch (err) { console.error('[drift] retry failed:', err) }
    setBusy((prev) => { const next = new Set(prev); next.delete(key); return next })
    setTried((prev) => ({ ...prev, [key]: how }))
  }
  const retryOne = (u, edit) => run(u, edit ? 'typed' : 'again', () => retry(u, edit))
  const acceptOne = (u) => run(u, 'again', () => acceptVersion(u.originalText, u.artist, u.title))

  const retryable = unresolved.filter((u) => canRetryAsIs(u) && !busy.has(u.originalText))
  const retryAll = async () => {
    const queue = [...retryable]
    const worker = async () => { while (queue.length) await retryOne(queue.shift()) }
    await Promise.all([worker(), worker(), worker()]) // three at a time, like the import itself
  }

  return (
    // Fixed, viewport-bounded height: the modal is the SAME size no matter how many warnings/retries
    // are inside, and can never grow into the browser's top/bottom edges. On short screens the
    // min() clamps it to the viewport (minus a margin); the variable content scrolls internally.
    <EditorialCard width={570} style={{ gap: 20, alignItems: 'stretch', height: 'min(620px, calc(100vh - 48px))' }}>
      <h1 style={{ fontFamily: FONT, fontSize: 28, fontWeight: 600, color: C.textPrimary, letterSpacing: '-1px', margin: 0, flexShrink: 0 }}>
        Your map is ready
      </h1>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
        <label style={{ fontFamily: FONT, fontSize: 12, color: C.textSecondary }}>Playlist name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} className="drift-field" style={{ height: 44 }} />
      </div>

      {/* Everything variable (summary counts, version warnings, retry rows) shares ONE scroll region
          that flexes to fill the fixed-height card, so the modal's overall size never changes with the
          amount of content — only this middle area scrolls. */}
      <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {/* Mapped total — songs plotted on the map by the import sweep. */}
          <span style={{ fontFamily: FONT, fontSize: 14, color: C.green }}>
            {`● ${mappedCount} song${mappedCount === 1 ? '' : 's'} on your map`}
          </span>
        </div>

        {unresolved.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 36 }}>
              <h2 style={{ fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.textPrimary, margin: 0 }}>
                {`${unresolved.length} ${unresolved.length === 1 ? 'song' : 'songs'} didn’t make it`}
              </h2>
              {retryable.length > 1 && <RowActionButton onClick={retryAll} style={{ marginRight: 12 }}>Try all again</RowActionButton>}
            </div>
            {unresolved.map((u) => (
              <UnresolvedRow key={u.originalText} entry={u} busy={busy.has(u.originalText)} tried={tried[u.originalText]} onRetry={retryOne} onAccept={acceptOne} />
            ))}
          </section>
        )}

        {warnings.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.textPrimary, margin: 0 }}>Worth a check</h2>
            {warnings.map((w, i) => <VersionWarningRow key={w.originalText ?? i} w={w} />)}
          </section>
        )}
      </div>

      <div style={{ display: 'flex', gap: 15, flexShrink: 0 }}>
        <PrimaryButton
          onClick={() => finishReconcile(name.trim() || currentName || defaultName())}
          style={{ flex: 1 }}
        >
          Done
        </PrimaryButton>
      </div>
    </EditorialCard>
  )
}
