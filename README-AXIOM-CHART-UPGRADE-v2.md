# Longtrade AI — Axiom/GMGN alignment v2

This update adds a reusable verified-swap OHLC aggregation engine and a pool-liquidity calculation module.

## Added
- `src/market-engine.js`
  - Converts verified decoded swaps into OHLCV candles for 1s, 30s, 1m, 5m, 15m, and 1h.
  - Tracks buy/sell counts per candle when the decoder supplies a verified side.
  - Calculates total pool liquidity as the USD value of both reserves.
  - Rejects invalid inputs rather than inventing prices or reserves.
- `GET /api/token/ohlc?pair=<POOL>&timeframe=1m`
  - Returns an explicit HTTP 503 until a verified DEX swap decoder is configured.
  - This is intentional: the current Solana WebSocket adapter subscribes to program logs only; raw logs are not sufficient to claim a verified swap price or direction.

## Important: what is not yet complete
The v2 package does NOT claim full Axiom/GMGN parity. The following integration is still required:
1. A DEX-aware transaction decoder for the actual pool programs used by the selected token (e.g. PumpSwap/Raydium), including token/quote balance deltas, decimals, side, and block timestamp.
2. A historical transaction backfill/pagination service for the selected pool.
3. A quote-price source at the transaction timestamp (especially for SOL-quoted pools).
4. Persisted candle storage and WebSocket publication to the chart.
5. A pool migration resolver that confirms the new active pool and stitches histories without double counting.
6. Full-history ATH and transaction-verified buy/sell chart markers.

## Liquidity definition
The market engine uses `reserveA * priceAUsd + reserveB * priceBUsd`. This is a transparent two-sided reserve valuation. Provider-reported liquidity can differ due to pool selection, reserve freshness, token valuation, or provider methodology. Compare only the same pool and timestamp.

## Run
From the directory containing `package.json`:
```powershell
npm ci
copy .env.example .env
npm start
```
Do not expose RPC/API keys in the browser or publish `.env`.

## Validation
Run `node --check server.js` and `node --check src/market-engine.js`.
