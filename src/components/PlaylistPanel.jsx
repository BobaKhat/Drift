import { useState } from 'react'
import { usePlaylistStore } from '../store/usePlaylistStore'
import { C, FONT, RADIUS, PF_MODULE, PF_SHADOW_RAISED, PF_SHADOW_RAISED_LG } from './import/tokens'

// Playlists panel body (replaces the Slice-4 placeholder). Shows playlist NAMES + song counts,
// not song lists — the map is the song list. Active playlist gets the light-grey raised-module fill
// (PF_MODULE) rather than an accent-orange block — orange is reserved for the Path Builder head, and the
// panels are standardising on the portfolio neomorphic grey for selected surfaces.
export default function PlaylistPanel() {
  const { playlists, activePlaylistId, setActivePlaylist, openImport } = usePlaylistStore()
  const [importHover, setImportHover] = useState(false)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, fontFamily: FONT }}>
      {/* Title — matches the Explore By / Set Builder panel headings. */}
      <div style={{ marginBottom: 18 }}>
        <h2 style={{ margin: 0, fontFamily: FONT, fontSize: 24, fontWeight: 600, color: '#fff', lineHeight: 1.1 }}>
          Playlists
        </h2>
      </div>

      <div className="drift-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, overflowY: 'auto' }}>
        {playlists.length === 0 && (
          <div style={{ fontSize: 12, color: C.textSecondary, opacity: 0.6 }}>No playlists yet</div>
        )}

        {playlists.map((p) => {
          const active = p.id === activePlaylistId
          return (
            <button
              key={p.id}
              onClick={() => setActivePlaylist(p.id)}
              style={{
                position: 'relative',
                textAlign: 'left',
                background: active ? PF_MODULE : 'transparent',
                border: 'none',
                borderRadius: 8,
                padding: '10px 12px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                transition: 'background 150ms ease',
              }}
            >
              {/* Orange accent chip pinned to the left edge of the active row — the original selected marker
                  (Slice 5). The grey PF_MODULE fill carries "selected"; this thin accent bar is what keeps
                  the orange read without colouring the whole block. */}
              {active && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 3,
                    height: 22,
                    background: C.accent1,
                    borderRadius: '0 2px 2px 0',
                  }}
                />
              )}
              <span style={{ fontSize: 14, fontWeight: 500, color: active ? '#fff' : C.textSecondary }}>
                {p.name}
              </span>
              <span style={{ fontSize: 12, color: active ? 'rgba(255,255,255,0.8)' : C.textSecondary }}>
                {`${p.count} song${p.count === 1 ? '' : 's'}`}
              </span>
            </button>
          )
        })}
      </div>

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
        Import more
      </button>
    </div>
  )
}
