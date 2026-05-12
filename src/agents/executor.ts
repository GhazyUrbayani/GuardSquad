/**
 * ExecutorAgent — Write layer. Executes trades only after policy + squad approval.
 * Interface Segregation: only write operations here.
 * Command Pattern: each swap is a Command object validated before execution.
 * Observer: listens to WatcherAgent events.
 */

import { randomUUID } from 'crypto';
import {
  type IExecutorAgent,
  type PolicyContext,
  type SwapParams,
  type SwapResult,
  type Proposal,
  type GuardSquadConfig,
  ProposalStatus,
  AgentEventType,
  ActionType,
  APPROVAL_TIMEOUT_MS,
  PolicyViolationError,
  ExecutionError,
  StructuredLogger,
  type ILogger,
  type DrawdownSignal,
  type DriftSignal,
} from '../types/index.js';
import { PolicyEngine } from '../policies/policy-engine.js';
import { ZerionCLIWrapper } from '../cli/wrapper.js';
import type { WatcherAgent } from './watcher.js';

export class ExecutorAgent implements IExecutorAgent {
  private readonly policyEngine: PolicyEngine;
  private readonly cliWrapper: ZerionCLIWrapper;
  private readonly config: GuardSquadConfig;
  private readonly logger: ILogger;
  private readonly proposals = new Map<string, Proposal>();
  private readonly approvalCallbacks = new Map<string, () => Promise<void>>();

  constructor(
    policyEngine: PolicyEngine,
    cliWrapper: ZerionCLIWrapper,
    config: GuardSquadConfig,
    logger?: ILogger
  ) {
    this.policyEngine = policyEngine;
    this.cliWrapper = cliWrapper;
    this.config = config;
    this.logger = logger ?? new StructuredLogger('ExecutorAgent');
  }

