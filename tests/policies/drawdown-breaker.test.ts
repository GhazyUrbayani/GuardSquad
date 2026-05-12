/**
 * Tests: DrawdownCircuitBreaker
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { DrawdownCircuitBreaker } from '../../src/policies/drawdown-breaker.js';
import { PolicyResult, ActionType } from '../../src/types/index.js';
import type { PolicyContext, PortfolioSnapshot } from '../../src/types/index.js';

const makeContext = (totalValueUsd: number, overrides?: Partial<PolicyContext>): PolicyContext => ({
  action: ActionType.SWAP,
  chain: 'base',
  amountUsd: 50,
  fromToken: 'USDC',
  toToken: 'ETH',
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  timestamp: Date.now(),
  portfolioSnapshot: {
    wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    totalValueUsd,
    positions: [],
    timestamp: Date.now(),
  },
  ...overrides,
});

describe('DrawdownCircuitBreaker', () => {
  let breaker: DrawdownCircuitBreaker;

  beforeEach(() => {
    breaker = new DrawdownCircuitBreaker({ maxDrawdownPct: 15 });
  });

  describe('constructor', () => {
    it('accepts valid config', () => {
      expect(() => new DrawdownCircuitBreaker({ maxDrawdownPct: 15 })).not.toThrow();
    });

    it('throws on maxDrawdownPct > 100', () => {
      expect(() => new DrawdownCircuitBreaker({ maxDrawdownPct: 101 })).toThrow();
    });

    it('throws on zero maxDrawdownPct', () => {
      expect(() => new DrawdownCircuitBreaker({ maxDrawdownPct: 0 })).toThrow();
    });
  });

  describe('evaluate — no snapshot', () => {
    it('passes when no portfolio snapshot provided', () => {
      const ctx: PolicyContext = {
        action: ActionType.SWAP,
        chain: 'base',
        amountUsd: 50,
        fromToken: 'USDC',
        toToken: 'ETH',
        wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
        timestamp: Date.now(),
      };
      const result = breaker.evaluate(ctx);
      expect(result.result).toBe(PolicyResult.PASS);
    });
  });

  describe('evaluate — drawdown tracking', () => {
    it('passes on first reading (establishes peak)', () => {
      const result = breaker.evaluate(makeContext(10_000));
      expect(result.result).toBe(PolicyResult.PASS);
      expect(breaker.getPeakValueUsd()).toBe(10_000);
    });

    it('passes when drawdown is below threshold', () => {
      breaker.evaluate(makeContext(10_000)); // set peak
      const result = breaker.evaluate(makeContext(8_600)); // 14% drawdown
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails when drawdown reaches threshold', () => {
      breaker.evaluate(makeContext(10_000)); // set peak = 10k
      const result = breaker.evaluate(makeContext(8_500)); // 15% drawdown
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('TRIPPED');
    });

    it('fails when drawdown exceeds threshold', () => {
      breaker.evaluate(makeContext(10_000));
      const result = breaker.evaluate(makeContext(7_000)); // 30% drawdown
      expect(result.result).toBe(PolicyResult.FAIL);
    });

    it('updates peak when portfolio grows', () => {
      breaker.evaluate(makeContext(10_000));
      breaker.evaluate(makeContext(12_000)); // new peak
      expect(breaker.getPeakValueUsd()).toBe(12_000);
    });
  });

  describe('circuit breaker state', () => {
    it('stays tripped after being triggered', () => {
      breaker.evaluate(makeContext(10_000));
      breaker.evaluate(makeContext(8_000)); // trips at 20%
      // Even if value recovers, still tripped
      const result = breaker.evaluate(makeContext(10_000));
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('TRIPPED');
    });

    it('can be manually reset', () => {
      breaker.evaluate(makeContext(10_000));
      breaker.evaluate(makeContext(8_000)); // trip
      expect(breaker.getIsTripped()).toBe(true);

      breaker.reset();
      expect(breaker.getIsTripped()).toBe(false);
      expect(breaker.getPeakValueUsd()).toBe(0);
    });

    it('passes after reset', () => {
      breaker.evaluate(makeContext(10_000));
      breaker.evaluate(makeContext(8_000)); // trip
      breaker.reset();

      const result = breaker.evaluate(makeContext(9_000));
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('can be manually tripped', () => {
      breaker.trip();
      const result = breaker.evaluate(makeContext(10_000));
      expect(result.result).toBe(PolicyResult.FAIL);
    });
  });

  describe('setPeakValue', () => {
    it('allows externally setting the peak', () => {
      breaker.setPeakValue(20_000);
      expect(breaker.getPeakValueUsd()).toBe(20_000);
    });
  });
});
