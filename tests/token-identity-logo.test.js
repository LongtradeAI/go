import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTokenIdentity, extractTokenMetadata } from '../src/token-metadata.js';

test('generic TOKEN and unresolved labels are not accepted as token identity', () => {
  for (const value of ['TOKEN', 'token', 'UNKNOWN', 'N/A', 'NEW', '?', 'RPC-discovered token', 'New Solana token', 'Pump.fun token', 'Resolving…']) {
    assert.equal(cleanTokenIdentity(value), '', `${value} should be treated as unresolved`);
  }
  assert.equal(cleanTokenIdentity('BONK'), 'BONK');
  assert.equal(cleanTokenIdentity('Bonk Inu'), 'Bonk Inu');
});

test('real metadata identity replaces generic placeholder values', () => {
  const existing = { name: 'TOKEN', symbol: 'TOKEN' };
  const incoming = { name: 'Bonk Inu', symbol: 'BONK' };
  assert.equal(cleanTokenIdentity(incoming.name) || cleanTokenIdentity(existing.name), 'Bonk Inu');
  assert.equal(cleanTokenIdentity(incoming.symbol) || cleanTokenIdentity(existing.symbol), 'BONK');
});

test('metadata file list does not mistake metadata JSON for a logo', () => {
  const result = extractTokenMetadata({
    name: 'Example Coin', symbol: 'EXM',
    properties: { files: [
      { uri: 'ipfs://QmMeta/metadata.json', type: 'application/json' },
      { uri: 'ipfs://QmLogo/logo.webp', type: 'image/webp' }
    ] }
  });
  assert.equal(result.name, 'Example Coin');
  assert.equal(result.symbol, 'EXM');
  assert.equal(result.imageUrl, 'https://ipfs.io/ipfs/QmLogo/logo.webp');
});

test('browser card formatter treats RPC discovery labels as unresolved, not token names', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /RPC-DISCOVERED TOKEN/);
  assert.match(app, /NEW SOLANA TOKEN/);
});

test('RPC and metadata hydration are queued and DexScreener 429s trigger cooldown', () => {
  const feed = fs.readFileSync(new URL('../src/feed.js', import.meta.url), 'utf8');
  assert.match(feed, /enqueueRpcHydration\(signature\)/);
  assert.match(feed, /rpcSignatureQueue\.length >= 250/);
  assert.match(feed, /metadataInflight\.size >= 2/);
  assert.match(feed, /dexscreenerCooldownUntil = Date\.now\(\) \+ 60_000/);
  assert.match(feed, /Date\.now\(\) - lastLookup > 120_000/);
});


test('provider refresh merges preserve known identity and image URLs', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /imageUrl: newInfo\.imageUrl \|\| oldInfo\.imageUrl \|\| null/);
  assert.match(app, /name: cleanIdentity\(newToken\.name\) \|\| cleanIdentity\(oldToken\.name\)/);
  const feed = fs.readFileSync(new URL('../src/feed.js', import.meta.url), 'utf8');
  assert.match(feed, /imageUrl: incoming\.info\?\.imageUrl \|\| existing\.info\?\.imageUrl/);
  assert.match(feed, /metadataUri: incoming\.metadataUri \|\| existing\.metadataUri/);
});

test('Final Stretch requires on-chain curve telemetry and never estimates from virtual SOL', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /curveSource !== 'solana-bonding-curve-account'/);
  assert.doesNotMatch(app, /curveSol\s*\/\s*85/);
  const feed = fs.readFileSync(new URL('../src/feed.js', import.meta.url), 'utf8');
  assert.match(feed, /getMultipleAccounts/);
  assert.match(feed, /pumpBondingProgress\(curve\)/);
});

test('Migrated keeps confirmed pools distinct from migration events awaiting DEX indexing', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /const pumpLaunch = p\.pumpPortal === true \|\| p\.launchSource === 'pumpfun'/);
  assert.match(app, /if \(pumpLaunch && p\.pairAddress && dex && !BONDING\.has\(dex\)\) return 'migrated'/);
  assert.match(app, /if \(pumpLaunch && \(p\.migrationPending === true \|\| p\.curveComplete === true\)\) return 'migrated'/);
  assert.match(app, /Migration detected · awaiting DEX pool/);
});

test('temporary logo load errors preserve the last known URL and retry after cooldown', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /logoRetryAfter = new Map\(\)/);
  assert.match(app, /logoRetryAfter\.set\(mint, Date\.now\(\) \+ 60_000\)/);
  assert.doesNotMatch(app, /badLogoUrls\.add\(mint \+ '\\|' \+ original\)/);
  assert.match(app, /requestLogoLookup\(addr, true\)/);
});
