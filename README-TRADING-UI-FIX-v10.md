# LongtradeAI Trading UI Fix v10

This revision is based on the supplied v9 ZIP and preserves the existing dashboard and New Pairs/feed implementation.

## Added / corrected
- Added an Instant Trade popup in the token trading panel.
- BUY presets: 0.01, 0.1, 1, 10 SOL.
- SELL presets: 10%, 25%, 50%, 100% of the currently read token balance.
- Selecting a preset obtains a Jupiter quote and calls the existing swap execution path.
- The connected wallet remains the signing authority and will still request approval for each transaction. This is not a delegated/session signer.
- Reworked Advanced Trading Strategy to use an Add menu for Take Profit, Stop Loss, and Trailing Stop Loss.
- Added per-rule visibility, remove controls, persistence in browser localStorage, and monitoring only for rules that were added.
- Strategy monitoring remains page-open only and a triggered SELL still requires wallet approval. It is not a 24/7 backend automation service.
- Manual sell records a sell attempt in the locally stored position and marks it closed when the sell input equals the current pre-trade balance.

## Important limitations
- Entry price is still an indicative market-price snapshot, not a verified on-chain fill price.
- Position/strategy persistence is browser-local, not a server-side durable ledger.
- No private keys or session signer are stored by this revision.
- Test with a small amount first. Network, route, slippage, wallet approval, and transaction confirmation can affect execution.
