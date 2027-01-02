import { useEffect, useRef, useState } from 'react'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { songIssues, matchUnknown } from '../lib/songCheck'
import { groupOf, reasonFor } from '../lib/leftovers'
import { C, FONT } from './import/tokens'
import { EditorialCard, PrimaryButton, RowActionButton } from './import/pieces'
import { SongThumb } from './SongListRow'

// The cleanup screen: every song in a playlist that needs a decision, in one place. Opens by itself after an import that left
// something over, and later from the playlist's row or its three dots, as the same list.
//
// Two kinds of song end up here. Most are leftovers, which aren't on the map until you say so (lib/leftovers.js). The others
// are on it already, from before Orion asked first. Groups go by what the problem means for a set, and only the first starts
// open.

const GROUPS = [
  { id: 'version', title: 'We found a different version', note: 'Its tempo and key may not match yours, so you decide.' },
  { id: 'none', title: 'No data yet', note: 'Without it, we can’t place these on the map or use them in a set.' },
  { id: 'extra', title: 'No audio or cover', note: 'These work in a set, but you can’t hear the ones without audio.' },
]
const canRetry = (u) => u.kind === 'noanswer' || u.kind === 'url' || u.kind === 'nodata'
const oneLine = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const small = { margin: 0, fontFamily: FONT, fontSize: 12, lineHeight: '17px', color: C.textSecondary }
const textButton = { padding: 0, background: 'none', border: 'none', fontFamily: FONT, fontSize: 12, cursor: 'pointer' }

const songOf = ({ u, track }) => (track
  ? { title: track.name, artist: track.artist, art: track.album_art_url }
  : { title: u.title || (u.kind === 'unparseable' ? u.originalText : 'Spotify link'), artist: u.artist || (u.title ? '' : u.url ?? ''), art: u.artUrl })

function Song({ item, onMap, busy, note, done, onMain, onOut, onName }) {
  const { u } = item
  const nameless = !!u && (u.kind === 'unparseable' || u.kind === 'dead')
  const [editing, setEditing] = useState(nameless)
  const [artist, setArtist] = useState(u ? u.artist : item.track.artist)
  const [title, setTitle] = useState(u ? u.title : item.track.name)
  const ready = artist.trim() && title.trim()
  const search = (e) => { e.preventDefault(); if (ready && !busy) onName({ artist: artist.trim(), title: title.trim() }) }

  const song = songOf(done?.track ? { track: done.track } : item), { why, lengths } = reasonFor(item), group = groupOf(item)
  const faded = done?.faded ? 0.45 : 1
  const main = onMap ? 'Keep' : group === 'extra' ? 'Add to map' : group === 'version' ? 'Use this version' : canRetry(u) ? 'Try again' : null

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ opacity: faded }}><SongThumb url={song.art} size={48} /></div>
        <div style={{ flex: 1, minWidth: 0, fontFamily: FONT, opacity: faded }}>
          <div title={song.title} style={{ ...oneLine, fontSize: 14, fontWeight: 600, color: C.textPrimary }}>{song.title}</div>
          {song.artist && <div title={song.artist} style={{ ...oneLine, fontSize: 12, color: C.textSecondary }}>{song.artist}</div>}
          {!done && (
            <div aria-live="polite" style={{ ...small, marginTop: 3 }}>
              <div style={{ color: busy ? C.textSecondary : C.amber }}>{busy ? 'Looking. This can take a minute.' : note ?? why}</div>
              {lengths && !busy && <div>{lengths}</div>}
              {!busy && !editing && (u?.url || main !== null) && (group !== 'extra' || u) && (
                <div style={{ display: 'flex', gap: 14, marginTop: 2 }}>
                  <button type="button" className="drift-quiet-link" onClick={() => setEditing(true)} style={textButton}>Edit name</button>
                  {u?.url && <a className="drift-quiet-link" href={u.url} target="_blank" rel="noreferrer">Open in Spotify</a>}
                </div>
              )}
            </div>
          )}
        </div>
        {done ? (
          <span style={{ display: 'flex', gap: 12, fontFamily: FONT, fontSize: 12, color: done.faded || done.quiet ? C.textSecondary : C.green, whiteSpace: 'nowrap' }}>
            {done.text}
            {done.undo && <button type="button" onClick={done.undo} style={{ ...textButton, color: C.accent1, fontWeight: 600 }}>{done.undoLabel ?? 'Undo'}</button>}
          </span>
        ) : !editing && (
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <RowActionButton quiet onClick={onOut} disabled={busy}>{onMap ? 'Remove' : 'Leave out'}</RowActionButton>
            {main && <RowActionButton onClick={onMain} busy={busy}>{main}</RowActionButton>}
          </div>
        )}
      </div>
      {editing && !done && (
        <form onSubmit={search} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artist" aria-label="Artist" className="drift-field" style={{ flex: 1, minWidth: 0, fontSize: 13, padding: '8px 10px' }} />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" className="drift-field" style={{ flex: 1, minWidth: 0, fontSize: 13, padding: '8px 10px' }} />
          <RowActionButton quiet onClick={nameless ? onOut : () => setEditing(false)} disabled={busy}>{nameless ? 'Leave out' : 'Cancel'}</RowActionButton>
          <RowActionButton onClick={search} disabled={!ready} busy={busy}>Search</RowActionButton>
        </form>
      )}
    </div>
  )
}

