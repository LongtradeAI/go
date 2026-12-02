/** Server-side Turnkey signer. API credentials never leave this process. */
const REQUIRED = ['TURNKEY_ORGANIZATION_ID','TURNKEY_API_PUBLIC_KEY','TURNKEY_API_PRIVATE_KEY','TURNKEY_SOLANA_ADDRESS'];
const CAIP2 = {
  'solana-mainnet': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  'solana-devnet': 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  'solana-testnet': 'solana:4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY',
};
let clientPromise;
const submitted = new Map();

export function turnkeyConfigStatus() {
  const missing = REQUIRED.filter((key) => !String(process.env[key] || '').trim());
  const address = String(process.env.TURNKEY_SOLANA_ADDRESS || '').trim();
  const addressFormatValid = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
  const network = process.env.TURNKEY_SOLANA_NETWORK || 'solana-mainnet';
  const policyApproved = process.env.TURNKEY_POLICY_APPROVED === 'true';
  const signingEnabled = process.env.TURNKEY_SIGNING_ENABLED === 'true';
  const liveTradingEnabled = process.env.LONGTRADE_LIVE_TRADING_ENABLED === 'true';
  const ready = missing.length === 0 && addressFormatValid && Boolean(CAIP2[network]);
  return {
    configured: ready, mode: 'turnkey-server-signer', network,
    walletAddress: addressFormatValid ? address : null,
    missing: [...missing, ...(!addressFormatValid && !missing.includes('TURNKEY_SOLANA_ADDRESS') ? ['TURNKEY_SOLANA_ADDRESS_INVALID_FORMAT'] : []), ...(!CAIP2[network] ? ['TURNKEY_SOLANA_NETWORK_INVALID'] : [])],
    policyApproved, signingEnabled: ready && policyApproved && signingEnabled,
    liveTradingEnabled: ready && policyApproved && signingEnabled && liveTradingEnabled,
    note: 'Signing requires a Turnkey policy that restricts allowed programs, tokens, and spend limits. Live trading remains disabled by default.'
  };
}

async function getClient() {
  if (!clientPromise) clientPromise = import('@turnkey/sdk-server').then(({ Turnkey }) => {
    const turnkey = new Turnkey({
      apiBaseUrl: process.env.TURNKEY_API_BASE_URL || 'https://api.turnkey.com',
      apiPublicKey: process.env.TURNKEY_API_PUBLIC_KEY,
      apiPrivateKey: process.env.TURNKEY_API_PRIVATE_KEY,
      defaultOrganizationId: process.env.TURNKEY_ORGANIZATION_ID,
    });
    return turnkey.apiClient();
  }).catch((error) => { clientPromise = null; throw error; });
  return clientPromise;
}

/** Submit an unsigned serialized Solana transaction; Turnkey signs and broadcasts. */
export async function submitTurnkeySolanaTransaction(unsignedTransaction) {
  const status = turnkeyConfigStatus();
  if (!status.liveTradingEnabled) throw new Error('Turnkey live signing is disabled. Complete policy review and explicitly enable the server flags first.');
  if (typeof unsignedTransaction !== 'string' || unsignedTransaction.length < 80 || unsignedTransaction.length > 200000) {
    throw new Error('Invalid serialized transaction payload.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(unsignedTransaction)) throw new Error('Transaction must be base64 encoded.');
  const fingerprint = `${status.walletAddress}:${unsignedTransaction}`;
  if (submitted.has(fingerprint)) return submitted.get(fingerprint);
  const network = process.env.TURNKEY_SOLANA_NETWORK || 'solana-mainnet';
  const client = await getClient();
  const result = await client.solSendTransaction({
    unsignedTransaction,
    signWith: status.walletAddress,
    caip2: CAIP2[network],
    sponsor: false,
  });
  const activity = result?.activity;
  const statusId = activity?.result?.solSendTransactionResult?.sendTransactionStatusId;
  if (!statusId) throw new Error('Turnkey did not return a transaction status ID.');
  const response = { sendTransactionStatusId: statusId, activityId: activity.id || null, state: 'SUBMITTED' };
  submitted.set(fingerprint, response);
  if (submitted.size > 500) submitted.delete(submitted.keys().next().value);
  return response;
}

export async function getTurnkeyTransactionStatus(sendTransactionStatusId) {
  if (!turnkeyConfigStatus().configured) throw new Error('Turnkey is not configured.');
  if (typeof sendTransactionStatusId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(sendTransactionStatusId)) throw new Error('Invalid transaction status ID.');
  const client = await getClient();
  return client.getSendTransactionStatus({ sendTransactionStatusId });
}
