/**
 * WatcherAgent — Read-only observer that polls portfolio state.
 * Observer Pattern: emits events consumed by ExecutorAgent.
 * Interface Segregation: only read operations exposed here.
 */

import { EventEmitter } from 'events';
import {
  type IWatcherAgent,
  type IZerionIntelClient,
  type GuardSquadConfig,
  type DrawdownSignal,
  type DriftSignal,
  type PortfolioSnapshot,
  AgentEventType,
  DEFAULT_WATCH_INTERVAL_MS,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';
import { PortfolioAnalyzer } from '../services/portfolio-analyzer.js';

export class WatcherAgent extends EventEmitter implements IWatcherAgent {
  private readonly zerion: IZerionIntelClient;
  private readonly config: GuardSquadConfig;
  private readonly analyzer: PortfolioAnalyzer;
  private readonly logger: ILogger;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private peakValueUsd: number = 0;
  private lastSnapshot: PortfolioSnapshot | null = null;
  private isRunning: boolean = false;

  constructor(
    zerion: IZerionIntelClient,
    config: GuardSquadConfig,
    analyzer?: PortfolioAnalyzer,
    logger?: ILogger
  ) {
    super();
    this.zerion = zerion;
    this.config = config;
    this.analyzer = analyzer ?? new PortfolioAnalyzer();
    this.logger = logger ?? new StructuredLogger('WatcherAgent');
  }

  /**
   * Start polling the portfolio at the configured interval.
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      this.logger.warn('WatcherAgent already running');
      return;
    }

    this.isRunning = true;
    this.logger.info('WatcherAgent started', {
      wallet: this.config.wallet,
      intervalMs: this.config.watchIntervalMs ?? DEFAULT_WATCH_INTERVAL_MS,
    });

    // Run immediately on start, then on interval
    await this.poll();

    const intervalMs = this.config.watchIntervalMs ?? DEFAULT_WATCH_INTERVAL_MS;
    this.intervalId = setInterval(() => {
      this.poll().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Unknown error';
        this.logger.error('Poll error', { error: message });
      });
    }, intervalMs);
  }

  /** Stop polling. */
  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
    this.logger.info('WatcherAgent stopped');
  }

  /** Register a drawdown event handler. */
  onDrawdown(handler: (signal: DrawdownSignal) => void): void {
    this.on(AgentEventType.DRAWDOWN_DETECTED, handler);
  }

  /** Register a drift event handler. */
  onDrift(handler: (signals: DriftSignal[]) => void): void {
    this.on(AgentEventType.DRIFT_DETECTED, handler);
  }

  /** Expose last snapshot for inspection. */
  getLastSnapshot(): PortfolioSnapshot | null {
    return this.lastSnapshot;
  }

  /** Expose peak value for inspection. */
  getPeakValueUsd(): number {
    return this.peakValueUsd;
  }

  /** Check if the agent is currently running. */
  getIsRunning(): boolean {
    return this.isRunning;
  }

  private async poll(): Promise<void> {
    try {
      const snapshot = await this.zerion.getPortfolio(this.config.wallet);
      this.lastSnapshot = snapshot;

      // Update peak value
      if (snapshot.totalValueUsd > this.peakValueUsd) {
        this.peakValueUsd = snapshot.totalValueUsd;
      }

      this.logger.info('Portfolio polled', {
        wallet: this.config.wallet,
        totalValueUsd: snapshot.totalValueUsd,
        positions: snapshot.positions.length,
      });

      // Check for drawdown
      const drawdownSignal = this.analyzer.detectDrawdown(snapshot, this.peakValueUsd);
      if (drawdownSignal) {
        const threshold = this.config.policies.drawdownBreaker.maxDrawdownPct;
        if (drawdownSignal.drawdownPct >= threshold) {
          this.logger.warn('Drawdown threshold crossed', {
            drawdownPct: drawdownSignal.drawdownPct,
            threshold,
          });
          this.emit(AgentEventType.DRAWDOWN_DETECTED, drawdownSignal);
        }
      }

      // Check for allocation drift
      if (Object.keys(this.config.rebalanceTargets).length > 0) {
        const driftSignals = this.analyzer.detectDrift(
          snapshot,
          this.config.rebalanceTargets
        );
        if (driftSignals.length > 0) {
          this.logger.info('Drift detected', { count: driftSignals.length });
          this.emit(AgentEventType.DRIFT_DETECTED, driftSignals);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error('Failed to poll portfolio', { error: message });
    }
  }
}