// A group's heading: presses open and shut, with its count on show either way.
function Group({ title, note, count, open, onToggle, actions, children }) {
  const [hover, setHover] = useState(false)
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 40 }}>
        <button
          type="button" onClick={onToggle} aria-expanded={open} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: 0, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}
        >
          <svg width="12" height="8" viewBox="0 0 12 8" fill="none" aria-hidden="true" style={{ flexShrink: 0, color: hover ? C.accent1 : C.textSecondary, transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform 220ms ease, color 160ms ease' }}>
            <path d="M1 1.5L6 6l5-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontFamily: FONT, fontSize: 14, lineHeight: '20px', fontWeight: 600, color: C.textPrimary }}>{title} <span style={{ fontWeight: 400, color: C.textSecondary }}>{count || ''}</span></span>
            {note && <span style={{ ...small, display: 'block' }}>{note}</span>}
          </span>
        </button>
        {open && actions}
      </div>
      {open && children}
    </section>
  )
}

export default function Cleanup() {
  const {
    cleanup, closeCleanup, playlists, activePlaylistId, activeTracks, leftovers, songsToCheck, keptSongs, removedTracks,
    addLeftover, retryLeftover, acceptLeftover, lookAgain, leaveOut, keepSong, removeSongs, swapSong,
  } = usePlaylistStore()
  const { playlistId, fresh } = cleanup
  const playlist = playlists.find((p) => p.id === playlistId)
  const [name, setName] = useState(playlist?.name ?? '')
  const shown = playlistId === activePlaylistId // its songs are loaded

  // Everything that needed a look since this opened, in the group it had then, so nothing jumps around or vanishes as you
  // work through it. `done` says what became of each.
  const waiting = (leftovers[playlistId] ?? []).filter((x) => !x.out)
  const now = new Map([
    ...waiting.map((item) => [item.key, { item }]),
    ...(shown ? songsToCheck.map((track) => [`m:${track.id}`, { item: { key: `m:${track.id}`, track }, onMap: true }]) : []),
  ])
  const [rows, setRows] = useState(() => new Map())
  const [done, setDone] = useState({}) // key → { text, undo, faded }
  const [busy, setBusy] = useState(() => new Set())
  const [notes, setNotes] = useState({}) // key → what the last try came to
  const [atOpen] = useState({ kept: keptSongs, removed: new Set(removedTracks.map((t) => t.id)) })
  const unseen = [...now].filter(([key]) => !rows.has(key))
  if (unseen.length) setRows(new Map([...rows, ...unseen.map(([key, row]) => [key, { ...row, group: groupOf(row.item) }])]))

  const list = [...rows].map(([key, row]) => ({ ...row, key, item: now.get(key)?.item ?? row.item, done: done[key], busy: busy.has(key), note: notes[key] }))
  const left = list.filter((r) => !r.done)
  const [toggled, setToggled] = useState({})
  const [first, setFirst] = useState(null) // the group that starts open
  if (!first && left.length) setFirst(GROUPS.find((g) => left.some((r) => r.group === g.id)).id)
  const isOpen = (id) => toggled[id] ?? id === first

  const card = useRef(null)
  const close = () => closeCleanup(fresh ? name.trim() : null)
  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })
  useEffect(() => {
    const back = document.activeElement
    card.current.focus()
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // not the deck underneath
      if (e.target.tagName === 'INPUT') e.target.blur()
      else closeRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true); back?.focus?.({ preventScroll: true }) }
  }, [])

  const settle = (key, text, undo, more) => setDone((prev) => ({
    ...prev,
    [key]: { text, ...more, undo: undo && (() => { undo(); setDone(({ [key]: _, ...rest }) => rest) }) },
  }))
  const run = async (key, action) => {
    setBusy((prev) => new Set(prev).add(key))
    setNotes((prev) => ({ ...prev, [key]: undefined }))
    let note
    try { note = await action() } catch (err) { console.error('[drift] cleanup failed:', err); note = 'That didn’t work. Try again in a minute.' }
    setBusy((prev) => { const next = new Set(prev); next.delete(key); return next })
    setNotes((prev) => ({ ...prev, [key]: note }))
  }
  const added = (key, undo, track) => settle(key, 'On your map', undo, { track }) // `track` when it's not the song the row showed

  const retry = (r, edit) => run(r.key, async () => {
    const { undo, track, item, missed } = await retryLeftover(playlistId, r.item, edit)
    if (undo) return added(r.key, undo, track)
    if (missed) return 'Nothing found under that name. Check the spelling.'
    if (item.track) return `Found it. ${reasonFor(item).why}.`
    if (item.u.kind === 'noanswer') return 'Still no answer. Give it a minute and try again.'
    return item.u.kind !== 'nodata' ? undefined : edit ? 'Nothing found under that name. Check the spelling.' : 'Still nothing for this song'
  })
  const look = (r) => run(r.key, async () => {
    const { undo, item } = await lookAgain(playlistId, r.item)
    return undo ? added(r.key, undo) : `${reasonFor(item).why}. We looked again.`
  })
  const main = (r) => {
    if (r.onMap) { keepSong(r.item.track.id); return settle(r.key, 'Kept', () => keepSong(r.item.track.id, false), { quiet: true }) }
    if (r.item.track) return run(r.key, async () => added(r.key, await addLeftover(playlistId, r.item)))
    if (groupOf(r.item) === 'none') return retry(r)
    return run(r.key, async () => {
      const undo = await acceptLeftover(playlistId, r.item)
      return undo ? added(r.key, undo) : 'We couldn’t get it this time. Try again in a minute.'
    })
  }
  const out = (r) => {
    if (r.onMap) return settle(r.key, 'Removed', removeSongs(playlistId, [r.item.track]), { faded: true })
    leaveOut(playlistId, r.item)
    settle(r.key, 'Left out', () => leaveOut(playlistId, r.item, false), { faded: true })
  }
  const rename = (r, edit) => {
    if (!r.onMap) return retry(r, edit)
    return run(r.key, async () => {
      const { track } = await swapSong(r.item.track, edit.artist, edit.title)
      if (!track) return 'Nothing found under that name. Check the spelling.'
      if (track.id === r.item.track.id) return 'That’s the song you already have'
      return settle(r.key, 'Swapped')
    })
  }
  const all = async (those, action) => { for (const r of those) await action(r) } // one by one: iTunes refuses a rush

  const actionsFor = (id, open) => {
    if (open.length < 2) return null
    const working = open.some((r) => r.busy)
    if (id === 'none') {
      const again = open.filter((r) => r.item.u && canRetry(r.item.u))
      return again.length > 1 && <RowActionButton onClick={() => all(again, retry)} busy={working}>Try all again</RowActionButton>
    }
    if (id !== 'extra') return null
    const off = open.filter((r) => !r.onMap)
    return (
      <>
        {off.length > 1 && <RowActionButton quiet onClick={() => all(off, look)} busy={working}>Look again</RowActionButton>}
        <RowActionButton onClick={() => all(open, main)} disabled={working}>{off.length ? `Add all ${open.length}` : `Keep all ${open.length}`}</RowActionButton>
      </>
    )
  }

  // What was decided on earlier visits, so a change of mind is always possible. This visit's choices have their own Undo.
  const before = [
    ...(leftovers[playlistId] ?? []).filter((x) => x.out && !rows.has(x.key)).map((item) => ({ key: item.key, item, text: 'Left out', undo: () => leaveOut(playlistId, item, false) })),
    ...(shown ? removedTracks.filter((t) => atOpen.removed.has(t.id) && !rows.has(`m:${t.id}`)).map((track) => ({ key: `r:${track.id}`, item: { track }, text: 'Removed', undo: () => removeSongs(playlistId, [track])() })) : []),
    ...(shown ? activeTracks.filter((t) => atOpen.kept.has(t.id) && keptSongs.has(t.id) && songIssues(t) && !rows.has(`m:${t.id}`)).map((track) => ({ key: `k:${track.id}`, item: { track }, text: 'Kept', undo: () => keepSong(track.id, false) })) : []),
  ]
  const unknown = shown && !fresh && playlist?.user_id !== 'demo' ? activeTracks.filter(matchUnknown).length : 0

  const onMap = playlist?.count ?? 0, total = onMap + waiting.length

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(8,8,8,0.55)', padding: 24 }}>
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="cleanup-title" tabIndex={-1} style={{ display: 'flex', maxHeight: '100%', outline: 'none' }}>
        <EditorialCard width={660} style={{ gap: 22, padding: 36, boxSizing: 'border-box', maxHeight: 'min(700px, calc(100vh - 48px))' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, flexShrink: 0 }}>
            <div style={{ minWidth: 0 }}>
              <h1 id="cleanup-title" style={{ margin: 0, fontFamily: FONT, fontSize: 28, lineHeight: '36px', fontWeight: 600, letterSpacing: '-1px', color: C.textPrimary }}>
                {left.length ? `${left.length} ${left.length === 1 ? 'song needs' : 'songs need'} you` : list.length ? 'All sorted' : 'Nothing to check'}
              </h1>
              <p style={{ ...small, fontSize: 14, lineHeight: '20px', marginTop: 6 }}>
                <span style={{ color: C.green }}>{waiting.length ? `${onMap} of ${total}` : `${onMap} ${onMap === 1 ? 'song' : 'songs'}`}</span>
                {onMap === 1 && !waiting.length ? ' is' : ' are'}{' on your map and ready to explore.'}
              </p>
            </div>
            {fresh
              ? <input aria-label="Playlist name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="drift-field" style={{ width: 190, height: 42, flexShrink: 0, fontSize: 13 }} />
              : <span title={playlist?.name} style={{ ...small, ...oneLine, maxWidth: 190, lineHeight: '36px' }}>{playlist?.name}</span>}
          </div>

          {(list.length > 0 || before.length > 0 || unknown > 0) && (
            <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 20, minHeight: 0, overflowY: 'auto', margin: '-8px -16px', padding: '8px 16px' }}>
              {GROUPS.map((g) => {
                const mine = list.filter((r) => r.group === g.id), open = mine.filter((r) => !r.done)
                return mine.length > 0 && (
                  <Group key={g.id} title={g.title} note={g.note} count={open.length} open={isOpen(g.id)} onToggle={() => setToggled({ ...toggled, [g.id]: !isOpen(g.id) })} actions={actionsFor(g.id, open)}>
                    {mine.map(({ key, ...r }) => <Song key={key} {...r} onMain={() => main({ key, ...r })} onOut={() => out({ key, ...r })} onName={(edit) => rename({ key, ...r }, edit)} />)}
                  </Group>
                )
              })}
              {before.length > 0 && (
                <Group title="Already decided" count={before.length} open={isOpen('before')} onToggle={() => setToggled({ ...toggled, before: !isOpen('before') })}>
                  {before.map((b) => <Song key={b.key} item={b.item} done={{ text: b.text, undo: b.undo, undoLabel: b.text === 'Kept' ? 'Check again' : 'Put back', faded: b.text !== 'Kept', quiet: true }} />)}
                </Group>
              )}
              {unknown > 0 && <p style={small}>{`${unknown} older ${unknown === 1 ? 'song was' : 'songs were'} added before Orion kept track of matches, so we can’t say how good ${unknown === 1 ? 'it is' : 'they are'}.`}</p>}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexShrink: 0 }}>
            <p style={{ ...small, flex: 1 }}>{left.length ? 'No rush. This list stays with your playlist.' : ''}</p>
            <PrimaryButton ghost={left.length > 0} onClick={close} style={{ height: 52 }}>{!fresh ? 'Done' : left.length ? 'Explore now, fix later' : 'Explore my map'}</PrimaryButton>
          </div>
        </EditorialCard>
      </div>
    </div>
  )
}
