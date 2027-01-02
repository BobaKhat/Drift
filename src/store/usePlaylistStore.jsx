import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import {
  listPlaylists,
  getPlaylistTracks,
  createPlaylist,
  linkTracks,
  ensureDemoLibrary,
} from '../lib/playlists'
import { summarizePaste, runImport, runImportPass2, retryUnresolved, acceptVersion as acceptVersionLib } from '../lib/import'
import { saveSet, loadLatestSet } from '../lib/sets'
import { setArtResolvedHandler, setPreviewResolvedHandler } from '../lib/preview'
import {
  getUserId, hasSeenDemo, markSeenDemo, getLastPlaylistId, rememberPlaylist,
  applyPlaylistEdits, savePlaylistName, hidePlaylist, unhidePlaylists,
} from '../lib/identity'

// Central app state for the playlist model + import flow.
// One playlist is active on the map at a time; the import flow is a small state machine:
//   null → welcome → steps → progress → reconcile → (active playlist on map)
//   null → progress(demo) → (Demo Library on map)

const PlaylistContext = createContext(null)

// Monotonic id for orphan groups — stable across re-renders so React keys and map hover-grouping
// don't shift when a group is added or dissolved.
let _groupSeq = 0
const nextGroupId = () => `g${++_groupSeq}`

// Fingerprint of a path (order + disconnected groups), for telling whether what's on screen is what was saved.
const pathKey = (chain, groups) => JSON.stringify([chain, groups])

// Default title for the playlist a paste-import auto-creates up front (the user can rename it from the
// reconciliation panel if one shows). Matches the old reconcile card's default: "Import – Aug 20".
const defaultImportName = () =>
  `Import – ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`

// How long the status chip holds its completion read ("N of TOTAL mapped") before dismissing.
const DONE_CHIP_MS = 1800

