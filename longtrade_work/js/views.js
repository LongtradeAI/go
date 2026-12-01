(() => {
  // Router menu + Discover (gaya Axiom), Trackers, Portfolio, Perpetuals, Predictions
  const T = window.TERM, t = window.I18N.t, E = T.esc, $ = id => document.getElementById(id), qs = s => document.querySelector(s);
  const VIEWS = ['pulse', 'discover', 'trackers', 'perps', 'predictions', 'portfolio', 'token'];
  const EVERY = { discover: 5000, trackers: 30000, perps: 15000, portfolio: 30000 };
  const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, DS = 'https://api.dexscreener.com';
  const views = {}; let cur = 'pulse', timer;
  const best = (a, m) => a.filter(x => x.baseToken?.address === m).sort((x, y) => (y.liquidity?.usd || 0) - (x.liquidity?.usd || 0))[0];
  const usd = n => '$' + T.fmt(n), cls = v => (+v || 0) >= 0 ? 'text-green' : 'text-red';
  window.openDetail = a => { location.hash = '#/token/' + a; };

  // ---------- Discover ----------
  const WIN = [['m5', '5m'], ['h1', '1h'], ['h6', '6h'], ['h24', '24h']];
  const D = { tab: 'top', w: 'h1', qb: '0.1', walletProfile: 'P1' };
  const PROFILE_KEY = 'longtrade_discover_wallet_profile_v1';
  try { D.walletProfile = localStorage.getItem(PROFILE_KEY) || 'P1'; } catch (_) {}
  const vol = (p, w) => p.volume?.[w] ?? p.volume?.h24 ?? 0;
  const txs = (p, w) => { const o = p.txns?.[w] || p.txns?.h24 || {}; return { b: o.buys || 0, s: o.sells || 0 }; };
  const chg = (p, w) => +p.priceChange?.[w] || +p.priceChange?.h24 || 0;
  function dcBuild() {
    const el = $('view-discover'); el.dataset.built = 1;
    const off = `disabled title="${t('Coming soon')}"`;
    el.innerHTML = `<div class="dc-bar"><div class="dc-tabs"><button data-tab="top">${t('Top')}</button><button data-tab="trending">${t('Trending')}</button><button ${off}>${t('Callouts')}</button><button ${off}>${t('Streamers')}</button></div>
      <div class="dc-ctl"><div class="seg">${WIN.map(([k, l]) => `<button data-w="${k}">${l}</button>`).join('')}</div>
      <div class="qb-box"><span class="mut">${t('Quick Buy')}</span><input id="dc-qb" value="${E(D.qb)}" inputmode="decimal"><span>◎</span></div>
      <div class="seg" title="Wallet profile selector (profile switching UI only)">${['P1','P2','P3'].map(l => `<button data-profile="${l}" title="Select ${l}">${l}</button>`).join('')}</div></div></div><div id="dc-profile-note" class="mut" style="padding:6px 16px;"></div><div id="dc-table"></div>`;
    el.addEventListener('click', e => {
      const b = e.target.closest('button'), r = e.target.closest('tr[data-addr]');
      if (b && b.dataset.tab) D.tab = b.dataset.tab;
      else if (b && b.dataset.w) D.w = b.dataset.w;
      else if (b && b.dataset.profile) { D.walletProfile = b.dataset.profile; try { localStorage.setItem(PROFILE_KEY, D.walletProfile); } catch (_) {} dcRender(); return; }
      else if (b && b.dataset.buy) { window.TRADE.quickBuy(b.dataset.buy, D.qb); return; }
      else if (r) { window.openDetail(r.dataset.addr); return; }
      dcRender();
    });
    $('dc-qb').addEventListener('input', e => { D.qb = e.target.value; dcRender(); });
  }
  function dcRender() {
    const el = $('view-discover'); el.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === D.tab));
    el.querySelectorAll('[data-w]').forEach(b => b.classList.toggle('active', b.dataset.w === D.w));
    el.querySelectorAll('[data-profile]').forEach(b => b.classList.toggle('active', b.dataset.profile === D.walletProfile));
    const note = $('dc-profile-note'); if (note) note.textContent = `Selected ${D.walletProfile} · wallet-profile selector only. Wallet profiles are not yet configured in this build; Buy actions still require the currently connected wallet.`;
    const box = $('dc-table'), st = el.scrollTop, w = D.w;
    const trendScore = p => { const x = txs(p, w), activity = x.b + x.s, v = +vol(p, w) || 0, momentum = +chg(p, w) || 0; return activity * 2 + Math.log10(v + 1) * 8 + Math.max(0, momentum) * 1.5; };
    const rows = [...T.state.pairs.values()].filter(p => p.baseToken?.address && p.priceUsd != null && p.liquidity?.usd != null)
      .sort((a, b) => D.tab === 'top' ? (+vol(b, w) || 0) - (+vol(a, w) || 0) : trendScore(b) - trendScore(a)).slice(0, 60);
    box.innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>${t('Pair Info')}</th><th></th><th>${t('Market Cap')}</th><th>${t('Liquidity')}</th><th>${t('Volume')}</th><th>${t('TXNS')}</th><th>${t('Action')}</th></tr></thead><tbody>` +
      rows.map(p => { if(T.ensureLogo) T.ensureLogo(p); const x = txs(p, w), c = chg(p, w), img = T.logoFor ? T.logoFor(p) : (p.info?.imageUrl || p.baseToken?.logoURI || p.baseToken?.logo || ''), initial = E((p.baseToken.symbol || '?')[0]);
        return `<tr data-addr="${E(p.baseToken.address)}"><td><div class="pair">${img ? `<img src="${E(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\'"><div class="ph" style="display:none">${initial}</div>` : `<div class="ph">${initial}</div>`}<div><b>${E(p.baseToken.symbol)}</b> <span class="mut">${E(p.baseToken.name || '')}</span><div class="sub">${p.pairCreatedAt ? T.fmtAge(Date.now() - p.pairCreatedAt) : '-'} · ${E(p.dexId)} · ${T.short(p.baseToken.address)}</div></div></div></td>` +
          `<td><svg class="sp text-${c >= 0 ? 'green' : 'red'}" viewBox="0 0 60 20" preserveAspectRatio="none">${T.spark(p)}</svg></td><td><b>${usd(+p.marketCap || +p.fdv)}</b><div class="${cls(c)}">${T.pct(c)}</div></td><td>${usd(p.liquidity?.usd)}</td><td>${usd(vol(p, w))}</td>` +
          `<td><b>${x.b + x.s}</b><div><span class="text-green">${x.b}</span> / <span class="text-red">${x.s}</span></div></td><td><button class="qbtn" data-buy="${E(p.baseToken.address)}">${t('Buy')} ${E(D.qb || '0')} SOL</button></td></tr>`; }).join('') + '</tbody></table>'
      : `<div class="empty">${t('Waiting for live Solana market data…')}</div>`;
    el.scrollTop = st;
  }
  views.discover = () => { if (!$('view-discover').dataset.built) dcBuild(); dcRender(); };

  // ---------- Trackers ----------
  const LS = 'lt_trackers';
  const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } };
  const save = l => { try { localStorage.setItem(LS, JSON.stringify(l)); } catch (e) {} };
  views.trackers = async () => {
    const el = $('view-trackers');
    if (!el.dataset.built) {
      el.dataset.built = 1;
      el.innerHTML = `<div class="form"><input id="tr-addr" placeholder="${t('Wallet address')}" autocomplete="off"><input id="tr-label" placeholder="${t('Label (optional)')}"><button id="tr-add" class="btn">${t('Add')}</button></div><div id="tr-msg" class="msg err"></div><div id="tr-list"></div>`;
      el.addEventListener('click', e => {
        if (e.target.id === 'tr-add') {
          const a = $('tr-addr').value.trim(), l = load();
          if (!ADDR.test(a)) { $('tr-msg').textContent = t('Invalid wallet address.'); return; }
          if (l.some(w => w.addr === a)) { $('tr-msg').textContent = t('Wallet already added.'); return; }
          $('tr-msg').textContent = ''; l.push({ addr: a, label: $('tr-label').value.trim().slice(0, 30) }); save(l); $('tr-addr').value = ''; $('tr-label').value = ''; views.trackers();
        }
        const rm = e.target.closest('[data-rm]'); if (rm) { save(load().filter(w => w.addr !== rm.dataset.rm)); views.trackers(); }
      });
    }
    const list = load(), box = $('tr-list');
    if (!list.length) { box.innerHTML = `<div class="empty">${t('No wallets yet. Add an address to track its balance and latest transactions.')}</div>`; return; }
    const out = await Promise.all(list.map(async w => { try { const [b, s] = await Promise.all([T.rpc('getBalance', [w.addr]), T.rpc('getSignaturesForAddress', [w.addr, { limit: 5 }])]); return { w, bal: b.result.value / 1e9, sigs: s.result }; } catch (e) { return { w, err: true }; } }));
    if (cur !== 'trackers') return;
    box.innerHTML = out.map(({ w, bal, sigs, err }) => `<div class="wcard"><div style="display:flex;justify-content:space-between"><h3>${E(w.label || T.short(w.addr))} <span class="mono">${T.short(w.addr)}</span></h3><button class="btn ghost" data-rm="${E(w.addr)}">${t('Remove')}</button></div>` +
      (err ? `<div class="msg err">${t('Failed to fetch data (RPC).')}</div>` : `<div class="mono">◎ ${bal.toFixed(4)}${T.state.solUsd ? ' · ' + usd(bal * T.state.solUsd) : ''}</div><ul>${sigs.length ? sigs.map(s => `<li><a href="https://solscan.io/tx/${E(s.signature)}" target="_blank" rel="noopener">${E(s.signature.slice(0, 12))}…</a> · ${s.blockTime ? T.fmtAge(Date.now() - s.blockTime * 1000) : '-'}${s.err ? ` · <span class="text-red">${t('failed')}</span>` : ''}</li>`).join('') : `<li>${t('No transactions yet.')}</li>`}</ul>`) + '</div>').join('');
  };

  // ---------- Portfolio ----------
  views.portfolio = async () => {
    const el = $('view-portfolio'), w = T.wallet;
    if (!w) { el.innerHTML = `<div class="note">${t('Connect your Phantom wallet to see your portfolio.')}<div class="row-actions"><button class="btn" id="pf-conn">${t('Connect wallet')}</button></div></div>`; return; }
    try {
      const progs = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
      const [b, ...ta] = await Promise.all([T.rpc('getBalance', [w.addr]), ...progs.map(p => T.rpc('getTokenAccountsByOwner', [w.addr, { programId: p }, { encoding: 'jsonParsed' }]))]);
      const hold = ta.flatMap(r => r.result.value).map(a => a.account.data.parsed.info).filter(i => +i.tokenAmount.uiAmount > 0).map(i => ({ mint: i.mint, amt: +i.tokenAmount.uiAmount }));
      const px = new Map(), miss = [];
      hold.forEach(h => { const p = T.state.pairs.get(h.mint); p ? px.set(h.mint, +p.priceUsd || 0) : miss.push(h.mint); });
      if (miss.length) { try { const a = await (await fetch(`${DS}/tokens/v1/solana/${miss.slice(0, 30).join(',')}`)).json(); miss.forEach(m => { const p = best(a, m); if (p) px.set(m, +p.priceUsd || 0); }); } catch (e) {} }
      hold.forEach(h => { h.val = h.amt * (px.get(h.mint) || 0); h.sym = T.state.pairs.get(h.mint)?.baseToken.symbol; });
      hold.sort((a, b2) => b2.val - a.val);
      const sol = b.result.value / 1e9, solV = sol * (T.state.solUsd || 0), total = solV + hold.reduce((s, h) => s + h.val, 0);
      if (cur !== 'portfolio') return;
      el.innerHTML = `<div class="tiles"><div class="tile"><span class="mono">${t('Total value')}</span><b>${usd(total)}</b></div><div class="tile"><span class="mono">SOL</span><b>◎ ${sol.toFixed(4)}</b><span class="mono">${usd(solV)}</span></div><div class="tile"><span class="mono">${t('Tokens')}</span><b>${hold.length}</b></div></div>` +
        (hold.length ? `<table class="tbl"><thead><tr><th>${t('Token')}</th><th>${t('Amount')}</th><th>${t('Price')}</th><th>${t('Value')}</th></tr></thead><tbody>${hold.map(h => `<tr data-addr="${E(h.mint)}"><td>${E(h.sym || T.short(h.mint))}</td><td>${T.fmt(h.amt)}</td><td>${px.get(h.mint) ? '$' + T.fmtPrice(px.get(h.mint)) : '-'}</td><td>${usd(h.val)}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${t('No SPL tokens in this wallet.')}</div>`);
    } catch (e) { el.innerHTML = `<div class="empty">${t('Failed to load portfolio (RPC). Try again or change RPC_URL.')}</div>`; }
  };
  $('view-portfolio').addEventListener('click', e => { if (e.target.id === 'pf-conn') qs('.btn-wallet').click(); const r = e.target.closest('tr[data-addr]'); if (r) window.openDetail(r.dataset.addr); });

  // ---------- Perpetuals ----------
  const REF = [['SOL', T.WSOL], ['BTC', '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh'], ['ETH', '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs']];
  views.perps = async () => {
    const el = $('view-perps');
    try {
      const a = await (await fetch(`${DS}/tokens/v1/solana/${REF.map(r => r[1]).join(',')}`)).json();
      if (cur !== 'perps') return;
      el.innerHTML = '<div class="tiles">' + REF.map(([s, m]) => { const p = best(a, m); return `<div class="tile"><span class="mono">${s} · ${t('spot on Solana')}</span><b>${p ? '$' + T.fmtPrice(+p.priceUsd) : '-'}</b><span class="${cls(p?.priceChange?.h24)}">${p ? T.pct(p.priceChange?.h24) + ' ' + t('24h') : ''}</span></div>`; }).join('') + '</div>' +
        `<div class="note">${t('Prices above are spot prices on Solana, shown for reference. Perpetuals carry high risk (leverage, liquidation) and are executed on the official venues; this terminal does not send perp orders.')}<div class="row-actions"><a class="btn" href="https://jup.ag/perps" target="_blank" rel="noopener">Jupiter Perps</a><a class="btn ghost" href="https://app.drift.trade" target="_blank" rel="noopener">Drift</a></div></div>`;
    } catch (e) { el.innerHTML = `<div class="empty">${t('Failed to load reference prices.')}</div>`; }
  };

  // ---------- Predictions ----------
  views.predictions = () => { $('view-predictions').innerHTML = `<div class="note"><b>${t('Predictions is not connected.')}</b><br>${t('No verified Solana prediction-market API is wired into this module, so no placeholder data is shown. Implement views.predictions in public/js/views.js (or add a server.js endpoint) with your data source.')}</div>`; };

  // ---------- Router ----------
  function show() {
    const [n0, arg] = location.hash.replace('#/', '').split('/');
    let name = VIEWS.includes(n0) ? n0 : 'pulse';
    if (name === 'token' && !ADDR.test(arg || '')) name = 'pulse';
    if (cur === 'token' && name !== 'token') window.TOKEN.close();
    cur = name; clearInterval(timer);
    qs('.main-grid').hidden = qs('.sub-header').hidden = name !== 'pulse';
    VIEWS.slice(1).forEach(v => { $('view-' + v).hidden = v !== name; });
    document.querySelectorAll('.nav-links a').forEach(a => a.classList.toggle('active', a.dataset.view === name));
    if (name === 'token') window.TOKEN.open(arg);
    else if (views[name]) { views[name](); if (EVERY[name]) timer = setInterval(views[name], EVERY[name]); }
  }
  window.addEventListener('hashchange', show);
  window.addEventListener('wallet-connected', () => { if (cur === 'portfolio') views.portfolio(); });
  window.addEventListener('langchange', () => { ['discover', 'trackers'].forEach(v => { $('view-' + v).dataset.built = ''; }); if (cur !== 'token') show(); });
  show();

  qs('.search-box input').addEventListener('keydown', e => { const v = e.target.value.trim(); if (e.key === 'Enter' && ADDR.test(v)) window.openDetail(v); });
  qs('.btn-deposit').addEventListener('click', () => {
    if (!T.wallet) { qs('.btn-wallet').click(); return; }
    navigator.clipboard?.writeText(T.wallet.addr); alert(t('Wallet address copied. Send SOL to:') + '\n\n' + T.wallet.addr);
  });
})();
