import { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { usePushKey } from '../lib/usePushKey'
import {
  C, FONT, RADIUS, PF_MODULE, ON_ACCENT, CARVED, PF_SURFACE,
  PF_SHADOW_RAISED, PF_SHADOW_RAISED_LG, PF_SHADOW_RAISED_SM, PF_SHADOW_RECESSED_SM,
} from './import/tokens'
import PlaylistMenu from './PlaylistMenu'

const DOTS_KEY = 34 // matches the toolbar's chevron key

// The row's name while it's being renamed: a field sunk into the raised key (same idiom as the search bar).
// Enter or clicking away saves, Escape or an empty name keeps the old one. The negative margin cancels the
// padding so the text doesn't move when the field opens.
function RenameField({ name, onDone }) {
  const [value, setValue] = useState(name)
  const done = useRef(false)
  const finish = (next) => {
    if (done.current) return
    done.current = true
    onDone(next.trim() || name)
  }
  return (
    <input
      autoFocus
      aria-label="Playlist name"
      value={value}
      maxLength={60}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(value)
        if (e.key === 'Escape') { e.stopPropagation(); finish(name) }
      }}
      style={{
        boxSizing: 'border-box',
        width: 'calc(100% + 16px)',
        margin: '-3px -8px',
        padding: '3px 8px',
        background: PF_SURFACE,
        boxShadow: PF_SHADOW_RECESSED_SM,
        border: 'none',
        borderRadius: 8,
        outline: 'none',
        color: '#fff',
        fontFamily: FONT,
        fontSize: 14,
        fontWeight: 500,
        lineHeight: '21px',
      }}
    />
  )
}

// Playlists panel body (replaces the Slice-4 placeholder). Shows playlist NAMES + song counts,
// not song lists — the map is the song list. Active playlist gets the light-grey raised-module fill
// (PF_MODULE) rather than an accent-orange block — orange is reserved for the Path Builder head, and the
// panels are standardising on the portfolio neomorphic grey for selected surfaces.
// Three-dot key standing on a row slab, same recipe as the toolbar chevron: bounces up on hover with only the
// glyph tinting accent; while its menu is open it wears the selected look (accent fill, pushed in, dark carved
// glyph). Centred with a margin because framer owns the transform.
function DotsKey({ name, open, onClick }) {
  const key = usePushKey(open)
  return (
    <motion.button
      type="button"
      aria-label={`More options for ${name}`}
      aria-haspopup="true"
      aria-expanded={open}
      onClick={onClick}
      {...key.handlers}
      style={{
        scale: key.scale,
        position: 'absolute',
        right: 12,
        top: '50%',
        marginTop: -DOTS_KEY / 2,
        width: DOTS_KEY,
        height: DOTS_KEY,
        padding: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: open ? C.accent1 : PF_MODULE,
        border: 'none',
        borderRadius: '50%',
        boxShadow: key.sunk ? PF_SHADOW_RECESSED_SM : PF_SHADOW_RAISED_SM,
        color: open ? ON_ACCENT : key.hover ? C.accent1 : C.textSecondary,
        cursor: 'pointer',
        transition: 'color 180ms ease, background 180ms ease, box-shadow 80ms ease-out',
      }}
    >
      <svg width="16" height="16" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true" style={{ filter: open ? CARVED : undefined }}>
        <circle cx="3.5" cy="9" r="1.5" />
        <circle cx="9" cy="9" r="1.5" />
        <circle cx="14.5" cy="9" r="1.5" />
      </svg>
    </motion.button>
  )
}

