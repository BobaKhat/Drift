# Orion (Drift)

A map of your music for building DJ sets — songs placed by audio features, a Path Builder for chaining
compatible tracks, and a Deck for previewing them.

## Deck visualizer — resting figures

The Deck's visualizer is a forced Chladni plate (see `src/components/DeckVisualizer.jsx` +
`src/components/chladniPlate.js`). While a preview **plays**, the figure is driven live by the FFT. While
the deck is **paused**, the plate eases into the song's **resting figure** — a stable shape derived from
the preview's loudest section — so each paused song has its own settled identity.

Those resting figures are **precomputed offline** into `src/data/restingFigures.json` (keyed `name|artist`):

```sh
npm run precompute:resting
```

This decodes each demo preview (needs `ffmpeg` on PATH + network for the iTunes preview URLs), summarises
its loudest window, runs it through the eigenmode drive at the **rest params**, and resolves near-duplicate
figures. The rest params (`REST_SHARPEN` / `REST_TOPK` / `REST_ORDER_BIAS`) live in `chladniPlate.js` —
**changing them changes every song's resting identity, so re-run the script after any change.**

Tracks without a reachable preview (unrecoverable demo URLs, and all imported tracks) have no entry and
fall back to the shape-picker figure in the Deck (never flat).
