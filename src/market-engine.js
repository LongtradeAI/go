/**
 * Longtrade AI market engine.
 *
 * Input contract for each verified swap:
 * { timestamp: unix seconds, tokenAmount: positive number,
 *   quoteAmount: positive number, quoteUsd: positive number,
 *   side: "buy" | "sell", signature: string }
 *
 * The caller must decode and validate these values from an on-chain transaction.
 * This module deliberately does not guess swap direction or synthesize candles.
 */
const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // wrapped SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'  // USDC
]);

export function quoteMintIsSupported(mint) {
  return QUOTE_MINTS.has(String(mint || ''));
}

export function swapPriceUsd(swap) {
  const tokenAmount = Number(swap?.tokenAmount);
  const quoteAmount = Number(swap?.quoteAmount);
  const quoteUsd = Number(swap?.quoteUsd);
  if (!(tokenAmount > 0 && quoteAmount > 0 && quoteUsd > 0)) return null;
  const price = (quoteAmount * quoteUsd) / tokenAmount;
  return Number.isFinite(price) && price > 0 ? price : null;
}

export function aggregateSwaps(swaps, intervalSeconds = 60) {
  if (!Array.isArray(swaps) || !Number.isInteger(intervalSeconds) || intervalSeconds < 1) {
    throw new TypeError('Invalid swaps or intervalSeconds');
  }
  const buckets = new Map();
  for (const swap of swaps) {
    const timestamp = Number(swap?.timestamp);
    const price = swapPriceUsd(swap);
    if (!Number.isFinite(timestamp) || timestamp <= 0 || price == null) continue;
    const time = Math.floor(timestamp / intervalSeconds) * intervalSeconds;
    let candle = buckets.get(time);
    if (!candle) {
      candle = { time, open: price, high: price, low: price, close: price,
        volume: 0, buys: 0, sells: 0, trades: 0, signatures: [] };
      buckets.set(time, candle);
    }
    candle.high = Math.max(candle.high, price);
    candle.low = Math.min(candle.low, price);
    candle.close = price;
    candle.volume += Number(swap.quoteAmount) * Number(swap.quoteUsd);
    if (swap.side === 'buy') candle.buys++;
    if (swap.side === 'sell') candle.sells++;
    candle.trades++;
    if (swap.signature && candle.signatures.length < 20) candle.signatures.push(swap.signature);
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

/**
 * Calculate pool TVL from validated reserves. For a balanced two-sided pool,
 * total USD liquidity is reserveA*priceA + reserveB*priceB.
 * Do not pass token market cap or volume as liquidity.
 */
export function calculatePoolLiquidity({ reserveA, priceAUsd, reserveB, priceBUsd }) {
  const values = [reserveA, priceAUsd, reserveB, priceBUsd].map(Number);
  if (values.some(v => !Number.isFinite(v) || v < 0)) return null;
  const usd = values[0] * values[1] + values[2] * values[3];
  return Number.isFinite(usd) ? { usd, reserveAUsd: values[0] * values[1],
    reserveBUsd: values[2] * values[3], method: 'sum-of-both-pool-reserves' } : null;
}

export function intervalSeconds(value) {
  const map = { '1s': 1, '30s': 30, '1m': 60, '5m': 300, '15m': 900, '1h': 3600 };
  return map[value] || null;
}
