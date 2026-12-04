import test from 'node:test';
import assert from 'node:assert/strict';
import {
  swapPriceUsd, aggregateSwaps, calculatePoolLiquidity, intervalSeconds
} from '../src/market-engine.js';

test('swap price uses quote USD value divided by token amount', () => {
  assert.equal(swapPriceUsd({ tokenAmount: 2, quoteAmount: 1, quoteUsd: 100 }), 50);
  assert.equal(swapPriceUsd({ tokenAmount: 0, quoteAmount: 1, quoteUsd: 100 }), null);
});

test('aggregates verified swaps into OHLCV candles', () => {
  const rows = [
    { timestamp: 120, tokenAmount: 2, quoteAmount: 1, quoteUsd: 100, side: 'buy', signature: 'a' },
    { timestamp: 130, tokenAmount: 1, quoteAmount: 1, quoteUsd: 100, side: 'sell', signature: 'b' },
    { timestamp: 190, tokenAmount: 4, quoteAmount: 1, quoteUsd: 100, side: 'buy', signature: 'c' }
  ];
  const candles = aggregateSwaps(rows, 60);
  assert.equal(candles.length, 2);
  assert.deepEqual(
    { open: candles[0].open, high: candles[0].high, low: candles[0].low, close: candles[0].close,
      volume: candles[0].volume, buys: candles[0].buys, sells: candles[0].sells, trades: candles[0].trades },
    { open: 50, high: 100, low: 50, close: 100, volume: 200, buys: 1, sells: 1, trades: 2 }
  );
});

test('ignores duplicate signatures and accepts millisecond timestamps', () => {
  const swap = { timestamp: 1700000000000, tokenAmount: 1, quoteAmount: 1, quoteUsd: 2, side: 'buy', signature: 'same' };
  const candles = aggregateSwaps([swap, swap], 60);
  assert.equal(candles.length, 1);
  assert.equal(candles[0].trades, 1);
  assert.equal(candles[0].volume, 2);
});

test('rejects unverified/invalid sides and computes two-sided pool liquidity', () => {
  const candles = aggregateSwaps([
    { timestamp: 100, tokenAmount: 1, quoteAmount: 1, quoteUsd: 1, side: 'unknown', signature: 'x' }
  ]);
  assert.equal(candles.length, 0);
  assert.deepEqual(calculatePoolLiquidity({ reserveA: 10, priceAUsd: 2, reserveB: 5, priceBUsd: 4 }),
    { usd: 40, reserveAUsd: 20, reserveBUsd: 20, method: 'sum-of-both-pool-reserves' });
  assert.equal(intervalSeconds('5m'), 300);
});

test('Solana RPC stream has a safe default program watchlist when env is blank', async () => {
  const { DEFAULT_SOLANA_PROGRAM_IDS, configuredSolanaProgramIds } = await import('../src/solana-programs.js');
  const ids = configuredSolanaProgramIds('');
  assert.ok(ids.length >= 5);
  assert.ok(ids.includes('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'));
  assert.ok(ids.includes('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(DEFAULT_SOLANA_PROGRAM_IDS.length, ids.length);
});

test('explicit Solana program list overrides defaults and removes duplicates', async () => {
  const { configuredSolanaProgramIds } = await import('../src/solana-programs.js');
  assert.deepEqual(configuredSolanaProgramIds('ProgramOne, ProgramTwo,ProgramOne'), ['ProgramOne', 'ProgramTwo']);
});


test('RPC hydration supports Solana transaction version 1', async () => {
  const { MAX_SUPPORTED_TRANSACTION_VERSION } = await import('../src/rpc-config.js');
  assert.equal(MAX_SUPPORTED_TRANSACTION_VERSION, 1);
});

test('metadata URI normalization supports IPFS and Arweave but not insecure URLs', async () => {
  const { normalizeMetadataUrl, metadataUrlCandidates } = await import('../src/token-metadata.js');
  assert.equal(normalizeMetadataUrl('ipfs://QmExample/meta.json'), 'https://ipfs.io/ipfs/QmExample/meta.json');
  assert.equal(normalizeMetadataUrl('ar://abc123'), 'https://arweave.net/abc123');
  assert.equal(normalizeMetadataUrl('http://example.com/meta.json'), null);
  assert.ok(metadataUrlCandidates('ipfs://QmExample/meta.json').length >= 5);
});

test('token metadata extraction keeps JSON URI separate from the image URL', async () => {
  const { extractTokenMetadata } = await import('../src/token-metadata.js');
  const result = extractTokenMetadata({
    name: 'Example Token', symbol: 'EXM',
    image: 'ipfs://QmImage/logo.png',
    properties: { files: [{ uri: 'ipfs://QmOther/extra.png', type: 'image/png' }] }
  });
  assert.equal(result.name, 'Example Token');
  assert.equal(result.symbol, 'EXM');
  assert.equal(result.imageUrl, 'https://ipfs.io/ipfs/QmImage/logo.png');
  assert.notEqual(result.imageUrl, 'https://ipfs.io/ipfs/QmMetadata/meta.json');
});


test('Pump.fun metadata image_uri is normalized as an image URL', async () => {
  const { extractTokenMetadata } = await import('../src/token-metadata.js');
  const result = extractTokenMetadata({ name: 'Pump Example', symbol: 'PE', image_uri: 'ipfs://QmLogo/image.png' });
  assert.equal(result.name, 'Pump Example');
  assert.equal(result.symbol, 'PE');
  assert.equal(result.imageUrl, 'https://ipfs.io/ipfs/QmLogo/image.png');
});

test('token identity sanitizer rejects mint addresses and placeholders', async () => {
  const { cleanTokenIdentity } = await import('../src/token-metadata.js');
  assert.equal(cleanTokenIdentity('So11111111111111111111111111111111111111112'), '');
  assert.equal(cleanTokenIdentity('?'), '');
  assert.equal(cleanTokenIdentity('NEW'), '');
  assert.equal(cleanTokenIdentity('BONK'), 'BONK');
});
