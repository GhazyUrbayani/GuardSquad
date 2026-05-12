/**
 * Tests: ChainLockPolicy
 * TDD — written before implementation is verified.
 */

import { describe, it, expect } from 'vitest';
import { ChainLockPolicy } from '../../src/policies/chain-lock.js';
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

describe('ChainLockPolicy', () => {
  describe('constructor', () => {
    it('accepts valid chain list', () => {
      expect(() => new ChainLockPolicy({ allowedChains: ['base', 'ethereum'] })).not.toThrow();
    });

    it('throws on empty chain list', () => {
      // zod min(1) should throw
      expect(() => new ChainLockPolicy({ allowedChains: [] as unknown as ['base'] })).toThrow();
    });

    it('throws on unsupported chain', () => {
      expect(
        () => new ChainLockPolicy({ allowedChains: ['solana' as 'base'] })
      ).toThrow();
    });
  });

  describe('evaluate — happy path', () => {
    it('passes when chain is in allowlist', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base', 'ethereum'] });
      const result = policy.evaluate({ ...baseContext, chain: 'base' });
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('passes regardless of casing', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base'] });
      const result = policy.evaluate({ ...baseContext, chain: 'BASE' });
      expect(result.result).toBe(PolicyResult.PASS);
    });

    it('passes for ethereum when listed', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base', 'ethereum', 'arbitrum'] });
      const result = policy.evaluate({ ...baseContext, chain: 'ethereum' });
      expect(result.result).toBe(PolicyResult.PASS);
    });
  });

  describe('evaluate — failure cases', () => {
    it('fails when chain is not in allowlist', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base'] });
      const result = policy.evaluate({ ...baseContext, chain: 'polygon' });
      expect(result.result).toBe(PolicyResult.FAIL);
      expect(result.message).toContain('polygon');
      expect(result.message).toContain('base');
    });

    it('returns correct policyName on failure', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base'] });
      const result = policy.evaluate({ ...baseContext, chain: 'arbitrum' });
      expect(result.policyName).toBe('ChainLockPolicy');
    });

    it('fails for completely unknown chain', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base'] });
      const result = policy.evaluate({ ...baseContext, chain: 'unknown-chain' });
      expect(result.result).toBe(PolicyResult.FAIL);
    });
  });

  describe('getAllowedChains', () => {
    it('returns the configured allowlist', () => {
      const policy = new ChainLockPolicy({ allowedChains: ['base', 'ethereum'] });
      const chains = policy.getAllowedChains();
      expect(chains.has('base')).toBe(true);
      expect(chains.has('ethereum')).toBe(true);
      expect(chains.has('polygon')).toBe(false);
    });
  });
});
