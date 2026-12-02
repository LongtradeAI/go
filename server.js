import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Feed } from './src/feed.js';
import { persistFeed, storageStatus } from './src/storage.js';
import { SolanaStream } from './src/solana-stream.js';
import { aggregateSwaps, intervalSeconds } from './src/market-engine.js';
import { turnkeyConfigStatus, submitTurnkeySolanaTransaction, getTurnkeyTransactionStatus } from './src/turnkey.js';

const PORT = +process.env.PORT || 8080;
const RPC_URL = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
// Hanya method baca yang diizinkan lewat proxy, supaya API key RPC tidak bocor ke browser
const ALLOWED = new Set(['getSlot', 'getRecentPerformanceSamples', 'getBalance', 'getTokenAccountsByOwner', 'getAccountInfo', 'getSignaturesForAddress', 'getTokenLargestAccounts', 'getMultipleAccounts', 'getTransaction']);
const dir = path.dirname(fileURLToPath(import.meta.url));

const feed = new Feed();
// Do not preload saved snapshots: Top/Trending must start empty and populate only
// from the current live discovery feed, never from stale persisted/demo-looking data.
feed.start();
const wsUrl = process.env.SOLANA_WS_URL || RPC_URL.replace(/^https:/,'wss:').replace(/^http:/,'ws:');
const stream = new SolanaStream({ url:wsUrl, programIds:(process.env.SOLANA_PROGRAM_IDS||'').split(',').map(x=>x.trim()).filter(Boolean), onStatus:s=>{feed.st.solanaRpcWs=s;feed.dirty=true;}, onEvent:e=>feed.onSolanaRpcEvent(e) });
stream.start();
const app = express();
app.use(express.json({ limit: '100kb' }));
app.get('/api/health', (_, res) => res.json({ ok: true, tokens: feed.size, ...feed.status(), storage: storageStatus(), turnkey: turnkeyConfigStatus(), engine: { ohlc: 'indexer-backed in browser; on-chain swap decoder not configured', migration: 'DEX-pool-confirmed classification' } }));
// Safe readiness endpoint: reports only non-secret configuration state. No signing or trading is exposed yet.
app.get('/api/turnkey/status', (_, res) => res.set('Cache-Control', 'no-store').json(turnkeyConfigStatus()));
// Server-side Turnkey execution. Keep this endpoint loopback-only; add auth/origin controls before remote deployment.
function isLoopbackRequest(req) {
  const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!['127.0.0.1', '::1'].includes(ip)) return false;
  const origin = req.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === req.get('host'); } catch { return false; }
}
app.post('/api/turnkey/submit', async (req, res) => {
  if (!isLoopbackRequest(req)) return res.status(403).json({ error: 'Turnkey signing endpoint is local-only' });
  const status = turnkeyConfigStatus();
  if (!status.liveTradingEnabled) return res.status(403).json({ error: 'Turnkey live trading is disabled', status });
  try {
    const result = await submitTurnkeySolanaTransaction(req.body?.unsignedTransaction);
    return res.set('Cache-Control', 'no-store').json({ ok: true, ...result });
  } catch (error) { return res.status(502).json({ error: error.message }); }
});
app.get('/api/turnkey/transaction/:statusId', async (req, res) => {
  if (!isLoopbackRequest(req)) return res.status(403).json({ error: 'Turnkey status endpoint is local-only' });
  try { const result = await getTurnkeyTransactionStatus(req.params.statusId); return res.set('Cache-Control', 'no-store').json({ ok: true, result }); }
  catch (error) { return res.status(502).json({ error: error.message }); }
});
// OHLC endpoint: never fabricates candles. It requires a configured decoded-swap provider.
app.get('/api/token/ohlc', async (req, res) => {
  const pair = String(req.query.pair || '').trim();
  const timeframe = String(req.query.timeframe || '1m');
  const seconds = intervalSeconds(timeframe);
  if (!pair || pair.length > 64 || !seconds) {
    return res.status(400).json({ error: 'Valid pair and timeframe are required' });
  }
  // The existing logsSubscribe adapter records program logs, not decoded swap amounts.
  // Do not mistake raw logs or signature counts for trade prices.
  return res.status(503).json({
    error: 'Verified swap decoder is not configured',
    pair, timeframe, candles: [],
    required: ['pool address', 'token mint', 'decoded token amount', 'decoded quote amount',
      'swap side', 'block timestamp', 'quote USD price'],
    message: 'No synthetic candles were generated. Configure a DEX transaction decoder before enabling on-chain OHLC.'
  });
});

// Token terminal: pool transaction history, parsed on the server using the configured RPC.
app.get('/api/token/transactions', async (req, res) => {
  const pair = String(req.query.pair || '').trim();
  if (!pair || pair.length > 64) return res.status(400).json({ error: 'Invalid pair address' });
  try {
    const rpc = async (method, params) => {
      const r = await fetch(RPC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
      const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error?.message || `RPC HTTP ${r.status}`); return j.result;
    };
    const sigs = await rpc('getSignaturesForAddress', [pair, { limit: 40 }]);
    const txs = await Promise.all(sigs.slice(0, 15).map(async sig => {
      try {
        const tx = await rpc('getTransaction', [sig.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
        if (!tx) return null;
        const keys = tx.transaction?.message?.accountKeys || [];
        const signer = keys.find(k => k.signer)?.pubkey || keys.find(k => typeof k === 'string') || '';
        return { signature: sig.signature, blockTime: tx.blockTime || sig.blockTime || null, err: sig.err || tx.meta?.err || null, signer, slot: sig.slot };
      } catch { return null; }
    }));
    res.set('Cache-Control', 'no-store').json({ pair, fetchedAt: Date.now(), signatures: sigs.length, transactions: txs.filter(Boolean) });
  } catch (e) { res.status(502).json({ error: e.message, pair }); }
});

app.post('/rpc', async (req, res) => {
  const b = req.body;
  if (!b || !ALLOWED.has(b.method)) return res.status(403).json({ error: { message: 'method tidak diizinkan' } });
  try {
    const r = await fetch(RPC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: b.method, params: Array.isArray(b.params) ? b.params : [] }), signal: AbortSignal.timeout(15000) });
    res.status(r.status).type('json').send(await r.text());
  } catch (e) { res.status(502).json({ error: { message: e.message } }); }
});
// Serve the frontend from the project root without exposing server files or .env.
app.use('/css', express.static(path.join(dir, 'css')));
app.use('/js', express.static(path.join(dir, 'js')));
app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(dir, 'index.html')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const snap = () => JSON.stringify({ type: 'snapshot', solUsd: feed.solUsd, status: feed.st, pairs: feed.snapshot() });
wss.on('connection', ws => ws.send(snap()));
setInterval(() => {
  if (!feed.dirty) return;
  feed.dirty = false; persistFeed(feed); const s = snap();
  wss.clients.forEach(c => c.readyState === 1 && c.send(s));
}, 3000);

server.listen(PORT, () => console.log(`Longtrade AI Terminal: http://localhost:${PORT}`));
process.on('SIGINT',()=>{persistFeed(feed);stream.stop();server.close(()=>process.exit(0));});
process.on('SIGTERM',()=>{persistFeed(feed);stream.stop();server.close(()=>process.exit(0));});
