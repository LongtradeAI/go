# Longtrade AI Terminal

Terminal Solana mainnet: backend Node.js (feed real-time + proxy RPC) dan frontend di `public/`.

## Mulai (Visual Studio Code / terminal)
1. Install Node.js 18+.
2. `npm install`
3. Salin `.env.example` menjadi `.env`. Isi `RPC_URL` dan `SOLANA_WS_URL` dengan endpoint RPC/WebSocket Mainnet dari provider Anda (Helius/QuickNode/Triton). Isi `SOLANA_PROGRAM_IDS` dengan ID program yang ingin dipantau, dipisahkan koma. Tanpa program ID, stream tetap disabled dan status ditampilkan di `/api/health`. Endpoint publik dapat membatasi request.
4. `npm start` (atau F5 di VS Code), lalu buka http://localhost:8080

Tanpa backend, `public/index.html` tetap berjalan (mode standalone via DexScreener + RPC publik), tetapi tanpa stream real-time.

## Arsitektur
    SolanaStreaming WS (new pair, all provider-supported exchanges) ─┐
    Birdeye (new listings, trending, token discovery) ────────────┼→ src/feed.js → server.js ─WebSocket→ browser
    DexScreener (pool/market enrichment) + PumpPortal (launch events) ─┘
    Browser → /rpc (proxy whitelist) → RPC Solana     Browser → Phantom → Jupiter (swap)

## Menu & bahasa
- Bahasa dasar UI: English; pilih bahasa di pojok kanan atas (English / Bahasa Indonesia). Tambah bahasa baru lewat objek `DICT` di `public/js/i18n.js`.
- **Pulse**: 3 kolom (New Pairs, Final Stretch, Migrated), filter P1/P2/P3 (min. likuiditas), pencarian per kolom. New Pairs memakai event create Pump.fun dan token/pair yang ditemukan dari indeks pasar; Final Stretch hanya mengelompokkan event bonding-curve Pump.fun dengan progres perkiraan; Migrated membutuhkan pair DEX terindeks.
- **Discover**: tabel gaya Axiom: tab Top/Trending, filter waktu 5m/1h/6h/24h, Quick Buy dan preset P1/P2/P3, tombol Buy per baris. Callouts dan Streamers belum tersedia (tidak ada sumber data).
- **Halaman token** (klik token mana pun, atau tempel alamat di pencarian atas lalu Enter): header statistik, chart DexScreener, tab Trades/Positions/Holders, panel Buy/Sell via Jupiter (slippage dan priority fee bisa diatur). Limit/Adv. belum tersedia.
- **Trackers**, **Portfolio**, **Perpetuals** (harga referensi + tautan), **Predictions** (belum tersambung): lihat `public/js/views.js`.

## Catatan penting
- Discovery lintas DEX memakai SolanaStreaming `newPairSubscribe` tanpa filter exchange (provider mengirim new pair dari seluruh exchange yang didukungnya), Birdeye untuk listing/trending/token discovery, dan DexScreener untuk enrichment pool/market. PumpPortal tetap sebagai sumber tambahan event Pump.fun.
- Coverage bukan jaminan literal 100% seluruh DEX/pool on-chain. Cakupan live stream mengikuti venue yang didukung provider; provider saat ini mencantumkan Raydium, Pump.fun/PumpSwap, Meteora, Orca, dan launchpad terkait.
- Token baru/trade Pump.fun memakai PumpPortal WebSocket (pihak ketiga), bukan parser transaksi native. Status sumber tersedia di `GET /api/health`.
- Integrasi Orca, Meteora, Phoenix, OpenBook, dan decoder swap on-chain Yellowstone gRPC belum termasuk dalam tahap ini. Jangan anggap feed ini sudah mencakup seluruh DEX Solana. Untuk coverage produksi, tambahkan adapter per protokol dan stream transaksi (Helius/Triton/QuickNode/Yellowstone), lalu decode instruksi dan CPI.
- Progres bonded pada feed Pump.fun dihitung sebagai estimasi dari SOL di bonding curve dibanding ambang 85 SOL; ini bukan verifikasi status kelulusan on-chain. Metadata logo/nama dicoba dari URI metadata token dan DexScreener; token yang metadata-nya tidak tersedia tetap memakai placeholder.
- Volume historis untuk token yang baru terdeteksi melalui event Pump.fun tidak direka-reka: nilai yang belum tersedia ditampilkan N/A sampai ada data pasar terindeks. Hitungan trade Pump.fun live menunjukkan event yang tertangkap sejak koneksi, bukan total 24 jam.
- Feed ini belum mencakup seluruh DEX Solana. Saat ini sumber pool terstruktur yang diambil adalah Raydium (maksimal 3.000 pool teratas) dan sumber event Pump.fun via PumpPortal; DexScreener memperkaya data pasar yang sudah terindeks. Orca, Meteora, Phoenix, OpenBook, dan decoder transaksi on-chain penuh masih memerlukan adapter/indexer tambahan.
- Jupiter Swap API v1 berstatus deprecated; isi `JUP_KEY` dan migrasi ke V2 untuk produksi (`public/js/trade.js`).
- Proxy `/rpc` belum punya rate limit; tambahkan sebelum dipublikasikan ke internet.
- Transaksi memakai uang sungguhan dan tidak bisa dibatalkan. Uji dengan nominal kecil. Bukan saran keuangan.


