# Turnkey server-side Solana signing — Phase 2

This patch adds a backend-only Turnkey SDK adapter and routes for submitting and polling Solana transactions. The browser never receives the Turnkey API private key. When enabled and the connected wallet address matches `TURNKEY_SOLANA_ADDRESS`, the existing Jupiter swap flow submits the unsigned transaction to the Longtrade backend; Turnkey signs and broadcasts it, avoiding a wallet approval popup for each swap. Otherwise the existing connected-wallet signing path remains active.

## Default safety state

All execution flags remain disabled by default. `.env.example` includes:

- `TURNKEY_POLICY_APPROVED=false`
- `TURNKEY_SIGNING_ENABLED=false`
- `LONGTRADE_LIVE_TRADING_ENABLED=false`

Do not set these to true until the Turnkey API key has a restrictive policy that limits permitted Solana programs, token mints, maximum SOL spend, and other transaction properties. The application currently does not independently decode and enforce Jupiter transaction semantics or implement a durable trade ledger/idempotency store. The in-memory duplicate guard is process-local and not crash-safe.

## Required validation before enabling

1. Confirm the configured Turnkey address belongs to the intended Solana wallet in the Turnkey Console.
2. Create and test a policy for the API key; do not use an unrestricted signing identity.
3. Test on Solana devnet with a dedicated test wallet and no mainnet funds. Set `TURNKEY_SOLANA_NETWORK=solana-devnet`.
4. Confirm the returned Turnkey activity reaches a terminal successful state and verify the signature on the selected network.
5. Review spend/slippage controls and operational monitoring before any mainnet use.

The server endpoints are `/api/turnkey/status`, `POST /api/turnkey/submit`, and `/api/turnkey/transaction/:statusId`. Never expose the backend port to the public internet without authentication, origin controls, rate limits, and transaction policy enforcement.
