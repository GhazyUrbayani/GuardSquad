/**
 * GuardSquad — Core Type Definitions
 * All shared types, interfaces, enums, and Zod schemas.
 */

import { z } from 'zod';

// ─── Constants ──────────────────────────────────────────────────────────

export const SUPPORTED_CHAINS = [
  'ethereum',
  'base',
  'arbitrum',
  'optimism',
  'polygon',
  'avalanche',
  'bsc',
  'zksync',
  'linea',
  'scroll',
] as const;

export const DEFAULT_APPROVAL_THRESHOLD = 2;
export const DEFAULT_WATCH_INTERVAL_MS = 60_000;
export const DEFAULT_MAX_DRAWDOWN_PCT = 15;
export const DEFAULT_SPEND_LIMIT_PER_TX_USD = 100;
export const DEFAULT_SPEND_LIMIT_DAILY_USD = 500;
export const APPROVAL_TIMEOUT_MS = 5 * 60 * 1_000; // 5 minutes
export const RATE_LIMIT_INTERVAL_MS = 100;

// ─── Enums ──────────────────────────────────────────────────────────────

export enum PolicyResult {
  PASS = 'PASS',
  FAIL = 'FAIL',
}

export enum ProposalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  EXPIRED = 'EXPIRED',
  EXECUTED = 'EXECUTED',
}

export enum AgentEventType {
  DRAWDOWN_DETECTED = 'DRAWDOWN_DETECTED',
  DRIFT_DETECTED = 'DRIFT_DETECTED',
  PROPOSAL_CREATED = 'PROPOSAL_CREATED',
  PROPOSAL_APPROVED = 'PROPOSAL_APPROVED',
  PROPOSAL_REJECTED = 'PROPOSAL_REJECTED',
  PROPOSAL_EXPIRED = 'PROPOSAL_EXPIRED',
  EXECUTION_SUCCESS = 'EXECUTION_SUCCESS',
  EXECUTION_FAILED = 'EXECUTION_FAILED',
  CIRCUIT_BREAKER_TRIPPED = 'CIRCUIT_BREAKER_TRIPPED',
  CIRCUIT_BREAKER_RESET = 'CIRCUIT_BREAKER_RESET',
  POLICY_VIOLATION = 'POLICY_VIOLATION',
}

export enum LogLevel {
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error',
}

export enum ActionType {
  SWAP = 'swap',
  BRIDGE = 'bridge',
  REBALANCE = 'rebalance',
}

// ─── Zod Schemas ────────────────────────────────────────────────────────

export const ChainSchema = z.enum(SUPPORTED_CHAINS);
export type Chain = z.infer<typeof ChainSchema>;

export const ChainLockConfigSchema = z.object({
  allowedChains: z.array(ChainSchema).min(1),
});

export const SpendLimitConfigSchema = z.object({
  perTxUsd: z.number().positive(),
  dailyUsd: z.number().positive(),
});

export const DrawdownBreakerConfigSchema = z.object({
  maxDrawdownPct: z.number().positive().max(100),
});

export const ExpiryWindowConfigSchema = z.object({
  startHourUTC: z.number().int().min(0).max(23),
  endHourUTC: z.number().int().min(0).max(23),
  expiryDate: z.string().datetime().nullable(),
});

export const PoliciesConfigSchema = z.object({
  chainLock: ChainLockConfigSchema,
  spendLimit: SpendLimitConfigSchema,
  drawdownBreaker: DrawdownBreakerConfigSchema,
  expiryWindow: ExpiryWindowConfigSchema,
});

export const RebalanceTargetsSchema = z.record(z.string(), z.number().min(0).max(1));

export const GuardSquadConfigSchema = z.object({
  wallet: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid Ethereum address'),
  squad: z.array(z.string().min(1)).min(1),
  approvalThreshold: z.number().int().positive(),
  policies: PoliciesConfigSchema,
  rebalanceTargets: RebalanceTargetsSchema,
  watchIntervalMs: z.number().int().positive().default(DEFAULT_WATCH_INTERVAL_MS),
});

