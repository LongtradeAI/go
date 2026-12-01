# LongtradeAI Chart Pool-Resolution Fix (Test Build)

This build improves the token-chart OHLC fetch path:
- Uses the GeckoTerminal recommended versioned `Accept` header.
- First tries the pair address already supplied by the market feed.
- If no candles are returned, looks up pools for the token mint and tries candidate pool addresses.
- Displays an explicit source/status label identifying GeckoTerminal-indexed OHLC data.
- When OHLC fails, it reports that the on-chain swap-to-candle decoder is not implemented rather than implying RPC candle data is available.

**Important:** This is not yet a direct Solana OHLC chart. Historical and current candles still depend on GeckoTerminal's indexed pool/candle service. Solana RPC status in the dashboard is a separate connection indicator. Direct RPC transaction decoding and candle aggregation would require a separate implementation, tests, and ideally a stable stream/indexer provider.

Test on GitHub Pages (not `file://`), since browser local-file restrictions can affect requests. Keep a backup of the previous repository before replacing files.

See also `README-AXIOM-CHART-UPGRADE.md` for the Lightweight Charts alignment update and its remaining data-engine limitations.
