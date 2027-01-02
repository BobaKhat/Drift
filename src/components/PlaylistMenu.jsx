import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { C, FONT, PF_MODULE } from './import/tokens'

const WIDTH = 210
const GAP = 8
const MAX_H = 200 // tallest state, used to decide whether it fits below the key

function MenuItem({ label, hint, danger, disabled, isLast, onClick }) {
  const [hover, setHover] = useState(false)
  const lit = hover && !disabled
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        display: 'block',
        width: '100%',
        padding: '11px 14px',
        textAlign: 'left',
        background: lit ? 'rgba(255,255,255,0.05)' : 'transparent',
        border: 'none',
        borderBottom: isLast ? 'none' : '1px solid rgba(255,255,255,0.06)',
        color: disabled ? C.textSecondary : danger ? C.red : '#fff',
        opacity: disabled ? 0.6 : 1,
        fontFamily: FONT,
        fontSize: 13,
        fontWeight: 500,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {label}
      {hint && <span style={{ display: 'block', marginTop: 2, fontSize: 11, fontWeight: 400 }}>{hint}</span>}
    </button>
  )
}

// The menu behind a playlist row's three dots: the app's flat floating menu, not raised keys. It renders into
// <body> because the playlist list scrolls and would clip it. Delete asks once more, in place.
export default function PlaylistMenu({ playlist, anchor, onRename, onClose }) {
  const { openImport, deletePlaylist, importing, importPlaylistId, openCleanup, songsToCheck, activePlaylistId, leftovers } = usePlaylistStore()
  const [confirming, setConfirming] = useState(false)
  const ref = useRef(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useEffect(() => {
    const close = () => onCloseRef.current()
    // The anchor is left out so that clicking the dots again toggles the menu rather than reopening it.
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !anchor.contains(e.target)) close() }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // one Escape closes the menu, not the deck behind it too
      close()
      anchor.focus()
    }
    document.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [anchor])

  const isDemo = playlist.user_id === 'demo'
  const importingHere = importing && importPlaylistId === playlist.id
  // Songs already on the map are only known for the playlist that's on it: the others aren't loaded.
  const toCheck = (leftovers[playlist.id] ?? []).filter((x) => !x.out).length + (playlist.id === activePlaylistId ? songsToCheck.length : 0)
  const pick = (action) => () => { onClose(); action() }

  const box = anchor.getBoundingClientRect()
  const fitsBelow = box.bottom + GAP + MAX_H < window.innerHeight

  return createPortal(
    <div
      ref={ref}
      style={{
        position: 'fixed',
        zIndex: 40, // over the panels, under the import screens
        left: box.right - WIDTH,
        ...(fitsBelow ? { top: box.bottom + GAP } : { bottom: window.innerHeight - box.top + GAP }),
        width: WIDTH,
        overflow: 'hidden',
        background: PF_MODULE,
        borderRadius: 14,
        border: '1px solid rgba(255,255,255,0.06)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
        fontFamily: FONT,
      }}
    >
      {confirming ? (
        <>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {`Delete ${playlist.name}?`}
            </div>
            <div style={{ marginTop: 2, fontSize: 11, color: C.textSecondary }}>
              {isDemo ? 'Explore the demo library to get it back' : 'This can’t be undone'}
            </div>
          </div>
          {/* Cancel goes last: it lands under the cursor that just pressed Delete, so a double-click is harmless. */}
          <MenuItem label="Delete" danger onClick={pick(() => deletePlaylist(playlist.id))} />
          <MenuItem label="Cancel" isLast onClick={onClose} />
        </>
      ) : (
        <>
          {/* Demo playlists are one set of rows shared by every visitor, so songs added to one would show up
              for everybody. */}
          <MenuItem
            label="Import more"
            hint={isDemo ? 'Not available for demos' : importing ? 'Another import is running' : null}
            disabled={isDemo || importing}
            onClick={pick(() => openImport('steps', playlist.id))}
          />
          <MenuItem
            label="Check songs"
            hint={importingHere ? 'Still importing' : toCheck > 0 ? `${toCheck} to check` : null}
            disabled={importingHere}
            onClick={pick(() => openCleanup(playlist.id))}
          />
          <MenuItem label="Rename" onClick={pick(onRename)} />
          <MenuItem
            label="Delete"
            danger
            isLast
            hint={importingHere ? 'Still importing' : null}
            disabled={importingHere}
            onClick={() => setConfirming(true)}
          />
        </>
      )}
    </div>,
    document.body,
  )
}