export const EnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1, 'TELEGRAM_BOT_TOKEN is required'),
  ZERION_API_KEY: z.string().min(1, 'ZERION_API_KEY is required'),
  AGENT_WALLET_PRIVATE_KEY: z.string().min(1, 'AGENT_WALLET_PRIVATE_KEY is required'),
  AGENT_WALLET_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid AGENT_WALLET_ADDRESS'),
  ZERION_CLI_PATH: z.string().min(1).default('../zerion-ai'),
});

export const WalletAddressSchema = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid wallet address');

export const TelegramUsernameSchema = z
  .string()
  .regex(/^@[a-zA-Z0-9_]{5,32}$/, 'Invalid Telegram username');

// ─── Derived Types ──────────────────────────────────────────────────────

export type GuardSquadConfig = z.infer<typeof GuardSquadConfigSchema>;
export type PoliciesConfig = z.infer<typeof PoliciesConfigSchema>;
export type ChainLockConfig = z.infer<typeof ChainLockConfigSchema>;
export type SpendLimitConfig = z.infer<typeof SpendLimitConfigSchema>;
export type DrawdownBreakerConfig = z.infer<typeof DrawdownBreakerConfigSchema>;
export type ExpiryWindowConfig = z.infer<typeof ExpiryWindowConfigSchema>;
export type EnvConfig = z.infer<typeof EnvSchema>;

// ─── Domain Interfaces ─────────────────────────────────────────────────

export interface PortfolioPosition {
  symbol: string;
  name: string;
  chain: string;
  balanceUsd: number;
  balance: number;
  priceUsd: number;
  priceDelta24h: number;
  allocationPct: number;
}

export interface PortfolioSnapshot {
  wallet: string;
  totalValueUsd: number;
  positions: PortfolioPosition[];
  timestamp: number;
}

export interface PolicyContext {
  action: ActionType;
  chain: string;
  amountUsd: number;
  fromToken: string;
  toToken: string;
  wallet: string;
  timestamp: number;
  portfolioSnapshot?: PortfolioSnapshot;
}

export interface PolicyEvaluation {
  result: PolicyResult;
  policyName: string;
  message: string;
}

export interface Proposal {
  proposalId: string;
  action: ActionType;
  chain: string;
  fromToken: string;
  toToken: string;
  amountUsd: number;
  wallet: string;
  approvals: Set<string>;
  rejections: Set<string>;
  threshold: number;
  status: ProposalStatus;
  createdAt: number;
  expiresAt: number;
  policyEvaluations: PolicyEvaluation[];
}

export interface SwapParams {
  fromToken: string;
  toToken: string;
  amount: string;
  chain: string;
  wallet: string;
  slippage?: number;
}

export interface SwapResult {
  success: boolean;
  txHash: string;
  fromToken: string;
  toToken: string;
  amountIn: string;
  amountOut: string;
  chain: string;
  gasUsed: string;
}

export interface DriftSignal {
  symbol: string;
  currentPct: number;
  targetPct: number;
  driftPct: number;
}

export interface DrawdownSignal {
  currentValueUsd: number;
  peakValueUsd: number;
  drawdownPct: number;
}

export interface AgentEvent {
  type: AgentEventType;
  timestamp: number;
  data: Record<string, unknown>;
}

export interface X402PaymentReceipt {
  paymentHash: string;
  amountPaidUsd: number;
  timestamp: number;
  endpoint: string;
}

export interface RoastResult {
  walletAddress: string;
  roastLines: string[];
  topRoastLine: string;
  portfolioSummary: string;
  shareableCard: string;
}

export interface CardContent {
  type: 'roast' | 'execution';
  wallet: string;
  headline: string;
  body: string;
  txHash?: string;
  timestamp: number;
}

// ─── Watcher Interface ─────────────────────────────────────────────────

export interface IWatcherAgent {
  start(): Promise<void>;
  stop(): void;
  onDrawdown(handler: (signal: DrawdownSignal) => void): void;
  onDrift(handler: (signals: DriftSignal[]) => void): void;
}

// ─── Executor Interface ─────────────────────────────────────────────────

export interface IExecutorAgent {
  executeSwap(params: SwapParams): Promise<SwapResult>;
  createProposal(context: PolicyContext): Proposal;
  processApproval(proposalId: string, approver: string): ProposalStatus;
  processRejection(proposalId: string, rejector: string): ProposalStatus;
}