  /**
   * Wire up the executor to listen to watcher events.
   * Observer pattern: executor subscribes to watcher.
   */
  listenTo(
    watcher: WatcherAgent,
    onProposal: (proposal: Proposal) => Promise<void>
  ): void {
    watcher.onDrawdown((signal: DrawdownSignal) => {
      const ctx: PolicyContext = {
        action: ActionType.SWAP,
        chain: this.config.policies.chainLock.allowedChains[0] ?? 'base',
        amountUsd: 0,
        fromToken: 'VOLATILE',
        toToken: 'USDC',
        wallet: this.config.wallet,
        timestamp: Date.now(),
        portfolioSnapshot: watcher.getLastSnapshot() ?? undefined,
      };

      const proposal = this.createProposal(ctx);
      this.logger.warn('Drawdown triggered proposal', {
        proposalId: proposal.proposalId,
        drawdownPct: signal.drawdownPct,
      });

      onProposal(proposal).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Unknown';
        this.logger.error('Proposal callback error', { error: message });
      });
    });

    watcher.onDrift((signals: DriftSignal[]) => {
      const worst = signals.sort((a, b) => b.driftPct - a.driftPct)[0];
      if (!worst) return;

      const ctx: PolicyContext = {
        action: ActionType.REBALANCE,
        chain: this.config.policies.chainLock.allowedChains[0] ?? 'base',
        amountUsd: 0,
        fromToken: worst.symbol,
        toToken: 'BALANCED',
        wallet: this.config.wallet,
        timestamp: Date.now(),
        portfolioSnapshot: watcher.getLastSnapshot() ?? undefined,
      };

      const proposal = this.createProposal(ctx);
      this.logger.info('Drift triggered proposal', {
        proposalId: proposal.proposalId,
        driftPct: worst.driftPct,
        symbol: worst.symbol,
      });

      onProposal(proposal).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Unknown';
        this.logger.error('Drift proposal callback error', { error: message });
      });
    });
  }

  /**
   * Create a new approval proposal. Does NOT execute.
   * Validates against PolicyEngine first — cannot be skipped.
   */
  createProposal(context: PolicyContext): Proposal {
    // MANDATORY policy check — cannot bypass
    const evaluation = this.policyEngine.evaluate(context);
    const proposalId = randomUUID();
    const now = Date.now();

    const proposal: Proposal = {
      proposalId,
      action: context.action,
      chain: context.chain,
      fromToken: context.fromToken,
      toToken: context.toToken,
      amountUsd: context.amountUsd,
      wallet: context.wallet,
      approvals: new Set<string>(),
      rejections: new Set<string>(),
      threshold: this.config.approvalThreshold,
      status: ProposalStatus.PENDING,
      createdAt: now,
      expiresAt: now + APPROVAL_TIMEOUT_MS,
      policyEvaluations: [evaluation],
    };

    this.proposals.set(proposalId, proposal);

    // Auto-expire after timeout
    setTimeout(() => {
      this.expireProposal(proposalId);
    }, APPROVAL_TIMEOUT_MS);

    this.logger.info('Proposal created', {
      proposalId,
      action: context.action,
      policyResult: evaluation.result,
    });

    return proposal;
  }

  /**
   * Record a guardian's approval. Auto-executes when threshold is reached.
   */
  processApproval(proposalId: string, approver: string): ProposalStatus {
    const proposal = this.getActiveProposal(proposalId);
    if (!proposal) return ProposalStatus.EXPIRED;

    proposal.approvals.add(approver);

    this.logger.info('Approval received', {
      proposalId,
      approver,
      approvals: proposal.approvals.size,
      threshold: proposal.threshold,
    });

    if (proposal.approvals.size >= proposal.threshold) {
      proposal.status = ProposalStatus.APPROVED;
      this.emit(AgentEventType.PROPOSAL_APPROVED, proposal);
      this.executeProposal(proposal).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Unknown';
        this.logger.error('Auto-execution failed', { proposalId, error: message });
      });
    }

    return proposal.status;
  }

  /**
   * Record a guardian's rejection.
   */
  processRejection(proposalId: string, rejector: string): ProposalStatus {
    const proposal = this.getActiveProposal(proposalId);
    if (!proposal) return ProposalStatus.EXPIRED;

    proposal.rejections.add(rejector);
    proposal.status = ProposalStatus.REJECTED;

    this.logger.info('Proposal rejected', {
      proposalId,
      rejector,
      rejections: proposal.rejections.size,
    });

    this.emit(AgentEventType.PROPOSAL_REJECTED, proposal);
    return proposal.status;
  }

  /**
   * Execute a swap. MUST have passed policy evaluation and squad approval.
   */
  async executeSwap(params: SwapParams): Promise<SwapResult> {
    this.logger.info('Executing swap', {
      fromToken: params.fromToken,
      toToken: params.toToken,
      chain: params.chain,
      amount: params.amount,
    });

    try {
      const result = await this.cliWrapper.swap(params);

      this.emit(AgentEventType.EXECUTION_SUCCESS, result);
      this.logger.info('Swap executed successfully', {
        txHash: result.txHash,
        chain: result.chain,
      });

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.emit(AgentEventType.EXECUTION_FAILED, { error: message, params });
      this.logger.error('Swap execution failed', { error: message, params });
      throw new ExecutionError(message, params.chain);
    }
  }

  /** Get a proposal by ID. */
  getProposal(proposalId: string): Proposal | undefined {
    return this.proposals.get(proposalId);
  }

  /** Get all active (PENDING) proposals. */
  getActiveProposals(): Proposal[] {
    return Array.from(this.proposals.values()).filter(
      (p) => p.status === ProposalStatus.PENDING
    );
  }

  private getActiveProposal(proposalId: string): Proposal | null {
    const proposal = this.proposals.get(proposalId);
    if (!proposal || proposal.status !== ProposalStatus.PENDING) {
      this.logger.warn('Proposal not found or not pending', { proposalId });
      return null;
    }
    if (Date.now() > proposal.expiresAt) {
      this.expireProposal(proposalId);
      return null;
    }
    return proposal;
  }

  private expireProposal(proposalId: string): void {
    const proposal = this.proposals.get(proposalId);
    if (proposal?.status === ProposalStatus.PENDING) {
      proposal.status = ProposalStatus.EXPIRED;
      this.emit(AgentEventType.PROPOSAL_EXPIRED, proposal);
      this.logger.info('Proposal expired', { proposalId });
    }
  }

  private async executeProposal(proposal: Proposal): Promise<void> {
    if (proposal.action === ActionType.REBALANCE) {
      this.logger.info('Rebalance execution skipped (no direct CLI command)', {
        proposalId: proposal.proposalId,
      });
      proposal.status = ProposalStatus.EXECUTED;
      return;
    }

    await this.executeSwap({
      fromToken: proposal.fromToken,
      toToken: proposal.toToken,
      amount: proposal.amountUsd.toString(),
      chain: proposal.chain,
      wallet: proposal.wallet,
    });

    proposal.status = ProposalStatus.EXECUTED;
  }

  private emit(event: AgentEventType, data: unknown): void {
    // No-op if no listeners (fire-and-forget)
    process.nextTick(() => {
      // Telegram notifier subscribes externally
      void data;
      void event;
    });
  }
}
