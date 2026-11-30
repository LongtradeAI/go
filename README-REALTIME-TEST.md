# LongtradeAI realtime feed test build

This test build improves the GitHub Pages PumpPortal browser stream:
- refresh interval for indexed enrichment reduced from 12 seconds to 8 seconds;
- browser WebSocket subscribes to `subscribeNewToken` and then `subscribeTokenTrade` for newly detected mints;
- received buy/sell messages update session trade counters and bonding-curve/market-cap estimates in the UI;
- trade subscriptions are bounded to 100 and are recreated when the WebSocket reconnects.

Important limitations:
- This is not equivalent to Axiom's indexed feed and is not a guaranteed sub-second data source.
- Market-cap estimates rely on PumpPortal event fields and SOL/USD currently available in the app.
- Other tabs/categories and non-Pump tokens still depend on public indexers and refresh cadence.
- GitHub Pages cannot host the Node backend; this test is browser-side WebSocket plus REST calls.
- Test on the hosted GitHub Pages site, not by opening the HTML with `file://`.
