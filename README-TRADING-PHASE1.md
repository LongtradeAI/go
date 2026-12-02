# LongtradeAI Trading Upgrade — Phase 1

This patch preserves the existing Pulse/New Pairs/Final Stretch/Migrated feed and the existing token dashboard layout. It adds the first usable trading controls to the token detail panel.

## Included

- One-click in-page BUY/SELL and Quick Buy: removed the extra browser `confirm()` dialog. The connected wallet remains the signer and will still display its own transaction approval prompt.
- Jupiter quote/swap flow remains the transaction route. Slippage and priority fee inputs are reused.
- Advanced Trading Strategy controls for one Take Profit level, Stop Loss, and Trailing Stop Loss.
- Strategy settings are saved in browser `localStorage` per token.
- Position summary displays the wallet's live token balance, an entry-price snapshot recorded after a Longtrade BUY, current price, PnL estimate, and peak price.
- Strategy monitor checks the currently displayed token's DexScreener/feed price every five seconds while the token page is open. On trigger it prepares a Jupiter SELL and asks the connected wallet to sign it.
- Duplicate trigger guards and a 30-second retry cooldown are included.

## Important limitations — not represented as completed

1. **Session Wallet / delegated signer is not enabled.** No private key is generated, uploaded, or stored by this patch. This is deliberate: an unattended signer needs a separately selected and audited key-custody/session-key design, strict spending caps, expiry, revocation, and backend secret management. Do not place a wallet seed/private key in frontend code, GitHub, or ordinary localStorage.
2. **Wallet approval is still required for each swap.** The in-page confirmation was removed, but Phantom/Solflare/other wallet signing prompts remain. This patch is not yet Axiom-style unattended one-click signing.
3. **Automatic strategy monitoring is browser-session based.** Keep the token page open and the wallet connected. Closing the tab, sleeping the PC, losing network, or stopping the browser stops monitoring. A persistent server-side executor is a later phase and must only execute with a properly secured delegated signer.
4. **Entry price is a snapshot from the displayed market price after a successful BUY, not a fill-price decoded from the confirmed transaction.** PnL is therefore indicative. It does not yet account for fees, partial fills, multiple buys, or exact cost basis.
5. **TP/SL/TSS currently support one configured TP level, one SL, and one trailing rule per token.** Multi-level take-profit ladders and per-lot accounting remain future work.
6. The existing OHLC endpoint still reports that a verified on-chain swap decoder is not configured. The strategy monitor uses the latest market price supplied to the token page; it does not fabricate candles.

## Test

1. Extract this ZIP to a new folder; keep the previous folder as backup.
2. Run `npm install` and `npm run dev` for local development, or publish the project files to the existing GitHub Pages repository for the static dashboard.
3. Connect a wallet and open a token detail page.
4. Use a tiny amount first. Click BUY/SELL; the wallet must show its normal transaction-signing prompt.
5. After a successful BUY, open Positions to inspect the recorded entry snapshot and current balance.
6. Configure TP/SL/TSS and enable the strategy. Keep the token page open. Use test thresholds only with a token/amount you can afford to lose.

No live transaction has been executed as part of creating this ZIP.
