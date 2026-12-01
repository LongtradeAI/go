# Chart controls refinement v7

This update reshapes the token chart controls to follow the supplied Axiom reference:

- A compact timeframe button opens the Selected / Selectable interval popover (no permanent row of every interval).
- A separate chart-style dropdown provides Bars, Candles, Hollow Candles, HLC Bars, Line, Line with Markers, and Step Line.
- Display opens a two-column panel with Lines on the left and Markers on the right, plus SMA 20 / EMA 20 controls.
- ATH and last-price lines, SMA/EMA, and chart-style selection are connected to the Lightweight Charts series renderer.
- Social links continue to render only when DexScreener token metadata contains valid website/social URLs.

## Data limitations

Second-based candles (1s / 5s / 15s / 30s) are selectable, but GeckoTerminal's indexed OHLC endpoint used by this project does not provide the required second-level feed here. The UI reports this limitation rather than fabricating candles.

Trade-derived overlays and event markers (migration, dev trades, sniper, KOL, callouts, etc.) are shown as configurable controls but require matching event data from a real wallet/event indexer. They are not fabricated from price candles. SMA 20 and EMA 20 are calculated from the currently loaded OHLC candles.

## Validation

`node --check js/token.js` passes. Browser-level integration and live Solana event-feed validation still need to be run in the user's local environment with the configured data providers.
