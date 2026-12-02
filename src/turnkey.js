/** Server-only Turnkey signer. Never expose API credentials to the browser. */
const REQUIRED = ['TURNKEY_ORGANIZATION_ID', 'TURNKEY_API_PUBLIC_KEY', 'TURNKEY_API_PRIVATE_KEY', 'TURNKEY_SOLANA_ADDRESS'];
const MAINNET_CAIP2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';

export function turnkeyConfigStatus() {
  const missing = REQUIRED.filter((name) => !String(process.env[name] || '').trim());
  const address = String(process.env.TURNKEY_SOLANA_ADDRESS || '').trim();
  const addressFormatValid = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
  const signingEnabled = process.env.TURNKEY_SIGNING_ENABLED === 'true';
  const liveTradingEnabled = process.env.LONGTRADE_LIVE_TRADING_ENABLED === 'true';
  return {
    configured: missing.length === 0 && addressFormatValid,
    mode: 'turnkey-server-signer',
    network: process.env.TURNKEY_SOLANA_NETWORK || 'solana-mainnet',
    walletAddress: addressFormatValid ? address : null,
    missing: [...missing, ...(!addressFormatValid && !missing.includes('TURNKEY_SOLANA_ADDRESS') ? ['TURNKEY_SOLANA_ADDRESS_INVALID_FORMAT'] : [])],
    signingEnabled,
    liveTradingEnabled,
    note: !signingEnabled ? 'Turnkey signing is disabled. Set TURNKEY_SIGNING_ENABLED=true only after verifying the Turnkey API identity and wallet policy.' : (!liveTradingEnabled ? 'Turnkey signer is enabled; live trading remains disabled.' : 'Live signing is enabled. Ensure the Turnkey policy enforces your spending and program limits.')
  };
}

let turnkeyClientPromise;
async function getTurnkeyClient() {
  if (!turnkeyClientPromise) turnkeyClientPromise = (async () => {
    const { Turnkey } = await import('@turnkey/sdk-server');
    const turnkey = new Turnkey({
      apiBaseUrl: 'https://api.turnkey.com',
      apiPublicKey: process.env.TURNKEY_API_PUBLIC_KEY,
      apiPrivateKey: process.env.TURNKEY_API_PRIVATE_KEY,
      defaultOrganizationId: process.env.TURNKEY_ORGANIZATION_ID,
    });
    return turnkey.apiClient();
  })();
  return turnkeyClientPromise;
}

export async function sendSolanaTransactionWithTurnkey(unsignedTransaction, requestedAddress) {
  const status = turnkeyConfigStatus();
  if (!status.configured) throw new Error(`Turnkey is not configured: ${status.missing.join(', ')}`);
  if (!status.signingEnabled) throw new Error('Turnkey signing is disabled. Set TURNKEY_SIGNING_ENABLED=true after configuring an unattended signing policy.');
  if (requestedAddress !== status.walletAddress) throw new Error('Connected wallet does not match TURNKEY_SOLANA_ADDRESS. Connect the configured Turnkey Company Wallet address.');
  if (typeof unsignedTransaction !== 'string' || unsignedTransaction.length < 100 || unsignedTransaction.length > 180000) throw new Error('Invalid serialized Solana transaction.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(unsignedTransaction)) throw new Error('Transaction must be base64 encoded.');
  const network = process.env.TURNKEY_SOLANA_NETWORK || 'solana-mainnet';
  const caip2 = network === 'solana-devnet' ? DEVNET_CAIP2 : network === 'solana-mainnet' ? MAINNET_CAIP2 : null;
  if (!caip2) throw new Error('Unsupported TURNKEY_SOLANA_NETWORK. Use solana-mainnet or solana-devnet.');
  if (network === 'solana-mainnet' && process.env.LONGTRADE_LIVE_TRADING_ENABLED !== 'true') {
    throw new Error('Mainnet trading is disabled. Set LONGTRADE_LIVE_TRADING_ENABLED=true only after completing devnet and policy checks.');
  }
  const client = await getTurnkeyClient();
  const result = await client.solSendTransaction({
    unsignedTransaction,
    signWith: status.walletAddress,
    caip2,
    sponsor: false,
  });
  const signature = result?.solana?.signature || result?.activity?.result?.solana?.signature || result?.activity?.result?.sendTransactionResult?.solana?.signature;
  if (!signature) throw new Error('Turnkey accepted the request but did not return a Solana transaction signature. Check the Turnkey activity in the dashboard.');
  return { signature, result };
}
