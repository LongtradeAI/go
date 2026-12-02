# Turnkey server-side execution patch

This patch replaces the browser-wallet `signAndSendTransaction` path used by the Token Trade panel, Instant Trade, Quick Buy, and strategy-triggered SELL with a server-side Turnkey `solSendTransaction` request. The browser wallet remains useful for connecting/displaying the account and reading balances, but it is not asked to sign each swap.

## Important setup

1. Install dependencies from the project root: `npm install`. `@turnkey/sdk-server` is now declared in `package.json`.
2. Keep `TURNKEY_API_PUBLIC_KEY`, `TURNKEY_API_PRIVATE_KEY`, `TURNKEY_ORGANIZATION_ID`, and `TURNKEY_SOLANA_ADDRESS` only in the backend `.env` / secret store. Never place them in frontend code or share them in chat.
3. Confirm the Solana address exists in the Turnkey organization and is the Company Wallet address.
4. Configure a Turnkey policy for the backend API identity that permits the intended unattended Solana swap transactions within strict program, amount, and spending limits. If the policy requires consensus, Turnkey will still require an approval and this application will report the failure; code cannot override Turnkey policy.
5. Start with `TURNKEY_SOLANA_NETWORK=solana-devnet`, then set `TURNKEY_SIGNING_ENABLED=true` only after validating the API credentials and policy. Keep `LONGTRADE_LIVE_TRADING_ENABLED=false` until the full trade path is tested.
6. The frontend refuses to fall back to Phantom/other injected-wallet signing. It also refuses to trade if the connected public address differs from `TURNKEY_SOLANA_ADDRESS`.

## Scope / limitations

- This changes the transaction signer path; it does not implement a persistent background worker or unattended auto-BUY signal engine. The existing strategy engine evaluates Take Profit / Stop Loss / Trailing Stop while the token page is open and triggers SELL.
- Existing manual BUY/SELL and Instant Trade still require the user to initiate the order in the UI; once initiated, the browser wallet is not asked to approve the transaction.
- No live trading is enabled by default. Turnkey policy is the authority for whether signing can occur without human consensus.
- The server endpoint checks same-origin requests, request rate, configured wallet address, network, and base64 payload size. Before exposing this server publicly, add authenticated user sessions and strict transaction-instruction validation / spend controls.

## Status

`GET /api/turnkey/status` reports config flags. It does not itself verify credentials or wallet ownership. A successful signing test requires a real Turnkey API request against the configured organization.
