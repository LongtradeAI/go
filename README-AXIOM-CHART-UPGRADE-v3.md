# Longtrade AI – Chart & Pulse refinements

This update is based on the supplied DataEngine-Patch-v3 project. Existing dashboard layout, feeds, server, and trading flow are retained.

## Changes
- Final Stretch now requires an estimated bonding progress of at least 30% and below 100%. Fresh PumpPortal launches without progress, or with low progress, remain in New Pairs instead of appearing in Final Stretch just because they are only a few seconds old. The 30% threshold is a practical display threshold aligned with the reference screenshot (about 36–39% bonded), not an official Axiom formula.
- Token chart controls are compact: 1m, 5m, 15m, 1h, 4h, and 1d. These use GeckoTerminal indexed OHLC intervals; unsupported second-level history is not fabricated.
- Display opens a compact panel with Lines, Markers, and Indicators tabs. Candles/Line chart style is selectable. SMA 20 and EMA 20 are calculated from loaded candles. ATH and last-price line visibility are configurable.
- Event-dependent marker/line entries are shown as controls but require the corresponding trade, wallet, alert, or migration event data source before actual markers/lines can be drawn. No synthetic events are created.

## Important data limitation
The current project still uses indexed OHLC from GeckoTerminal. True 1s/5s live candles and Axiom-equivalent event markers require a verified Solana swap/event decoder or low-latency indexed stream. This update does not claim those sources are connected.

## Run
```bash
npm install
npm run dev
```
Then open http://localhost:8080.