export default function PlaylistPanel() {
  const { playlists, activePlaylistId, setActivePlaylist, renamePlaylist, openImport, leftovers, openCleanup, importing, importPlaylistId } = usePlaylistStore()
  const [importHover, setImportHover] = useState(false)
  const [hoverId, setHoverId] = useState(null)
  const [menu, setMenu] = useState(null) // { id, anchor } of the row whose menu is open
  const [renamingId, setRenamingId] = useState(null)
  const menuPlaylist = menu && playlists.find((p) => p.id === menu.id)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, fontFamily: FONT }}>
      {/* Title — matches the Explore By / Set Builder panel headings. */}
      <div style={{ marginBottom: 18 }}>
        <h2 style={{ margin: 0, fontFamily: FONT, fontSize: 24, fontWeight: 600, color: '#fff', lineHeight: 1.1 }}>
          Playlists
        </h2>
      </div>

      {/* Bleed matches Explore By: raised rows card-lift on hover, so the scroll clip needs headroom on
          every side or the top row shears. */}
      <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, overflowY: 'auto', margin: '-12px -20px', padding: '12px 20px' }}>
        {playlists.length === 0 && (
          <div style={{ fontSize: 12, color: C.textSecondary, opacity: 0.6 }}>No playlists yet</div>
        )}

        {playlists.map((p) => {
          const active = p.id === activePlaylistId
          const menuOpen = menu?.id === p.id
          const renaming = renamingId === p.id
          const lift = hoverId === p.id || menuOpen
          const waiting = importing && importPlaylistId === p.id ? 0 : (leftovers[p.id] ?? []).filter((x) => !x.out).length
          const Row = renaming ? 'div' : 'button' // a text field can't sit inside a button
          return (
            // The wrapper owns hover + lift so the row key and its dots button (siblings, since a button
            // can't nest in a button) move as one piece.
            <div
              key={p.id}
              onPointerEnter={() => setHoverId(p.id)}
              onPointerLeave={() => setHoverId((h) => (h === p.id ? null : h))}
              style={{
                position: 'relative',
                flexShrink: 0,
                transform: lift ? 'translateY(-2px)' : 'translateY(0)',
                transition: 'transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1)',
              }}
            >
              <Row
                onClick={renaming ? undefined : () => setActivePlaylist(p.id)}
                style={{
                  position: 'relative',
                  boxSizing: 'border-box',
                  width: '100%',
                  textAlign: 'left',
                  // Raised module key, same register as the Explore By rows: every row you can click is a key
                  // (PF_MODULE + PF_SHADOW_RAISED) that card-lifts on hover. Flat is reserved for fields and the
                  // onboarding screens.
                  background: PF_MODULE,
                  border: 'none',
                  borderRadius: 10,
                  padding: '10px 58px 10px 14px', // right side clears the dots button
                  cursor: renaming ? 'default' : 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  boxShadow: lift ? PF_SHADOW_RAISED_LG : PF_SHADOW_RAISED,
                  transition: 'box-shadow 180ms ease',
                }}
              >
                {/* Orange accent chip pinned to the left edge of the active row — the selected marker. Rows no
                    longer swap fill (all are raised grey keys), so the chip + white label carry "selected". */}
                {active && (
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 4.5,
                      height: 33,
                      background: C.accent1,
                      borderRadius: '0 3px 3px 0',
                    }}
                  />
                )}
                {renaming ? (
                  <RenameField
                    name={p.name}
                    onDone={(name) => { setRenamingId(null); if (name !== p.name) renamePlaylist(p.id, name) }}
                  />
                ) : (
                  <span title={p.name} style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14, lineHeight: '21px', fontWeight: 500, color: active ? '#fff' : (lift ? C.accent1 : C.textSecondary), transition: 'color 180ms ease' }}>
                    {p.name}
                  </span>
                )}
                <span style={{ fontSize: 12, lineHeight: '18px', color: active ? 'rgba(255,255,255,0.8)' : C.textSecondary, visibility: waiting ? 'hidden' : undefined }}>
                  {`${p.count} song${p.count === 1 ? '' : 's'}`}
                </span>
              </Row>
              {/* Songs still waiting for a decision: says so, and opens the cleanup screen. Laid over the row, since a button
                  can't sit inside one. */}
              {waiting > 0 && (
                <button
                  type="button" onClick={() => openCleanup(p.id)}
                  style={{ position: 'absolute', left: 14, bottom: 10, display: 'flex', alignItems: 'center', gap: 5, padding: 0, background: 'none', border: 'none', color: C.accent1, fontFamily: FONT, fontSize: 12, lineHeight: '18px', fontWeight: 600, cursor: 'pointer' }}
                >
                  {`${p.count} of ${p.count + waiting} on your map`}
                  <svg width="6" height="9" viewBox="0 0 8 12" fill="none" aria-hidden="true"><path d="M1.5 1l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              )}
              <DotsKey
                name={p.name}
                open={menuOpen}
                onClick={(e) => setMenu(menuOpen ? null : { id: p.id, anchor: e.currentTarget })}
              />
            </div>
          )
        })}
      </div>

      {menuPlaylist && (
        <PlaylistMenu
          key={menuPlaylist.id}
          playlist={menuPlaylist}
          anchor={menu.anchor}
          onRename={() => setRenamingId(menuPlaylist.id)}
          onClose={() => setMenu(null)}
        />
      )}

      {/* Matches the Explore By preset rows' resting style (58px pill, raised PF_MODULE off the portfolio
          system, 16px/500 label), lifting to PF_SHADOW_RAISED_LG on hover. Those rows are a radio group
          with an indicator; this is a one-shot action, so it takes the shell only — label centred — and
          keeps the accent-orange label that marks it as the panel's CTA. */}
      <button
        onClick={() => openImport('welcome')}
        onPointerEnter={() => setImportHover(true)}
        onPointerLeave={() => setImportHover(false)}
        style={{
          marginTop: 16,
          height: 58,
          borderRadius: RADIUS.pill,
          background: PF_MODULE,
          border: 'none',
          boxShadow: importHover ? PF_SHADOW_RAISED_LG : PF_SHADOW_RAISED,
          transform: importHover ? 'translateY(-2px)' : 'translateY(0)',
          color: C.accent1,
          fontFamily: FONT,
          fontSize: 16,
          fontWeight: 500,
          cursor: 'pointer',
          flexShrink: 0,
          transition: 'transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1), box-shadow 180ms ease',
        }}
      >
        Import playlist
      </button>
    </div>
  )
}
