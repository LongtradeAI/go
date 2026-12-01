import { EventEmitter } from 'events';
import WebSocket from 'ws';

const DS = 'https://api.dexscreener.com';
const GECKO = 'https://api.geckoterminal.com/api/v2';
const BIRDEYE = 'https://public-api.birdeye.so';
const WSOL = 'So11111111111111111111111111111111111111112';
const PUMP_WS = process.env.PUMPPORTAL_WS || 'wss://pumpportal.fun/api/data';
const MAX = 600, MAX_SUB = 80;
const BIRDEYE_KEY = process.env.BIRDEYE_API_KEY || '';
const SOLANASTREAMING_KEY = process.env.SOLANASTREAMING_API_KEY || '';
const SOLANASTREAMING_WS = process.env.SOLANASTREAMING_WS || 'wss://api.solanastreaming.com';
const getBirdeye = async (path) => { if (!BIRDEYE_KEY) throw new Error('BIRDEYE_API_KEY belum diisi'); const r = await fetch(BIRDEYE + path, { headers: { accept:'application/json', 'X-API-KEY':BIRDEYE_KEY, 'x-chain':'solana' }, signal:AbortSignal.timeout(12000) }); if(!r.ok) throw new Error('Birdeye HTTP '+r.status); return r.json(); };
const unwrap = body => body?.data?.tokens || body?.data?.items || body?.data?.token_list || body?.data || body?.tokens || [];

