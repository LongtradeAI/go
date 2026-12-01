# LongtradeAI Data Engine Patch

This patch keeps the existing dashboard layout and trading UI. It addresses two concrete backend/data-flow issues found in the supplied v2 ZIP.

## Changes

1. **Migrated classification fix**
   - A PumpPortal `migrate` event can set `migrationPending=true` before the DEX indexer publishes the destination pool.
   - The old client classifier checked `migrationPending` first, so the token remained in New Pairs even after a non-bonding-curve DEX pool was indexed.
   - The classifier now gives a confirmed `pairAddress` on a non-bonding-curve DEX precedence. Pump.fun/launchpad curve addresses remain excluded because their DEX IDs are in the bonding-curve set.

2. **Built-in SQLite persistence**
   - Uses Node's built-in `node:sqlite` when available (Node 22.5+; tested on Node 22.16).
   - Stores normalized pair snapshots in `data/longtrade.sqlite` and bounds the cache to the latest 600 pairs.
   - Stores observed feed events in SQLite with a 50,000-event retention limit.
   - Falls back to the existing JSON/JSONL files on older Node versions where `node:sqlite` is unavailable.
   - No native npm addon is required. This avoids the previous `better-sqlite3` node-gyp build problem.

3. **Health diagnostics**
   - `/api/health` now reports storage engine, database name, cached pair count, and an explicit note about OHLC and migration classification.

4. **Cleanup**
   - Removed a duplicate pair-trimming loop in RPC transaction hydration.
   - Kept mirrored `longtrade_work` copies synchronized with the project root.

## Provider configuration

The backend already accepts provider endpoints through `.env`:

```env
RPC_URL=https://YOUR_MAINNET_RPC_ENDPOINT
SOLANA_WS_URL=wss://YOUR_MAINNET_WEBSOCKET_ENDPOINT
SOLANA_PROGRAM_IDS=
SOLANA_COMMITMENT=confirmed
```

Use the HTTP and WebSocket URLs supplied by the same RPC provider. Keep API keys in the local `.env` file only; never commit or share that file. The project does not include a paid provider key. A dedicated RPC improves throughput and subscription reliability, but it does not automatically decode every DEX protocol.

## Known limitations (not represented as completed)

- Solana `logsSubscribe` currently records program logs and hydrates token mints; it is **not** a universal swap decoder.
- `/api/token/ohlc` intentionally returns HTTP 503 until a verified swap decoder is connected. The current token chart uses GeckoTerminal indexed OHLC data when available.
- Smart Money / wallet PnL attribution is not yet a complete GMGN-equivalent engine. Current holder and wallet views are limited RPC samples and must not be interpreted as verified profitable traders.
- Coverage across Raydium, Pump.fun/PumpSwap, Meteora, Orca, and other venues depends on the configured provider, upstream indexing, and protocol adapters. No 80–90% parity claim has been benchmarked yet.
- Startup intentionally does not preload old cached pairs into live discovery lists, to avoid showing stale tokens as current. SQLite persistence is for local cache/history and diagnostics in this patch.

## Run

```powershell
npm install
npm run dev
```

Then open `http://localhost:8080` and check `http://localhost:8080/api/health`. On Node 22.5+ the health response should show `storage.engine: "SQLite"` after the first feed persistence cycle.
