import { useEffect, useMemo, useRef, useState } from 'react'
import { usePlaylistStore } from '../../store/usePlaylistStore'
import { summarizePaste } from '../../lib/import'
import { C, FONT } from './tokens'
import { EditorialCard, PrimaryButton, SecondaryButton } from './pieces'
import TracklistField from './TracklistField'

const STEPS = [
  'In Spotify, open a playlist. Click the first song, hold ⇧ Shift and click the last to select all.',
  'Copy with ⌘ C and paste below.',
  'Orion matches each song and maps it. We’ll flag anything we can’t find.',
]

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// A half-typed line always looks unreadable, so the line being typed isn't judged until typing pauses or moves on.
const TYPING_SETTLE_MS = 900

// What the box holds: the song count always, then duplicates and problems only when there are any. Problems are
// buttons that take you to the line; pressing again goes to the next one.
function PasteSummary({ songs, duplicates, unreadable, onShow }) {
  const links = unreadable.filter((u) => u.collection)
  const lines = unreadable.filter((u) => !u.collection)
  const problems = []
  if (links.length) {
    const kind = links[0].collection
    problems.push({ at: links, text: `That’s ${kind === 'playlist' ? 'a' : 'an'} ${kind} link. Open it and copy the songs instead.` })
  }
  if (lines.length) problems.push({ at: lines, text: songs ? `${plural(lines.length, 'line')} we can’t read` : 'We can’t read that. Use Artist – Title, one per line.' })
  return (
    <p aria-live="polite" style={{ fontFamily: FONT, fontSize: 13, lineHeight: '18px', margin: 0, color: C.textSecondary, fontVariantNumeric: 'tabular-nums' }}>
      {(songs > 0 || !problems.length) && <span style={{ color: songs ? C.textPrimary : undefined }}>{plural(songs, 'song')}</span>}
      {duplicates > 0 && ` · ${plural(duplicates, 'duplicate')} skipped`}
      {problems.map(({ at, text }, i) => (
        <span key={text} style={{ color: C.amber }}>
          {(songs > 0 || i > 0) && ' · '}
          <button type="button" className="drift-show-line" title="Show in the list" onClick={() => onShow(at.map((u) => u.line))}>{text}</button>
        </span>
      ))}
    </p>
  )
}

// Paste-your-tracklist card (Figma node 753:4404). 3-step guide (new playlists only) + textarea + live count +
// Back / Map. Escape is handled by ImportFlow.
export default function PasteStepsCard() {
  const { goImportStep, closeImport, runPaste, importTargetId, playlists } = usePlaylistStore()
  const target = playlists.find((p) => p.id === importTargetId) // set when adding to an existing playlist
  const [text, setText] = useState('')
  const [typingLine, setTypingLine] = useState(null) // the line being typed right now, or null
  const field = useRef(null)
  const shown = useRef(null)
  const { songs, duplicates, unreadable: allUnreadable } = useMemo(() => summarizePaste(text), [text])
  const unreadable = allUnreadable.filter((u) => u.line !== typingLine)
  const flagged = new Set(unreadable.map((u) => u.line))

  useEffect(() => {
    if (typingLine === null) return undefined
    const t = setTimeout(() => setTypingLine(null), TYPING_SETTLE_MS)
    return () => clearTimeout(t)
  }, [text, typingLine])

  const showNext = (lines) => {
    const next = lines.find((l) => l > (shown.current ?? -1)) ?? lines[0]
    shown.current = next
    field.current.showLine(next)
  }

  const submit = () => { if (songs) runPaste(text) }

  return (
    <EditorialCard width={680} style={{ gap: 24, alignItems: 'flex-start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, width: '100%' }}>
        <h1 style={{ fontFamily: FONT, fontSize: 32, fontWeight: 600, color: C.textPrimary, letterSpacing: '-1.6px', margin: 0, overflowWrap: 'anywhere' }}>
          {target ? `Add songs to ${target.name}` : 'Paste your tracklist'}
        </h1>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%' }}>
          {/* Adding to an existing playlist means they've imported before, so the how-to is only for new ones. */}
          {!target && (
            <ol style={{ margin: 0, paddingLeft: 21, listStyle: 'decimal', fontFamily: FONT, fontSize: 14, fontWeight: 400, color: C.textSecondary, lineHeight: 1.5 }}>
              {STEPS.map((s) => <li key={s}>{s}</li>)}
            </ol>
          )}

          <TracklistField
            ref={field}
            autoFocus
            aria-label="Tracklist. Artist – Title or Spotify links, one per line."
            value={text}
            flagged={flagged}
            onChange={(e) => {
              const { value, selectionStart } = e.target
              const pasted = e.nativeEvent.inputType === 'insertFromPaste'
              setTypingLine(pasted ? null : value.slice(0, selectionStart).split('\n').length - 1)
              shown.current = null
              setText(value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() }
            }}
            // Shrinks on short windows so the buttons always fit; the how-to takes ~100px of that room.
            height={`clamp(126px, calc(100vh - ${target ? 330 : 430}px), 320px)`}
          />

          <PasteSummary songs={songs} duplicates={duplicates} unreadable={unreadable} onShow={showNext} />

          <div style={{ display: 'flex', gap: 15, width: '100%' }}>
            <SecondaryButton onClick={() => (target ? closeImport() : goImportStep('welcome'))} style={{ flex: 1, padding: '0 30px' }}>
              {target ? 'Cancel' : 'Back'}
            </SecondaryButton>
            <PrimaryButton onClick={submit} disabled={!songs} style={{ flex: 1, padding: '0 30px' }}>
              {target ? `Add ${songs ? plural(songs, 'song') : 'songs'}` : songs ? `Map ${plural(songs, 'song')}` : 'Map my music'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </EditorialCard>
  )
}
