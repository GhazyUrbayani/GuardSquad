import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ExecutorAgent } from '../../src/agents/executor.js';
import { PolicyEngine } from '../../src/policies/policy-engine.js';
import { ChainLockPolicy } from '../../src/policies/chain-lock.js';
import { ZerionCLIWrapper } from '../../src/cli/wrapper.js';
import { ActionType, PolicyResult, ProposalStatus } from '../../src/types/index.js';
import type { PolicyContext, GuardSquadConfig } from '../../src/types/index.js';

const mockConfig: GuardSquadConfig = {
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  squad: ['@alice', '@bob', '@charlie'],
  approvalThreshold: 2,
  policies: {
    chainLock: { allowedChains: ['base', 'ethereum'] },
    spendLimit: { perTxUsd: 100, dailyUsd: 500 },
    drawdownBreaker: { maxDrawdownPct: 15 },
    expiryWindow: { startHourUTC: 0, endHourUTC: 23, expiryDate: null },
  },
  rebalanceTargets: {},
  watchIntervalMs: 60000,
};

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

describe('ExecutorAgent', () => {
  let engine: PolicyEngine;
  let cli: ZerionCLIWrapper;
  let executor: ExecutorAgent;

  beforeEach(() => {
    engine = new PolicyEngine();
    engine.addPolicy(new ChainLockPolicy({ allowedChains: ['base', 'ethereum'] }));
    cli = new ZerionCLIWrapper('/dev/null', silentLogger);
    executor = new ExecutorAgent(engine, cli, mockConfig, silentLogger);
  });

  const baseCtx: PolicyContext = {
    action: ActionType.SWAP,
    chain: 'base',
    amountUsd: 50,
    fromToken: 'USDC',
    toToken: 'ETH',
    wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    timestamp: Date.now(),
  };

  describe('createProposal', () => {
    it('creates a proposal with unique ID', () => {
      const p = executor.createProposal(baseCtx);
      expect(p.proposalId).toBeTruthy();
      expect(p.status).toBe(ProposalStatus.PENDING);
      expect(p.threshold).toBe(2);
    });

    it('stores policy evaluations in proposal', () => {
      const p = executor.createProposal(baseCtx);
      expect(p.policyEvaluations.length).toBeGreaterThan(0);
    });
  });

  describe('processApproval', () => {
    it('tracks individual approvals', () => {
      const p = executor.createProposal(baseCtx);
      executor.processApproval(p.proposalId, 'alice');
      const updated = executor.getProposal(p.proposalId);
      expect(updated?.approvals.size).toBe(1);
    });

    it('marks APPROVED when threshold reached', () => {
      const p = executor.createProposal(baseCtx);
      executor.processApproval(p.proposalId, 'alice');
      const status = executor.processApproval(p.proposalId, 'bob');
      expect(status).toBe(ProposalStatus.APPROVED);
    });

    it('returns EXPIRED for unknown proposal', () => {
      const status = executor.processApproval('nonexistent', 'alice');
      expect(status).toBe(ProposalStatus.EXPIRED);
    });
  });

  describe('processRejection', () => {
    it('marks proposal as REJECTED', () => {
      const p = executor.createProposal(baseCtx);
      const status = executor.processRejection(p.proposalId, 'alice');
      expect(status).toBe(ProposalStatus.REJECTED);
    });
  });

  describe('getActiveProposals', () => {
    it('returns only pending proposals', () => {
      executor.createProposal(baseCtx);
      executor.createProposal(baseCtx);
      expect(executor.getActiveProposals().length).toBe(2);
    });
  });
});