// ─── Policy Interface ───────────────────────────────────────────────────

export interface IPolicy {
  readonly name: string;
  evaluate(context: PolicyContext): PolicyEvaluation;
}

// ─── Zerion API Types ───────────────────────────────────────────────────

export interface ZerionPortfolioResponse {
  data: {
    attributes: {
      positions_distribution_by_chain: Record<string, number>;
      total: {
        positions: number;
      };
    };
  };
}

export interface ZerionPositionAttributes {
  name: string;
  position_type: string;
  quantity: {
    float: number;
  };
  value: number;
  price: number;
  changes: {
    percent_1d: number;
  };
  fungible_info: {
    name: string;
    symbol: string;
  };
  chain: string;
}

export interface ZerionPositionData {
  attributes: ZerionPositionAttributes;
}

export interface ZerionPositionsResponse {
  data: ZerionPositionData[];
}

// ─── Logger Interface ───────────────────────────────────────────────────

export interface ILogger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

// ─── X402 Client Interface ──────────────────────────────────────────────

export interface IX402Client {
  makeRequest(url: string, options?: RequestInit): Promise<Response>;
  getDailySpend(): number;
  resetDailySpend(): void;
}

// ─── Zerion Intel Client Interface ──────────────────────────────────────

export interface IZerionIntelClient {
  getPortfolio(wallet: string): Promise<PortfolioSnapshot>;
  getPositions(wallet: string): Promise<PortfolioPosition[]>;
}

// ─── CLI Command Interface ──────────────────────────────────────────────

export interface CLICommand {
  name: string;
  description: string;
  execute(args: string[]): Promise<void>;
}

// ─── Custom Errors ──────────────────────────────────────────────────────

export class PolicyViolationError extends Error {
  public readonly policyName: string;
  public readonly evaluation: PolicyEvaluation;

  constructor(evaluation: PolicyEvaluation) {
    super(`Policy violation [${evaluation.policyName}]: ${evaluation.message}`);
    this.name = 'PolicyViolationError';
    this.policyName = evaluation.policyName;
    this.evaluation = evaluation;
  }
}

export class ExecutionError extends Error {
  public readonly txHash?: string;
  public readonly chain: string;

  constructor(message: string, chain: string, txHash?: string) {
    super(message);
    this.name = 'ExecutionError';
    this.chain = chain;
    this.txHash = txHash;
  }
}

export class X402PaymentError extends Error {
  public readonly endpoint: string;
  public readonly statusCode: number;

  constructor(endpoint: string, statusCode: number, message: string) {
    super(`x402 payment failed for ${endpoint}: ${message}`);
    this.name = 'X402PaymentError';
    this.endpoint = endpoint;
    this.statusCode = statusCode;
  }
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

// ─── Logger Implementation ──────────────────────────────────────────────

export class StructuredLogger implements ILogger {
  private readonly context: string;

  constructor(context: string) {
    this.context = context;
  }

  info(message: string, data?: Record<string, unknown>): void {
    this.log(LogLevel.INFO, message, data);
  }

  warn(message: string, data?: Record<string, unknown>): void {
    this.log(LogLevel.WARN, message, data);
  }

  error(message: string, data?: Record<string, unknown>): void {
    this.log(LogLevel.ERROR, message, data);
  }

  private log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
    const entry = {
      level,
      context: this.context,
      message,
      timestamp: new Date().toISOString(),
      ...data,
    };
    const output = JSON.stringify(entry);

    switch (level) {
      case LogLevel.ERROR:
        console.error(output);
        break;
      case LogLevel.WARN:
        console.warn(output);
        break;
      default:
        console.log(output);
    }
  }
}

// ─── Token Bucket Rate Limiter ──────────────────────────────────────────

export class TokenBucketRateLimiter {
  private lastCall: number = 0;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs: number = RATE_LIMIT_INTERVAL_MS) {
    this.minIntervalMs = minIntervalMs;
  }

  async throttle(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastCall;
    if (elapsed < this.minIntervalMs) {
      const waitTime = this.minIntervalMs - elapsed;
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }
    this.lastCall = Date.now();
  }
}
