import { useEffect } from 'react'
import { usePlaylistStore } from '../../store/usePlaylistStore'
import WelcomeCard from './WelcomeCard'
import PasteStepsCard from './PasteStepsCard'
import ProgressCard from './ProgressCard'
import ReconciliationCard from './ReconciliationCard'

const CARDS = {
  welcome: WelcomeCard,
  steps: PasteStepsCard,
  progress: ProgressCard,
  reconcile: ReconciliationCard,
}

// Renders the active import card centered over the map. The map stays visible behind it
// (no empty-map state). A scrim dims the map but does not dismiss on click — import is modal.
export default function ImportFlow() {
  const { importState, goImportStep, closeImport, activePlaylistId } = usePlaylistStore()
  const Card = importState ? CARDS[importState] : null

  // Escape backs out of the two screens where nothing has started yet: to the map if there is one, else to the
  // welcome. Captured, so a deck or popover open underneath doesn't close with it.
  useEffect(() => {
    if (importState !== 'steps' && importState !== 'welcome') return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      if (activePlaylistId) closeImport()
      else goImportStep('welcome')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [importState, activePlaylistId, closeImport, goImportStep])

  if (!Card) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(8,8,8,0.55)',
        padding: 24,
      }}
    >
      <Card />
    </div>
  )
}
