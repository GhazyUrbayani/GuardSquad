/**
 * Policy CLI subcommand — list/set/reset policies.
 */

import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import { GuardSquadConfigSchema } from '../../types/index.js';

export async function policyList(configPath: string): Promise<void> {
  const raw = await readFile(resolve(configPath), 'utf-8');
  const config = GuardSquadConfigSchema.parse(JSON.parse(raw));

  console.log('📋 Active Policies:\n');

  const { chainLock, spendLimit, drawdownBreaker, expiryWindow } = config.policies;

  console.log(`🔒 ChainLockPolicy`);
  console.log(`   Allowed chains: ${chainLock.allowedChains.join(', ')}`);

  console.log(`\n💰 SpendLimitPolicy`);
  console.log(`   Per-tx limit: $${spendLimit.perTxUsd}`);
  console.log(`   Daily limit: $${spendLimit.dailyUsd}`);

  console.log(`\n⚡ DrawdownCircuitBreaker`);
  console.log(`   Max drawdown: ${drawdownBreaker.maxDrawdownPct}%`);

  console.log(`\n⏰ ExpiryWindowPolicy`);
  console.log(`   Active window: ${expiryWindow.startHourUTC}:00 - ${expiryWindow.endHourUTC}:00 UTC`);
  console.log(`   Expiry date: ${expiryWindow.expiryDate ?? 'None'}`);
}

export async function policySet(
  key: string,
  value: string,
  configPath: string
): Promise<void> {
  const raw = await readFile(resolve(configPath), 'utf-8');
  const config: Record<string, unknown> = JSON.parse(raw);

  const parts = key.split('.');
  let obj: Record<string, unknown> = config;

  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (part && typeof obj[part] === 'object' && obj[part] !== null) {
      obj = obj[part] as Record<string, unknown>;
    } else {
      throw new Error(`Invalid config key path: ${key}`);
    }
  }

  const lastKey = parts[parts.length - 1];
  if (!lastKey) throw new Error('Empty config key');

  const numericValue = Number(value);
  obj[lastKey] = !isNaN(numericValue) && value.trim() !== '' ? numericValue : value;

  await writeFile(resolve(configPath), JSON.stringify(config, null, 2));
  console.log(`✅ policies.${key} = ${value}`);
}

export async function policyReset(configPath: string): Promise<void> {
  const raw = await readFile(resolve(configPath), 'utf-8');
  const config = GuardSquadConfigSchema.parse(JSON.parse(raw));

  config.policies.drawdownBreaker.maxDrawdownPct = 15;
  config.policies.spendLimit.perTxUsd = 100;
  config.policies.spendLimit.dailyUsd = 500;

  await writeFile(resolve(configPath), JSON.stringify(config, null, 2));
  console.log('✅ Policies reset to defaults');
}