const getJSON = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const metadataUrl = value => {
  if (typeof value !== 'string') return null;
  if (value.startsWith('ipfs://')) return 'https://ipfs.io/ipfs/' + value.slice(7).replace(/^ipfs\//, '');
  if (value.startsWith('https://')) return value;
  return null;
};

const slim = p => ({
  baseToken: { address: p.baseToken.address, symbol: p.baseToken.symbol, name: p.baseToken.name },
  dexId: p.dexId, priceUsd: p.priceUsd, marketCap: p.marketCap, fdv: p.fdv, pairCreatedAt: p.pairCreatedAt,
  pairAddress: p.pairAddress, url: p.url, liquidity: { usd: p.liquidity?.usd ?? null }, volume: p.volume || {},
  txns: p.txns || {}, priceChange: p.priceChange || {}, info: { imageUrl: p.info?.imageUrl || null },
  live: p.live === true, bondingProgress: p.bondingProgress ?? null,
  migrationPending: p.migrationPending === true, migrationEventAt: p.migrationEventAt || null
});

// Feed gabungan: PumpPortal (event token baru/trade/migrasi real-time) + DexScreener (data pasar).
// Untuk sumber on-chain langsung (Yellowstone gRPC), tambahkan sumber baru yang mengisi this.pairs lalu set this.dirty = true.
export class Feed extends EventEmitter {
  pairs = new Map(); tokens = new Set(); subbed = []; solUsd = 0; dirty = false; pumpWs = null;
  st = { dexscreener: 'init', geckoNewPools: 'init', geckoTrending: 'init', geckoTopPools: 'init', birdeye: 'init', solanaStreaming: 'init', pump: 'init', solanaRpcWs: 'init', solanaRpcEvents: 0, solanaRpcLastEventAt: null };
  solanaStreamingWs = null; solanaStreamingReconnectTimer = null; solanaStreamingRetry = 3000;
  onSolanaRpcEvent(event) {
    this.st.solanaRpcEvents++; this.st.solanaRpcLastEventAt = Date.now(); this.st.solanaRpcLastSignature = event.signature || null; this.dirty = true;
    if (event.signature) this.hydrateRpcTransaction(event.signature).catch(()=>{});
  }
  async hydrateRpcTransaction(signature) {
    // Fetch parsed transaction from RPC, extract token mints observed in balance metadata,
    // and hydrate those mints via the market indexer. This is discovery/enrichment, not a protocol decoder.
    const rpcUrl = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
    const res = await fetch(rpcUrl, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:[signature,{encoding:'jsonParsed',maxSupportedTransactionVersion:0,commitment:process.env.SOLANA_COMMITMENT||'confirmed'}]}), signal:AbortSignal.timeout(12000) });
    if (!res.ok) return; const body=await res.json(); const tx=body?.result; if (!tx) return;
    const mints=new Set([...(tx.meta?.preTokenBalances||[]),...(tx.meta?.postTokenBalances||[])].map(x=>x.mint).filter(Boolean));
    for (const mint of mints) {
      if (mint===WSOL) continue;
      this.tokens.add(mint);
      // Add a provisional RPC-discovered row immediately so the dashboard does not
      // wait for an indexer. Market fields remain null until enrichment succeeds.
      if (!this.pairs.has(mint)) {
        this.pairs.set(mint, { baseToken:{address:mint,symbol:'?',name:'RPC-discovered token'}, dexId:'solana-rpc',
          priceUsd:null,marketCap:null,fdv:null,pairCreatedAt:Date.now(),pairAddress:null,url:`https://solscan.io/token/${mint}`,
          liquidity:{usd:null},volume:{},txns:{},priceChange:{},info:{imageUrl:null},rpcDiscovered:true,discoverySignature:signature });
        this.dirty=true;
      }
      try {
        const rows=await getJSON(`${DS}/tokens/v1/solana/${mint}`); if (!Array.isArray(rows)||!rows.length) continue;
        const raw=rows.sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0]; if (!raw?.baseToken?.address) continue;
        const hydrated=slim(raw); hydrated.rpcDiscovered=true; hydrated.discoverySignature=signature;
        this.pairs.set(mint,hydrated); this.dirty=true;
      } catch(_) { /* provisional row remains until enrichment is available */ }
    }
    while(this.pairs.size>MAX){const oldest=[...this.pairs.entries()].sort((a,b)=>(a[1].pairCreatedAt||0)-(b[1].pairCreatedAt||0))[0];if(oldest)this.pairs.delete(oldest[0]);else break;}
    while(this.pairs.size>MAX){const oldest=[...this.pairs.entries()].sort((a,b)=>(a[1].pairCreatedAt||0)-(b[1].pairCreatedAt||0))[0];if(oldest)this.pairs.delete(oldest[0]);else break;}
  }
  get size() { return this.pairs.size; }
  status() { return { ...this.st, solUsd: this.solUsd }; }
  snapshot() { return [...this.pairs.values()].sort((a, b) => (b.pairCreatedAt || 0) - (a.pairCreatedAt || 0)).slice(0, MAX); }

  start() {
    this.pollDS();
    this.pollGeckoNewPools();
    this.pollGeckoTrending();
    this.pollGeckoTopPools();
    this.connectSolanaStreaming();
    this.pollBirdeye().finally(() => { if (process.env.PUMP_STREAM !== 'off') this.connectPump(); });
    setInterval(() => this.pollDS(), 30000);
    setInterval(() => this.pollGeckoNewPools(), 15000);
    setInterval(() => this.pollGeckoTrending(), 30000);
    setInterval(() => this.pollGeckoTopPools(), 30000);
    setInterval(() => this.pollBirdeye(), 45000);
  }

  // GeckoTerminal provides independent Solana-wide pool discovery. This is the actual pool feed,
  // not token-profile/boost promotion lists. New pools are prioritized for Pulse and hydrated by DS.
  async pollGeckoNewPools() {
    try {
      const pages = await Promise.all([1,2,3].map(page => getJSON(`${GECKO}/networks/solana/new_pools?include=base_token,quote_token,dex&page=${page}`).catch(() => null)));
      const pools = pages.flatMap(body => this.normalizeGeckoPools(body));
      let added = 0;
      for (const p of pools) {
        const mint = p.baseToken?.address; if (!mint || mint === WSOL) continue;
        this.tokens.add(mint);
        const old = this.pairs.get(mint);
        // Keep the highest-liquidity pool as the display pool; pool discovery timestamp remains sourced.
        if (!old || (p.liquidity?.usd || 0) >= (old.liquidity?.usd || 0) || old.geckoNewPool) {
          this.pairs.set(mint, { ...old, ...p, geckoNewPool: true, dataSource: 'GeckoTerminal new pools', dataUpdatedAt: Date.now() });
          added++;
        }
      }
      this.st.geckoNewPools = `live (${pools.length} pools; ${added} mints processed)`;
      if (pools.length) this.dirty = true;
      this.trimFeed();
    } catch (e) { this.st.geckoNewPools = 'error: ' + e.message; }
  }


  async pollGeckoTrending() {
    try {
      const pages = await Promise.all([1,2,3].map(page => getJSON(`${GECKO}/networks/solana/trending_pools?include=base_token,quote_token,dex&page=${page}`).catch(() => null)));
      const pools = pages.flatMap(body => this.normalizeGeckoPools(body));
      for (const p of pools) {
        const mint = p.baseToken?.address; if (!mint || mint === WSOL) continue;
        this.tokens.add(mint);
        const old = this.pairs.get(mint);
        // Preserve pump lifecycle metadata; replace market fields with actual indexed pool stats.
        const merged = { ...old, ...p, geckoTrending: true, dataSource: 'GeckoTerminal trending pools', dataUpdatedAt: Date.now() };
        if (old?.live) { merged.live = true; merged.bondingProgress = old.bondingProgress; }
        if (old?.migrationPending) { merged.migrationPending = true; merged.live = false; }
        this.pairs.set(mint, merged);
      }
      this.st.geckoTrending = `live (${pools.length} pools)`;
      if (pools.length) this.dirty = true;
      this.trimFeed();
    } catch (e) { this.st.geckoTrending = 'error: ' + e.message; }
  }


  async pollGeckoTopPools() {
    try {
      const pages = await Promise.all([1,2,3].map(page => getJSON(`${GECKO}/networks/solana/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_desc&page=${page}`).catch(() => null)));
      const pools = pages.flatMap(body => this.normalizeGeckoPools(body));
      for (const p of pools) {
        const mint = p.baseToken?.address; if (!mint || mint === WSOL) continue;
        this.tokens.add(mint);
        const old = this.pairs.get(mint);
        const merged = { ...old, ...p, geckoTopPool: true, dataSource: 'GeckoTerminal top pools', dataUpdatedAt: Date.now() };
        if (old?.live) { merged.live = true; merged.bondingProgress = old.bondingProgress; }
        if (old?.migrationPending) { merged.migrationPending = true; merged.live = false; }
        this.pairs.set(mint, merged);
      }
      this.st.geckoTopPools = `live (${pools.length} pools)`;
      if (pools.length) this.dirty = true;
      this.trimFeed();
    } catch (e) { this.st.geckoTopPools = 'error: ' + e.message; }
  }


  normalizeGeckoPools(body) {
    const included = new Map((body?.included || []).map(x => [x.id, x]));
    const idAddress = id => typeof id === 'string' ? id.replace(/^solana_/, '') : '';
    return (body?.data || []).map(pool => {
      const a = pool.attributes || {}, rel = pool.relationships || {};
      const baseId = rel.base_token?.data?.id, quoteId = rel.quote_token?.data?.id, dexId = rel.dex?.data?.id;
      const base = included.get(baseId)?.attributes || {}, quote = included.get(quoteId)?.attributes || {};
      const poolAddress = a.address || String(pool.id || '').replace(/^solana_/, '');
      const tx = a.transactions || {}, volume = a.volume_usd || {}, change = a.price_change_percentage || {};
      const price = a.base_token_price_usd;
      return {
        baseToken: { address: base.address || idAddress(baseId), symbol: base.symbol || '?', name: base.name || '' },
        quoteToken: { address: quote.address || idAddress(quoteId), symbol: quote.symbol || '' },
        dexId: dexId || 'geckoterminal', priceUsd: price == null ? null : String(price), marketCap: Number(a.market_cap_usd || a.fdv_usd) || null,
        fdv: Number(a.fdv_usd) || null, pairCreatedAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
        pairAddress: poolAddress || null, url: poolAddress ? `https://www.geckoterminal.com/solana/pools/${poolAddress}` : null,
        liquidity: { usd: Number(a.reserve_in_usd) || null }, volume: volume, txns: tx, priceChange: change,
        info: { imageUrl: base.image_url || null }, geckoPoolId: pool.id, poolSource: 'GeckoTerminal'
      };
    }).filter(p => p.baseToken.address && p.pairAddress);
  }


  trimFeed() {
    while (this.tokens.size > MAX) this.tokens.delete(this.tokens.values().next().value);
    while (this.pairs.size > MAX) {
      const oldest = [...this.pairs.entries()].sort((a,b)=>(a[1].dataUpdatedAt || a[1].pairCreatedAt || 0)-(b[1].dataUpdatedAt || b[1].pairCreatedAt || 0))[0];
      if (oldest) this.pairs.delete(oldest[0]); else break;
    }
  }

  // Broad Solana token discovery via Birdeye (new listings + trending + token-list),
  // then enrich market/pool data with DexScreener. Coverage depends on indexers.
  async pollBirdeye() {
    if (!BIRDEYE_KEY) { this.st.birdeye = 'API key belum diisi'; return; }
    try {
      const calls = [
        getBirdeye('/defi/v2/tokens/new_listing?limit=20&meme_platform_enabled=true'),
        getBirdeye('/defi/token_trending?sort_by=rank&sort_type=asc&limit=50'),
        getBirdeye('/defi/v3/token/list?sort_by=liquidity&sort_type=desc&offset=0&limit=100')
      ];
      const results = await Promise.allSettled(calls); let discovered=0;
      for (const r of results) { if (r.status !== 'fulfilled') continue; const rows=unwrap(r.value); if(!Array.isArray(rows)) continue; for(const t of rows) { const mint=t.address||t.token_address||t.mint||t.tokenAddress; if(typeof mint==='string'&&mint.length>=32&&mint.length<=44&&mint!==WSOL){ if(!this.tokens.has(mint))discovered++; this.tokens.add(mint); } } }
      while(this.tokens.size>MAX)this.tokens.delete(this.tokens.values().next().value);
      this.st.birdeye = results.some(r=>r.status==='fulfilled') ? `live (${discovered} new mints)` : 'unavailable';
      if(discovered)this.dirty=true;
    } catch(e) { this.st.birdeye='error: '+e.message; }
  }

  async pollDS() {
    try {
      const src = await Promise.allSettled(['/token-profiles/latest/v1', '/token-boosts/latest/v1', '/token-boosts/top/v1'].map(x => getJSON(DS + x)));
      src.forEach(r => r.status === 'fulfilled' && Array.isArray(r.value) && r.value.forEach(t => t.chainId === 'solana' && t.tokenAddress && this.tokens.add(t.tokenAddress)));
      for (const m of this.pairs.keys()) this.tokens.add(m);
      while (this.tokens.size > MAX) this.tokens.delete(this.tokens.values().next().value);
      const list = [...this.tokens].slice(-MAX), chunks = [];
      for (let i = 0; i < list.length; i += 30) chunks.push(list.slice(i, i + 30));
      const res = await Promise.allSettled(chunks.map(c => getJSON(`${DS}/tokens/v1/solana/${c.join(',')}`)));
      const best = new Map();
      res.forEach(r => r.status === 'fulfilled' && Array.isArray(r.value) && r.value.forEach(p => {
        const k = p.baseToken?.address; if (!k || !this.tokens.has(k)) return;
        const c = best.get(k); if (!c || (p.liquidity?.usd || 0) > (c.liquidity?.usd || 0)) best.set(k, p);
      }));
      best.forEach((raw, k) => {
        const market = slim(raw), existing = this.pairs.get(k) || {};
        // Market enrichment is the canonical pool/price layer, but lifecycle, metadata,
        // first-seen time and event counters must survive provider refreshes.
        const p = { ...existing, ...market,
          pairCreatedAt: existing.pairCreatedAt || market.pairCreatedAt,
          info: { ...(existing.info || {}), ...(market.info || {}), imageUrl: market.info?.imageUrl || existing.info?.imageUrl || null },
          live: existing.live === true,
          bondingProgress: existing.bondingProgress ?? market.bondingProgress ?? null,
          migrationPending: existing.migrationPending === true,
          migrationEventAt: existing.migrationEventAt || null,
          sessionTrades: existing.sessionTrades || 0, sessionBuys: existing.sessionBuys || 0, sessionSells: existing.sessionSells || 0,
          dataSource: 'DexScreener market enrichment', dataUpdatedAt: Date.now() };
        // Avoid treating a migrated pump pool as still in the bonding-curve stage.
        if (existing.migrationPending && String(raw.dexId || '').toLowerCase().includes('pump')) p.live = false;
        this.pairs.set(k, p);
      });
      while (this.pairs.size > MAX) { const o = [...this.pairs.entries()].sort((a, b) => (a[1].pairCreatedAt || 0) - (b[1].pairCreatedAt || 0))[0]; this.pairs.delete(o[0]); this.tokens.delete(o[0]); }
      const a = await getJSON(`${DS}/tokens/v1/solana/${WSOL}`);
      const s = a.filter(x => x.baseToken?.address === WSOL).sort((x, y) => (y.liquidity?.usd || 0) - (x.liquidity?.usd || 0))[0];
      if (s) this.solUsd = +s.priceUsd;
      this.st.dexscreener = 'live'; this.dirty = true;
    } catch (e) { this.st.dexscreener = 'error: ' + e.message; }
  }


  // Discovery stream with no exchange filter: receives new pairs across every exchange supported by the provider.
  connectSolanaStreaming() {
    if (!SOLANASTREAMING_KEY) { this.st.solanaStreaming = 'API key belum diisi'; return; }
    if (this.solanaStreamingWs && [WebSocket.OPEN, WebSocket.CONNECTING].includes(this.solanaStreamingWs.readyState)) return;
    clearTimeout(this.solanaStreamingReconnectTimer);
    const ws = new WebSocket(SOLANASTREAMING_WS, { headers: { 'X-API-KEY': SOLANASTREAMING_KEY } });
    this.solanaStreamingWs = ws; this.st.solanaStreaming = 'connecting';
    ws.on('open', () => {
      this.st.solanaStreaming = 'live (all supported exchanges)'; this.solanaStreamingRetry = 3000;
      // Omitting params/exchange filters is intentional: subscribe to all provider-supported new pairs.
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'newPairSubscribe' }));
    });
    ws.on('message', raw => {
      try { const msg = JSON.parse(raw.toString()); const pair = msg?.params?.pair || msg?.pair; if (pair?.baseToken?.account) this.onSolanaStreamingPair(pair, msg); } catch (_) {}
    });
    ws.on('close', () => { this.st.solanaStreaming = 'reconnecting'; this.solanaStreamingWs = null; this.scheduleSolanaStreamingReconnect(); });
    ws.on('error', e => { this.st.solanaStreaming = 'error: ' + (e?.message || 'websocket'); try { ws.terminate(); } catch (_) {} });
  }
  scheduleSolanaStreamingReconnect() {
    clearTimeout(this.solanaStreamingReconnectTimer);
    const delay = this.solanaStreamingRetry; this.solanaStreamingRetry = Math.min(30000, this.solanaStreamingRetry * 2);
    this.solanaStreamingReconnectTimer = setTimeout(() => this.connectSolanaStreaming(), delay);
  }
  onSolanaStreamingPair(pair, event = {}) {
    const mint = pair.baseToken?.account; if (!mint || mint === WSOL) return;
    this.tokens.add(mint);
    const info = pair.baseToken?.info?.metadata || {};
    const existing = this.pairs.get(mint);
    if (!existing) {
      this.pairs.set(mint, { baseToken: { address: mint, symbol: info.symbol || '?', name: info.name || 'New Solana token' },
        dexId: pair.sourceExchange || 'solana-dex', priceUsd: null, marketCap: null, fdv: null, pairCreatedAt: event.blockTime ? event.blockTime * 1000 : Date.now(),
        pairAddress: pair.ammAccount || null, url: pair.ammAccount ? `https://solscan.io/account/${pair.ammAccount}` : `https://solscan.io/token/${mint}`,
        liquidity: { usd: null }, volume: {}, txns: {}, priceChange: {}, info: { imageUrl: info.logo || null },
        streamDiscovered: true, sourceExchange: pair.sourceExchange || 'unknown', migration: pair.migration || null, discoverySignature: event.signature || null });
    } else { existing.streamDiscovered = true; existing.sourceExchange = pair.sourceExchange || existing.dexId; if (pair.migration) existing.migration = pair.migration; }
    while (this.tokens.size > MAX) this.tokens.delete(this.tokens.values().next().value);
    while (this.pairs.size > MAX) { const oldest = [...this.pairs.entries()].sort((a,b)=>(a[1].pairCreatedAt||0)-(b[1].pairCreatedAt||0))[0]; if (oldest) this.pairs.delete(oldest[0]); else break; }
    this.dirty = true;
  }

  connectPump() {
    const ws = new WebSocket(PUMP_WS); this.pumpWs = ws;
    ws.on('open', () => { this.st.pump = 'live'; this.subbed = []; ws.send(JSON.stringify({ method: 'subscribeNewToken' })); ws.send(JSON.stringify({ method: 'subscribeMigration' })); });
    ws.on('message', d => { try { this.onPump(JSON.parse(d.toString())); } catch (e) { /* abaikan pesan tak dikenal */ } });
    ws.on('close', () => { this.st.pump = 'reconnecting'; setTimeout(() => this.connectPump(), 3000); });
    ws.on('error', () => { try { ws.terminate(); } catch (e) {} });
  }

  subTrade(mint) {
    const ws = this.pumpWs; if (!ws || ws.readyState !== 1) return;
    this.subbed.push(mint); ws.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: [mint] }));
    if (this.subbed.length > MAX_SUB) ws.send(JSON.stringify({ method: 'unsubscribeTokenTrade', keys: [this.subbed.shift()] }));
  }

  async hydratePumpMetadata(mint, uri) {
    const url = metadataUrl(uri);
    if (!url) return;
    try {
      const meta = await getJSON(url);
      const p = this.pairs.get(mint);
      if (!p || !meta || typeof meta !== 'object') return;
      if (meta.name && (!p.baseToken.name || p.baseToken.name.length < 2)) p.baseToken.name = String(meta.name).slice(0, 80);
      if (meta.symbol && (!p.baseToken.symbol || p.baseToken.symbol === '?')) p.baseToken.symbol = String(meta.symbol).slice(0, 20);
      const image = metadataUrl(meta.image);
      if (image) p.info.imageUrl = image;
      this.dirty = true;
    } catch (_) { /* metadata URI tidak selalu tersedia atau dapat diakses */ }
  }

  onPump(m) {
    if (!m.mint) return;
    const sol = this.solUsd || 0, mc = (m.marketCapSol || 0) * sol;
    if (m.txType === 'create') {
      const curveSol = Number(m.vSolInBondingCurve || 0);
      // Ambang 85 SOL adalah indikator perkiraan, bukan status kelulusan on-chain.
      const progress = curveSol > 0 ? Math.min(99, curveSol / 85 * 100) : null;
      this.pairs.set(m.mint, {
        baseToken: { address: m.mint, symbol: m.symbol || '?', name: m.name || '' },
        dexId: 'pumpfun', live: true, bondingProgress: progress,
        priceUsd: mc > 0 ? String(mc / 1e9) : null, marketCap: mc || null,
        pairCreatedAt: Date.now(), pairAddress: m.bondingCurveKey || m.mint,
        url: 'https://pump.fun/coin/' + m.mint,
        liquidity: { usd: curveSol > 0 && sol ? curveSol * sol : null },
        // Volume historis tidak tersedia dari event create; tunggu data pool/indexer.
        volume: { m5: null, h1: null, h6: null, h24: null },
        txns: { h24: { buys: 0, sells: 0 } }, priceChange: {}, info: { imageUrl: null }
      });
      this.tokens.add(m.mint); this.subTrade(m.mint);
      if (m.uri) this.hydratePumpMetadata(m.mint, m.uri);
    } else if (m.txType === 'buy' || m.txType === 'sell') {
      const p = this.pairs.get(m.mint); if (!p || !p.live) return;
      p.marketCap = mc || p.marketCap; p.priceUsd = mc > 0 ? String(mc / 1e9) : p.priceUsd;
      const curveSol = Number(m.vSolInBondingCurve || 0);
      if (curveSol > 0 && sol > 0) p.liquidity.usd = curveSol * sol;
      if (curveSol > 0) p.bondingProgress = Math.min(99, curveSol / 85 * 100);
      // Hitungan ini adalah event yang tertangkap sejak koneksi, bukan total 24 jam.
      p.sessionTrades = (p.sessionTrades || 0) + 1;
      p.sessionBuys = (p.sessionBuys || 0) + (m.txType === 'buy' ? 1 : 0);
      p.sessionSells = (p.sessionSells || 0) + (m.txType === 'sell' ? 1 : 0);
    } else if (m.txType === 'migrate') {
      const p = this.pairs.get(m.mint); if (p) { p.migrationPending = true; p.live = false; p.migrationEventAt = Date.now(); }
    } else return;
    this.dirty = true;
  }
}
