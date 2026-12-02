(() => {
  // Halaman token penuh (gaya Axiom): header, chart, tab Trades/Positions/Holders, panel Buy/Sell via Jupiter
  const T = window.TERM, t = window.I18N.t, E = T.esc, $ = id => document.getElementById(id);
  const DS = 'https://api.dexscreener.com';
  const JUP = 'https://lite-api.jup.ag/swap/v1', JUP_KEY = ''; // produksi: 'https://api.jup.ag/swap/v1' + API key
  const hdr = () => JUP_KEY ? { 'x-api-key': JUP_KEY } : {};
  const S = { addr: null, p: null, side: 'buy', dec: 6, bal: 0n, mint: null, quote: null, busy: false, tab: 'trades', data: {}, strategyBusy:false };
  const strategyKey = addr => `lt_strategy_v1:${addr}`;
  const positionKey = (wallet,addr) => `lt_position_v1:${wallet}:${addr}`;
  let strategyTimer = null;
  let poll, timer, chartPoll, qid = 0, ticks = 0;
  const CH = { candles: [], tf: 'minute', agg: 1, selectedTfs: ['1s','5s','15s','1m','5m','1h'], mode: 'price', chart: null, candleSeries: null, volumeSeries: null, resizeObserver: null, loading: false, error: '', cross: null, resize: null, zoom: 90, offset: 0, drag: null, request: 0, type: 'candles', barSeries: null, indicators: { sma20: false, ema20: false }, overlays: { ath: true, last: true, migration: false, alerts: true }, markers: {}, displayTab: 'lines', smaSeries: null, emaSeries: null, lineSeries: null, ath: null, menu: '', poolCandidates: [], poolLookupAt: 0 };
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
    // Turnkey server signer avoids a per-trade wallet popup only after explicit server-side enablement.
    const turnkeyStatus = await fetch('/api/turnkey/status', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
    if (turnkeyStatus?.liveTradingEnabled && turnkeyStatus.walletAddress === w.addr) {
      const unsignedTransaction = btoa(String.fromCharCode(...tx.serialize()));
      const submitted = await fetch('/api/turnkey/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unsignedTransaction }) });
      const payload = await submitted.json();
      if (!submitted.ok) throw new Error(payload.error || 'Turnkey submission failed');
      // Turnkey broadcasts asynchronously; wait for the terminal activity state.
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        const poll = await fetch('/api/turnkey/transaction/' + encodeURIComponent(payload.sendTransactionStatusId), { cache: 'no-store' });
        const state = await poll.json();
        const activity = state.result?.activity || state.result;
        const txResult = activity?.result?.solSendTransactionResult;
        const status = String(activity?.status || activity?.state || '').toUpperCase();
        if (status === 'FAILED') throw new Error(activity?.error?.message || 'Turnkey transaction failed');
        if (status === 'COMPLETED' || status === 'SUCCEEDED' || txResult?.transactionSignature) return txResult?.transactionSignature || txResult?.signature || payload.sendTransactionStatusId;
      }
      throw new Error('Turnkey accepted the transaction but confirmation is still pending. Check the Turnkey activity status.');
    }
    return (await w.prov.signAndSendTransaction(tx)).signature;
  }
  window.TRADE = {
    async quickBuy(addr, sol) {
      if (!T.wallet) { document.querySelector('.btn-wallet').click(); return; }
      const raw = parseUnits(sol, 9); if (raw <= 0n) { alert(t('Enter an amount')); return; }
      try {
        const info = await getMint(addr), qt = await jupQuote(T.WSOL, addr, raw, 1000), sym = T.state.pairs.get(addr)?.baseToken.symbol || '';
        // One-click quick buy: the wallet remains the final signing authority.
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
      <div class="tk-main"><section id="tk-chart" class="lt-chart" aria-label="Longtrade native price chart"><div class="lt-chart-toolbar"><div class="lt-time-control"><button type="button" id="lt-time-trigger" aria-expanded="false">1m <span>▾</span></button><div id="lt-time-popup" class="lt-time-popup" hidden></div></div><div class="lt-chart-menus"><button type="button" id="lt-style-trigger" aria-expanded="false">Candles ▾</button><select id="lt-chart-mode" aria-label="Chart value mode"><option value="price">Price</option><option value="marketcap">Market Cap</option></select><button data-chart-menu="display">Display ▾</button><button id="lt-chart-reset" type="button" title="Show latest candles">Latest</button><button id="lt-axiom-open" type="button" title="Open this token on Axiom">Axiom ↗</button></div><span id="lt-chart-status">Loading candles…</span></div><div id="lt-style-popup" class="lt-style-popup" hidden></div><div id="lt-chart-popup" class="lt-chart-popup" hidden></div><div id="lt-chart-view" role="img" aria-label="Interactive candlestick chart"></div></section>
        <div class="tk-tabs">${['trades', 'positions', 'holders', 'top-wallets', 'early-wallets', 'authority', 'callouts'].map(k => `<button data-tab="${k}"${k === S.tab ? ' class="active"' : ''}>${t({ trades: 'Trades', positions: 'Positions', holders: 'Holders', 'top-wallets': 'Top Wallets', 'early-wallets': 'Early Wallets', authority: 'Authority', callouts: 'Callouts' }[k])}</button>`).join('')}</div>
        <div class="tk-pane" id="tk-pane"></div></div>
      <aside class="tk-side"><div class="tk-stats" id="tk-stats"></div>
        <div class="lt-trade-head"><div class="tabs"><button data-side="buy" class="active">${t('Buy')}</button><button data-side="sell">${t('Sell')}</button></div><button type="button" id="lt-instant-trigger" class="lt-instant-trigger" aria-expanded="false" title="Instant Trade">⚡ Instant</button></div>
        <section id="lt-instant-popup" class="lt-instant-popup" hidden><div class="lt-instant-head"><b>⚡ INSTANT TRADE</b><button type="button" id="lt-instant-close" aria-label="Close">×</button></div><div class="lt-instant-section"><span>BUY · SOL</span><div class="lt-instant-grid">${[0.01,0.1,1,10].map(v=>`<button type="button" data-instant-buy="${v}">${v}</button>`).join('')}</div></div><div class="lt-instant-section"><span>SELL · TOKEN BALANCE</span><div class="lt-instant-grid sell">${[10,25,50,100].map(v=>`<button type="button" data-instant-sell="${v}">${v}%</button>`).join('')}</div></div><small>One-click preset → quote → signing. Turnkey server signing is optional; wallet signing remains the default.</small></section>
        <div class="mtabs"><b>${t('Market')}</b><span title="${t('Coming soon')}">${t('Limit')}</span><span title="${t('Coming soon')}">${t('Adv.')}</span></div>
        <div class="amt"><input id="t-amt" inputmode="decimal" placeholder="${t('Amount')} 0.0" autocomplete="off"><span id="t-unit">SOL</span></div>
        <div id="t-presets" class="presets"></div><div id="t-bal"></div>
        <div class="opts"><label>${t('Slippage %')} <input id="t-slip" value="10" inputmode="decimal"></label><label>${t('Priority (SOL)')} <input id="t-prio" value="0.001" inputmode="decimal"></label></div>
        <div id="t-quote" class="quote">${t('Enter an amount to get a quote.')}</div>
        <button id="t-go" class="go" disabled></button><div id="t-msg" class="msg"></div>
        <section class="lt-advanced-strategy" id="lt-advanced-strategy"><div class="lt-strategy-title"><b>Advanced Trading Strategy</b><label><input id="lt-strategy-enabled" type="checkbox"> Enable</label></div><div class="lt-strategy-add-wrap"><button type="button" id="lt-strategy-add" aria-expanded="false">＋ Add <span>▾</span></button><div id="lt-strategy-add-menu" class="lt-strategy-add-menu" hidden><button type="button" data-strategy-add="tp">↗ Take Profit</button><button type="button" data-strategy-add="sl">↘ Stop Loss</button><button type="button" data-strategy-add="tss">⌁ Trailing Stop Loss</button></div></div><div class="lt-strategy-grid"><div class="lt-strategy-rule" data-rule="tp" hidden><b>Take Profit</b><label>Trigger profit %<input id="lt-tp" type="number" min="0.1" max="10000" step="0.1" value="30"></label><label>Sell position %<input id="lt-tp-sell" type="number" min="1" max="100" value="50"></label><button type="button" data-strategy-remove="tp">Remove</button></div><div class="lt-strategy-rule" data-rule="sl" hidden><b>Stop Loss</b><label>Trigger loss %<input id="lt-sl" type="number" min="0.1" max="99" step="0.1" value="15"></label><label>Sell position %<select id="lt-stop-action"><option value="100">100%</option><option value="50">50%</option></select></label><button type="button" data-strategy-remove="sl">Remove</button></div><div class="lt-strategy-rule" data-rule="tss" hidden><b>Trailing Stop Loss</b><label>Activate after profit %<input id="lt-tss-activate" type="number" min="0.1" max="10000" step="0.1" value="30"></label><label>Trailing distance %<input id="lt-tss-distance" type="number" min="0.1" max="99" step="0.1" value="10"></label><button type="button" data-strategy-remove="tss">Remove</button></div></div><div class="lt-strategy-actions"><button type="button" id="lt-strategy-save">Save strategy</button><button type="button" id="lt-strategy-reset">Reset</button></div><div id="lt-strategy-status" class="lt-strategy-status">Add a rule, configure it, then save.</div><div class="lt-session-note">Current mode: page monitoring only. Triggered SELL uses the configured signer; keep this page open. Keep this token page open; backend session execution is not configured.</div></section>
        <div class="risk">${t('High-risk memecoins: you can lose everything.')} ${t('On-chain transactions cannot be undone.')}</div></aside>`;
    el.addEventListener('click', e => {
      const tab = e.target.closest('[data-tab]'), sd = e.target.closest('[data-side]'), pr = e.target.closest('#t-presets button'), cp = e.target.closest('[data-copy]');
      if (cp) navigator.clipboard?.writeText(cp.dataset.copy);
      const timeTrigger = e.target.closest('#lt-time-trigger');
      if (timeTrigger) { const pop=$('lt-time-popup'); pop.hidden=!pop.hidden; timeTrigger.setAttribute('aria-expanded',String(!pop.hidden)); if(!pop.hidden) drawTimeMenu(); }
      const tfPick = e.target.closest('[data-tf-pick]');
      if (tfPick) { const key=tfPick.dataset.tfPick; const def=TIMEFRAMES.find(x=>x.key===key); if(def){ CH.tf=def.tf; CH.agg=def.agg; CH.activeTf=key; CH.offset=0; CH.cross=null; $('lt-time-trigger').innerHTML=`${def.label} <span>▾</span>`; $('lt-time-popup').hidden=true; $('lt-time-trigger').setAttribute('aria-expanded','false'); loadCandles(); } }
      const tfAdd = e.target.closest('[data-tf-add]');
      if (tfAdd) { const key=tfAdd.dataset.tfAdd; if(!CH.selectedTfs.includes(key)) CH.selectedTfs.push(key); const def=TIMEFRAMES.find(x=>x.key===key); if(def){CH.tf=def.tf;CH.agg=def.agg;CH.activeTf=key;$('lt-time-trigger').innerHTML=`${def.label} <span>▾</span>`;loadCandles();} drawTimeMenu(); }
      const tfRemove = e.target.closest('[data-tf-remove]');
      if (tfRemove) { const key=tfRemove.dataset.tfRemove; if(CH.selectedTfs.length>1) CH.selectedTfs=CH.selectedTfs.filter(x=>x!==key); drawTimeMenu(); }
      const styleTrigger = e.target.closest('#lt-style-trigger');
      if (styleTrigger) { const sp=$('lt-style-popup'); sp.hidden=!sp.hidden; styleTrigger.setAttribute('aria-expanded',String(!sp.hidden)); if(!sp.hidden) drawStyleMenu(); }
      const stylePick = e.target.closest('[data-style-pick]');
      if (stylePick) { CH.type=stylePick.dataset.stylePick; $('lt-style-popup').hidden=true; $('lt-style-trigger').innerHTML=stylePick.dataset.styleLabel+' ▾'; $('lt-style-trigger').setAttribute('aria-expanded','false'); renderLightweightChart(); }
      const menuBtn = e.target.closest('[data-chart-menu]'); if (menuBtn) { CH.menu = CH.menu === menuBtn.dataset.chartMenu ? '' : menuBtn.dataset.chartMenu; drawChartMenu(); }
      if (e.target.closest('#lt-chart-reset')) { CH.offset = 0; CH.zoom = 90; CH.cross = null; CH.chart?.timeScale().fitContent(); CH.hasFit = true; }
      if (e.target.closest('#lt-axiom-open') && S.addr) window.open('https://axiom.trade/meme/' + encodeURIComponent(S.addr), '_blank', 'noopener');
      if (tab) { S.tab = tab.dataset.tab; el.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b === tab)); if (S.tab === 'holders' && !S.data.holders) loadHolders(); if (['top-wallets','early-wallets'].includes(S.tab) && !S.data.poolTx) loadPoolTx(); drawPane(); }
      if (sd) { setSide(sd.dataset.side); $('t-amt').value = ''; setQ(t('Enter an amount to get a quote.')); }
      if (pr) { $('t-amt').value = S.side === 'buy' ? pr.dataset.v : fmtUnits(S.bal * BigInt(pr.dataset.v) / 100n, S.dec); queueQuote(); }
      if (e.target.id === 't-go') execute();
      if (e.target.closest('#lt-instant-trigger')) { const pop=$('lt-instant-popup'); pop.hidden=!pop.hidden; $('lt-instant-trigger').setAttribute('aria-expanded',String(!pop.hidden)); }
      if (e.target.closest('#lt-instant-close')) { $('lt-instant-popup').hidden=true; $('lt-instant-trigger').setAttribute('aria-expanded','false'); }
      const instantBuy=e.target.closest('[data-instant-buy]'); if(instantBuy) instantExecute('buy',Number(instantBuy.dataset.instantBuy));
      const instantSell=e.target.closest('[data-instant-sell]'); if(instantSell) instantExecute('sell',Number(instantSell.dataset.instantSell));
      if (e.target.closest('#lt-strategy-add')) { const m=$('lt-strategy-add-menu'); m.hidden=!m.hidden; $('lt-strategy-add').setAttribute('aria-expanded',String(!m.hidden)); }
      const addRule=e.target.closest('[data-strategy-add]'); if(addRule){S.strategyRules=S.strategyRules||{};S.strategyRules[addRule.dataset.strategyAdd]=true;renderStrategyRules();$('lt-strategy-add-menu').hidden=true;$('lt-strategy-add').setAttribute('aria-expanded','false');}
      const removeRule=e.target.closest('[data-strategy-remove]'); if(removeRule){S.strategyRules=S.strategyRules||{};S.strategyRules[removeRule.dataset.strategyRemove]=false;renderStrategyRules();}
      if (e.target.id === 'lt-strategy-save') saveStrategy();
      if (e.target.id === 'lt-strategy-reset') resetStrategy();
    });
    const modeSelect = $('lt-chart-mode'); if (modeSelect) modeSelect.addEventListener('change', () => { CH.mode = modeSelect.value; renderLightweightChart(); });
    ['t-amt', 't-slip', 't-prio'].forEach(id => $(id).addEventListener('input', queueQuote));
  }

  function drawHead() {
    const p = S.p, mc = +p.marketCap || +p.fdv || 0, img = (p.info?.imageUrl || '').startsWith('https://') ? p.info.imageUrl : '';
    const au = x => (x === null || x === undefined) ? t('Revoked') : t('ACTIVE');
    const it = (l, v) => `<div class="hi"><span>${E(t(l))}</span><b>${E(v)}</b></div>`;
    const safeLink = raw => { try { const u=new URL(raw); return ['https:','http:'].includes(u.protocol) ? u.href : ''; } catch (_) { return ''; } };
    const socialItems=[];
    for (const site of (Array.isArray(p.info?.websites)?p.info.websites:[])) { const url=safeLink(site?.url); if(url) socialItems.push({kind:'web',label:'Website',url}); }
    for (const social of (Array.isArray(p.info?.socials)?p.info.socials:[])) { const url=safeLink(social?.url); if(!url) continue; const type=String(social?.type||'social').toLowerCase(); const kind=type.includes('twitter')||type==='x'?'x':type.includes('telegram')?'telegram':type.includes('discord')?'discord':'social'; if(!socialItems.some(x=>x.url===url)) socialItems.push({kind,label:kind==='x'?'X / Twitter':kind==='telegram'?'Telegram':kind==='discord'?'Discord':'Social',url}); }
    const socialHtml=socialItems.length?`<div class="tk-social-links">${socialItems.map(x=>`<a class="tk-social ${x.kind}" href="${E(x.url)}" target="_blank" rel="noopener noreferrer" title="${E(x.label)}">${x.kind==='web'?'↗':x.kind==='x'?'𝕏':x.kind==='telegram'?'➤':x.kind==='discord'?'◈':'◎'} <span>${E(x.label)}</span></a>`).join('')}</div>`:'';
    $('tk-head').innerHTML = `<div class="hid">${img ? `<img src="${E(img)}" alt="" referrerpolicy="no-referrer">` : ''}<div><b class="sym">${E(p.baseToken.symbol)}</b> <span class="mut">${E(p.baseToken.name || '')}</span>${socialHtml}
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
      const pos=getPosition(), current=Number(S.p?.priceUsd||0), pnl=pos?.entryPrice?((current/pos.entryPrice)-1)*100:null; el.innerHTML = !T.wallet ? t('Connect wallet to see your position.') : `<div>${t('Holding')}: <b>${fmtUnits(S.bal, S.dec)} ${sym}</b> ≈ $${T.fmt(Number(fmtUnits(S.bal, S.dec)) * current)}</div>${pos?`<div class="lt-position-summary"><span>Entry $${T.fmtPrice(pos.entryPrice)}</span><span>Now $${T.fmtPrice(current)}</span><b class="${pnl>=0?'text-green':'text-red'}">PnL ${pnl>=0?'+':''}${pnl?.toFixed(2)}%</b><small>Peak $${T.fmtPrice(pos.peakPrice||pos.entryPrice)} · ${pos.closed?'Closed / sold':'Open position'}</small></div>`:'<small class="mut">No recorded Longtrade BUY entry for this token yet.</small>'}`;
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
    const sellRaw = !buy ? amountRaw() : 0n;
    // One-click UI: no extra in-page confirm. The connected wallet still signs each transaction.
    S.busy = true; updateUI(); setMsg(t('Preparing transaction…'));
    try {
      const w = T.wallet, p = sendSwap(S.quote, parseFloat($('t-prio').value) || 0.001);
      setMsg(t('Waiting for wallet approval…'));
      const sig = await p;
      $('t-msg').innerHTML = `${t('Sent')}: <a href="https://solscan.io/tx/${E(sig)}" target="_blank" rel="noopener">${E(sig.slice(0, 10))}…</a>`; $('t-msg').className = 'msg ok';
      if (buy && S.p?.priceUsd) { const old=getPosition(); const pos=old&&!old.closed?{...old,entryPrice:Number(S.p.priceUsd),peakPrice:Math.max(Number(old.peakPrice||0),Number(S.p.priceUsd)),lastBuyAt:Date.now(),entrySol:String(Number(old.entrySol||0)+Number($('t-amt').value)),bought:true}:{entryPrice:Number(S.p.priceUsd),openedAt:Date.now(),entrySol:$('t-amt').value,peakPrice:Number(S.p.priceUsd),bought:true}; try{localStorage.setItem(positionKey(w.addr,S.addr),JSON.stringify(pos));}catch{} }
      if(!buy){const pos=getPosition();if(pos){pos.lastManualSellAt=Date.now();pos.lastManualSellRaw=sellRaw.toString();if(sellRaw>=S.bal)pos.closed=true;savePosition(pos);}}
      setTimeout(() => { loadBal(); if (w.refresh) w.refresh(); drawPane(); }, 4000);
    } catch (e) { setMsg(e.message || t('Transaction cancelled'), 'err'); }
    S.busy = false; updateUI();
  }

  async function instantExecute(side, value) {
    if (!T.wallet) { document.querySelector('.btn-wallet')?.click(); setMsg('Connect wallet before Instant Trade.','err'); return; }
    setSide(side);
    if (side === 'buy') $('t-amt').value=String(value);
    else { if(S.bal<=0n){setMsg('No token balance available to sell.','err');return;} $('t-amt').value=fmtUnits(S.bal*BigInt(value)/100n,S.dec); }
    $('lt-instant-popup').hidden=true; $('lt-instant-trigger').setAttribute('aria-expanded','false');
    setQ('Preparing Instant Trade quote…');
    await doQuote();
    if(S.quote) await execute();
  }

  function renderStrategyRules(){
    const rules=S.strategyRules||{};
    document.querySelectorAll('#lt-advanced-strategy [data-rule]').forEach(el=>{el.hidden=!rules[el.dataset.rule];});
    const active=Object.keys(rules).filter(k=>rules[k]);
    const add=$('lt-strategy-add'); if(add) add.innerHTML=`＋ Add${active.length?` (${active.length})`:''} <span>▾</span>`;
  }

  function readStrategy() {
    const n = id => Number($(id)?.value);
    return { enabled:!!$('lt-strategy-enabled')?.checked, rules:{...(S.strategyRules||{})}, tp:n('lt-tp'), tpSell:n('lt-tp-sell'), sl:n('lt-sl'), tssActivate:n('lt-tss-activate'), tssDistance:n('lt-tss-distance'), stopSell:n('lt-stop-action'), updatedAt:Date.now() };
  }
  function strategyStatus(message, cls='') { const el=$('lt-strategy-status'); if(el){el.textContent=message;el.className='lt-strategy-status '+cls;} }
  function loadStrategy() {
    if(!S.addr) return;
    let v=null; try{v=JSON.parse(localStorage.getItem(strategyKey(S.addr))||'null');}catch{}
    if(!v) return;
    $('lt-strategy-enabled').checked=!!v.enabled; S.strategyRules=v.rules||{tp:true,sl:true,tss:true}; renderStrategyRules();
    for(const [id,key] of [['lt-tp','tp'],['lt-tp-sell','tpSell'],['lt-sl','sl'],['lt-tss-activate','tssActivate'],['lt-tss-distance','tssDistance'],['lt-stop-action','stopSell']]) if(v[key]!==undefined) $(id).value=v[key];
    strategyStatus(v.enabled?'Strategy armed for this token':'Strategy saved but disabled',v.enabled?'armed':'');
  }
  function saveStrategy() {
    if(!S.addr) return;
    const v=readStrategy();
    const r=v.rules||{}; if(!Object.values(r).some(Boolean)){strategyStatus('Add at least one rule before saving.','err');return;}
    if((r.tp&&(!Number.isFinite(v.tp)||v.tp<=0||!Number.isFinite(v.tpSell)||v.tpSell<1||v.tpSell>100)) || (r.sl&&(!Number.isFinite(v.sl)||v.sl<=0||v.sl>=100||!Number.isFinite(v.stopSell))) || (r.tss&&(!Number.isFinite(v.tssActivate)||v.tssActivate<=0||!Number.isFinite(v.tssDistance)||v.tssDistance<=0||v.tssDistance>=100))) { strategyStatus('Invalid active rule values. Check the limits.','err'); return; }
    try{localStorage.setItem(strategyKey(S.addr),JSON.stringify(v));}catch{strategyStatus('Could not save strategy in this browser.','err');return;}
    strategyStatus(v.enabled?'Strategy saved and ARMED: '+Object.keys(r).filter(k=>r[k]).join(', ').toUpperCase()+'. Page must stay open; the configured signer is used for triggered SELL.':'Strategy saved but disabled.',v.enabled?'armed':'');
  }
  function resetStrategy(){ try{localStorage.removeItem(strategyKey(S.addr));}catch{} $('lt-strategy-enabled').checked=false; S.strategyRules={}; renderStrategyRules(); strategyStatus('Strategy reset.'); }
  function getPosition(){try{return JSON.parse(localStorage.getItem(positionKey(T.wallet?.addr||'',S.addr))||'null');}catch{return null;}}
  function savePosition(v){try{localStorage.setItem(positionKey(T.wallet?.addr||'',S.addr),JSON.stringify(v));}catch{}}
  async function strategySell(percent, reason) {
    if(S.strategyBusy || !T.wallet || S.bal<=0n) return;
    S.strategyBusy=true; strategyStatus(`${reason}: preparing SELL ${percent}%…`,'armed');
    try {
      const raw=S.bal*BigInt(Math.round(percent*100))/10000n;
      if(raw<=0n) throw new Error('Token balance is too small for this sell amount.');
      const bps=Math.round(Number($('t-slip').value)*100);
      const qt=await jupQuote(S.addr,T.WSOL,raw,bps);
      const sig=await sendSwap(qt,Number($('t-prio').value)||0.001);
      strategyStatus(`${reason}: transaction sent. Wallet signature: ${sig.slice(0,10)}…`,'armed');
      const pos=getPosition(); if(pos){pos.lastTrigger=reason;pos.lastSignature=sig;pos.lastTriggerAt=Date.now();pos.lastAttemptAt=Date.now();if(reason.startsWith('Take Profit'))pos.tpHit=true;if(reason.startsWith('Stop Loss'))pos.slHit=true;if(reason.startsWith('Trailing Stop'))pos.tssHit=true;if(percent>=99.99)pos.closed=true;savePosition(pos);}
      setTimeout(()=>{loadBal();drawPane();},3500);
    } catch(e){const pos=getPosition();if(pos){pos.lastAttemptAt=Date.now();savePosition(pos);}strategyStatus(`${reason} triggered but SELL was not completed: ${e.message}`,'err');}
    finally{S.strategyBusy=false;}
  }
  async function monitorStrategy(){
    if(!S.addr || !T.wallet || S.strategyBusy) return;
    const cfg=readStrategy(); if(!cfg.enabled) return;
    const pos=getPosition(); if(!pos || pos.closed || !pos.entryPrice || !S.p?.priceUsd || S.bal<=0n) {strategyStatus('Waiting for a recorded BUY position and live price.');return;}
    if(pos.lastAttemptAt && Date.now()-pos.lastAttemptAt<30000){strategyStatus('Waiting 30 seconds before retrying the last strategy trigger.');return;}
    const price=Number(S.p.priceUsd), pnl=(price/pos.entryPrice-1)*100;
    pos.peakPrice=Math.max(Number(pos.peakPrice||pos.entryPrice),price); savePosition(pos);
    if(cfg.rules?.tp && !pos.tpHit && pnl>=cfg.tp){await strategySell(cfg.tpSell,`Take Profit +${pnl.toFixed(2)}%`);return;}
    if(cfg.rules?.sl && !pos.slHit && pnl<=-cfg.sl){await strategySell(cfg.stopSell,`Stop Loss ${pnl.toFixed(2)}%`);return;}
    if(cfg.rules?.tss && !pos.tssHit && pnl>=cfg.tssActivate && price<=pos.peakPrice*(1-cfg.tssDistance/100)){await strategySell(cfg.stopSell,`Trailing Stop ${pnl.toFixed(2)}%`);return;}
    strategyStatus(`ARMED · PnL ${pnl>=0?'+':''}${pnl.toFixed(2)}% · peak $${pos.peakPrice.toPrecision(6)} · monitoring while page is open.`,'armed');
  }
  async function tick() {
    if (!S.addr) return; ticks++;
    const n = T.state.pairs.get(S.addr);
    if (n) S.p = n; else if (ticks % 2 === 0) { const p = await fetchPair(S.addr); if (p && S.addr) S.p = p; }
    if (!S.p) return;
    drawHead(); drawStats();
    if (ticks % 3 === 0 && S.tab === 'trades') loadTrades(); if (ticks % 2 === 0 && ['top-wallets','early-wallets'].includes(S.tab)) loadPoolTx();
  }
  const TIMEFRAMES = [
    {key:'1s',label:'1s',tf:'second',agg:1},{key:'3s',label:'3s',tf:'second',agg:3},{key:'5s',label:'5s',tf:'second',agg:5},{key:'15s',label:'15s',tf:'second',agg:15},{key:'30s',label:'30s',tf:'second',agg:30},
    {key:'1m',label:'1m',tf:'minute',agg:1},{key:'3m',label:'3m',tf:'minute',agg:3},{key:'5m',label:'5m',tf:'minute',agg:5},{key:'15m',label:'15m',tf:'minute',agg:15},{key:'30m',label:'30m',tf:'minute',agg:30},
    {key:'1h',label:'1H',tf:'hour',agg:1},{key:'4h',label:'4H',tf:'hour',agg:4},{key:'12h',label:'12H',tf:'hour',agg:12},{key:'1d',label:'1D',tf:'day',agg:1}
  ];
  CH.activeTf = '1m';
  function drawTimeMenu() {
    const pop=$('lt-time-popup'); if(!pop) return;
    const selected=CH.selectedTfs.map(k=>TIMEFRAMES.find(x=>x.key===k)).filter(Boolean);
    const available=TIMEFRAMES.filter(x=>!CH.selectedTfs.includes(x.key));
    const grid=(items,selectedMode)=>items.map(x=>selectedMode
      ? `<div class="lt-time-chip"><button type="button" data-tf-pick="${x.key}" class="${CH.activeTf===x.key?'active':''}">${x.label}</button><button type="button" data-tf-remove="${x.key}" aria-label="Remove ${x.label}" title="Remove">×</button></div>`
      : `<button type="button" class="lt-time-option" data-tf-add="${x.key}">${x.label}</button>`).join('');
    pop.innerHTML=`<div class="lt-time-head"><b>Time interval</b><button type="button" id="lt-time-close">×</button></div><div class="lt-time-label">Selected <span>Edit</span></div><div class="lt-time-grid selected">${grid(selected,true)}</div><div class="lt-time-label">Selectable</div><div class="lt-time-grid">${grid(available,false)}</div>`;
    pop.querySelector('#lt-time-close')?.addEventListener('click',()=>{pop.hidden=true;$('lt-time-trigger')?.setAttribute('aria-expanded','false');});
  }

  function drawStyleMenu() {
    const pop=$('lt-style-popup'); if(!pop) return;
    const styles=[['bars','Bars'],['candles','Candles'],['hollow','Hollow candles'],['hlc','HLC bars'],['line','Line'],['line-markers','Line with markers'],['step-line','Step line']];
    pop.innerHTML=`<div class="lt-style-head">Chart style</div>${styles.map(([k,l])=>`<button type="button" class="lt-style-choice ${CH.type===k?'active':''}" data-style-pick="${k}" data-style-label="${l}"><span>${l}</span><b>${CH.type===k?'✓':''}</b></button>`).join('')}`;
  }
  function drawChartMenu() {
    const pop = $('lt-chart-popup'); if (!pop) return;
    if (!CH.menu) { pop.hidden = true; pop.innerHTML = ''; return; }
    pop.hidden = false;
    const lineItems=[
      ['Average Buy Line','buy',!!CH.overlays.buy,'Trade history required'],['Average Sell Line','sell',!!CH.overlays.sell,'Trade history required'],
      ['Individual Fills','fills',!!CH.overlays.fills,'Wallet fill events required'],['Top Holder Buy Line','holder-buy',!!CH.overlays['holder-buy'],'Holder trade feed required'],
      ['Top Holder Sell Line','holder-sell',!!CH.overlays['holder-sell'],'Holder trade feed required'],['Price Alerts','alerts',!!CH.overlays.alerts,'Alert data required'],
      ['Migration Line','migration',!!CH.overlays.migration,'Migration event data required'],['ATH Line','ath',!!CH.overlays.ath,'Loaded candle history'],
      ['Top KOL Lines','kol',!!CH.overlays.kol,'KOL wallet feed required'],['Top Tracked Lines','tracked',!!CH.overlays.tracked,'Tracked wallet feed required'],['Lobby Lines','lobby',!!CH.overlays.lobby,'Lobby event feed required']
    ];
    const markers=['Migration','DEX Paid','My Trades','Dev Trades','Dev Transfers','Dev Burns','Tracked Trades','Sniper Trades','KOL Trades','FOMO Trades','Pump Trades','X Mentions','Lobby Trades','Alert Bubbles','Callout Bubbles','GMGN Callout Bubbles','FOMO Thesis Bubbles','PUMP Callout Bubbles','Fee Claim Events','Boost Trades'];
    const toggle=(label,key,active,note='')=>`<button type="button" class="lt-switch-row" data-chart-option="${key}" title="${note}"><span>${label}${note?`<small>${note}</small>`:''}</span><i class="lt-switch ${active?'on':''}"></i></button>`;
    const markerCards=markers.map(n=>{const k=n.toLowerCase().replaceAll(' ','-');return `<button type="button" class="lt-marker-card ${CH.markers?.[k]?'active':''}" data-chart-option="marker:${k}" title="${n}: shown only when event feed supplies matching data"><span class="lt-marker-dot">${n==='Migration'?'M':n==='DEX Paid'?'D':n.includes('Dev')?'DB':n.includes('Sniper')?'S':n.includes('Pump')?'P':n.includes('Callout')?'C':'•'}</span><b>${n}</b></button>`;}).join('');
    pop.innerHTML=`<div class="lt-display-head"><b>Display</b><button type="button" data-display-close aria-label="Close">×</button></div>
      <div class="lt-display-columns"><section class="lt-display-column"><h4>Lines</h4>${lineItems.map(([l,k,a,n])=>toggle(l,'overlay:'+k,a,n)).join('')}${toggle('Last Price Line','overlay:last',!!CH.overlays.last)}</section>
      <section class="lt-display-column"><h4>Markers</h4><div class="lt-marker-grid">${markerCards}</div></section></div>
      <section class="lt-indicator-strip"><h4>Indicators</h4>${toggle('SMA 20','indicator:sma20',CH.indicators.sma20,'Simple Moving Average')}${toggle('EMA 20','indicator:ema20',CH.indicators.ema20,'Exponential Moving Average')}</section>
      <div class="lt-display-foot">Event markers appear only when matching on-chain/indexer events are available.</div>`;
    pop.querySelector('[data-display-close]')?.addEventListener('click',()=>{CH.menu='';drawChartMenu();});
    pop.querySelectorAll('[data-chart-option]').forEach(b=>b.onclick=()=>{const k=b.dataset.chartOption;if(k.startsWith('indicator:'))CH.indicators[k.split(':')[1]]=!CH.indicators[k.split(':')[1]];else if(k.startsWith('overlay:'))CH.overlays[k.split(':')[1]]=!CH.overlays[k.split(':')[1]];else if(k.startsWith('marker:')){CH.markers=CH.markers||{};CH.markers[k.split(':')[1]]=!CH.markers[k.split(':')[1]];}drawChartMenu();renderLightweightChart();});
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
      CH.poolCandidates = (j?.data || []).slice().sort((a,b) => Number(b?.attributes?.reserve_in_usd || 0)-Number(a?.attributes?.reserve_in_usd || 0)).map(x => x?.attributes?.address || x?.attributes?.pool_address || (x?.id || '').replace(/^solana_/, '')).filter(Boolean);
    } catch (_) { /* use the pair address supplied by the market feed */ }
    return CH.poolCandidates;
  }
  async function loadCandles() {
    if (!S.p?.pairAddress) return;
    if (CH.tf === 'second') { const st = $('lt-chart-status'); if (st) st.textContent = `${CH.agg}s selected · live second candles require decoded swap events; indexed minute candles remain available`; return; }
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
      renderLightweightChart();
    } catch (e) { if (requestId === CH.request) { CH.error = e.message; if (status) status.textContent = `OHLC unavailable · indexer source · ${e.message} · RPC candle decoder not yet implemented`; renderLightweightChart(); } }
    finally { CH.loading = false; if (CH.pending) { CH.pending = false; loadCandles(); } }
  }
  function initNativeChart() {
    const host = $('lt-chart-view');
    if (!host || CH.chart || !window.LightweightCharts) return;
    const L = window.LightweightCharts;
    CH.chart = L.createChart(host, {
      width: Math.max(320, host.clientWidth), height: Math.max(260, host.clientHeight || 360),
      layout: { background: { color: '#080d17' }, textColor: '#8b9bb3', fontFamily: 'Arial, sans-serif' },
      grid: { vertLines: { color: '#131d2c' }, horzLines: { color: '#182233' } },
      crosshair: { mode: L.CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#263448', scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderColor: '#263448', timeVisible: true, secondsVisible: false, rightOffset: 4 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true }
    });
    CH.candleSeries = CH.chart.addCandlestickSeries({ upColor: '#17c99a', downColor: '#f04f68', borderUpColor: '#17c99a', borderDownColor: '#f04f68', wickUpColor: '#17c99a', wickDownColor: '#f04f68', priceLineVisible: true, lastValueVisible: true });
    CH.volumeSeries = CH.chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
    CH.volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    if (window.ResizeObserver) {
      CH.resizeObserver = new ResizeObserver(entries => { const r = entries[0]?.contentRect; if (r && CH.chart) CH.chart.applyOptions({ width: Math.max(320, r.width), height: Math.max(240, r.height) }); });
      CH.resizeObserver.observe(host);
    }
    CH.chart.subscribeCrosshairMove(param => {
      const status = $('lt-chart-status'); if (!status || !param?.time) return;
      const candle = param.seriesData.get(CH.candleSeries);
      if (candle) status.textContent = `O ${fmtChart(candle.open)}  H ${fmtChart(candle.high)}  L ${fmtChart(candle.low)}  C ${fmtChart(candle.close)} · ${new Date(Number(param.time)*1000).toLocaleString()}`;
    });
  }
  function fmtChart(v) { return Number(v).toPrecision(6); }
  function chartMultiplier() {
    if (CH.mode !== 'marketcap') return 1;
    const price = Number(S.p?.priceUsd || S.p?.price?.usd || 0), cap = Number(S.p?.marketCap || S.p?.fdv || 0);
    return price > 0 && cap > 0 ? cap / price : 0;
  }
  function renderLightweightChart() {
    const host = $('lt-chart-view'); if (!host) return;
    if (!window.LightweightCharts) { host.innerHTML = '<div class="lt-chart-fallback">Chart library did not load. Check your internet connection and CDN access.</div>'; return; }
    initNativeChart(); if (!CH.chart || !CH.candleSeries || !CH.volumeSeries) return;
    const mult = chartMultiplier();
    if (CH.mode === 'marketcap' && !mult) { CH.candleSeries.setData([]); CH.volumeSeries.setData([]); const st = $('lt-chart-status'); if (st) st.textContent = 'Market Cap unavailable · market cap / price reference not verified'; return; }
    const candles = (CH.candles || []).map(c => ({ time: c.time, open: c.open*mult, high: c.high*mult, low: c.low*mult, close: c.close*mult })).filter(c => c.time && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
    const L=window.LightweightCharts;
    const wantLine=['line','line-markers','step-line'].includes(CH.type);
    const wantBars=['bars','hlc'].includes(CH.type);
    const seriesKind=wantLine?'line':wantBars?'bar':'candle';
    if (CH.activeSeriesKind!==seriesKind || CH.activeChartType!==CH.type || !CH.candleSeries) {
      if (CH.candleSeries) { try{CH.chart.removeSeries(CH.candleSeries);}catch(_){} }
      CH.candleSeries = seriesKind==='line'
        ? CH.chart.addLineSeries({color:'#24c7a0',lineWidth:2,priceLineVisible:true,lastValueVisible:true,lineType:CH.type==='step-line'?(L.LineType?.WithSteps ?? 1):(L.LineType?.Simple ?? 0)})
        : seriesKind==='bar'
          ? CH.chart.addBarSeries({upColor:'#17c99a',downColor:'#f04f68',openVisible:CH.type!=='hlc',thinBars:false,priceLineVisible:true,lastValueVisible:true})
          : CH.chart.addCandlestickSeries({upColor:CH.type==='hollow'?'rgba(0,0,0,0)':'#17c99a',downColor:'#f04f68',borderUpColor:'#17c99a',borderDownColor:'#f04f68',wickUpColor:'#17c99a',wickDownColor:'#f04f68',priceLineVisible:true,lastValueVisible:true});
      CH.activeSeriesKind=seriesKind; CH.activeChartType=CH.type; CH.athLine=null;
    }
    if (wantLine) {
      CH.candleSeries.applyOptions({lineType:CH.type==='step-line'?(L.LineType?.WithSteps ?? 1):(L.LineType?.Simple ?? 0)});
      CH.candleSeries.setData(candles.map(c=>({time:c.time,value:c.close})));
      if (CH.type==='line-markers' && CH.candleSeries.setMarkers) CH.candleSeries.setMarkers(candles.filter((_,i)=>i%12===0).map(c=>({time:c.time,position:'aboveBar',color:'#38bdf8',shape:'circle',text:''})));
      else if (CH.candleSeries.setMarkers) CH.candleSeries.setMarkers([]);
    } else {
      const barData=candles.map(c=>({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close}));
      CH.candleSeries.setData(barData);
    }
    CH.candleSeries.applyOptions({priceLineVisible:!!CH.overlays.last});
    const closes = candles.map(c=>c.close);
    const drawIndicator=(key,period,color,exponential)=>{
      const prop=key==='sma20'?'smaSeries':'emaSeries';
      if (!CH.indicators[key]) { if(CH[prop]){CH.chart.removeSeries(CH[prop]);CH[prop]=null;} return; }
      if(!CH[prop]) CH[prop]=CH.chart.addLineSeries({color,lineWidth:2,priceLineVisible:false,lastValueVisible:false});
      const vals=movingAverage(closes,period,exponential);
      CH[prop].setData(candles.map((c,i)=>({time:c.time,value:vals[i]})).filter(x=>Number.isFinite(x.value)));
    };
    drawIndicator('sma20',20,'#eab308',false); drawIndicator('ema20',20,'#60a5fa',true);
    CH.volumeSeries.setData((CH.candles || []).map(c => ({ time: c.time, value: Number(c.volume || 0), color: c.close >= c.open ? 'rgba(23,201,154,.35)' : 'rgba(240,79,104,.35)' })).filter(v => v.time));
    if (candles.length) {
      CH.ath = Math.max(...candles.map(c => c.high));
      if (CH.overlays.ath && !CH.athLine) CH.athLine = CH.candleSeries.createPriceLine({ price: CH.ath, color: '#f5c451', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'ATH (loaded)' });
      else if (CH.athLine) CH.athLine.applyOptions({ price: CH.ath });
      if (!CH.overlays.ath && CH.athLine) { CH.candleSeries.removePriceLine(CH.athLine); CH.athLine = null; }
      if (!CH.hasFit) { CH.chart.timeScale().fitContent(); CH.hasFit = true; }
    }
    const status = $('lt-chart-status'); if (status && candles.length) status.textContent = `Candlestick · ${CH.mode === 'marketcap' ? 'Market Cap (estimated from current cap/price ratio)' : 'Price USD'} · GeckoTerminal indexed OHLC · ${candles.length} candles · refreshed ${new Date().toLocaleTimeString()}`;
  }

  async function open(addr) {
    build();
    if (S.addr !== addr) {
      Object.assign(S, { addr, p: T.state.pairs.get(addr) || null, side: 'buy', dec: 6, bal: 0n, mint: null, quote: null, busy: false, data: {}, strategyRules:{} });
      $('t-amt').value = ''; setMsg(''); setSide('buy');
    }
    if (!S.p) { $('tk-head').textContent = t('Loading…'); const p = await fetchPair(addr); if (S.addr !== addr) return; S.p = p; if (!p) { $('tk-head').textContent = t('Token not found'); return; } }
    setSide(S.side);
    CH.candles = []; CH.error = ''; CH.offset = 0; CH.zoom = 90; CH.cross = null; CH.menu = ''; CH.ath = null; drawChartMenu(); CH.chart?.remove(); CH.chart = CH.candleSeries = CH.volumeSeries = null; CH.athLine = null; CH.hasFit = false; initNativeChart(); loadCandles(); clearInterval(chartPoll); chartPoll = setInterval(loadCandles, 5000);
    drawHead(); drawStats(); drawPane(); updateUI(); loadStrategy(); renderStrategyRules(); clearInterval(strategyTimer); strategyTimer=setInterval(monitorStrategy,5000);
    loadMint(addr); loadBal(); loadTrades(); if (S.tab === 'holders') loadHolders(); if (['top-wallets','early-wallets'].includes(S.tab)) loadPoolTx();
    clearInterval(poll); ticks = 0; poll = setInterval(tick, 5000);
  }
  function close() { clearInterval(poll); clearInterval(chartPoll); clearInterval(strategyTimer); S.addr = null; }

  window.TOKEN = { open, close };
  window.addEventListener('wallet-connected', () => { if (S.addr) loadBal(); });
  window.addEventListener('langchange', () => { const a = S.addr, el = $('view-token'); el.dataset.built = ''; el.innerHTML = ''; if (a) { S.addr = null; open(a); } });
})();