export function PlaylistProvider({ children }) {
  // Stable per-browser id for this visitor's own data — separate from the shared 'demo' bucket
  // (Bug fix: personal imports must never be tagged 'demo', or every visitor querying 'demo' sees
  // them, and the shared bucket's permanent rows make the welcome-screen check never fire).
  const [userId] = useState(() => getUserId())
  const [playlists, setPlaylists] = useState([])
  const [activePlaylistId, setActivePlaylistId] = useState(null)
  const [activeTracks, setActiveTracks] = useState([])
  const [loading, setLoading] = useState(true)

  // Preview resolution (src/lib/preview.js) is self-healing for art: when a lazy lookup finds album
  // art for a track that had none, it persists to Supabase and calls back here so the map/deck reflect
  // the new cover immediately, without a reload.
  useEffect(() => {
    setArtResolvedHandler((id, url) => {
      setActiveTracks((prev) => prev.map((t) => (t.id === id ? { ...t, album_art_url: url } : t)))
    })
    return () => setArtResolvedHandler(null)
  }, [])

  // Same self-healing for the preview URL: a force re-resolve (e.g. of an expired Deezer token) writes
  // the fresh URL back into activeTracks so the stale one no longer short-circuits the next play.
  useEffect(() => {
    setPreviewResolvedHandler((id, url) => {
      setActiveTracks((prev) => prev.map((t) => (t.id === id ? { ...t, preview_url: url } : t)))
    })
    return () => setPreviewResolvedHandler(null)
  }, [])

  const [importState, setImportState] = useState(null) // null|'welcome'|'steps'|'progress'|'reconcile'
  const [progress, setProgress] = useState({ current: 0, total: 0, name: '' })
  const [reconciliation, setReconciliation] = useState(null) // { mapped, unresolved }

  // Live import (see runPaste): `importing` flips the map into incremental-append mode so each
  // resolved track lands as its own animated node instead of a whole-map repopulation.
  //
  // The status chip is driven by ONE monotonic counter: `importMapped` = songs actually plotted on
  // the map so far (never decreases), out of `importTotal` = songs pasted (fixed for the run). The
  // chip shows "N of TOTAL" while mapping, then holds a completion read. `plottedIdsRef` dedups the
  // count against duplicate input lines. importPlaylistId records which playlist the run belongs
  // to (a playlist switch = "navigated away").
  const [importing, setImporting] = useState(false)
  const [importPhase, setImportPhase] = useState(null) // null|'mapping'|'done'
  const [importTotal, setImportTotal] = useState(0)
  const [importMapped, setImportMapped] = useState(0)
  const [recentMapped, setRecentMapped] = useState([]) // newest-first, capped — feeds the status chip's "just mapped" caret
  const [importPlaylistId, setImportPlaylistId] = useState(null)
  const plottedIdsRef = useRef(new Set())
  const doneChipTimer = useRef(null)

  // Active axis preset. 'custom' uses customXFeature/customYFeature.
  const [activePanel, setActivePanel] = useState(null)

  // Set Builder panel minimize (Slice 9 final #5): collapse the panel to a thin bottom tab for full
  // map visibility while staying in build mode. Reset whenever the active panel changes so switching
  // panels always lands on the expanded view.
  const [setBuilderMinimized, setSetBuilderMinimized] = useState(false)
  const toggleSetBuilderMinimized = useCallback(() => setSetBuilderMinimized((m) => !m), [])

  // Compass quadrant the map viewport centre is currently in.
  const [activeQuadrant, setActiveQuadrant] = useState(null) // 'TR'|'TL'|'BR'|'BL'|null
  const togglePanel = (id) => { setSetBuilderMinimized(false); setActivePanel((prev) => (prev === id ? null : id)) }

  // Deck View (Slice 12): a right-side bento panel opened by clicking a song on the map (Decision
  // Log #6, #69). Independent of the left rail panel — the two can coexist (dual-panel edge case,
  // Decision Log #10). Holds the id of the track whose deck is open (null = closed). One at a time.
  const [deckTrackId, setDeckTrackId] = useState(null)
  const openDeck = useCallback((trackId) => { if (trackId) setDeckTrackId(trackId) }, [])
  const closeDeck = useCallback(() => setDeckTrackId(null), [])
  // Clicking the same song that's already open toggles the deck closed; a different song switches to it.
  const toggleDeck = useCallback((trackId) => {
    if (!trackId) return
    setDeckTrackId((prev) => (prev === trackId ? null : trackId))
  }, [])

  const [activePreset, setActivePresetKey] = useState('vibe')
  const [customXFeature, setCustomXFeature] = useState('mood')
  const [customYFeature, setCustomYFeature] = useState('energy')

  const setActivePreset = (key) => setActivePresetKey(key)
  const setCustomPreset = (xFeature, yFeature) => {
    setCustomXFeature(xFeature)
    setCustomYFeature(yFeature)
    setActivePresetKey('custom')
  }

  // —— Set builder ——————————————————————————————————————————————————————————————
  // Build mode is a state overlay on the map, bound to the "Set Creation" rail panel: the
  // panel is always open while building and not closeable (Decision Log #53). `chain` is the
  // ordered list of track ids (index 0 = head). It's non-destructive across panel toggles —
  // only Save or a playlist switch clears it.
  //
  // buildMode TRAILS the panel instead of flipping synchronously with the click. Engaging it is
  // expensive — the map re-decorates every song node with wiring sockets/dimming and drops React
  // Flow's node virtualization — and doing that on the same frame the panel starts its 300ms slide
  // dropped the slide's frames (the "rough open"). So we arm it ~320ms later, after the slide settles.
  // Two payoffs: the slide runs unblocked, and rapid on/off toggling keeps cancelling the timer so the
  // heavy switch never engages during a flurry (that stacking used to stall the renderer). Leaving the
  // panel drops build mode immediately — the map returns to its normal view as the panel retracts.
  const [buildMode, setBuildMode] = useState(false)
  useEffect(() => {
    if (activePanel !== 'sets') { setBuildMode(false); return }
    const t = setTimeout(() => setBuildMode(true), 320)
    return () => clearTimeout(t)
  }, [activePanel])
  const [chain, setChain] = useState([]) // track ids, position 1..n (index 0 = head)
  // Disconnected/orphan groups (Decision Log #35, #45). Each is `{ id, tracks: [ids] }`, an ordered
  // sub-chain that keeps its internal wires after a cut. Multiple groups coexist. Non-destructive:
  // songs only leave a group by being re-wired into the chain (connectSong) or dissolved.
  const [orphanGroups, setOrphanGroups] = useState([])
  const [savingSet, setSavingSet] = useState(false)
  // Fingerprint of the path last saved for the active playlist (null = none). Comparing against it, rather
  // than flagging edits, means undoing back to the saved path reads as saved again.
  const [savedKey, setSavedKey] = useState(null)
  const pathSaved = savedKey !== null && savedKey === pathKey(chain, orphanGroups.map((g) => g.tracks))

  // Flow mode (Slice 10): a presentation toggle over the built set. OFF = build view (all songs,
  // non-chain dimmed, compatibility-colored wires). ON = present view (only the chain lit, everything
  // else near-invisible, uniform dark wires with a traveling strobe). Only meaningful with a chain, so
  // it resets whenever we leave build mode or the chain loses its head.
  const [flowMode, setFlowMode] = useState(false)
  const toggleFlowMode = useCallback(() => setFlowMode((f) => !f), [])
  useEffect(() => { if (!buildMode || chain.length === 0) setFlowMode(false) }, [buildMode, chain.length])

  // Read the freshest chain/orphanGroups synchronously from user-triggered actions (unlink/reorder/
  // connect) that also update the other slice — avoids nesting one setState inside another's updater
  // and gives connectSong the current groups when a wire released from an old drag closure fires.
  const chainRef = useRef(chain)
  useEffect(() => { chainRef.current = chain }, [chain])
  const orphanGroupsRef = useRef(orphanGroups)
  useEffect(() => { orphanGroupsRef.current = orphanGroups }, [orphanGroups])

  // Clicking a song with an empty chain seats it as the head (Decision Log #38, #42). Once a
  // head exists, further songs join only by wiring (connectSong).
  const addHead = useCallback((trackId) => {
    if (!trackId) return
    setChain((prev) => (prev.length === 0 ? [trackId] : prev))
  }, [])

  // Latch a wire from the current tail to `targetId` (Decision Log #33 — sequential, one-to-one).
  // The socket pair is optimized geometrically at render time (Slice 9 #1), so no snap edge is
  // stored. If `targetId` belongs to an orphan group, the WHOLE group rejoins the chain in its
  // retained order (Slice 9 r3 #6) — its internal wires were kept precisely so reconnecting any
  // member absorbs the segment [group...] appended after the current tail, and the group is dropped.
  const connectSong = useCallback((targetId) => {
    if (!targetId) return
    const grp = orphanGroupsRef.current.find((g) => g.tracks.includes(targetId))
    if (grp) {
      setChain((prev) => [...prev, ...grp.tracks.filter((t) => !prev.includes(t))])
      setOrphanGroups((groups) => groups.filter((g) => g.id !== grp.id))
    } else {
      setChain((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]))
    }
  }, [])

  // Sever the wire AFTER the song at `index` (Decision Log #35, Slice 9 #2). The rule is anchored on
  // the head: the side of the cut still connected to the head KEEPS anchor status, and the side that
  // lost its path back to the head is cut loose. The upstream remainder [0..index] stays the chain.
  // What happens downstream depends on how many songs were cut off:
  //   • 2+ songs  → they orphan together as one group, keeping their internal wires (non-destructive).
  //   • 1 song    → a lone song is NOT an orphan group; it simply leaves the set and returns to the
  //                 map as an unselected node (reconnect it later like any library track). This is why
  //                 you only ever see a "Disconnected" group of 2 or more.
  // Cutting head→#2 with a longer tail is index 0 of the group rule: the head survives as a 1-song
  // chain (still haloed, since headId = chain[0]) and songs #2..n orphan together. The tail row is a
  // no-op (nothing downstream).
  const unlinkAfter = useCallback((index) => {
    const prev = chainRef.current
    if (index < 0 || index >= prev.length || index === prev.length - 1) return
    const downstream = prev.slice(index + 1)
    setChain(prev.slice(0, index + 1))
    if (downstream.length >= 2) {
      setOrphanGroups((g) => [...g, { id: nextGroupId(), tracks: downstream }])
    }
  }, [])

  // Re-sequence the connected chain by drag-to-reorder (Decision Log #47). Wires re-cascade
  // automatically since the map derives them from chain order. Whatever lands at index 0 is head.
  const reorderChain = useCallback((from, to) => {
    setChain((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }, [])

  // Dissolve an orphan group — removes every song in it from the set entirely (Slice 9 #3).
  const dissolveGroup = useCallback((groupId) => {
    setOrphanGroups((groups) => groups.filter((g) => g.id !== groupId))
  }, [])

  const clearChain = useCallback(() => { setChain([]); setOrphanGroups([]) }, [])

  // Remove the lone anchor from the set. Only meaningful while the chain is a single head with nothing
  // wired after it — the trash affordance in the panel is shown only then (once a second song latches,
  // that row shows the unlink glyph instead). The song simply leaves the set and returns to the map as
  // an unselected node, the same fate as a single unlinked downstream song (see unlinkAfter). Guarded to
  // a ≤1 chain so it can never silently wipe a real multi-song set. No confirmation — it's a one-click
  // re-seat to undo (Decision Log #44: head actions are recoverable, no modal).
  // Removing the last anchor means the set is gone, so its orphan groups go with it — otherwise the
  // chain empties while disconnected groups keep floating, and clicking one would re-seat an orphan as
  // a new anchor (an orphan must only ever rejoin by being wired in, never promoted on its own).
  const removeHead = useCallback(() => {
    if (chainRef.current.length > 1) return
    setChain([])
    setOrphanGroups([])
  }, [])

  // Explicitly start a fresh set. The last saved path stays in the database until another is saved over it.
  const newSet = clearChain

  // —— Undo / redo for set building (Cmd+Z / Cmd+Shift+Z) ————————————————————————————————————————
  // Scope = the chain + orphan groups, the state every build-mode edit (connect / unlink / reorder / clear /
  // new set) mutates. History is captured by snapshotting that pair whenever it changes; applying an undo
  // or redo is flagged (restoringRef) so the restore itself isn't recorded as a new edit.
  const undoStackRef = useRef([])
  const redoStackRef = useRef([])
  const lastSnapRef = useRef(null)   // last committed { chain, orphanGroups }
  const restoringRef = useRef(false) // true while applying an undo/redo

  useEffect(() => {
    const snap = { chain, orphanGroups }
    if (lastSnapRef.current === null) { lastSnapRef.current = snap; return } // seed, don't record
    if (restoringRef.current) { restoringRef.current = false; lastSnapRef.current = snap; return }
    if (snap.chain === lastSnapRef.current.chain && snap.orphanGroups === lastSnapRef.current.orphanGroups) return
    undoStackRef.current.push(lastSnapRef.current)
    if (undoStackRef.current.length > 100) undoStackRef.current.shift() // cap the history
    redoStackRef.current = []       // a fresh edit invalidates the redo future
    lastSnapRef.current = snap
  }, [chain, orphanGroups])

  // History is per build session + per library: switching playlists or toggling build mode wipes it so an
  // undo can never cross into a different context.
  useEffect(() => {
    undoStackRef.current = []
    redoStackRef.current = []
    lastSnapRef.current = { chain, orphanGroups }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlaylistId, buildMode])

  const undo = useCallback(() => {
    if (undoStackRef.current.length === 0) return
    const prev = undoStackRef.current.pop()
    redoStackRef.current.push(lastSnapRef.current ?? { chain: chainRef.current, orphanGroups: [] })
    restoringRef.current = true
    lastSnapRef.current = prev
    setChain(prev.chain)
    setOrphanGroups(prev.orphanGroups)
  }, [])

  const redo = useCallback(() => {
    if (redoStackRef.current.length === 0) return
    const next = redoStackRef.current.pop()
    undoStackRef.current.push(lastSnapRef.current ?? { chain: chainRef.current, orphanGroups: [] })
    restoringRef.current = true
    lastSnapRef.current = next
    setChain(next.chain)
    setOrphanGroups(next.orphanGroups)
  }, [])

  // Cmd/Ctrl+Z = undo, Cmd/Ctrl+Shift+Z (or Ctrl+Y) = redo. Build-mode only; never hijacks a text field's
  // native undo.
  useEffect(() => {
    const onKey = (e) => {
      if (!buildMode) return
      if (!(e.metaKey || e.ctrlKey)) return
      const k = e.key.toLowerCase()
      const isUndo = k === 'z' && !e.shiftKey
      const isRedo = (k === 'z' && e.shiftKey) || k === 'y'
      if (!isUndo && !isRedo) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault()
      if (isRedo) redo(); else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [buildMode, undo, redo])

  // Persist the set to Supabase (Decision Log #57), gated at ≥2 songs (Decision Log #39). The path stays on
  // screen, and is restored whenever this playlist is opened again (see the playlist-switch effect below);
  // only "Start new set" clears it. Returns true on success, false on failure.
  const saveCurrentSet = useCallback(async (name) => {
    if (chain.length < 2 || !activePlaylistId) return false
    setSavingSet(true)
    try {
      const tracksById = Object.fromEntries(activeTracks.map((t) => [t.id, t]))
      await saveSet({ playlistId: activePlaylistId, name, chain, orphanGroups, tracksById, userId })
      setSavedKey(pathKey(chain, orphanGroups.map((g) => g.tracks)))
      return true
    } catch (err) {
      console.error('[drift] saveSet failed:', err)
      return false
    } finally {
      setSavingSet(false)
    }
  }, [chain, orphanGroups, activePlaylistId, activeTracks, userId])

  // The map registers imperative controls (pan/highlight a track) here so the panel search —
  // which lives outside the map's ReactFlowProvider — can drive it (Decision Log #56).
  const mapControlsRef = useRef(null)
  const registerMapControls = useCallback((controls) => { mapControlsRef.current = controls }, [])
  const focusTrack = useCallback((trackId) => { mapControlsRef.current?.focusTrack?.(trackId) }, [])

  // Live normalized position of the map viewport centre in compass space. The map writes this every
  // frame (imperatively, via the ref — NOT state, so panning never re-renders the app: the quadrant
  // push below is already careful to only touch the store on change for exactly this reason), and the
  // compass widget's "you are here" sonar dot reads it in its own rAF loop. x,y ∈ ~[-1,1]: x = -1 at
  // the xLow pole … +1 at xHigh, y = -1 at the yHigh (top) pole … +1 at yLow (bottom). `active` stays
  // false until the map reports a real viewport, so the dot never flashes at the centre before mount.
  const vibePosRef = useRef({ x: 0, y: 0, active: false })

  // A chain references ids from the active playlist — switching playlists invalidates it. The open
  // deck likewise points at a track in the old playlist, so it closes on a swap. Then the path saved
  // for the new playlist, if any, is put back.
  const activeTracksRef = useRef(activeTracks)
  useEffect(() => { activeTracksRef.current = activeTracks }, [activeTracks])
  useEffect(() => {
    restoringRef.current = true // nor may Cmd+Z bring the previous playlist's path into this one
    setChain([]); setOrphanGroups([]); setDeckTrackId(null); setSavedKey(null)
    if (!activePlaylistId) return undefined
    let cancelled = false
    loadLatestSet({ playlistId: activePlaylistId, userId }).then((set) => {
      // If the user already started building while this loaded, their work wins.
      if (cancelled || !set || chainRef.current.length > 0) return
      // Songs no longer in the playlist drop out; a disconnected group needs 2+ songs to exist.
      const here = new Set(activeTracksRef.current.map((t) => t.id))
      const nextChain = set.chain.filter((id) => here.has(id))
      if (nextChain.length === 0) return
      const groups = set.orphanGroups.map((g) => g.filter((id) => here.has(id))).filter((g) => g.length >= 2)
      restoringRef.current = true // not an edit: Cmd+Z must not undo the restore
      setChain(nextChain)
      setOrphanGroups(groups.map((tracks) => ({ id: nextGroupId(), tracks }))) // fresh ids: saved ones could collide
      setSavedKey(pathKey(set.chain, set.orphanGroups))
    }).catch((err) => console.error('[drift] loading saved path failed:', err))
    return () => { cancelled = true }
  }, [activePlaylistId, userId])

  // When "Import more" adds to an existing playlist, this holds its id (null = create new).
  const [importTargetId, setImportTargetId] = useState(null)

  // The playlist whose songs are on the map, readable from async work that outlives a playlist switch.
  const shownPlaylistRef = useRef(null)

  const activate = useCallback(async (playlistId) => {
    const tracks = await getPlaylistTracks(playlistId)
    shownPlaylistRef.current = playlistId
    setActivePlaylistId(playlistId)
    setActiveTracks(tracks)
    rememberPlaylist(playlistId)
    return tracks
  }, [])

  // Combines this browser's own rows with the shared demo bucket — the switcher (PlaylistPanel)
  // lists both. An anonymous/incognito browser owns nothing, so this resolves to demo-only.
  const refreshPlaylists = useCallback(async () => {
    const pls = applyPlaylistEdits(await listPlaylists([userId, 'demo']))
    setPlaylists(pls)
    return pls
  }, [userId])

  // Live map append: link a freshly-resolved track into the import playlist and push
  // it onto the map so it renders as its own node with the entrance animation. Deduped by id — a
  // cascade can re-resolve a row that's already plotted, and a track must never double-plot. If the user
  // has switched to another playlist meanwhile, the song is only linked, not drawn onto the wrong map.
  const appendTrackLive = useCallback(async (playlistId, track) => {
    try {
      await linkTracks(playlistId, [track.id])
    } catch (err) {
      console.error('[drift] live link failed:', err)
    }
    if (shownPlaylistRef.current !== playlistId) return
    setActiveTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]))
  }, [])

  // Plot a track AND advance the status-chip's monotonic "mapped" counter — but only once per unique
  // track id (duplicate pasted lines resolve to the same row and must not double-count). This is the
  // sole path that increments importMapped, so the chip's "N of TOTAL" reflects songs truly on the map.
  const plotAndCount = useCallback((playlistId, track) => {
    appendTrackLive(playlistId, track)
    if (!plottedIdsRef.current.has(track.id)) {
      plottedIdsRef.current.add(track.id)
      setImportMapped((n) => n + 1)
      setRecentMapped((prev) => [track, ...prev].slice(0, 6)) // newest first; keep the last 6 for the chip caret
    }
  }, [appendTrackLive])

  // Clear the completion-chip timer if the whole app unmounts.
  useEffect(() => () => { clearTimeout(doneChipTimer.current) }, [])

  // Initial load: welcome only fires when THIS browser (by userId) has no library of its own and
  // hasn't previously chosen to browse demo. Must NOT be decided from the combined list above —
  // demo's rows are permanent and shared, so checking "any rows at all" would never be empty and
  // welcome would never show for anyone.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const pls = await refreshPlaylists()
        if (cancelled) return
        const own = pls.filter((p) => p.user_id === userId)
        const last = pls.find((p) => p.id === getLastPlaylistId())
        if (last && (last.user_id === userId || hasSeenDemo())) {
          await activate(last.id)
        } else if (own.length > 0) {
          await activate(own[0].id)
        } else if (hasSeenDemo()) {
          const demoPls = pls.filter((p) => p.user_id === 'demo')
          if (demoPls.length > 0) await activate(demoPls[0].id)
          else setImportState('welcome')
        } else {
          setImportState('welcome')
        }
      } catch (err) {
        console.error('[drift] init failed:', err)
        setImportState('welcome')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [refreshPlaylists, activate, userId])

  const setActivePlaylist = useCallback(async (playlistId) => {
    try {
      await activate(playlistId)
    } catch (err) {
      console.error('[drift] failed to load playlist:', err)
    }
  }, [activate])

  const openImport = useCallback((state = 'welcome', targetPlaylistId = null) => {
    setImportTargetId(targetPlaylistId)
    setReconciliation(null)
    setImportState(state)
  }, [])

  const closeImport = useCallback(() => {
    setImportState(null)
    setReconciliation(null)
    setProgress({ current: 0, total: 0, name: '' })
  }, [])

  const renamePlaylist = useCallback((playlistId, name) => {
    savePlaylistName(playlistId, name)
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, name } : p)))
  }, [])

  // Takes the playlist off this browser's list (see PLAYLIST_EDITS_KEY in lib/identity.js). If it was the one on
  // the map, its neighbour in the list takes over; with none left, we're back at the welcome screen.
  const deletePlaylist = useCallback(async (playlistId) => {
    hidePlaylist(playlistId)
    const index = playlists.findIndex((p) => p.id === playlistId)
    const rest = playlists.filter((p) => p.id !== playlistId)
    setPlaylists(rest)
    if (playlistId !== activePlaylistId) return
    if (rest.length > 0) {
      await setActivePlaylist(rest[Math.min(index, rest.length - 1)].id)
    } else {
      shownPlaylistRef.current = null
      setActivePlaylistId(null)
      setActiveTracks([])
      openImport('welcome')
    }
  }, [playlists, activePlaylistId, setActivePlaylist, openImport])

  // Pure view transition between welcome ↔ steps (preserves import target/reconciliation).
  const goImportStep = useCallback((state) => setImportState(state), [])

  // Wrap up an import: report the hit count, leave the map (already populated) as the interactive
  // surface, and surface any leftovers (unresolved + version warnings) in the reconciliation panel.
  // A fully-resolved import shows no panel — the map is the result.
  const finishImport = useCallback(({ mappedCount, unresolved, warnings }) => {
    console.log(`[drift] import complete — hits: ${mappedCount}, unresolved: ${unresolved.length}`)
    setImporting(false)
    // Hold the chip on its completion read ("N of TOTAL mapped") for a beat, then dismiss it.
    setImportPhase('done')
    clearTimeout(doneChipTimer.current)
    doneChipTimer.current = setTimeout(() => setImportPhase(null), DONE_CHIP_MS)
    // The song counts in the switcher were fetched at creation (before live linking) — refresh so the
    // import playlist shows its real count now that every hit has been linked.
    refreshPlaylists()
    if (unresolved.length > 0 || warnings.length > 0) {
      setReconciliation({ mappedCount, unresolved, warnings })
      setImportState('reconcile')
    }
  }, [refreshPlaylists])

  // Paste → live import, two automatic passes. Pass 1 is a fast tier-1 sweep that plots hits as they
  // land. Pass 2 automatically runs the tier 2-5 cascade over the Pass-1 misses, plotting in place as
  // they resolve while the user keeps exploring; the reconciliation panel then opens once on whatever
  // is still unresolved. The per-track Retry stays as a manual escape hatch. See src/lib/import.js.
  const runPaste = useCallback(async (text) => {
    clearTimeout(doneChipTimer.current)
    setReconciliation(null)

    // Seed the status chip's counter: TOTAL = distinct readable songs pasted (fixed, and the number the paste
    // button showed), mapped = 0 (climbs as songs plot).
    const total = summarizePaste(text).songs
    plottedIdsRef.current = new Set()
    setImportTotal(total)
    setImportMapped(0)
    setRecentMapped([])

    try {
      // Create (or reuse, for "import more") the playlist up front so hits can link + plot.
      let playlistId = importTargetId
      if (!playlistId) {
        const playlist = await createPlaylist(defaultImportName(), userId)
        playlistId = playlist.id
      }
      setImportPlaylistId(playlistId)
      setImporting(true)         // map switches into incremental-append mode
      setImportPhase('mapping')
      // The map's live destination (empty for a fresh playlist). Adding to the one already on the map skips
      // this: its songs are there, and the new ones land among them.
      if (playlistId !== activePlaylistId) await activate(playlistId)
      await refreshPlaylists()
      setImportState(null)       // dismiss the paste modal — the map is the surface now

      // —— Pass 1: fast tier-1 sweep. Each hit plots + advances the chip's "N of TOTAL". ——
      const pass1 = await runImport(text, {
        onTrack: (track) => plotAndCount(playlistId, track),
      })

      // —— Pass 2 (automatic): tier 2-5 cascade over the Pass-1 misses. Tracks plot in place as they
      // resolve (the map stays live and interactive throughout — the awaits yield to the event loop,
      // they don't block the UI). We await it only so the reconciliation panel opens once, on the
      // FINAL leftovers rather than the mid-flight Pass-1 list. ——
      const pass2 = await runImportPass2(pass1.unresolved, {
        onTrack: (track) => plotAndCount(playlistId, track),
      })

      finishImport({
        mappedCount: pass1.mapped.length + pass2.resolved,
        // Only what neither pass could resolve: url/unparseable (never attempted) + Pass-2 misses.
        unresolved: [...pass2.skipped, ...pass2.stillUnresolved],
        warnings: [...pass1.warnings, ...pass2.warnings],
      })
    } catch (err) {
      console.error('[drift] import failed:', err)
      setImporting(false)
      setImportPhase(null)
      setImportState(null)
    }
  }, [userId, importTargetId, activePlaylistId, activate, refreshPlaylists, plotAndCount, finishImport])

  // Demo path: instant, persisted, tagged user_id='demo'.
  const loadDemo = useCallback(async () => {
    setProgress({ current: 0, total: 1, name: 'Demo library' })
    setImportState('progress')
    try {
      const playlist = await ensureDemoLibrary('demo')
      markSeenDemo()
      unhidePlaylists((await listPlaylists('demo')).map((p) => p.id)) // asking for the demos brings back deleted ones
      await refreshPlaylists()
      await activate(playlist.id)
    } catch (err) {
      console.error('[drift] demo load failed:', err)
    } finally {
      closeImport()
    }
  }, [refreshPlaylists, activate, closeImport])

  // Reconciliation "Done": the playlist is already created, populated and on the
  // map — the panel only exists to review leftovers. So Done just applies a rename (if the user
  // retitled the auto-created playlist) and closes. Mapped tracks were linked live as they resolved.
  const finishReconcile = useCallback((name) => {
    const current = playlists.find((p) => p.id === importPlaylistId)?.name
    if (importPlaylistId && name && name !== current) renamePlaylist(importPlaylistId, name)
    closeImport()
  }, [importPlaylistId, playlists, renamePlaylist, closeImport])

  // Try one leftover again, as it was or with a name the person typed ({ artist, title }). On success the track
  // links + plots on the map live (same path as an import hit), leaves the unresolved list, and any
  // version warning it surfaced is added to the panel. Otherwise the row takes on what was learned, such as the
  // song behind a link.
  const retry = useCallback(async (u, edit) => {
    const { originalText } = u
    const { track, unresolved: still } = await retryUnresolved(u, edit)
    if (!track) {
      setReconciliation((prev) => prev && {
        ...prev,
        unresolved: prev.unresolved.map((x) => (x.originalText === originalText ? still : x)),
      })
      return false
    }
    const playlistId = importPlaylistId ?? activePlaylistId
    if (playlistId) await appendTrackLive(playlistId, track)
    refreshPlaylists() // the panel's song count
    setReconciliation((prev) => {
      if (!prev) return prev
      const newWarning = track._meta?.versionWarning
        ? { originalText, ...track._meta.versionWarning }
        : null
      return {
        ...prev,
        mappedCount: (prev.mappedCount ?? 0) + 1,
        unresolved: prev.unresolved.filter((u) => u.originalText !== originalText),
        warnings: newWarning
          ? [...(prev.warnings ?? []), newWarning]
          : (prev.warnings ?? []),
      }
    })
    return true
  }, [importPlaylistId, activePlaylistId, appendTrackLive, refreshPlaylists])

  // "Use this version" on a version-mismatch row: re-run the lookup accepting the SoundNet match as-is
  // (overriding the duration guard) and stamping user_accepted_version on the row. On success the track
  // links + plots live and leaves the unresolved list — same path as a retry, minus the version warning.
  const acceptVersion = useCallback(async (originalText, artist, title) => {
    const track = await acceptVersionLib(artist, title)
    if (!track) return false
    const playlistId = importPlaylistId ?? activePlaylistId
    if (playlistId) await appendTrackLive(playlistId, track)
    refreshPlaylists() // the panel's song count
    setReconciliation((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        mappedCount: (prev.mappedCount ?? 0) + 1,
        unresolved: prev.unresolved.filter((u) => u.originalText !== originalText),
      }
    })
    return true
  }, [importPlaylistId, activePlaylistId, appendTrackLive, refreshPlaylists])

  const value = {
    playlists,
    activePlaylistId,
    activeTracks,
    loading,
    importState,
    progress,
    reconciliation,
    importing,
    importPlaylistId,
    importTargetId,
    importPhase,
    importTotal,
    importMapped,
    recentMapped,
    setActivePlaylist,
    renamePlaylist,
    deletePlaylist,
    openImport,
    closeImport,
    goImportStep,
    runPaste,
    loadDemo,
    finishReconcile,
    retry,
    acceptVersion,
    activePanel,
    setActivePanel,
    togglePanel,
    setBuilderMinimized,
    toggleSetBuilderMinimized,
    activeQuadrant,
    setActiveQuadrant,
    vibePosRef,
    activePreset,
    customXFeature,
    customYFeature,
    setActivePreset,
    setCustomPreset,
    buildMode,
    flowMode,
    toggleFlowMode,
    chain,
    orphanGroups,
    addHead,
    connectSong,
    unlinkAfter,
    reorderChain,
    dissolveGroup,
    clearChain,
    removeHead,
    newSet,
    undo,
    redo,
    saveCurrentSet,
    savingSet,
    pathSaved,
    registerMapControls,
    focusTrack,
    deckTrackId,
    openDeck,
    closeDeck,
    toggleDeck,
  }

  return <PlaylistContext.Provider value={value}>{children}</PlaylistContext.Provider>
}

export function usePlaylistStore() {
  const ctx = useContext(PlaylistContext)
  if (!ctx) throw new Error('usePlaylistStore must be used within PlaylistProvider')
  return ctx
}
