# LongtradeAI – Final Stretch & Chart Timeframe Fix v5

## Pulse / Final Stretch
- Final Stretch classification now requires measured bonding-curve progress of at least 80% and below 100%.
- Token age (for example 1s, 9s, 35s) is not used to classify a token as Final Stretch.
- Market-cap-only estimates are no longer used as a substitute for bonding-curve progress. If real curve progress is unavailable, the token stays in New Pairs until a measured value arrives.
- A confirmed non-bonding DEX pool remains classified as Migrated.

## Chart controls
- Timeframe controls are displayed horizontally: 1s, 5s, 15s, 30s, 1m, 3m, 5m, 15m, 1h, 4h, 1d.
- Minute/hour/day intervals use the existing GeckoTerminal indexed OHLC source.
- Second intervals are selectable in the UI, but true second candles are not fabricated: they require a decoded live swap-event stream. The chart status explains this limitation.
- Display menu remains available beside the timeframe controls.

## Important
After extracting this ZIP, run the local project with `npm install` and `npm run dev`, then open `http://localhost:8080`. If using the GitHub Pages URL, the updated files must also be committed/published to GitHub Pages; extracting a ZIP locally does not update the hosted website.
