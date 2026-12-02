(() => {
  // Bahasa dasar: English. Tambah bahasa baru dengan menambah objek di DICT (kunci = teks English).
  const ID = {
    'Discover': 'Discover', 'Pulse': 'Pulse', 'Trackers': 'Pelacak', 'Perpetuals': 'Perpetual', 'Predictions': 'Prediksi', 'Portfolio': 'Portofolio',
    'New Pairs': 'Pair Baru', 'Live': 'Langsung', 'Final Stretch': 'Tahap Akhir', 'Almost Graduated': 'Hampir Lulus', 'Migrated': 'Termigrasi',
    'Search ticker': 'Cari ticker', 'Search ticker, address...': 'Cari ticker, alamat...', 'Feed': 'Feed', 'Connecting…': 'Menghubungkan…',
    'Transactions 24h': 'Transaksi 24 jam', 'Click to copy address': 'Klik untuk menyalin alamat', 'Copied ✓': 'Disalin ✓',
    'Failed to load data': 'Gagal memuat data', 'No matching tokens.': 'Tidak ada token yang cocok.', 'Loading mainnet data…': 'Memuat data mainnet…',
    'Disconnected': 'Terputus', 's ago': 'dtk lalu', 'bonded': 'bonded', 'Loading…': 'Memuat…', 'Coming soon': 'Segera hadir',
    'Top': 'Teratas', 'Trending': 'Tren', 'Callouts': 'Callouts', 'Streamers': 'Streamer', 'Quick Buy': 'Beli Cepat',
    'Pair Info': 'Info Pair', 'Market Cap': 'Market Cap', 'Liquidity': 'Likuiditas', 'Volume': 'Volume', 'TXNS': 'Transaksi', 'Action': 'Aksi', 'Buy': 'Beli', 'Sell': 'Jual',
    'Price': 'Harga', 'Volume 24h': 'Volume 24j', 'Mint / Freeze': 'Mint / Freeze', 'Revoked': 'Dicabut', 'ACTIVE': 'AKTIF',
    '1h Vol': 'Vol 1j', 'Buys': 'Beli', 'Sells': 'Jual', '1h Change': 'Perubahan 1j', 'Market': 'Market', 'Limit': 'Limit', 'Adv.': 'Lanjut',
    'Amount': 'Jumlah', 'Slippage %': 'Slippage %', 'Priority (SOL)': 'Prioritas (SOL)', 'Trades': 'Transaksi', 'Positions': 'Posisi', 'Holders': 'Pemegang',
    'Recent transactions on this pair': 'Transaksi terbaru pada pair ini', 'Time': 'Waktu', 'Status': 'Status', 'OK': 'Berhasil', 'Failed': 'Gagal', 'No transactions found.': 'Tidak ada transaksi.',
    'Holding': 'Kepemilikan', 'Connect wallet to see your position.': 'Hubungkan wallet untuk melihat posisi Anda.', 'Top token accounts': 'Akun token teratas', 'Account': 'Akun', '% Supply': '% Suplai', 'Balance': 'Saldo',
    'Enter an amount to get a quote.': 'Masukkan jumlah untuk melihat quote.', 'Fetching quote…': 'Mengambil quote…', 'Quote failed': 'Quote gagal', 'No route found': 'Rute tidak ditemukan',
    'Amount exceeds token balance.': 'Jumlah melebihi saldo token.', 'Slippage must be 0.01–50%.': 'Slippage harus 0.01–50%.', 'Priority fee must be 0–0.1 SOL.': 'Biaya prioritas harus 0–0.1 SOL.',
    'impact': 'dampak harga', 'min': 'min', 'Token not found': 'Token tidak ditemukan', 'Connect wallet': 'Hubungkan wallet', 'On-chain transactions cannot be undone.': 'Transaksi on-chain tidak dapat dibatalkan.',
    'Preparing transaction…': 'Menyiapkan transaksi…', 'Waiting for wallet approval…': 'Menunggu persetujuan di wallet…', 'Sent': 'Terkirim', 'Transaction cancelled': 'Transaksi dibatalkan',
    'Failed to build transaction': 'Gagal membuat transaksi', 'web3.js not loaded (check CDN)': 'web3.js belum termuat (cek CDN)', 'High-risk memecoins: you can lose everything.': 'Memecoin berisiko tinggi: Anda bisa kehilangan seluruh dana.', 'Enter an amount': 'Masukkan jumlah',
    'Wallet address': 'Alamat wallet', 'Label (optional)': 'Label (opsional)', 'Add': 'Tambah', 'Remove': 'Hapus', 'Invalid wallet address.': 'Alamat wallet tidak valid.', 'Wallet already added.': 'Wallet sudah ditambahkan.',
    'No wallets yet. Add an address to track its balance and latest transactions.': 'Belum ada wallet. Tambahkan alamat untuk memantau saldo dan transaksi terbaru.', 'Failed to fetch data (RPC).': 'Gagal mengambil data (RPC).', 'No transactions yet.': 'Belum ada transaksi.', 'failed': 'gagal',
    'Connect your Phantom wallet to see your portfolio.': 'Hubungkan wallet Phantom untuk melihat portofolio.', 'Total value': 'Total nilai', 'Token': 'Token', 'Tokens': 'Token', 'Value': 'Nilai', 'No SPL tokens in this wallet.': 'Tidak ada token SPL di wallet ini.',
    'Failed to load portfolio (RPC). Try again or change RPC_URL.': 'Gagal memuat portofolio (RPC). Coba lagi atau ganti RPC_URL.',
    'spot on Solana': 'spot di Solana', '24h': '24j', 'Failed to load reference prices.': 'Gagal memuat harga referensi.',
    'Prices above are spot prices on Solana, shown for reference. Perpetuals carry high risk (leverage, liquidation) and are executed on the official venues; this terminal does not send perp orders.': 'Harga di atas adalah harga spot di Solana sebagai referensi. Perpetual berisiko tinggi (leverage, likuidasi) dan dieksekusi di venue resmi; terminal ini tidak mengirim order perp.',
    'Predictions is not connected.': 'Predictions belum tersambung.', 'No verified Solana prediction-market API is wired into this module, so no placeholder data is shown. Implement views.predictions in public/js/views.js (or add a server.js endpoint) with your data source.': 'Belum ada API prediction market Solana terverifikasi di modul ini, jadi tidak ada data palsu. Isi views.predictions di public/js/views.js (atau tambah endpoint di server.js) dengan sumber data Anda.',
    'Wallet address copied. Send SOL to:': 'Alamat wallet disalin. Kirim SOL ke:', 'Token not found on DexScreener.': 'Token tidak ditemukan di DexScreener.', 'Deposit': 'Deposit'
  };
  const DICT = { id: ID };
  let lang = 'en';
  try { lang = localStorage.getItem('lt_lang') || 'en'; } catch (e) {}
  if (lang !== 'en' && !DICT[lang]) lang = 'en';
  const t = s => (DICT[lang] && DICT[lang][s]) || s;
  function apply() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    document.documentElement.lang = lang;
  }
  function set(l) {
    lang = (l === 'en' || DICT[l]) ? l : 'en';
    try { localStorage.setItem('lt_lang', lang); } catch (e) {}
    apply(); window.dispatchEvent(new Event('langchange'));
  }
  window.I18N = { t, apply, set };
  document.addEventListener('DOMContentLoaded', () => {
    const sel = document.getElementById('lang');
    if (sel) { sel.value = lang; sel.addEventListener('change', () => set(sel.value)); }
    apply();
  });
})();
