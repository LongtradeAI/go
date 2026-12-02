# LongtradeAI — Turnkey integration Phase 1

This patch adds a **server-side configuration readiness gate only**. It does not sign, broadcast, buy, sell, or move funds.

## Environment variables

Copy `.env.example` to `.env` and fill these values on the backend host only:

- `TURNKEY_ORGANIZATION_ID`: Turnkey organization ID.
- `TURNKEY_API_PUBLIC_KEY`: public API key for `longtrade-backend`.
- `TURNKEY_API_PRIVATE_KEY`: private API key; keep it only in the server secret store / `.env`.
- `TURNKEY_SOLANA_ADDRESS`: public Solana address of the Company Wallet `teslongtrade`.
- `TURNKEY_SOLANA_NETWORK=solana-mainnet`.

Never commit `.env`, send the private API key in chat, or put it in browser JavaScript.

## Test

Run `npm install`, then `npm run dev`. Open:

- `http://localhost:8080/api/health`
- `http://localhost:8080/api/turnkey/status`

The status endpoint reports whether required variables are present and whether the address has a plausible Base58 format. **It does not authenticate against Turnkey and does not prove wallet ownership.** `signingEnabled` and `liveTradingEnabled` deliberately remain `false`.

## Next implementation gate

Before enabling live trading, implement and verify: Turnkey SDK authentication; wallet ownership / wallet ID mapping; strict server-side allowlisted programs and transaction policy; Jupiter quote + swap transaction validation; duplicate-request protection; spend and loss limits; transaction status reconciliation; persistent strategy worker; emergency stop and audit logs. Start with devnet or a no-funds signing test. Never use the main wallet's seed phrase or private key.

Turnkey Solana reference: https://docs.turnkey.com/ecosystems/solana
