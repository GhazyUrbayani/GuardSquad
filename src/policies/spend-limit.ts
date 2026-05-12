/**
 * SpendLimitPolicy — Enforces per-transaction and daily cumulative USD limits.
 * Stateful: tracks daily spend in-memory with automatic daily reset.
 * Redis-ready interface: store/load methods can be swapped.
 */

import { BasePolicy } from './base-policy.js';
import {
  type PolicyContext,
  type PolicyEvaluation,
  type SpendLimitConfig,
  SpendLimitConfigSchema,
} from '../types/index.js';

export interface SpendStore {
  getDailySpend(): number;
  addSpend(amount: number): void;
  resetIfNewDay(): void;
}

class InMemorySpendStore implements SpendStore {
  private dailySpend: number = 0;
  private lastResetDate: string = '';

  getDailySpend(): number {
    this.resetIfNewDay();
    return this.dailySpend;
  }

  addSpend(amount: number): void {
    this.resetIfNewDay();
    this.dailySpend += amount;
  }

  resetIfNewDay(): void {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.lastResetDate) {
      this.dailySpend = 0;
      this.lastResetDate = today;
    }
  }

  /** Manual reset for testing or admin override. */
  forceReset(): void {
    this.dailySpend = 0;
    this.lastResetDate = new Date().toISOString().slice(0, 10);
  }
}

export class SpendLimitPolicy extends BasePolicy {
  public readonly name = 'SpendLimitPolicy';
  private readonly perTxUsd: number;
  private readonly dailyUsd: number;
  private readonly store: SpendStore;

  constructor(config: SpendLimitConfig, store?: SpendStore) {
    super();
    const validated = SpendLimitConfigSchema.parse(config);
    this.perTxUsd = validated.perTxUsd;
    this.dailyUsd = validated.dailyUsd;
    this.store = store ?? new InMemorySpendStore();
  }

  evaluate(context: PolicyContext): PolicyEvaluation {
    // Check per-transaction limit
    if (context.amountUsd > this.perTxUsd) {
      return this.fail(
        `Transaction amount $${context.amountUsd.toFixed(2)} exceeds per-tx limit of $${this.perTxUsd.toFixed(2)}`
      );
    }

    // Check daily cumulative limit
    const currentDailySpend = this.store.getDailySpend();
    const projectedDaily = currentDailySpend + context.amountUsd;

    if (projectedDaily > this.dailyUsd) {
      return this.fail(
        `Daily spend would reach $${projectedDaily.toFixed(2)}, exceeding daily limit of $${this.dailyUsd.toFixed(2)} (already spent: $${currentDailySpend.toFixed(2)})`
      );
    }

    return this.pass(
      `Spend OK: $${context.amountUsd.toFixed(2)} tx, $${projectedDaily.toFixed(2)}/$${this.dailyUsd.toFixed(2)} daily`
    );
  }

  /** Record a completed spend. Call AFTER successful execution. */
  recordSpend(amount: number): void {
    this.store.addSpend(amount);
  }

  /** Get the current daily spend total. */
  getCurrentDailySpend(): number {
    return this.store.getDailySpend();
  }

  /** Get configured limits for inspection. */
  getLimits(): { perTxUsd: number; dailyUsd: number } {
    return { perTxUsd: this.perTxUsd, dailyUsd: this.dailyUsd };
  }
}
