import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Feed } from './src/feed.js';
import { persistFeed } from './src/storage.js';
import { SolanaStream } from './src/solana-stream.js';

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
app.get('/api/health', (_, res) => res.json({ ok: true, tokens: feed.size, ...feed.status() }));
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
