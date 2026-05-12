/**
 * Tests: ExpiryWindowPolicy
 */

import { describe, it, expect } from 'vitest';
import { ExpiryWindowPolicy } from '../../src/policies/expiry-window.js';
import { PolicyResult, ActionType } from '../../src/types/index.js';
import type { PolicyContext } from '../../src/types/index.js';

/** Build a context with a specific UTC hour */
const ctxAtHour = (utcHour: number, overrides?: Partial<PolicyContext>): PolicyContext => {
  const d = new Date();
  d.setUTCHours(utcHour, 0, 0, 0);
  return {
    action: ActionType.SWAP,
    chain: 'base',
    amountUsd: 50,
    fromToken: 'USDC',
    toToken: 'ETH',
    wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    timestamp: d.getTime(),
    ...overrides,
  };
};

describe('ExpiryWindowPolicy', () => {
  describe('constructor', () => {
    it('accepts valid config with no expiry', () => {
      expect(
        () => new ExpiryWindowPolicy({ startHourUTC: 8, endHourUTC: 22, expiryDate: null })
      ).not.toThrow();
    });

    it('accepts valid config with expiry date', () => {
      expect(
        () =>
          new ExpiryWindowPolicy({
            startHourUTC: 8,
            endHourUTC: 22,
            expiryDate: '2099-01-01T00:00:00.000Z',
          })
      ).not.toThrow();
    });

    it('throws on invalid hour values', () => {
      expect(
        () => new ExpiryWindowPolicy({ startHourUTC: 25, endHourUTC: 22, expiryDate: null })
      ).toThrow();
    });

    it('throws on negative hour', () => {
      expect(
        () => new ExpiryWindowPolicy({ startHourUTC: -1, endHourUTC: 22, expiryDate: null })
      ).toThrow();
    });
  });

  describe('evaluate — time window (8:00 - 22:00 UTC)', () => {
    const policy = new ExpiryWindowPolicy({ startHourUTC: 8, endHourUTC: 22, expiryDate: null });

    it('passes at 8:00 UTC (start of window)', () => {
      const result = policy.evaluate(ctxAtHour(8));
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('passes at 12:00 UTC (midday)', () => {
      const result = policy.evaluate(ctxAtHour(12));
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('passes at 21:00 UTC (just before end)', () => {
      const result = policy.evaluate(ctxAtHour(21));
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails at 22:00 UTC (exclusive end)', () => {
      const result = policy.evaluate(ctxAtHour(22));
      expect(result.result).toBe(PolicyResult.FAIL);
    });

    it('fails at 7:00 UTC (before window)', () => {
      const result = policy.evaluate(ctxAtHour(7));
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('outside active window');
    });

    it('fails at 23:00 UTC (after window)', () => {
      const result = policy.evaluate(ctxAtHour(23));
      expect(result.result).toBe(PolicyResult.FAIL);
    });
  });

  describe('evaluate — expiry date', () => {
    it('passes when before expiry date', () => {
      const policy = new ExpiryWindowPolicy({
        startHourUTC: 0,
        endHourUTC: 23,
        expiryDate: '2099-12-31T23:59:59.000Z',
      });
      const result = policy.evaluate(ctxAtHour(12));
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('fails when past expiry date', () => {
      const policy = new ExpiryWindowPolicy({
        startHourUTC: 0,
        endHourUTC: 23,
        expiryDate: '2020-01-01T00:00:00.000Z',
      });
      const result = policy.evaluate(ctxAtHour(12));
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('expired');
    });
  });

  describe('getWindow', () => {
    it('returns configured window', () => {
      const policy = new ExpiryWindowPolicy({
        startHourUTC: 8,
        endHourUTC: 22,
        expiryDate: null,
      });
      const window = policy.getWindow();
      expect(window.startHourUTC).toBe(8);
      expect(window.endHourUTC).toBe(22);
      expect(window.expiryDate).toBeNull();
    });
  });
});
