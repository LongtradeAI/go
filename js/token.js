(() => {
  // Halaman token penuh (gaya Axiom): header, chart, tab Trades/Positions/Holders, panel Buy/Sell via Jupiter
  const T = window.TERM, t = window.I18N.t, E = T.esc, $ = id => document.getElementById(id);
  const DS = 'https://api.dexscreener.com';
  const JUP = 'https://lite-api.jup.ag/swap/v1', JUP_KEY = ''; // produksi: 'https://api.jup.ag/swap/v1' + API key
  const hdr = () => JUP_KEY ? { 'x-api-key': JUP_KEY } : {};
  const S = { addr: null, p: null, side: 'buy', dec: 6, bal: 0n, mint: null, quote: null, busy: false, tab: 'trades', data: {} };
  let poll, timer, chartPoll, qid = 0, ticks = 0;
  const CH = { candles: [], tf: 'minute', agg: 1, loading: false, error: '', cross: null, resize: null, zoom: 90, offset: 0, drag: null, request: 0, type: 'candles', indicators: { sma20: false, ema20: false }, overlays: { ath: true, last: true }, ath: null, menu: '', poolCandidates: [], poolLookupAt: 0 };
  const GECKO = 'https://api.geckoterminal.com/api/v2';
  const parseUnits = (s, d) => { const m = /^(\d*)\.?(\d*)$/.exec(String(s).trim()); if (!m || (!m[1] && !m[2])) return 0n; return BigInt((m[1] || '0') + (m[2] + '0'.repeat(d)).slice(0, d)); };
  const fmtUnits = (raw, d) => { const s = raw.toString().padStart(d + 1, '0'), i = s.length - d; const r = d ? s.slice(0, i) + '.' + s.slice(i) : s; return r.includes('.') ? r.replace(/\.?0+$/, '') : r; };
  const amountRaw = () => parseUnits($('t-amt').value, S.side === 'buy' ? 9 : S.dec);
  const setMsg = (m, c = '') => { const e = $('t-msg'); e.textContent = m; e.className = 'msg ' + c; };
  const setQ = m => { $('t-quote').textContent = m; };
  const best = (a, m) => a.filter(x => x.baseToken?.address === m).sort((x, y) => (y.liquidity?.usd || 0) - (x.liquidity?.usd || 0))[0];
  const fetchPair = async a => { try { return best(await (await fetch(`${DS}/tokens/v1/solana/${a}`)).json(), a); } catch (e) { return null; } };

  // ---- inti swap (dipakai juga oleh Quick Buy di Discover) ----
  async function getMint(a) { const r = await T.rpc('getAccountInfo', [a, { encoding: 'jsonParsed' }]); return r.result.value.data.parsed.info; }
  async function jupQuote(inM, outM, amount, bps) {
    const q = new URLSearchParams({ inputMint: inM, outputMint: outM, amount: amount.toString(), slippageBps: bps, restrictIntermediateTokens: 'true' });
    const r = await fetch(`${JUP}/quote?${q}`, { headers: hdr() }), j = await r.json();
    if (!r.ok || !j.outAmount) throw new Error(j.error || t('No route found'));
    return j;
  }
  async function sendSwap(qt, prioSol) {
    const w = T.wallet;
    const r = await fetch(`${JUP}/swap`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr() },
      body: JSON.stringify({ quoteResponse: qt, userPublicKey: w.addr, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: Math.round(prioSol * 1e9), priorityLevel: 'high' } } }) });
    const sw = await r.json();
    if (!sw.swapTransaction) throw new Error(sw.error || t('Failed to build transaction'));
    if (!window.solanaWeb3) throw new Error(t('web3.js not loaded (check CDN)'));
    const tx = solanaWeb3.VersionedTransaction.deserialize(Uint8Array.from(atob(sw.swapTransaction), c => c.charCodeAt(0)));
    return (await w.prov.signAndSendTransaction(tx)).signature;
  }
  window.TRADE = {
    async quickBuy(addr, sol) {
      if (!T.wallet) { document.querySelector('.btn-wallet').click(); return; }
      const raw = parseUnits(sol, 9); if (raw <= 0n) { alert(t('Enter an amount')); return; }
      try {
        const info = await getMint(addr), qt = await jupQuote(T.WSOL, addr, raw, 1000), sym = T.state.pairs.get(addr)?.baseToken.symbol || '';
        if (!confirm(`${t('Buy')} ${sol} SOL → ≈ ${fmtUnits(BigInt(qt.outAmount), info.decimals)} ${sym}\n${t('On-chain transactions cannot be undone.')}`)) return;
        const sig = await sendSwap(qt, 0.001);
        alert(t('Sent') + ': https://solscan.io/tx/' + sig);
        if (T.wallet.refresh) setTimeout(T.wallet.refresh, 4000);
      } catch (e) { alert(e.message || t('Transaction cancelled')); }
    }
  };

  // ---- tampilan ----
  function build() {
    const el = $('view-token'); if (el.dataset.built) return; el.dataset.built = 1;
    el.innerHTML = `<div class="tk-head" id="tk-head"></div>
      <div class="tk-main"><section id="tk-chart" class="lt-chart" aria-label="Longtrade native price chart"><div class="lt-chart-toolbar"><div class="lt-chart-tfs"><select id="lt-timeframe" aria-label="Chart timeframe"><option value="1s">1s</option><option value="5s">5s</option><option value="15s">15s</option><option value="30s">30s</option><option value="1m" selected>1m</option><option value="3m">3m</option><option value="5m">5m</option><option value="15m">15m</option><option value="30m">30m</option><option value="1h">1h</option><option value="4h">4h</option><option value="6h">6h</option><option value="12h">12h</option><option value="24h">24h</option></select></div><div class="lt-chart-menus"><button data-chart-menu="display">Display ▾</button><button data-chart-menu="indicators">Indicators</button><button data-chart-menu="lines">Lines ▾</button><button data-chart-menu="markers">Markers ▾</button><button id="lt-chart-reset" type="button" title="Show latest candles">Latest</button><button id="lt-axiom-open" type="button" title="Open this token on Axiom">Axiom ↗</button></div><span id="lt-chart-status">Loading candles…</span></div><div id="lt-chart-popup" class="lt-chart-popup" hidden></div><canvas id="lt-canvas"></canvas></section>
        <div class="tk-tabs">${['trades', 'positions', 'holders', 'top-wallets', 'early-wallets', 'authority', 'callouts'].map(k => `<button data-tab="${k}"${k === S.tab ? ' class="active"' : ''}>${t({ trades: 'Trades', positions: 'Positions', holders: 'Holders', 'top-wallets': 'Top Wallets', 'early-wallets': 'Early Wallets', authority: 'Authority', callouts: 'Callouts' }[k])}</button>`).join('')}</div>
        <div class="tk-pane" id="tk-pane"></div></div>
      <aside class="tk-side"><div class="tk-stats" id="tk-stats"></div>
        <div class="tabs"><button data-side="buy" class="active">${t('Buy')}</button><button data-side="sell">${t('Sell')}</button></div>
        <div class="mtabs"><b>${t('Market')}</b><span title="${t('Coming soon')}">${t('Limit')}</span><span title="${t('Coming soon')}">${t('Adv.')}</span></div>
        <div class="amt"><input id="t-amt" inputmode="decimal" placeholder="${t('Amount')} 0.0" autocomplete="off"><span id="t-unit">SOL</span></div>
        <div id="t-presets" class="presets"></div><div id="t-bal"></div>
        <div class="opts"><label>${t('Slippage %')} <input id="t-slip" value="10" inputmode="decimal"></label><label>${t('Priority (SOL)')} <input id="t-prio" value="0.001" inputmode="decimal"></label></div>
        <div id="t-quote" class="quote">${t('Enter an amount to get a quote.')}</div>
        <button id="t-go" class="go" disabled></button><div id="t-msg" class="msg"></div>
        <div class="risk">${t('High-risk memecoins: you can lose everything.')} ${t('On-chain transactions cannot be undone.')}</div></aside>`;
    el.addEventListener('click', e => {
      const tab = e.target.closest('[data-tab]'), sd = e.target.closest('[data-side]'), pr = e.target.closest('#t-presets button'), cp = e.target.closest('[data-copy]');
      if (cp) navigator.clipboard?.writeText(cp.dataset.copy);
      const tf = e.target.closest('[data-tf]'); if (tf) { CH.tf = tf.dataset.tf; CH.agg = Number(tf.dataset.agg); CH.offset = 0; CH.cross = null; loadCandles(); }
      const menuBtn = e.target.closest('[data-chart-menu]'); if (menuBtn) { CH.menu = CH.menu === menuBtn.dataset.chartMenu ? '' : menuBtn.dataset.chartMenu; drawChartMenu(); }
      if (e.target.closest('#lt-chart-reset')) { CH.offset = 0; CH.zoom = 90; CH.cross = null; renderNativeChart(); }
      if (e.target.closest('#lt-axiom-open') && S.addr) window.open('https://axiom.trade/meme/' + encodeURIComponent(S.addr), '_blank', 'noopener');
      if (tab) { S.tab = tab.dataset.tab; el.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b === tab)); if (S.tab === 'holders' && !S.data.holders) loadHolders(); if (['top-wallets','early-wallets'].includes(S.tab) && !S.data.poolTx) loadPoolTx(); drawPane(); }
      if (sd) { setSide(sd.dataset.side); $('t-amt').value = ''; setQ(t('Enter an amount to get a quote.')); }
      if (pr) { $('t-amt').value = S.side === 'buy' ? pr.dataset.v : fmtUnits(S.bal * BigInt(pr.dataset.v) / 100n, S.dec); queueQuote(); }
      if (e.target.id === 't-go') execute();
    });
    const tfSelect = $('lt-timeframe'); if (tfSelect) tfSelect.addEventListener('change', () => { const v = tfSelect.value; CH.offset = 0; CH.cross = null; if (/^[0-9]+s$/.test(v)) { CH.tf = 'second'; CH.agg = Number(v.slice(0,-1)); const st = $('lt-chart-status'); if (st) st.textContent = `Selected ${v} · second-level candles require a live swap stream; historical OHLC source does not support seconds`; CH.candles = []; CH.error = `Second candles (${v}) are not supported by the current OHLC endpoint`; renderNativeChart(); return; } const n = Number(v.slice(0,-1)); CH.tf = v.endsWith('m') ? 'minute' : v.endsWith('h') ? 'hour' : 'day'; CH.agg = v === '24h' ? 1 : n; loadCandles(); });
    ['t-amt', 't-slip', 't-prio'].forEach(id => $(id).addEventListener('input', queueQuote));
  }

  function drawHead() {
    const p = S.p, mc = +p.marketCap || +p.fdv || 0, img = (p.info?.imageUrl || '').startsWith('https://') ? p.info.imageUrl : '';
    const au = x => (x === null || x === undefined) ? t('Revoked') : t('ACTIVE');
    const it = (l, v) => `<div class="hi"><span>${E(t(l))}</span><b>${E(v)}</b></div>`;
    $('tk-head').innerHTML = `<div class="hid">${img ? `<img src="${E(img)}" alt="" referrerpolicy="no-referrer">` : ''}<div><b class="sym">${E(p.baseToken.symbol)}</b> <span class="mut">${E(p.baseToken.name || '')}</span>
      <div class="sub">${p.pairCreatedAt ? T.fmtAge(Date.now() - p.pairCreatedAt) : '-'} · ${E(p.dexId)} · <a data-copy="${E(S.addr)}" title="${t('Click to copy address')}">${T.short(S.addr)}</a> · <a href="https://dexscreener.com/solana/${E(p.pairAddress)}" target="_blank" rel="noopener">DexScreener</a> · <a href="https://solscan.io/token/${E(S.addr)}" target="_blank" rel="noopener">Solscan</a></div></div></div>
      <div class="big">$${T.fmt(mc)}</div>` + it('Price', '$' + T.fmtPrice(+p.priceUsd || 0)) + it('Liquidity', '$' + T.fmt(p.liquidity?.usd)) + it('Volume 24h', '$' + T.fmt(p.volume?.h24)) + it('ATH (loaded)', CH.ath ? '$' + T.fmtPrice(CH.ath) : '—') +
      it('Supply', S.mint ? T.fmt(Number(S.mint.supply) / Math.pow(10, S.dec)) : '…') + it('Global Fees Paid', 'Unavailable');
  }
  function drawStats() {
    const p=S.p, tx=p.txns?.h1||{}, vol=Number(p.volume?.h1||0), buys=Number(tx.buys||0), sells=Number(tx.sells||0), change=Number(p.priceChange?.h1||0);
    const cell=(label,value,cls='')=>`<div><span>${E(label)}</span><b class="${cls}">${E(value)}</b></div>`;
    $('tk-stats').innerHTML=cell('1h Vol','$'+T.fmt(vol))+cell('Buys',buys,'text-green')+cell('Sells',sells,'text-red')+cell('1h Change',T.pct(change),change>=0?'text-green':'text-red')+cell('ATH (loaded)',CH.ath?'$'+T.fmtPrice(CH.ath):'—')+cell('Global Fees Paid','Unavailable');
  }
  function drawPane() {
    const el = $('tk-pane'), sym = E(S.p?.baseToken.symbol || '');
    if (S.tab === 'trades') {
      const s = S.data.sigs;
      el.innerHTML = !s ? t('Loading…') : !s.length ? t('No transactions found.') : `<div class="mut" style="margin-bottom:6px">Pool address signatures · RPC-derived (not decoded swap direction)</div><table class="tbl"><thead><tr><th>${t('Time')}</th><th>Signature</th><th>Status</th></tr></thead><tbody>` +
        s.map(x => `<tr><td>${x.blockTime ? T.fmtAge(Date.now() - x.blockTime * 1000) : '-'}</td><td><a style="color:var(--cyan)" href="https://solscan.io/tx/${E(x.signature)}" target="_blank" rel="noopener">${E(x.signature.slice(0, 14))}…</a></td><td class="${x.err ? 'text-red' : 'text-green'}">${x.err ? t('Failed') : t('OK')}</td></tr>`).join('') + '</tbody></table>';
    } else if (S.tab === 'positions') {
      el.innerHTML = !T.wallet ? t('Connect wallet to see your position.') : `<div>${t('Holding')}: <b>${fmtUnits(S.bal, S.dec)} ${sym}</b> ≈ $${T.fmt(Number(fmtUnits(S.bal, S.dec)) * (+S.p?.priceUsd || 0))}</div>`;
    } else if (S.tab === 'holders') {
      const h = S.data.holders, sup = S.mint ? Number(S.mint.supply) / 10 ** S.mint.decimals : 0;
      el.innerHTML = !h ? t('Loading…') : !h.length ? t('No holder accounts returned.') : `<div class="mut" style="margin-bottom:6px">Largest token accounts from Solana RPC. Token accounts are not necessarily unique owners.</div><table class="tbl"><thead><tr><th>#</th><th>Token Account</th><th>Amount</th><th>% Supply</th></tr></thead><tbody>` +
        h.map((x, i) => `<tr><td>${i + 1}</td><td><a style="color:var(--cyan)" href="https://solscan.io/account/${E(x.address)}" target="_blank" rel="noopener">${T.short(x.address)}</a></td><td>${T.fmt(x.uiAmount)}</td><td>${sup ? (x.uiAmount / sup * 100).toFixed(2) + '%' : '-'}</td></tr>`).join('') + '</tbody></table>';
    } else if (S.tab === 'top-wallets' || S.tab === 'early-wallets') {
      const txs = S.data.poolTx;
      if (!txs) { el.innerHTML = 'Loading pool transactions from RPC…'; return; }
      const wallets = new Map();
      txs.forEach(x => { if (!x.signer) return; const w = wallets.get(x.signer) || { address:x.signer, count:0, first:null, last:null, success:0, failed:0 }; w.count++; if (x.blockTime && (!w.first || x.blockTime < w.first)) w.first=x.blockTime; if (x.blockTime && (!w.last || x.blockTime > w.last)) w.last=x.blockTime; x.err ? w.failed++ : w.success++; wallets.set(x.signer,w); });
      const rows = [...wallets.values()].sort(S.tab === 'top-wallets' ? (a,b)=>b.count-a.count : (a,b)=>(a.first||Infinity)-(b.first||Infinity)).slice(0,25);
      const title = S.tab === 'top-wallets' ? 'Wallets with most observed pool transactions' : 'Wallets earliest among fetched pool transactions';
      el.innerHTML = `<div class="mut" style="margin-bottom:6px">${title}. RPC signature sample only; not verified buyers or profit/volume ranking.</div>` + (!rows.length ? 'No signer data in fetched transactions.' : `<table class="tbl"><thead><tr><th>#</th><th>Wallet</th><th>Tx observed</th><th>First seen</th><th>Last seen</th></tr></thead><tbody>${rows.map((x,i)=>`<tr><td>${i+1}</td><td><a style="color:var(--cyan)" href="https://solscan.io/account/${E(x.address)}" target="_blank" rel="noopener">${T.short(x.address)}</a></td><td>${x.count}</td><td>${x.first ? new Date(x.first*1000).toLocaleTimeString() : '-'}</td><td>${x.last ? new Date(x.last*1000).toLocaleTimeString() : '-'}</td></tr>`).join('')}</tbody></table>`);
    } else if (S.tab === 'authority') {
      const m = S.mint;
      el.innerHTML = !m ? 'Loading mint data…' : `<div class="mut">Authority data from parsed mint account via Solana RPC.</div><table class="tbl"><tbody><tr><th>Mint authority</th><td>${m.mintAuthority ? `<a style="color:var(--cyan)" href="https://solscan.io/account/${E(m.mintAuthority)}" target="_blank" rel="noopener">${E(T.short(m.mintAuthority))}</a>` : 'Revoked / None'}</td></tr><tr><th>Freeze authority</th><td>${m.freezeAuthority ? `<a style="color:var(--cyan)" href="https://solscan.io/account/${E(m.freezeAuthority)}" target="_blank" rel="noopener">${E(T.short(m.freezeAuthority))}</a>` : 'Revoked / None'}</td></tr><tr><th>Decimals</th><td>${m.decimals}</td></tr><tr><th>Supply</th><td>${T.fmt(Number(m.supply)/10**m.decimals)}</td></tr></tbody></table><p class="mut">Authorities are shown as on-chain facts. This does not identify a developer wallet or other tokens without additional verified wallet attribution.</p>`;
    } else if (S.tab === 'callouts') {
      const p = S.p || {}, tx = p.txns?.h1 || {}, buys=Number(tx.buys||0), sells=Number(tx.sells||0), vol=Number(p.volume?.h1||p.volume?.h24||0), liq=Number(p.liquidity?.usd||0), mc=Number(p.marketCap||p.fdv||0), change=Number(p.priceChange?.h1||p.priceChange?.m5||0);
      const notes=[]; if (buys+sells) notes.push({kind:buys>sells?'Buy count leads':'Sell count leads',detail:`${buys} buys · ${sells} sells (source pair stats)`}); if (change) notes.push({kind:change>0?'Price change positive':'Price change negative',detail:`${change.toFixed(2)}% for selected pair timeframe`}); if (liq>0 && vol>0) notes.push({kind:'Volume / liquidity',detail:`24h volume $${T.fmt(vol)} against liquidity $${T.fmt(liq)}`}); if (liq<=0) notes.push({kind:'Liquidity unavailable',detail:'No positive liquidity value in current pair source'}); if (!tx.buys&&!tx.sells) notes.push({kind:'Transaction counts unavailable',detail:'Current pair data has no 1h counts; no activity signal inferred'});
      el.innerHTML = `<div class="mut">Automatic callouts from current pair fields only; no invented wallet signal.</div><table class="tbl"><thead><tr><th>Signal</th><th>Observed data</th></tr></thead><tbody>${notes.map(x=>`<tr><td>${E(x.kind)}</td><td>${E(x.detail)}</td></tr>`).join('')}</tbody></table>`;
    }
  }

  async function loadTrades() { if (!S.p) return; try { S.data.sigs = (await T.rpc('getSignaturesForAddress', [S.p.pairAddress, { limit: 20 }])).result; } catch (e) { S.data.sigs = []; } if (S.tab === 'trades') drawPane(); }
  async function loadPoolTx() { if (!S.p?.pairAddress) return; const addr = S.addr, pair = S.p.pairAddress; try { const r = await fetch(`/api/token/transactions?pair=${encodeURIComponent(pair)}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(); if (S.addr !== addr || S.p?.pairAddress !== pair) return; S.data.poolTx = j.transactions || []; S.data.poolTxFetchedAt = j.fetchedAt; } catch (e) { S.data.poolTx = []; S.data.poolTxError = e.message; } if (['top-wallets','early-wallets'].includes(S.tab)) drawPane(); }
  async function loadHolders() { try { S.data.holders = (await T.rpc('getTokenLargestAccounts', [S.addr])).result.value; } catch (e) { S.data.holders = []; } if (S.tab === 'holders') drawPane(); }
  async function loadMint(a) { try { const i = await getMint(a); if (S.addr !== a) return; S.dec = i.decimals; S.mint = i; drawHead(); if (S.tab === 'holders') drawPane(); } catch (e) {} }
  async function loadBal() {
    S.bal = 0n; const w = T.wallet;
    if (w && S.addr) { try { S.bal = (await T.rpc('getTokenAccountsByOwner', [w.addr, { mint: S.addr }, { encoding: 'jsonParsed' }])).result.value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n); } catch (e) {} }
    updateUI(); if (S.tab === 'positions') drawPane();
  }

  function updateUI() {
    const buy = S.side === 'buy', go = $('t-go'), w = T.wallet, sym = S.p?.baseToken.symbol || '';
    if (!go) return;
    go.className = 'go ' + S.side;
    go.textContent = !w ? t('Connect wallet') : (buy ? t('Buy') : t('Sell')) + ' ' + sym;
    go.disabled = S.busy || (!!w && !S.quote);
    $('t-bal').textContent = !buy && w ? t('Balance') + ': ' + fmtUnits(S.bal, S.dec) + ' ' + sym : '';
  }
  function setSide(side) {
    S.side = side; S.quote = null;
    document.querySelectorAll('#view-token [data-side]').forEach(b => b.classList.toggle('active', b.dataset.side === side));
    $('t-unit').textContent = side === 'buy' ? 'SOL' : (S.p?.baseToken.symbol || '');
    $('t-presets').innerHTML = (side === 'buy' ? [0.2, 0.3, 0.5, 1] : [25, 50, 100]).map(v => `<button data-v="${v}">${v}${side === 'buy' ? '' : '%'}</button>`).join('');
    updateUI();
  }
  function showQuote(j) {
    const buy = S.side === 'buy', d = buy ? S.dec : 9, u = buy ? S.p.baseToken.symbol : 'SOL';
    const route = (j.routePlan || []).map(r => r.swapInfo?.label).filter(Boolean).join(' → ');
    setQ(`≈ ${fmtUnits(BigInt(j.outAmount), d)} ${u} · ${t('impact')} ${(parseFloat(j.priceImpactPct) * 100).toFixed(2)}% · ${t('min')} ${fmtUnits(BigInt(j.otherAmountThreshold), d)} · via ${route || '-'}`);
  }
  async function doQuote() {
    S.quote = null; updateUI();
    const raw = amountRaw();
    if (raw <= 0n) { setQ(t('Enter an amount to get a quote.')); return; }
    if (S.side === 'sell' && T.wallet && raw > S.bal) { setQ(t('Amount exceeds token balance.')); return; }
    const bps = Math.round(parseFloat($('t-slip').value) * 100), prio = parseFloat($('t-prio').value);
    if (!(bps >= 1 && bps <= 5000)) { setQ(t('Slippage must be 0.01–50%.')); return; }
    if (!(prio >= 0 && prio <= 0.1)) { setQ(t('Priority fee must be 0–0.1 SOL.')); return; }
    const buy = S.side === 'buy', id = ++qid; setQ(t('Fetching quote…'));
    try {
      const j = await jupQuote(buy ? T.WSOL : S.addr, buy ? S.addr : T.WSOL, raw, bps);
      if (id !== qid) return; S.quote = j; showQuote(j);
    } catch (e) { if (id === qid) setQ(t('Quote failed') + ': ' + e.message); }
    updateUI();
  }
  const queueQuote = () => { S.quote = null; updateUI(); clearTimeout(timer); timer = setTimeout(doQuote, 400); };

  async function execute() {
    if (!T.wallet) { document.querySelector('.btn-wallet').click(); return; }
    if (!S.quote || S.busy) return;
    const buy = S.side === 'buy';
    if (!confirm(`${buy ? t('Buy') : t('Sell')} ${$('t-amt').value} ${buy ? 'SOL' : S.p.baseToken.symbol}\n${$('t-quote').textContent}\n\n${t('On-chain transactions cannot be undone.')}`)) return;
    S.busy = true; updateUI(); setMsg(t('Preparing transaction…'));
    try {
      const w = T.wallet, p = sendSwap(S.quote, parseFloat($('t-prio').value) || 0.001);
      setMsg(t('Waiting for wallet approval…'));
      const sig = await p;
      $('t-msg').innerHTML = `${t('Sent')}: <a href="https://solscan.io/tx/${E(sig)}" target="_blank" rel="noopener">${E(sig.slice(0, 10))}…</a>`; $('t-msg').className = 'msg ok';
      setTimeout(() => { loadBal(); if (w.refresh) w.refresh(); }, 4000);
    } catch (e) { setMsg(e.message || t('Transaction cancelled'), 'err'); }
    S.busy = false; updateUI();
  }

  async function tick() {
    if (!S.addr) return; ticks++;
    const n = T.state.pairs.get(S.addr);
    if (n) S.p = n; else if (ticks % 2 === 0) { const p = await fetchPair(S.addr); if (p && S.addr) S.p = p; }
    if (!S.p) return;
    drawHead(); drawStats();
    if (ticks % 3 === 0 && S.tab === 'trades') loadTrades(); if (ticks % 2 === 0 && ['top-wallets','early-wallets'].includes(S.tab)) loadPoolTx();
  }
  function drawChartMenu() {
    const pop = $('lt-chart-popup'); if (!pop) return;
    if (!CH.menu) { pop.hidden = true; pop.innerHTML = ''; return; }
    pop.hidden = false;
    const item = (label,key,val,active=false,note='') => `<button class="lt-menu-item" data-chart-option="${key}" data-chart-value="${val}"><span>${label}${note?`<small>${note}</small>`:''}</span><b>${active?'✓':''}</b></button>`;
    if (CH.menu==='display') pop.innerHTML = `<b>Chart Type</b>${['Bars','Candles','Hollow Candles','HLC Bars','Line','Line with Markers','Step Line','Area','HLC Area','Baseline','Columns','High-Low'].map(n=>item(n,'type',n.toLowerCase().replaceAll(' ','-'),CH.type===n.toLowerCase().replaceAll(' ','-'))).join('')}`;
    else if(CH.menu==='indicators') pop.innerHTML = `<b>Indicators</b>${item('SMA 20','indicator:sma20','toggle',CH.indicators.sma20,'Simple Moving Average')}${item('EMA 20','indicator:ema20','toggle',CH.indicators.ema20,'Exponential Moving Average')}<small>Native calculations · overlay on price</small>`;
    else if(CH.menu==='lines') pop.innerHTML = `<b>Lines</b>${item('Loaded-history ATH','overlay:ath','toggle',CH.overlays.ath,'ATH from loaded candles only')}${item('Last price line','overlay:last','toggle',CH.overlays.last)}${item('Migration Line','overlay:migration','toggle',!!CH.overlays.migration,'Event data not connected')}${item('Price Alerts','overlay:alerts','toggle',!!CH.overlays.alerts,'Alert engine not connected')}`;
    else if(CH.menu==='markers') pop.innerHTML = `<b>Markers · source status</b>${['Migration','DEX Paid','My Trades','Dev Trades','Dev Transfers','Dev Burns','Tracked Trades','Sniper Trades','KOL Trades','FOMO Trades','Pump Trades','X Mentions','Lobby Trades','Alert Bubbles','Callout Bubbles','GMGN Callout Bubbles','FOMO Bubbles','Pump Callout Bubbles','Fee Claim Events','Boost Trades'].map(n=>item(n,'marker:'+n.toLowerCase().replaceAll(' ','-'),'toggle',!!CH.markers?.[n.toLowerCase().replaceAll(' ','-')],'Event data not connected')).join('')}`;
    pop.querySelectorAll('[data-chart-option]').forEach(b=>b.onclick=()=>{const k=b.dataset.chartOption,v=b.dataset.chartValue;if(k==='type')CH.type=v;else if(k.startsWith('indicator:'))CH.indicators[k.split(':')[1]]=!CH.indicators[k.split(':')[1]];else if(k.startsWith('overlay:'))CH.overlays[k.split(':')[1]]=!CH.overlays[k.split(':')[1]];else if(k.startsWith('marker:')){CH.markers=CH.markers||{};CH.markers[k.split(':')[1]]=!CH.markers[k.split(':')[1]];}drawChartMenu();renderNativeChart();});
  }
  function movingAverage(values, period, exponential=false) { if(!values.length) return []; const out=[]; if(exponential){const k=2/(period+1);let prev=values[0];values.forEach((v,i)=>{prev=i? v*k+prev*(1-k):v;out.push(prev);});return out;} values.forEach((v,i)=>out.push(i<period-1?null:values.slice(i-period+1,i+1).reduce((a,b)=>a+b,0)/period));return out; }
  // Native Longtrade canvas chart. OHLC is currently indexer-derived (GeckoTerminal),
  // not directly decoded from Solana swaps. Resolve pool addresses by mint as a fallback.
  async function resolveChartPools() {
    const mint = S.addr, now = Date.now();
    if (CH.poolLookupMint === mint && now - CH.poolLookupAt < 10 * 60 * 1000 && CH.poolCandidates.length) return CH.poolCandidates;
    CH.poolLookupMint = mint; CH.poolLookupAt = now; CH.poolCandidates = [];
    try {
      const r = await fetch(`${GECKO}/networks/solana/tokens/${encodeURIComponent(mint)}/pools`, { headers: { accept: 'application/json;version=20230203' } });
      if (!r.ok) throw new Error(`pool lookup ${r.status}`);
      const j = await r.json();
      CH.poolCandidates = (j?.data || []).map(x => x?.attributes?.address || x?.attributes?.pool_address || (x?.id || '').replace(/^solana_/, '')).filter(Boolean);
    } catch (_) { /* use the pair address supplied by the market feed */ }
    return CH.poolCandidates;
  }
  async function loadCandles() {
    if (!S.p?.pairAddress) return;
    const requestId = ++CH.request, status = $('lt-chart-status');
    if (CH.loading) { CH.pending = true; return; }
    CH.loading = true; CH.error = '';
    if (status) status.textContent = 'Fetching indexed OHLC candles…';
    try {
      const first = S.p.pairAddress;
      let candidates = [...new Set([first, ...(CH.poolCandidates || [])])];
      let lastErr = null, list = [], chosen = first;
      const fetchPoolOHLC = async poolAddr => {
        const url = `${GECKO}/networks/solana/pools/${encodeURIComponent(poolAddr)}/ohlcv/${CH.tf}?aggregate=${CH.agg}&limit=180&currency=usd&token=base`;
        const r = await fetch(url, { headers: { accept: 'application/json;version=20230203' } });
        if (!r.ok) throw new Error(`OHLC API ${r.status}`);
        const j = await r.json(); return j?.data?.attributes?.ohlcv_list || [];
      };
      for (const poolAddr of candidates) {
        try { list = await fetchPoolOHLC(poolAddr); if (list.length) { chosen = poolAddr; break; } lastErr = new Error('No candle data returned for pool'); }
        catch (e) { lastErr = e; }
      }
      if (!list.length) {
        const discovered = await resolveChartPools();
        candidates = [...new Set([...candidates, ...discovered])];
        for (const poolAddr of candidates) {
          try { list = await fetchPoolOHLC(poolAddr); if (list.length) { chosen = poolAddr; break; } lastErr = new Error('No candle data returned for pool'); }
          catch (e) { lastErr = e; }
        }
      }
      if (!list.length) throw lastErr || new Error('No indexed candles for this token/pool');
      if (requestId !== CH.request) return;
      CH.chartPool = chosen;
      CH.candles = list.slice().reverse().map(x => ({ time: Number(x[0]), open: Number(x[1]), high: Number(x[2]), low: Number(x[3]), close: Number(x[4]), volume: Number(x[5] || 0) })).filter(x => x.open > 0 && x.high > 0 && x.low > 0 && x.close > 0); CH.ath = CH.candles.length ? Math.max(...CH.candles.map(c => c.high)) : null; drawHead(); drawStats();
      CH.offset = Math.min(CH.offset, Math.max(0, CH.candles.length - 1));
      const latest = CH.candles.at(-1);
      if (status) status.textContent = `OHLC · GeckoTerminal indexed data · ${CH.candles.length} candles · pool ${chosen.slice(0,5)}… · refreshed ${new Date().toLocaleTimeString()}`;
      renderNativeChart();
    } catch (e) { if (requestId === CH.request) { CH.error = e.message; if (status) status.textContent = `OHLC unavailable · indexer source · ${e.message} · RPC candle decoder not yet implemented`; renderNativeChart(); } }
    finally { CH.loading = false; if (CH.pending) { CH.pending = false; loadCandles(); } }
  }
  function initNativeChart() {
    const canvas = $('lt-canvas'); if (!canvas) return;
    if (!CH.resize) { CH.resize = () => renderNativeChart(); window.addEventListener('resize', CH.resize); }
    canvas.onmousemove = e => { if (CH.drag) { const dx = e.clientX - CH.drag.x; CH.drag.x = e.clientX; CH.offset = Math.max(0, Math.min(Math.max(0, CH.candles.length - 1), CH.offset + Math.round(-dx / Math.max(3, canvas.clientWidth / CH.zoom)))); renderNativeChart(); return; } const r = canvas.getBoundingClientRect(); CH.cross = { x: e.clientX - r.left, y: e.clientY - r.top }; renderNativeChart(); };
    canvas.onmousedown = e => { if (e.button !== 0) return; CH.drag = { x: e.clientX }; canvas.style.cursor = 'grabbing'; };
    window.onmouseup = () => { if (CH.drag) { CH.drag = null; const c = $('lt-canvas'); if (c) c.style.cursor = 'crosshair'; } };
    canvas.onmouseleave = () => { if (!CH.drag) { CH.cross = null; renderNativeChart(); } };
    canvas.onwheel = e => { e.preventDefault(); const old = CH.zoom || 90, next = Math.max(25, Math.min(180, old + (e.deltaY < 0 ? 10 : -10))); if (next !== old) { CH.zoom = next; CH.offset = Math.max(0, Math.min(CH.offset, Math.max(0, CH.candles.length - next))); renderNativeChart(); } };
  }
  function renderNativeChart() {
    const canvas = $('lt-canvas'); if (!canvas) return;
    const box = canvas.getBoundingClientRect(), dpr = Math.max(1, window.devicePixelRatio || 1), w = Math.max(320, box.width), h = Math.max(240, box.height || 400);
    canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr); const c = canvas.getContext('2d'); c.setTransform(dpr,0,0,dpr,0,0);
    c.fillStyle = '#080d17'; c.fillRect(0,0,w,h);
    const data = CH.candles || []; const pad = {l:12,r:66,t:22,b:28}; const cw = w-pad.l-pad.r, ch=h-pad.t-pad.b;
    if (!data.length) { c.fillStyle='#8b98ad'; c.font='13px sans-serif'; c.textAlign='center'; c.fillText(CH.error ? `Chart data unavailable: ${CH.error}` : 'Waiting for OHLC candle data…', w/2,h/2); return; }
    const zoom = Math.min(data.length, CH.zoom || 90), end = Math.max(1, data.length - Math.max(0, CH.offset || 0)), start = Math.max(0, end - zoom), shown = data.slice(start, end), min=Math.min(...shown.map(x=>x.low)), max=Math.max(...shown.map(x=>x.high)), range=(max-min)||Math.max(max*0.01,1e-8), top=max+range*.06, bot=min-range*.06;
    const y=v=>pad.t+(top-v)/(top-bot)*ch, xStep=cw/shown.length, body=Math.max(2,Math.min(10,xStep*.66));
    c.font='11px monospace'; c.textAlign='right'; c.textBaseline='middle';
    for(let i=0;i<=5;i++){const val=top-(top-bot)*i/5, yy=y(val); c.strokeStyle='#182233'; c.lineWidth=1; c.beginPath(); c.moveTo(pad.l,yy); c.lineTo(w-pad.r,yy); c.stroke(); c.fillStyle='#8a96a9'; c.fillText(val.toPrecision(5),w-6,yy);}
    for(let i=0;i<=6;i++){const xx=pad.l+cw*i/6; c.strokeStyle='#131d2c'; c.beginPath(); c.moveTo(xx,pad.t); c.lineTo(xx,h-pad.b); c.stroke();}
    const vols=shown.map(v=>v.volume||0), vmax=Math.max(...vols,1);
    const closes=shown.map(v=>v.close);
    if(['line','line-with-markers','step-line','area','baseline','hlc-area'].includes(CH.type)){
      c.strokeStyle='#17c99a';c.lineWidth=1.8;c.beginPath();shown.forEach((v,i)=>{const xx=pad.l+i*xStep+xStep/2,yy=y(v.close);if(!i)c.moveTo(xx,yy);else if(CH.type==='step-line'){c.lineTo(xx,y(shown[i-1].close));c.lineTo(xx,yy);}else c.lineTo(xx,yy);});c.stroke();
      if(CH.type==='line-with-markers')shown.forEach((v,i)=>{const xx=pad.l+i*xStep+xStep/2;c.beginPath();c.arc(xx,y(v.close),2,0,Math.PI*2);c.fillStyle='#17c99a';c.fill();});
    } else shown.forEach((v,i)=>{const xx=pad.l+i*xStep+xStep/2,yo=y(v.open),yc=y(v.close),yh=y(v.high),yl=y(v.low),up=v.close>=v.open,col=up?'#17c99a':'#f04f68';c.strokeStyle=col;c.lineWidth=1;c.beginPath();c.moveTo(xx,yh);c.lineTo(xx,yl);c.stroke();c.fillStyle=col;
      if(CH.type==='columns'){const base=y(bot);c.fillRect(xx-body/2,Math.min(base,yc),body,Math.max(1,Math.abs(base-yc)));}else if(CH.type==='bars'||CH.type==='hlc-bars'||CH.type==='high-low'){c.beginPath();c.moveTo(xx,yh);c.lineTo(xx,yl);c.moveTo(xx-body*.35,yo);c.lineTo(xx,yo);c.moveTo(xx,yc);c.lineTo(xx+body*.35,yc);c.stroke();}
      else if(CH.type==='hollow-candles'&&up){c.strokeRect(xx-body/2,Math.min(yo,yc),body,Math.max(1,Math.abs(yc-yo)));}
      else c.fillRect(xx-body/2,Math.min(yo,yc),body,Math.max(1,Math.abs(yc-yo)));
      const vh=(v.volume/vmax)*Math.min(48,ch*.18);c.globalAlpha=.28;c.fillRect(xx-body/2,h-pad.b-vh,body,vh);c.globalAlpha=1;
    });
    const drawMA=(arr,col)=>{c.strokeStyle=col;c.lineWidth=1.6;c.beginPath();let started=false;arr.forEach((v,i)=>{if(v==null)return;const xx=pad.l+i*xStep+xStep/2,yy=y(v);if(!started){c.moveTo(xx,yy);started=true;}else c.lineTo(xx,yy);});c.stroke();};if(CH.indicators.sma20)drawMA(movingAverage(closes,20,false),'#f5c451');if(CH.indicators.ema20)drawMA(movingAverage(closes,20,true),'#8b78ff');
    if(CH.overlays.ath&&CH.ath){const ay=y(CH.ath);c.strokeStyle='#f5c451';c.setLineDash([5,4]);c.beginPath();c.moveTo(pad.l,ay);c.lineTo(w-pad.r,ay);c.stroke();c.setLineDash([]);c.fillStyle='#f5c451';c.textAlign='left';c.fillText('ATH (loaded)',pad.l,Math.max(12,ay-5));}
    if(['area','baseline','hlc-area'].includes(CH.type)){const base=CH.type==='baseline'?(min+max)/2:h-pad.b;c.fillStyle='rgba(23,201,154,.12)';c.beginPath();c.moveTo(pad.l,y(shown[0].close));shown.forEach((v,i)=>c.lineTo(pad.l+i*xStep+xStep/2,y(v.close)));c.lineTo(w-pad.r,base);c.lineTo(pad.l,base);c.closePath();c.fill();}
    const last=shown[shown.length-1], ly=y(last.close); if(CH.overlays.last){c.strokeStyle='#34d6b0'; c.setLineDash([4,3]); c.beginPath(); c.moveTo(pad.l,ly); c.lineTo(w-pad.r,ly); c.stroke(); c.setLineDash([]); c.fillStyle='#1bbf99'; c.fillRect(w-pad.r,ly-9,pad.r-5,18); c.fillStyle='#061018'; c.textAlign='center'; c.fillText(last.close.toPrecision(5),w-pad.r/2,ly);}
    c.fillStyle='#8995a9'; c.textAlign='left'; c.fillText(new Date(shown[0].time*1000).toLocaleTimeString(),pad.l,h-10); c.textAlign='right'; c.fillText(new Date(last.time*1000).toLocaleTimeString(),w-pad.r,h-10);
    if(CH.cross){ c.strokeStyle='#63758c'; c.setLineDash([3,3]); c.beginPath(); c.moveTo(CH.cross.x,0); c.lineTo(CH.cross.x,h); c.moveTo(0,CH.cross.y); c.lineTo(w,CH.cross.y); c.stroke(); c.setLineDash([]); const idx=Math.max(0,Math.min(shown.length-1,Math.floor((CH.cross.x-pad.l)/xStep))), v=shown[idx]; if(v){c.fillStyle='#121c2b';c.fillRect(12,6,260,38);c.fillStyle='#cbd5e1';c.textAlign='left';c.fillText(`O ${v.open.toPrecision(5)} H ${v.high.toPrecision(5)} L ${v.low.toPrecision(5)} C ${v.close.toPrecision(5)}`,18,18);c.fillText(`Vol ${T.fmt(v.volume)} · ${new Date(v.time*1000).toLocaleString()}`,18,34);}}
  }

  async function open(addr) {
    build();
    if (S.addr !== addr) {
      Object.assign(S, { addr, p: T.state.pairs.get(addr) || null, side: 'buy', dec: 6, bal: 0n, mint: null, quote: null, busy: false, data: {} });
      $('t-amt').value = ''; setMsg(''); setSide('buy');
    }
    if (!S.p) { $('tk-head').textContent = t('Loading…'); const p = await fetchPair(addr); if (S.addr !== addr) return; S.p = p; if (!p) { $('tk-head').textContent = t('Token not found'); return; } }
    setSide(S.side);
    CH.candles = []; CH.error = ''; CH.offset = 0; CH.zoom = 90; CH.cross = null; CH.menu = ''; CH.ath = null; drawChartMenu(); loadCandles(); clearInterval(chartPoll); chartPoll = setInterval(loadCandles, 20000); initNativeChart();
    drawHead(); drawStats(); drawPane(); updateUI();
    loadMint(addr); loadBal(); loadTrades(); if (S.tab === 'holders') loadHolders(); if (['top-wallets','early-wallets'].includes(S.tab)) loadPoolTx();
    clearInterval(poll); ticks = 0; poll = setInterval(tick, 5000);
  }
  function close() { clearInterval(poll); clearInterval(chartPoll); S.addr = null; }

  window.TOKEN = { open, close };
  window.addEventListener('wallet-connected', () => { if (S.addr) loadBal(); });
  window.addEventListener('langchange', () => { const a = S.addr, el = $('view-token'); el.dataset.built = ''; el.innerHTML = ''; if (a) { S.addr = null; open(a); } });
})();
