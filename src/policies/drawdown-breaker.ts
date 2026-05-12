/**
 * DrawdownCircuitBreaker — Halts all execution when portfolio drops
 * beyond a configurable threshold from its peak value.
 * Circuit Breaker pattern: once tripped, requires manual reset.
 */

import { BasePolicy } from './base-policy.js';
import {
  type PolicyContext,
  type PolicyEvaluation,
  type DrawdownBreakerConfig,
  DrawdownBreakerConfigSchema,
  StructuredLogger,
} from '../types/index.js';

export class DrawdownCircuitBreaker extends BasePolicy {
  public readonly name = 'DrawdownCircuitBreaker';
  private readonly maxDrawdownPct: number;
  private peakValueUsd: number = 0;
  private isTripped: boolean = false;
  private trippedAt: number | null = null;
  private readonly logger = new StructuredLogger('DrawdownCircuitBreaker');

  constructor(config: DrawdownBreakerConfig) {
    super();
    const validated = DrawdownBreakerConfigSchema.parse(config);
    this.maxDrawdownPct = validated.maxDrawdownPct;
  }

  evaluate(context: PolicyContext): PolicyEvaluation {
    // If circuit breaker is already tripped, reject everything
    if (this.isTripped) {
      return this.fail(
        `Circuit breaker is TRIPPED (triggered at ${new Date(this.trippedAt ?? 0).toISOString()}). ` +
          `All execution halted. Use /reset to re-enable.`
      );
    }

    const snapshot = context.portfolioSnapshot;
    if (!snapshot) {
      return this.pass('No portfolio snapshot available — skipping drawdown check');
    }

    const currentValue = snapshot.totalValueUsd;

    // Update peak if current value is higher
    if (currentValue > this.peakValueUsd) {
      this.peakValueUsd = currentValue;
    }

    // Cannot compute drawdown if peak is zero (first reading)
    if (this.peakValueUsd === 0) {
      return this.pass('Peak value not yet established');
    }

    const drawdownPct =
      ((this.peakValueUsd - currentValue) / this.peakValueUsd) * 100;

    if (drawdownPct >= this.maxDrawdownPct) {
      this.trip();
      return this.fail(
        `Portfolio drawdown ${drawdownPct.toFixed(2)}% exceeds max ${this.maxDrawdownPct}%. ` +
          `Peak: $${this.peakValueUsd.toFixed(2)}, Current: $${currentValue.toFixed(2)}. ` +
          `Circuit breaker TRIPPED.`
      );
    }

    return this.pass(
      `Drawdown ${drawdownPct.toFixed(2)}% within limit of ${this.maxDrawdownPct}%`
    );
  }

  /** Manually trip the circuit breaker. */
  trip(): void {
    this.isTripped = true;
    this.trippedAt = Date.now();
    this.logger.warn('Circuit breaker TRIPPED', {
      peakValueUsd: this.peakValueUsd,
      trippedAt: this.trippedAt,
    });
  }

  /** Reset the circuit breaker — requires manual intervention. */
  reset(): void {
    this.isTripped = false;
    this.trippedAt = null;
    this.peakValueUsd = 0;
    this.logger.info('Circuit breaker RESET');
  }

  /** Check if the circuit breaker is currently tripped. */
  getIsTripped(): boolean {
    return this.isTripped;
  }

  /** Get the recorded peak value. */
  getPeakValueUsd(): number {
    return this.peakValueUsd;
  }

  /** Set peak value externally (e.g., from a stored snapshot). */
  setPeakValue(value: number): void {
    this.peakValueUsd = value;
  }
}