## Multi-wallet browser connection

The Pulse header wallet control can discover common injected Solana providers (Phantom, Solflare, Backpack, OKX, Coinbase Solana where injected) and wallets registered through the Solana Wallet Standard. It supports wallet connection, public address display, native SOL balance lookup through the local RPC proxy, and disconnect. This does not by itself implement signing or sending swaps/transactions; those require explicit transaction-building and signing flows.


## Native Solana WebSocket
- `src/solana-stream.js` melakukan subscription `logsSubscribe` untuk program ID yang diatur di `SOLANA_PROGRAM_IDS`.
- Event logs yang diterima disimpan append-only ke `data/events.jsonl`, dan status/count/waktu/signature terakhir tersedia di `/api/health`.
- Event RPC kini mencoba memanggil `getTransaction` untuk signature yang diterima, mengambil mint dari token balance metadata, lalu memperkaya mint yang terindeks melalui DexScreener.
- Ini adalah jalur discovery/enrichment tambahan, bukan decoder universal untuk instruksi/CPI semua DEX. New Pairs/Final Stretch/Migrated tetap memakai adapter PumpPortal/Raydium/market indexer; Top Trending di Discover tetap menggunakan data market yang diindeks.
- Isi `SOLANA_PROGRAM_IDS` di `.env` dengan ID program yang ingin dipantau (gunakan program ID resmi yang telah Anda verifikasi). `logsSubscribe` mention hanya memantau program yang disebutkan, tidak otomatis seluruh Solana Mainnet.
- Gunakan provider RPC yang mendukung WebSocket dan mengizinkan subscription.

## All-DEX discovery test mode

This build subscribes to SolanaStreaming `newPairSubscribe` with no exchange filter (all exchanges supported by that provider), combines it with Birdeye listings/trending/token discovery, and enriches discovered mints with DexScreener pool/price/liquidity data. PumpPortal remains supplemental for Pump.fun bonding curve and migration events. Coverage is broad multi-DEX indexed/streamed discovery, not a guarantee of every DEX/pool on-chain.

1. Put a temporary Birdeye key in `.env` as `BIRDEYE_API_KEY=...`.
2. Put a temporary SolanaStreaming key in `.env` as `SOLANASTREAMING_API_KEY=...`.
3. Restart with `npm start`.
4. Check `/api/health` for `birdeye` and `solanaStreaming` status. A missing/invalid key disables that provider only; the dashboard still starts.

## Live Solana market discovery (test integration)

The feed now supplements DexScreener token hydration with GeckoTerminal's public Solana pool index:
- `GET /api/v2/networks/solana/new_pools` — new pool discovery
- `GET /api/v2/networks/solana/trending_pools` — trending pool discovery
- `GET /api/v2/networks/solana/pools?sort=h24_volume_usd_desc` — volume-ranked pools for Discover Top

All three sources are queried server-side, normalized into the existing token/pool map, and market details are retained from the pool data (price, reserve/liquidity, volume, transactions, price-change windows, DEX, pool address). GeckoTerminal data is public and does not require an API key. The health endpoint reports each feed's status. These endpoints can be unavailable or rate-limited; the app must display their status and must not treat a successful WebSocket-to-dashboard connection alone as proof that upstream market data is live.



## GitHub Pages Static Test Mode (Pulse / Discover)

This ZIP has a browser-only test path for GitHub Pages: Pulse polls public DexScreener/GeckoTerminal endpoints and listens to PumpPortal's public new-token WebSocket. No `server.js` is required for these dashboard feeds. The Discover Top/Trending lists refresh while the Discover view is open. Public providers can rate-limit, have CORS restrictions, or change schemas; PumpPortal-only bonding progress is an approximate market-cap-derived indicator, not on-chain verified progress. Static mode does not provide a private RPC proxy, server persistence, or full on-chain bonding-curve verification.


## GitHub Pages test update (logo and polling)

- Main polling interval is set to 12 seconds (public API limits/network conditions may still delay data).
- PumpPortal metadata URIs are normalized for IPFS/Arweave and metadata image fields are cached in-memory for rendering.
- Discover rows use the shared logo resolver and retain fallback initials if an image cannot be fetched.
- Public endpoint availability and browser CORS remain external limitations; this ZIP is not live-browser verified.

## Unified Solana discovery (experimental GitHub Pages mode)

The latest static test build supplements indexed market feeds with direct Solana RPC WebSocket `logsSubscribe` watches for selected launch/DEX program IDs (Pump.fun, PumpSwap, Raydium AMM/CPMM/CLMM, Orca Whirlpool, and Meteora DLMM/DAMM). Successful signatures are fetched via RPC `getTransaction`, token mints from token-balance metadata are queued with conservative rate limiting, and candidate mints are hydrated through the existing DexScreener market index. This is an experimental discovery supplement, not a full transaction/pool decoder or guaranteed all-DEX coverage: public RPC endpoints may restrict WebSockets, subscriptions, transaction retrieval, CORS, or throughput; market-index delay and missing pair metadata can still occur. GeckoTerminal/DexScreener and PumpPortal remain supplemental/fallback sources. For reliable production coverage, use a dedicated RPC/stream provider and a server-side decoder/indexer; never put private provider credentials in GitHub Pages client code.

See `README-AXIOM-CHART-UPGRADE-v2.md` for the v2 verified-swap OHLC and liquidity engine additions and remaining decoder requirements.
