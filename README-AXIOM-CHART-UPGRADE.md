# Longtrade AI — Axiom/GMGN Chart Alignment Update

## Included in this update

- Replaced the custom Canvas chart renderer with TradingView Lightweight Charts (v4.2.2, loaded from the jsDelivr/unpkg CDN).
- Added standard candlestick rendering and a separate volume histogram.
- Enabled chart zoom, horizontal drag/scroll, crosshair, time scale, and responsive resizing through Lightweight Charts.
- Added Price / Market Cap display selection. Market Cap mode uses the current pair's market-cap-to-price ratio as an estimate; it is not a historical circulating-supply reconstruction.
- Kept supported indexed history intervals: 1m, 5m, 15m, and 1h.
- Added 5-second OHLC refresh polling while the token page is open, without reloading the page.
- Improved GeckoTerminal pool candidate ordering by preferring pools with higher reported USD reserves when fallback pool discovery is needed.
- Added explicit UI status for second-based intervals rather than fabricating historical 1s/30s candles.

## Important limitations (not represented as completed)

This update is a chart-renderer and frontend alignment step. It does **not** yet make every Axiom/GMGN feature data-equivalent:

1. 1s and 30s historical/live candles are not implemented. They require decoded swap events with reliable pool, side, token amount, quote amount, and block timestamp, plus a rolling OHLC aggregator. The selector currently reports this limitation honestly.
2. Buy/Sell chart markers are not yet attached to candles. The current transaction endpoint retrieves signatures/basic transaction metadata, not a verified swap direction and execution price.
3. ATH is the highest high in the candles currently loaded, not an all-time historical ATH.
4. Automatic pool migration continuity is not complete. Pool discovery can try alternative pools for historical OHLC, but it does not yet prove migration events or stitch pre/post-migration histories.
5. Market Cap display is an estimate based on the current market-cap/price ratio applied to historical prices. Exact historical market cap requires timestamp-aligned circulating supply data.
6. GeckoTerminal remains the indexed OHLC source. This update does not claim that Axiom, GMGN, and Longtrade use the same provider or produce byte-for-byte identical candles.

## Run

1. Extract the ZIP.
2. Open a terminal in the folder containing `package.json`.
3. Run `npm install` (or `npm ci` if you want to use the included lockfile).
4. Copy `.env.example` to `.env` and configure a reliable Solana RPC/WebSocket provider. Do not publish API keys.
5. Run `npm start` and open the local URL printed by the server.

The chart library is loaded from a CDN, so the browser needs internet access. If the CDN is blocked, the chart displays an explicit library-load message.

## Validation performed for this package

- `node --check` on the project's JavaScript files.
- No claim of live swap decoding, second-level candle support, exact Axiom/GMGN parity, or migration stitching is made by this update.
