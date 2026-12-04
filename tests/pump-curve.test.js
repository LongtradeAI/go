import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUMP_CURVE_ACCOUNT_DISCRIMINATOR,
  STANDARD_INITIAL_REAL_TOKEN_RESERVES,
  PUMP_GRADUATION_REAL_SOL_LAMPORTS,
  decodePumpBondingCurveAccount,
  pumpBondingProgress
} from '../src/pump-curve-layout.js';

function account({ realTokens = STANDARD_INITIAL_REAL_TOKEN_RESERVES, realSol = 0n, complete = false } = {}) {
  const data = Buffer.alloc(81);
  PUMP_CURVE_ACCOUNT_DISCRIMINATOR.copy(data, 0);
  data.writeBigUInt64LE(1_073_000_000_000_000n, 8);
  data.writeBigUInt64LE(30_000_000_000n, 16);
  data.writeBigUInt64LE(realTokens, 24);
  data.writeBigUInt64LE(realSol, 32);
  data.writeBigUInt64LE(1_000_000_000_000_000n, 40);
  data[48] = complete ? 1 : 0;
  return data;
}

test('decodes on-chain reserve fields and complete flag', () => {
  const decoded = decodePumpBondingCurveAccount(account({ realTokens: STANDARD_INITIAL_REAL_TOKEN_RESERVES / 2n }));
  assert.equal(decoded.realTokenReserves, STANDARD_INITIAL_REAL_TOKEN_RESERVES / 2n);
  assert.equal(decoded.complete, false);
  assert.equal(pumpBondingProgress(decoded), 0);
  const half = decodePumpBondingCurveAccount(account({ realSol: PUMP_GRADUATION_REAL_SOL_LAMPORTS / 2n }));
  assert.equal(pumpBondingProgress(half), 50);
});

test('uses the on-chain complete flag as 100 percent', () => {
  const decoded = decodePumpBondingCurveAccount(account({ realTokens: 0n, realSol: PUMP_GRADUATION_REAL_SOL_LAMPORTS, complete: true }));
  assert.equal(pumpBondingProgress(decoded), 100);
});

test('rejects unrelated or truncated account data', () => {
  assert.equal(decodePumpBondingCurveAccount(Buffer.alloc(81)), null);
  assert.equal(decodePumpBondingCurveAccount(Buffer.alloc(12)), null);
});
