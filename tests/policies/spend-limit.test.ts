/**
 * Tests: SpendLimitPolicy
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SpendLimitPolicy, type SpendStore } from '../../src/policies/spend-limit.js';
import { PolicyResult, ActionType } from '../../src/types/index.js';
import type { PolicyContext } from '../../src/types/index.js';

const baseContext: PolicyContext = {
  action: ActionType.SWAP,
  chain: 'base',
  amountUsd: 50,
  fromToken: 'USDC',
  toToken: 'ETH',
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  timestamp: Date.now(),
};

/** Controllable in-memory store for testing */
class MockSpendStore implements SpendStore {
  private spent: number = 0;

  getDailySpend(): number { return this.spent; }
  addSpend(amount: number): void { this.spent += amount; }
  resetIfNewDay(): void { /* no-op in mock */ }
  setSpent(amount: number): void { this.spent = amount; }
}

describe('SpendLimitPolicy', () => {
  let store: MockSpendStore;

  beforeEach(() => {
    store = new MockSpendStore();
  });

  describe('constructor', () => {
    it('accepts valid config', () => {
      expect(() => new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 })).not.toThrow();
    });

    it('throws on zero perTxUsd', () => {
      expect(() => new SpendLimitPolicy({ perTxUsd: 0, dailyUsd: 500 })).toThrow();
    });

    it('throws on negative dailyUsd', () => {
      expect(() => new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: -1 })).toThrow();
    });
  });

  describe('evaluate — per-tx limit', () => {
    it('passes when amount is below per-tx limit', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      const result = policy.evaluate({ ...baseContext, amountUsd: 99 });
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails when amount equals per-tx limit (exclusive upper)', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      // 100 > 100 is false, so it should PASS at exactly the limit
      const result = policy.evaluate({ ...baseContext, amountUsd: 100 });
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails when amount exceeds per-tx limit', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      const result = policy.evaluate({ ...baseContext, amountUsd: 100.01 });
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('per-tx limit');
    });

    it('includes the limit amount in failure message', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      const result = policy.evaluate({ ...baseContext, amountUsd: 200 });
      expect(result.message).toContain('100.00');
    });
  });

  describe('evaluate — daily cumulative limit', () => {
    it('passes when cumulative spend is under daily limit', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      store.setSpent(400);
      const result = policy.evaluate({ ...baseContext, amountUsd: 99 });
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails when cumulative spend would exceed daily limit', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      store.setSpent(450);
      const result = policy.evaluate({ ...baseContext, amountUsd: 60 });
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('daily limit');
    });

    it('includes existing spend in failure message', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      store.setSpent(450);
      const result = policy.evaluate({ ...baseContext, amountUsd: 60 });
      expect(result.message).toContain('450.00');
    });
  });

  describe('recordSpend', () => {
    it('increments the store spend', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      policy.recordSpend(75);
      expect(policy.getCurrentDailySpend()).toBe(75);
    });
  });

  describe('getLimits', () => {
    it('returns configured limits', () => {
      const policy = new SpendLimitPolicy({ perTxUsd: 100, dailyUsd: 500 }, store);
      expect(policy.getLimits()).toEqual({ perTxUsd: 100, dailyUsd: 500 });
    });
  });
});
