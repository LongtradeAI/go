(() => {
  const t = window.I18N.t;
  // ==========================================
  // KONFIGURASI
  // ==========================================
  let RPC_URL = 'https://api.mainnet-beta.solana.com'; // primary public RPC
  const RPC_ENDPOINTS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'];
  let backendReady = Promise.resolve(false);
  const DS = 'https://api.dexscreener.com';              // DexScreener: data pair & harga real-time
  const WSOL = 'So11111111111111111111111111111111111111112';
  const GRAD_MC = 69000;      // hanya fallback estimasi; progres utama dari bonding curve
  const MAX_TOKENS = 150;     // jumlah token yang dipantau
  const REFRESH_MS = 8000;    // refresh index/enrichment; event New Token tetap melalui WebSocket
  const BONDING = new Set(['pumpfun', 'moonshot', 'launchlab']);

  const cols = { 'col-new-pairs': 'new', 'col-final-stretch': 'final', 'col-migrated': 'migrated' };
  const state = { tokens: new Set(), pairs: new Map(), query: '', colQuery: {}, minLiq: 0, lastOk: 0, err: '', sourceStatus: {} };
  const FILTER_KEY = 'longtrade_pulse_filters_v1';
  const FILTER_MIGRATION_KEY = 'longtrade_pulse_filter_migration_v2';
  const FILTER_DEFAULT = {
    new: { minAge: '', maxAge: '', minLiq: '', maxLiq: '', minVol: '', maxVol: '', minMc: '', maxMc: '', include: '', exclude: '', protocols: ['pumpfun','raydium','orca','meteora','moonshot','launchlab','jupiter','other'] },
    final: { minAge: '', maxAge: '', minLiq: '', maxLiq: '', minVol: '', maxVol: '', minMc: '', maxMc: '', minProgress: '80', maxProgress: '99', include: '', exclude: '', protocols: ['pumpfun','moonshot','launchlab'] },
    migrated: { minAge: '', maxAge: '', minLiq: '', maxLiq: '', minVol: '', maxVol: '', minMc: '', maxMc: '', include: '', exclude: '', protocols: ['raydium','orca','meteora','pumpSwap','other'] }
  };
  let pulseFilters = loadPulseFilters(), activeFilterTab = 'new';
  function loadPulseFilters() {
    try { const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}'); const merged = Object.fromEntries(Object.keys(FILTER_DEFAULT).map(k => [k, { ...FILTER_DEFAULT[k], ...(saved[k] || {}) }])); if (!localStorage.getItem(FILTER_MIGRATION_KEY)) { if (merged.final.minProgress === '' || Number(merged.final.minProgress) < 80) merged.final.minProgress = '80'; localStorage.setItem(FILTER_MIGRATION_KEY, '1'); localStorage.setItem(FILTER_KEY, JSON.stringify(merged)); } return merged; }
    catch (_) { return JSON.parse(JSON.stringify(FILTER_DEFAULT)); }
  }
  function savePulseFilters() { try { localStorage.setItem(FILTER_KEY, JSON.stringify(pulseFilters)); } catch (_) {} }
  const PROTOCOLS = [['pumpfun','Pump.fun'],['raydium','Raydium'],['orca','Orca'],['meteora','Meteora'],['moonshot','Moonshot'],['launchlab','LaunchLab'],['jupiter','Jupiter'],['pumpSwap','PumpSwap'],['other','Other']];
  function filterMatch(p, type) {
    const f = pulseFilters[type] || FILTER_DEFAULT[type], now = Date.now();
    const age = p.pairCreatedAt ? (now - p.pairCreatedAt) / 60000 : null;
    const liq = Number(p.liquidity?.usd), vol = Number(p.volume?.h24), mc = Number(p.marketCap || p.fdv);
    const within = (v, lo, hi) => (lo === '' || (Number.isFinite(v) && v >= +lo)) && (hi === '' || (Number.isFinite(v) && v <= +hi));
    if (!within(age, f.minAge, f.maxAge) || !within(liq, f.minLiq, f.maxLiq) || !within(vol, f.minVol, f.maxVol) || !within(mc, f.minMc, f.maxMc)) return false;
    if (type === 'final' && p.bondingProgress != null && !within(Number(p.bondingProgress), f.minProgress, f.maxProgress)) return false;
    const text = ((p.baseToken?.symbol || '') + ' ' + (p.baseToken?.name || '') + ' ' + (p.baseToken?.address || '')).toLowerCase();
    if (f.include && !f.include.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean).some(x=>text.includes(x))) return false;
    if (f.exclude && f.exclude.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean).some(x=>text.includes(x))) return false;
    const dex = String(p.dexId || '').toLowerCase().replace(/[^a-z]/g,'');
    const allowed = (f.protocols || []);
    const map = {pumpfun:'pumpfun',raydium:'raydium',orca:'orca',meteora:'meteora',moonshot:'moonshot',launchlab:'launchlab',jupiter:'jupiter',pumpswap:'pumpswap'};
    const key = Object.keys(map).find(k => dex.includes(map[k])) || 'other';
    return allowed.includes(key);
  }
  function closePulseFilters(){ document.getElementById('pulse-filter-overlay')?.remove(); }
  function openPulseFilters(tab='new') {
    activeFilterTab = tab; closePulseFilters();
    const overlay=document.createElement('div'); overlay.id='pulse-filter-overlay'; overlay.className='pulse-filter-overlay';
    overlay.innerHTML=`<section class="pulse-filter-panel" role="dialog" aria-modal="true" aria-label="Pulse Filters">
      <header class="pf-head"><strong>Pulse Filters</strong><span style="color:#8f9bb1;font-size:11px">Solana Mainnet</span><button class="pf-close" type="button" aria-label="Close">×</button></header>
      <nav class="pf-tabs">${[['new','New Pairs'],['final','Final Stretch'],['migrated','Migrated']].map(([k,l])=>`<button class="pf-tab" data-pf-tab="${k}">${l}</button>`).join('')}</nav>
      <div class="pf-content" id="pf-content"></div>
      <footer class="pf-foot"><button type="button" data-pf-reset>Reset tab</button><span><button type="button" class="pf-apply" data-pf-apply>Apply filters</button></span></footer></section>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click',e=>{
      if(e.target===overlay||e.target.closest('.pf-close')){closePulseFilters();return;}
      const tabBtn=e.target.closest('[data-pf-tab]'); if(tabBtn){readPulseFilterForm();activeFilterTab=tabBtn.dataset.pfTab;renderPulseFilterForm();return;}
      if(e.target.closest('[data-pf-reset]')){pulseFilters[activeFilterTab]={...FILTER_DEFAULT[activeFilterTab],protocols:[...FILTER_DEFAULT[activeFilterTab].protocols]};renderPulseFilterForm();return;}
      if(e.target.closest('[data-pf-apply]')){readPulseFilterForm();savePulseFilters();closePulseFilters();render();return;}
    });
    renderPulseFilterForm();
  }
  function readPulseFilterForm(){
    const box=document.getElementById('pf-content'); if(!box)return;
    const f=pulseFilters[activeFilterTab];
    box.querySelectorAll('[data-pf-field]').forEach(el=>f[el.dataset.pfField]=el.value);
    f.protocols=[...box.querySelectorAll('[data-pf-protocol]:checked')].map(el=>el.value);
  }
  function renderPulseFilterForm(){
    const box=document.getElementById('pf-content'); if(!box)return;
    const f=pulseFilters[activeFilterTab];
    document.querySelectorAll('[data-pf-tab]').forEach(b=>b.classList.toggle('active',b.dataset.pfTab===activeFilterTab));
    const field=(label,key,placeholder='Any')=>`<label class="pf-field">${label}<input data-pf-field="${key}" type="number" min="0" step="any" value="${esc(f[key]??'')}" placeholder="${placeholder}"></label>`;
    box.innerHTML=`<div><div class="pf-section-title">Search & token filters</div><div class="pf-grid">
      <label class="pf-field">Include keywords (comma separated)<input data-pf-field="include" value="${esc(f.include)}" placeholder="e.g. dog, cat"></label>
      <label class="pf-field">Exclude keywords (comma separated)<input data-pf-field="exclude" value="${esc(f.exclude)}" placeholder="e.g. scam, test"></label>
      ${field('Minimum age (minutes)','minAge')}${field('Maximum age (minutes)','maxAge')}
      ${field('Minimum liquidity (USD)','minLiq')}${field('Maximum liquidity (USD)','maxLiq')}
      ${field('Minimum volume 24h (USD)','minVol')}${field('Maximum volume 24h (USD)','maxVol')}
      ${field('Minimum market cap (USD)','minMc')}${field('Maximum market cap (USD)','maxMc')}
      ${activeFilterTab==='final'?field('Minimum bonding progress (%)','minProgress','80')+field('Maximum bonding progress (%)','maxProgress','99'):''}
      </div></div>
      <div><div class="pf-section-title">Protocols</div><div class="pf-checks">${PROTOCOLS.map(([v,l])=>`<label><input type="checkbox" data-pf-protocol value="${v}" ${(f.protocols||[]).includes(v)?'checked':''}>${l}</label>`).join('')}</div></div>`;
  }

  const $ = id => document.getElementById(id);

  // ==========================================
  // HELPER
  // ==========================================
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => { n = +n || 0; return n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(2) + 'K' : n.toFixed(2); };
  const fmtPrice = p => p >= 1 ? p.toFixed(2) : p >= 0.01 ? p.toFixed(4) : p >= 0.0001 ? p.toFixed(6) : p.toExponential(2);
  const fmtAge = ms => { const s = Math.max(0, ms / 1000); return s < 60 ? Math.floor(s) + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
  const short = a => a.slice(0, 4) + '...' + a.slice(-4);
  const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const pct = v => (v > 0 ? '+' : '') + (+v || 0).toFixed(1) + '%';

  // Sparkline dari perubahan harga nyata (24j → 6j → 1j → 5m → sekarang)
  function spark(p) {
    const c = p.priceChange || {}, now = +p.priceUsd || 0;
    const back = x => (x === undefined || x === null) ? now : now / (1 + (+x) / 100);
    const v = [back(c.h24), back(c.h6), back(c.h1), back(c.m5), now];
    const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
    return `<polyline points="${v.map((y, i) => `${i * 15},${(18 - (y - lo) / r * 16).toFixed(1)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
  }

  function classify(p) {
    // Jangan menganggap semua token yang belum punya pool DEX sebagai migrated.
    // Pump.fun hanya masuk Final Stretch jika feed benar-benar memberi progres curve.
    const dex = String(p.dexId || '').toLowerCase();
    // A confirmed non-bonding-curve DEX pool takes precedence over a prior
    // PumpPortal migration notification. The old order trapped migrated tokens
    // in New Pairs forever because migrationPending stayed true after indexing.
    if (p.pairAddress && dex && !BONDING.has(dex)) return 'migrated';
    if (p.migrationPending) return 'new';
    if (p.live === true || BONDING.has(dex)) {
      const progress = p.bondingProgress == null ? NaN : Number(p.bondingProgress);
      // Final Stretch must represent tokens that have meaningful bonding progress.
      // Fresh PumpPortal launches (often only a few seconds old) stay in New Pairs.
      if (Number.isFinite(progress) && progress >= 80 && progress < 100) return 'final';
      return 'new';
    }
    return 'new';
  }

  // ==========================================
  // DATA MAINNET (DexScreener)
  // ==========================================
  // GitHub Pages Static Test Mode: collect public indexed pools without requiring server.js.
  const GECKO = 'https://api.geckoterminal.com/api/v2';
  let pumpWS, pumpWSConnected = false, pumpReconnectTimer, pumpItems = new Map(), pumpTradeSubs = new Set();
  const logoCache = new Map(), logoFetches = new Map();
  const mediaUrl = u => { if (!u) return ''; u=String(u).trim(); if (u.startsWith('ipfs://')) return 'https://ipfs.io/ipfs/'+u.slice(7).replace(/^ipfs\//,''); if (u.startsWith('ar://')) return 'https://arweave.net/'+u.slice(5); return /^https?:\/\//i.test(u) ? u : ''; };
  function logoFor(p){ return mediaUrl(p?.info?.imageUrl || p?.baseToken?.logoURI || p?.baseToken?.logo || logoCache.get(p?.baseToken?.address) || ''); }
  function ensureLogo(p){ const addr=p?.baseToken?.address, uri=p?.info?.imageUrl; if(!addr||!uri||logoCache.has(addr)||logoFetches.has(addr))return; const url=mediaUrl(uri); if(!url)return; logoFetches.set(addr,fetch(url,{cache:'force-cache'}).then(r=>r.ok?r.json():null).then(meta=>{const image=mediaUrl(meta?.image||meta?.image_url||meta?.properties?.files?.[0]?.uri);if(image){logoCache.set(addr,image);render();}}).catch(()=>{}).finally(()=>logoFetches.delete(addr))); }
  function connectPumpPortal() {
    if (pumpWS && (pumpWS.readyState === WebSocket.OPEN || pumpWS.readyState === WebSocket.CONNECTING)) return;
    try {
      pumpWS = new WebSocket('wss://pumpportal.fun/api/data');
      pumpWS.onopen = () => { pumpWSConnected = true; pumpTradeSubs.clear(); try { pumpWS.send(JSON.stringify({ method: 'subscribeNewToken' })); } catch (_) {} };
      pumpWS.onmessage = ev => {
        let x; try { x = JSON.parse(ev.data); } catch (_) { return; }
        const addr = x.mint || x.token || x.address; if (!addr) return;
        // Live trade messages for tokens already subscribed: update session counters and curve stats.
        if (x.txType === 'buy' || x.txType === 'sell') {
          const p = state.pairs.get(addr); if (!p || !p.pumpPortal) return;
          const solUsd = Number(state.solUsd || 0), mcSol = Number(x.marketCapSol || 0), curveSol = Number(x.vSolInBondingCurve || 0);
          if (mcSol && solUsd) { p.marketCap = mcSol * solUsd; p.fdv = p.marketCap; p.priceUsd = String(p.marketCap / 1e9); }
          if (curveSol && solUsd) p.liquidity = { usd: curveSol * solUsd };
          if (curveSol) p.bondingProgress = Math.min(99, curveSol / 85 * 100);
          p.sessionTrades = (p.sessionTrades || 0) + 1; p.sessionBuys = (p.sessionBuys || 0) + (x.txType === 'buy' ? 1 : 0); p.sessionSells = (p.sessionSells || 0) + (x.txType === 'sell' ? 1 : 0);
          p.lastTradeAt = Date.now(); state.lastOk = Date.now(); render(); return;
        }
        const mcSol = Number(x.marketCapSol || x.market_cap_sol || 0);
        const curveSol = Number(x.vSolInBondingCurve || x.virtualSolReserves || 0);
        const curveProgress = curveSol > 0 ? Math.max(0, Math.min(99, curveSol / 85 * 100)) : null;
        const solUsd = Number(state.solUsd || 0);
        const mcUsd = mcSol && solUsd ? mcSol * solUsd : Number(x.marketCapUsd || 0);
        // Jangan menebak graduation dari market cap/umur token. Hanya bonding-curve reserve yang terukur yang boleh mengisi Final Stretch.
        const progress = curveProgress;
        const item = { baseToken: { address: addr, symbol: x.symbol || 'NEW', name: x.name || 'Pump.fun token' },
          dexId: 'pumpfun', live: true, bondingProgress: progress, migrationPending: false,
          marketCap: mcUsd || undefined, fdv: mcUsd || undefined, priceUsd: Number(x.priceUsd || 0) || undefined,
          liquidity: { usd: 0 }, volume: {}, txns: {}, priceChange: {}, pairCreatedAt: Date.now(),
          info: { imageUrl: mediaUrl(x.uri) }, pumpPortal: true };
        ensureLogo(item);
        pumpItems.set(addr, item); state.pairs.set(addr, item); state.lastOk = Date.now(); render();
        // Subscribe to the token's buy/sell events immediately after creation (bounded subscriptions).
        if (pumpWSConnected && !pumpTradeSubs.has(addr)) {
          try { pumpWS.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: [addr] })); pumpTradeSubs.add(addr); }
          catch (_) {}
          if (pumpTradeSubs.size > 100) { const oldest = pumpTradeSubs.values().next().value; try { pumpWS.send(JSON.stringify({ method: 'unsubscribeTokenTrade', keys: [oldest] })); } catch (_) {} pumpTradeSubs.delete(oldest); }
        }
        // Hydrate new mints once they are indexed by DexScreener.
        getJSON(`${DS}/token-pairs/v1/solana/${encodeURIComponent(addr)}`).then(arr => {
          if (!Array.isArray(arr) || !arr.length) return;
          const bestPair = arr.filter(q=>q.chainId==='solana').sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0];
          if (bestPair) { bestPair.live = true; bestPair.bondingProgress = progress; bestPair.migrationPending = false; state.pairs.set(addr,bestPair); state.lastOk=Date.now(); render(); }
        }).catch(()=>{});
      };
      pumpWS.onerror = () => { pumpWSConnected = false; };
      pumpWS.onclose = () => { pumpWSConnected = false; if (!pumpReconnectTimer) pumpReconnectTimer=setTimeout(()=>{pumpReconnectTimer=null;connectPumpPortal();},5000); };
    } catch (_) { pumpWSConnected = false; }
  }
  // Supplemental direct Solana discovery: watch logs for selected DEX/launch programs,
  // then hydrate candidate mints through the existing market-index adapter. This is not
  // a universal transaction decoder; public RPC coverage/limits vary.
  const SOLANA_PROGRAMS = [
    ['Pump.fun', '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'],
    ['PumpSwap', 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'],
    ['Raydium AMM v4', '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'],
    ['Raydium CPMM', 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C'],
    ['Raydium CLMM', 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK'],
    ['Orca Whirlpool', 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'],
    ['Meteora DLMM', 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo'],
    ['Meteora DAMM', 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG']
  ];
  let solanaDiscoveryWS, solanaDiscoveryReconnect, solanaDiscoveryActive = false;
  const seenSignatures = new Set(), mintHydrationAt = new Map(), mintHydrationQueue = [], queuedMints = new Set();
  let hydrationWorkerRunning = false;
  function queueMintHydration(mint) { if (!mint || mint === WSOL || queuedMints.has(mint) || Date.now() - (mintHydrationAt.get(mint) || 0) < 60000) return; if (mintHydrationQueue.length >= 250) mintHydrationQueue.shift(); mintHydrationQueue.push(mint); queuedMints.add(mint); drainMintHydration(); }
  async function drainMintHydration() { if (hydrationWorkerRunning) return; hydrationWorkerRunning = true; try { while (mintHydrationQueue.length) { const mint = mintHydrationQueue.shift(); queuedMints.delete(mint); await hydrateOnchainMint(mint); await new Promise(r=>setTimeout(r,350)); } } finally { hydrationWorkerRunning = false; } }
  async function hydrateOnchainMint(mint) {
    if (!mint || mint === WSOL || Date.now() - (mintHydrationAt.get(mint) || 0) < 60000) return;
    mintHydrationAt.set(mint, Date.now());
    try {
      const arr = await getJSON(`${DS}/token-pairs/v1/solana/${encodeURIComponent(mint)}`);
      if (Array.isArray(arr) && arr.length) {
        const pair = arr.filter(q => q.chainId === 'solana' && q.baseToken?.address === mint)
          .sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0] || arr.filter(q=>q.chainId==='solana').sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0];
        if (pair) { state.pairs.set(pair.baseToken.address, pair); state.tokens.add(pair.baseToken.address); state.lastOk = Date.now(); render(); }
      }
    } catch (_) {}
  }
  async function inspectSignature(signature) {
    if (!signature || seenSignatures.has(signature)) return;
    seenSignatures.add(signature); if (seenSignatures.size > 1200) seenSignatures.delete(seenSignatures.values().next().value);
    try {
      const payload = { jsonrpc:'2.0', id:1, method:'getTransaction', params:[signature,{encoding:'jsonParsed',commitment:'confirmed',maxSupportedTransactionVersion:0}] };
      const r = await fetch(RPC_ENDPOINTS[0], {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      if (!r.ok) throw new Error('transaction HTTP '+r.status);
      const j = await r.json(), tx = j.result; if (!tx?.meta || tx.meta.err) return;
      const mints = new Set([...(tx.meta.preTokenBalances||[]),...(tx.meta.postTokenBalances||[])].map(b=>b.mint).filter(Boolean));
      for (const mint of [...mints].slice(0,4)) { state.tokens.add(mint); queueMintHydration(mint); }
    } catch (_) { /* signature may not be available from a rate-limited public RPC */ }
  }
  function connectSolanaDiscovery() {
    if (solanaDiscoveryActive || (solanaDiscoveryWS && [WebSocket.OPEN,WebSocket.CONNECTING].includes(solanaDiscoveryWS.readyState))) return;
    solanaDiscoveryActive = true;
    try {
      solanaDiscoveryWS = new WebSocket('wss://api.mainnet-beta.solana.com');
      solanaDiscoveryWS.onopen = () => {
        SOLANA_PROGRAMS.forEach(([,programId],i)=>solanaDiscoveryWS.send(JSON.stringify({jsonrpc:'2.0',id:i+1,method:'logsSubscribe',params:[{mentions:[programId]},{commitment:'confirmed'}]})));
        state.sourceStatus.solanaLogs = 'connected; '+SOLANA_PROGRAMS.length+' program subscriptions';
      };
      solanaDiscoveryWS.onmessage = ev => {
        let msg; try {msg=JSON.parse(ev.data);} catch(_){return;}
        const sig = msg?.params?.result?.value?.signature;
        if (sig && !msg?.params?.result?.value?.err) inspectSignature(sig);
      };
      solanaDiscoveryWS.onerror = () => { state.sourceStatus.solanaLogs = 'connection error'; };
      solanaDiscoveryWS.onclose = () => {
        solanaDiscoveryActive = false; state.sourceStatus.solanaLogs = 'reconnecting';
        if (!solanaDiscoveryReconnect) solanaDiscoveryReconnect=setTimeout(()=>{solanaDiscoveryReconnect=null;connectSolanaDiscovery();},8000);
      };
    } catch (_) { solanaDiscoveryActive=false; state.sourceStatus.solanaLogs='unavailable'; }
  }

  async function refreshGeckoPools() {
    try {
      const j = await getJSON(`${GECKO}/networks/solana/new_pools?page=1`);
      const addresses = [...new Set((j.data||[]).map(pool=>pool.attributes?.base_token_address || pool.relationships?.base_token?.data?.id?.split('_').slice(1).join('_')).filter(Boolean))].slice(0,30);
      if (!addresses.length) return;
      const pairResults = await Promise.allSettled(addresses.map(a=>getJSON(`${DS}/token-pairs/v1/solana/${encodeURIComponent(a)}`)));
      const discovered = new Map();
      pairResults.forEach(r=>{ if(r.status==='fulfilled' && Array.isArray(r.value)) r.value.forEach(pair=>{ const a=pair.baseToken?.address; if(a){const old=discovered.get(a); if(!old || (pair.liquidity?.usd||0)>(old.liquidity?.usd||0)) discovered.set(a,pair); }}); });
      if(discovered.size){ for(const [a,pair] of discovered) state.pairs.set(a,pair); state.lastOk=Date.now(); state.err=''; }
    } catch(e) { state.sourceStatus.geckoTerminal = 'unavailable: '+e.message; }
  }

  async function refresh() {
    if (wsLive) return;
    connectPumpPortal();
    connectSolanaDiscovery();
    try {
      const src = await Promise.allSettled([
        getJSON(DS + '/token-profiles/latest/v1'),
        getJSON(DS + '/token-boosts/latest/v1'),
        getJSON(DS + '/token-boosts/top/v1')
      ]);
      src.forEach(r => { if (r.status === 'fulfilled' && Array.isArray(r.value)) r.value.forEach(t => { if (t.chainId === 'solana' && t.tokenAddress) state.tokens.add(t.tokenAddress); }); });
      // Supplement DexScreener discovery with GeckoTerminal's public Solana new-pools index.
      await refreshGeckoPools();
      while (state.tokens.size > MAX_TOKENS) state.tokens.delete(state.tokens.values().next().value);
      const list = [...state.tokens], chunks = [];
      for (let i = 0; i < list.length; i += 30) chunks.push(list.slice(i, i + 30));
      const res = await Promise.allSettled(chunks.map(ch => getJSON(`${DS}/tokens/v1/solana/${ch.join(',')}`)));
      const best = new Map();
      res.forEach(r => { if (r.status !== 'fulfilled' || !Array.isArray(r.value)) return; r.value.forEach(p => { const k = p.baseToken && p.baseToken.address; if (!k || !state.tokens.has(k)) return; const cur = best.get(k); if (!cur || (p.liquidity?.usd || 0) > (cur.liquidity?.usd || 0)) best.set(k, p); }); });
      // Retain the GeckoTerminal discovery and PumpPortal bonding-curve entries alongside hydrated pairs.
      for (const [k,p] of state.pairs) if (p.pumpPortal || p.pairAddress) best.set(k,p);
      if (best.size) { state.pairs = best; state.lastOk = Date.now(); state.err = ''; }
      else if (!state.pairs.size) throw new Error('Tidak ada data yang berhasil diambil dari sumber publik');
      getJSON(`${DS}/tokens/v1/solana/${WSOL}`).then(a => { const p = a.filter(x => x.baseToken?.address === WSOL).sort((x,y)=>(y.liquidity?.usd||0)-(x.liquidity?.usd||0))[0]; if(p){state.solUsd=+p.priceUsd;$('st-sol').textContent='$'+state.solUsd.toFixed(2);} }).catch(()=>{});
      state.sourceStatus = { mode: 'GitHub Pages unified discovery test', solanaLogs: solanaDiscoveryWS && solanaDiscoveryWS.readyState === WebSocket.OPEN ? 'connected' : 'connecting/unavailable', dexscreener: 'market hydration', geckoTerminal: 'new pools polling', pumpPortal: pumpWSConnected ? 'live' : 'connecting' };
    } catch (e) { state.err = e.message; }
    render();
  }

  // ==========================================
  // RENDER
  // ==========================================
  function renderCard(p, type) {
    const mc = +p.marketCap || +p.fdv || 0, price = +p.priceUsd || 0;
    const addr = p.baseToken.address, c = p.priceChange || {};
    const tx = p.live ? (p.sessionTrades || 0) : ((p.txns?.h24?.buys || 0) + (p.txns?.h24?.sells || 0));
    const ch = c.h1 ?? c.m5 ?? 0;
    const img = logoFor(p); ensureLogo(p);
    const url = (p.url || '').startsWith('https://dexscreener.com/') ? p.url : '';
    let extra;
    if (type === 'final') {
      const progress = Number.isFinite(+p.bondingProgress) ? Math.max(0, Math.min(99, +p.bondingProgress)) : null;
      extra = `<span class="metric-pill yellow">${progress === null ? 'Bonding progress N/A' : progress.toFixed(0) + '% bonded (est.)'}</span>`;
    } else if (type === 'migrated') extra = `<span class="metric-pill purple">${esc(p.dexId || 'DEX pool')}</span>`;
    else extra = `<span class="metric-pill ${ch >= 0 ? 'green' : 'red'}">${pct(ch)}</span>`;
    const color = ch >= 0 ? 'green' : 'red';
    return `
      <div class="pair-card" data-addr="${esc(addr)}" data-url="${esc(url)}">
        <div class="card-img">
          ${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'; this.nextElementSibling.style.display='grid';">` : ''}
          <div class="fallback" style="display:${img ? 'none' : 'grid'}; width:100%; height:100%; place-items:center;">${esc((p.baseToken.symbol || '?').charAt(0))}</div>
        </div>
        <div class="card-info">
          <div class="card-title-row">
            <span class="card-title">${esc(p.baseToken.symbol)}</span>
            <div class="card-badges">
              <svg class="badge-icon text-cyan" viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
            </div>
          </div>
          <div class="card-sub-row">
            <span>${p.pairCreatedAt ? fmtAge(Date.now() - p.pairCreatedAt) : '-'}</span>
            <span title="${t('Transactions 24h')}">🔁 ${tx}</span>
            <span class="addr" style="cursor:copy" title="${t('Click to copy address')}">${short(addr)}</span>
          </div>
          <div class="card-metrics">
            <span class="metric-pill">L $${p.liquidity?.usd == null ? 'N/A' : fmt(p.liquidity.usd)}</span>
            <span class="metric-pill">V5m $${p.volume?.m5 == null ? 'N/A' : fmt(p.volume.m5)}</span>
            <span class="metric-pill">V1h $${p.volume?.h1 == null ? 'N/A' : fmt(p.volume.h1)}</span>
            <span class="metric-pill">V6h $${p.volume?.h6 == null ? 'N/A' : fmt(p.volume.h6)}</span>
            <span class="metric-pill">V24h $${p.volume?.h24 == null ? 'N/A' : fmt(p.volume.h24)}</span>
            ${extra}
          </div>
        </div>
        <div class="card-stats">
          <div class="stat-top">MC <b>$${fmt(mc)}</b></div>
          <div class="stat-bottom">$${fmtPrice(price)}</div>
          <svg class="sparkline text-${color}" viewBox="0 0 60 20" preserveAspectRatio="none">${spark(p)}</svg>
        </div>
      </div>`;
  }

  function matches(p, q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return true;
    return (p.baseToken.symbol || '').toLowerCase().includes(q) || (p.baseToken.name || '').toLowerCase().includes(q) || p.baseToken.address.toLowerCase().includes(q);
  }

  function render() {
    const groups = { new: [], final: [], migrated: [] };
    state.pairs.forEach(p => { if ((p.liquidity?.usd || 0) >= state.minLiq) groups[classify(p)].push(p); });
    groups.new.sort((a, b) => (b.pairCreatedAt || 0) - (a.pairCreatedAt || 0));
    groups.migrated.sort((a, b) => (b.pairCreatedAt || 0) - (a.pairCreatedAt || 0));
    groups.final.sort((a, b) => (+b.marketCap || 0) - (+a.marketCap || 0));

    Object.entries(cols).forEach(([id, type]) => {
      const el = $(id), st = el.scrollTop;
      const rows = groups[type].filter(p => matches(p, state.query) && matches(p, state.colQuery[id]) && filterMatch(p, type)).slice(0, 30);
      el.innerHTML = rows.length ? rows.map(p => renderCard(p, type)).join('')
        : `<div class="empty">${state.err && !state.pairs.size ? t('Failed to load data') + ': ' + esc(state.err) : state.pairs.size ? t('No matching tokens.') : t('Loading mainnet data…')}</div>`;
      el.scrollTop = st;
    });

    const feed = $('st-feed');
    if (state.lastOk) {
      const ago = Math.round((Date.now() - state.lastOk) / 1000);
      feed.textContent = state.err ? t('Disconnected') + ' (' + ago + t('s ago') + ')' : (wsLive ? 'Backend WS · ' : 'Static feed · ') + ago + 's ago';
      feed.title = Object.entries(state.sourceStatus).map(([k,v]) => k + ': ' + v).join('\n') || (wsLive ? 'Backend WebSocket connected' : 'GitHub Pages mode: public REST polling + PumpPortal WS');
      feed.className = state.err ? 'text-red' : 'text-green';
    } else if (state.err) { feed.textContent = 'Error'; feed.className = 'text-red'; }
  }

  // ==========================================
  // STATUS JARINGAN SOLANA (RPC)
  // ==========================================
  async function rpc(method, params = []) {
    await backendReady;
    const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
    let lastError;
    for (const endpoint of RPC_ENDPOINTS) {
      const t = performance.now();
      try {
        const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message || `RPC HTTP ${r.status}`);
        if (j.error) throw new Error(j.error.message);
        RPC_URL = endpoint;
        return { result: j.result, ms: performance.now() - t, endpoint };
      } catch (e) { lastError = e; }
    }
    throw lastError || new Error('All public RPC endpoints failed');
  }

  async function pollChain() {
    try {
      const s = await rpc('getSlot');
      const perf = await rpc('getRecentPerformanceSamples', [1]);
      const p = perf.result && perf.result[0];
      $('st-slot').textContent = '#' + s.result.toLocaleString('en-US');
      $('st-lat').textContent = Math.round(s.ms) + 'ms';
      $('st-lat').className = 'text-green';
      $('st-tps').textContent = p && p.samplePeriodSecs > 0 ? Math.round(p.numTransactions / p.samplePeriodSecs).toLocaleString('en-US') : '--';
      $('st-dot').style.background = 'var(--green)';
      $('st-dot').title = 'RPC: ' + s.endpoint;
    } catch (e) {
      $('st-lat').textContent = 'offline'; $('st-lat').className = 'text-red';
      $('st-tps').textContent = '--'; $('st-slot').textContent = '--';
      $('st-dot').style.background = 'var(--red)'; $('st-dot').title = 'RPC endpoints unavailable';
    }
  }

  // ==========================================
  // INTERAKSI
  // ==========================================
  document.querySelector('.main-grid').addEventListener('click', e => {
    const card = e.target.closest('.pair-card');
    if (!card) return;
    const a = e.target.closest('.addr');
    if (a) {
      navigator.clipboard?.writeText(card.dataset.addr);
      const old = a.textContent; a.textContent = t('Copied ✓'); setTimeout(() => a.textContent = old, 1000);
      return;
    }
    if (window.openDetail) window.openDetail(card.dataset.addr); else if (card.dataset.url) window.open(card.dataset.url, '_blank', 'noopener');
  });

  document.querySelector('.search-box input').addEventListener('input', e => { state.query = e.target.value; render(); });
  document.querySelectorAll('.column').forEach(col => {
    const id = col.querySelector('.list-container').id;
    col.querySelector('.col-controls input').addEventListener('input', e => { state.colQuery[id] = e.target.value; render(); });
  });

  document.querySelectorAll('.pulse-settings-btn').forEach((b, i) => b.addEventListener('click', () => openPulseFilters(['new','final','migrated'][i])));
  // P1/P2/P3 = preset minimum likuiditas
  const presets = [0, 5000, 25000];
  const pBtns = [...document.querySelectorAll('.filter-btn-group .filter-btn')].slice(0, 3);
  pBtns.forEach((b, i) => b.addEventListener('click', () => {
    pBtns.forEach(x => x.classList.remove('active')); b.classList.add('active');
    state.minLiq = presets[i]; render();
  }));

  // Multi-wallet Solana: injected providers + Wallet Standard
  const walletBtn = document.querySelector('.btn-wallet');
  const standardWallets = new Map();
  const walletModalId = 'solana-wallet-modal';

  // Wallet Standard registration handshake (Phantom, Solflare, Backpack, dll. jika mendukung).
  function registerStandardWallet(wallet) {
    if (!wallet || !wallet.name || !wallet.features || !wallet.accounts) return;
    standardWallets.set(wallet.name + ':' + (wallet.icon || ''), wallet);
  }
  window.addEventListener('wallet-standard:register-wallet', event => {
    const register = event.detail;
    if (typeof register === 'function') register(registerStandardWallet);
  });
  window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: registerStandardWallet }));

  function availableWallets() {
    const found = [];
    const add = (name, provider, test) => {
      if (provider && typeof provider.connect === 'function' && (!test || test(provider)) && !found.some(x => x.provider === provider)) {
        found.push({ name, provider, standard: false });
      }
    };
    add('Phantom', window.phantom?.solana, p => p.isPhantom === true);
    add('Solflare', window.solflare, p => p.isSolflare === true || /solflare/i.test(p.name || ''));
    add('Backpack', window.backpack?.solana || window.backpack, p => p.isBackpack === true || /backpack/i.test(p.name || ''));
    add('OKX Wallet', window.okxwallet?.solana || window.okxwallet, p => p.isOKXWallet === true || /okx/i.test(p.name || ''));
    add('Coinbase Wallet', window.coinbaseSolana, p => true);
    // Generic Solana provider fallback, avoiding duplicate known providers.
    add(window.solana?.name || 'Solana Wallet', window.solana, p => true);
    for (const wallet of standardWallets.values()) {
      if (wallet.features?.['standard:connect'] && !found.some(x => x.standardWallet === wallet)) {
        found.push({ name: wallet.name, standardWallet: wallet, standard: true, icon: wallet.icon });
      }
    }
    return found;
  }

  function closeWalletModal() { document.getElementById(walletModalId)?.remove(); }
  function walletModal() {
    closeWalletModal();
    const wallets = availableWallets();
    const overlay = document.createElement('div');
    overlay.id = walletModalId;
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px;';
    const panel = document.createElement('div');
    panel.style.cssText = 'width:min(390px,100%);background:#101522;border:1px solid #29354a;border-radius:14px;padding:18px;color:#e8edf7;box-shadow:0 20px 70px #0009;font:14px system-ui,sans-serif;';
    const title = document.createElement('div');
    title.textContent = 'Connect Solana Wallet';
    title.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:6px;';
    const subtitle = document.createElement('div');
    subtitle.textContent = 'Pilih wallet yang sudah terpasang di browser.';
    subtitle.style.cssText = 'color:#98a6bd;font-size:12px;margin-bottom:14px;';
    panel.append(title, subtitle);
    if (!wallets.length) {
      const empty = document.createElement('div');
      empty.textContent = 'Wallet Solana belum terdeteksi. Pasang Phantom, Solflare, Backpack, atau OKX Wallet lalu refresh halaman.';
      empty.style.cssText = 'padding:14px;background:#171f2d;border-radius:9px;color:#c5d0e2;line-height:1.5;';
      panel.append(empty);
    }
    wallets.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.name;
      button.style.cssText = 'display:block;width:100%;text-align:left;padding:12px 14px;margin:7px 0;border:1px solid #29354a;border-radius:9px;background:#171f2d;color:#edf3ff;cursor:pointer;font-weight:600;';
      button.addEventListener('click', () => connectWallet(item));
      panel.append(button);
    });
    if (window.TERM?.wallet) {
      const connected = window.TERM.wallet;
      const addressCard = document.createElement('div');
      addressCard.style.cssText = 'margin:12px 0;padding:12px;background:#171f2d;border:1px solid #29354a;border-radius:10px;';
      const connectedLabel = document.createElement('div');
      connectedLabel.textContent = (connected.name || 'Solana Wallet') + ' · Connected';
      connectedLabel.style.cssText = 'font-size:12px;color:#00d6a0;font-weight:700;margin-bottom:8px;';
      const addressLabel = document.createElement('div');
      addressLabel.textContent = 'Wallet Address';
      addressLabel.style.cssText = 'font-size:11px;color:#98a6bd;margin-bottom:5px;';
      const addressText = document.createElement('div');
      addressText.textContent = connected.addr;
      addressText.style.cssText = 'font-size:11px;line-height:1.5;color:#edf3ff;overflow-wrap:anywhere;user-select:text;margin-bottom:10px;';
      const copy = document.createElement('button');
      copy.type = 'button'; copy.textContent = 'Copy Address';
      copy.style.cssText = 'display:block;width:100%;padding:10px;border:1px solid #315b68;border-radius:8px;background:#12313a;color:#8fffe0;cursor:pointer;font-weight:700;';
      copy.addEventListener('click', async () => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(connected.addr);
          } else {
            const field = document.createElement('textarea');
            field.value = connected.addr;
            field.style.position = 'fixed'; field.style.opacity = '0';
            document.body.append(field); field.select();
            const ok = document.execCommand('copy'); field.remove();
            if (!ok) throw new Error('Clipboard tidak tersedia');
          }
          copy.textContent = 'Address Copied ✓';
          setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy Address'; }, 1800);
        } catch (err) {
          copy.textContent = 'Copy gagal — pilih alamat lalu salin';
        }
      });
      addressCard.append(connectedLabel, addressLabel, addressText, copy);

      const qrWrap = document.createElement('div');
      qrWrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;margin:12px 0;padding:12px;background:#171f2d;border:1px solid #29354a;border-radius:10px;';
      const qrTitle = document.createElement('div');
      qrTitle.textContent = 'QR Code — Receive SOL';
      qrTitle.style.cssText = 'font-size:12px;color:#dbe5f5;font-weight:700;';
      const qrImage = document.createElement('img');
      qrImage.alt = 'QR code alamat wallet Solana';
      qrImage.width = 190; qrImage.height = 190;
      qrImage.loading = 'lazy';
      qrImage.style.cssText = 'width:190px;height:190px;object-fit:contain;background:#fff;padding:8px;border-radius:8px;';
      qrImage.src = 'https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=8&data=' + encodeURIComponent(connected.addr);
      const qrHint = document.createElement('div');
      qrHint.textContent = 'Scan untuk menyalin alamat publik wallet ini.';
      qrHint.style.cssText = 'font-size:10px;color:#98a6bd;text-align:center;';
      qrImage.addEventListener('error', () => {
        qrHint.textContent = 'QR gagal dimuat. Periksa koneksi internet lalu buka kembali menu wallet.';
        qrImage.style.display = 'none';
      });
      qrWrap.append(qrTitle, qrImage, qrHint);
      panel.append(addressCard, qrWrap);

      const disconnect = document.createElement('button');
      disconnect.type = 'button'; disconnect.textContent = 'Disconnect wallet';
      disconnect.style.cssText = 'display:block;width:100%;padding:11px;margin-top:10px;border:1px solid #7a3943;border-radius:9px;background:#301b25;color:#ffb8c2;cursor:pointer;';
      disconnect.addEventListener('click', disconnectWallet);
      panel.append(disconnect);
    }
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Close';
    close.style.cssText = 'display:block;width:100%;padding:10px;margin-top:10px;border:0;border-radius:9px;background:#263249;color:#dbe5f5;cursor:pointer;';
    close.addEventListener('click', closeWalletModal);
    panel.append(close); overlay.append(panel);
    overlay.addEventListener('click', e => { if (e.target === overlay) closeWalletModal(); });
    document.body.append(overlay);
  }

  async function showBal() {
    const w = window.TERM?.wallet; if (!w || !walletBtn) return;
    try {
      const b = await rpc('getBalance', [w.addr]);
      if (b.error) throw new Error(b.error.message || 'RPC balance error');
      const sol = (Number(b.result?.value || 0) / 1e9).toFixed(3);
      walletBtn.innerHTML = `<span style="color:var(--green)">◎</span> ${sol} · ${short(w.addr)}`;
      walletBtn.title = `${w.name || 'Solana Wallet'} — ${w.addr}`;
    } catch (e) {
      walletBtn.textContent = `${w.name || 'Wallet'} · ${short(w.addr)}`;
      walletBtn.title = 'Alamat terhubung; saldo gagal dimuat: ' + e.message;
    }
  }

  async function connectWallet(item) {
    try {
      let provider, address, account = null;
      if (item.standard) {
        const wallet = item.standardWallet;
        const connectFeature = wallet.features['standard:connect'];
        const result = await connectFeature.connect();
        account = result.accounts?.[0] || wallet.accounts?.[0];
        address = account?.address;
        provider = wallet;
      } else {
        provider = item.provider;
        const result = await provider.connect();
        address = result?.publicKey?.toString?.() || provider.publicKey?.toString?.();
      }
      if (!address) throw new Error('Wallet tidak mengembalikan alamat publik.');
      window.TERM.wallet = { prov: provider, addr: address, name: item.name, standard: item.standard, account, refresh: showBal };
      closeWalletModal();
      await showBal();
      window.dispatchEvent(new Event('wallet-connected'));
    } catch (e) {
      if (e?.code !== 4001) alert('Gagal menghubungkan wallet: ' + (e?.message || e));
    }
  }

  async function disconnectWallet() {
    const w = window.TERM?.wallet;
    try {
      if (w?.standard) await w.prov.features?.['standard:disconnect']?.disconnect?.();
      else await w?.prov?.disconnect?.();
    } catch (_) {}
    window.TERM.wallet = null;
    walletBtn.innerHTML = '<span style="color:var(--green)">◎</span> Connect Wallet';
    walletBtn.removeAttribute('title');
    closeWalletModal();
    window.dispatchEvent(new Event('wallet-disconnected'));
  }

  if (walletBtn) {
    walletBtn.style.cursor = 'pointer';
    walletBtn.setAttribute('role', 'button');
    walletBtn.setAttribute('tabindex', '0');
    walletBtn.addEventListener('click', walletModal);
    walletBtn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); walletModal(); } });
  }

  // Mode backend: bila server.js aktif, data datang via WebSocket dan RPC lewat proxy /rpc
  let wsLive = false;
  function connectWS() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onmessage = e => {
      const m = JSON.parse(e.data); if (m.type !== 'snapshot') return;
      wsLive = true; state.pairs = new Map(m.pairs.map(p => [p.baseToken.address, p]));
      state.lastOk = Date.now(); state.err = ''; state.sourceStatus = m.status || {};
      // Reflect upstream WebSocket RPC status in the dashboard status bar as well.
      const rpcWs = m.status?.solanaRpcWs || 'RPC WS status unavailable';
      $('st-lat').textContent = String(rpcWs).startsWith('live') ? 'WS live' : rpcWs;
      $('st-lat').className = String(rpcWs).startsWith('live') ? 'text-green' : 'text-yellow';
      if (m.solUsd) { state.solUsd = m.solUsd; $('st-sol').textContent = '$' + m.solUsd.toFixed(2); }
      render();
    };
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
    ws.onclose = () => { wsLive = false; };
  }
  backendReady = Promise.resolve(false); // GitHub Pages mode: no server.js dependency

  window.TERM = { state, rpc, fmt, fmtPrice, fmtAge, short, esc, pct, WSOL, spark, render, logoFor, ensureLogo, wallet: null };
  window.addEventListener('langchange', render);

  // ==========================================
  // JALANKAN
  // ==========================================
  render();
  refresh();  setInterval(refresh, REFRESH_MS);
  pollChain(); setInterval(pollChain, 10000);
  setInterval(render, 5000); // perbarui umur token & status
})();
