import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WatcherAgent } from '../../src/agents/watcher.js';
import { PortfolioAnalyzer } from '../../src/services/portfolio-analyzer.js';
import type { IZerionIntelClient, PortfolioSnapshot, GuardSquadConfig } from '../../src/types/index.js';

const makeSnapshot = (totalValueUsd: number): PortfolioSnapshot => ({
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  totalValueUsd,
  positions: [
    { symbol: 'ETH', name: 'Ethereum', chain: 'ethereum', balanceUsd: totalValueUsd * 0.5, balance: 2, priceUsd: 2500, priceDelta24h: -5, allocationPct: 50 },
    { symbol: 'USDC', name: 'USD Coin', chain: 'base', balanceUsd: totalValueUsd * 0.5, balance: totalValueUsd * 0.5, priceUsd: 1, priceDelta24h: 0, allocationPct: 50 },
  ],
  timestamp: Date.now(),
});

const mockConfig: GuardSquadConfig = {
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  squad: ['@alice', '@bob'],
  approvalThreshold: 2,
  policies: {
    chainLock: { allowedChains: ['base', 'ethereum'] },
    spendLimit: { perTxUsd: 100, dailyUsd: 500 },
    drawdownBreaker: { maxDrawdownPct: 15 },
    expiryWindow: { startHourUTC: 0, endHourUTC: 23, expiryDate: null },
  },
  rebalanceTargets: { ETH: 0.5, USDC: 0.3 },
  watchIntervalMs: 60000,
};

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

describe('WatcherAgent', () => {
  let zerion: IZerionIntelClient;
  let watcher: WatcherAgent;

  beforeEach(() => {
    zerion = {
      getPortfolio: vi.fn().mockResolvedValue(makeSnapshot(10_000)),
      getPositions: vi.fn().mockResolvedValue([]),
    };
    watcher = new WatcherAgent(zerion, mockConfig, new PortfolioAnalyzer(silentLogger), silentLogger);
  });

  it('starts polling and records snapshot', async () => {
    await watcher.start();
    expect(zerion.getPortfolio).toHaveBeenCalledWith(mockConfig.wallet);
    expect(watcher.getLastSnapshot()?.totalValueUsd).toBe(10_000);
    watcher.stop();
  });

  it('stops polling gracefully', async () => {
    await watcher.start();
    watcher.stop();
    expect(watcher.getIsRunning()).toBe(false);
  });

  it('tracks peak value', async () => {
    await watcher.start();
    expect(watcher.getPeakValueUsd()).toBe(10_000);
    watcher.stop();
  });

  it('emits drawdown event when threshold crossed', async () => {
    const handler = vi.fn();
    watcher.onDrawdown(handler);
    (zerion.getPortfolio as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeSnapshot(10_000));
    await watcher.start();
    watcher.stop();
    (zerion.getPortfolio as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeSnapshot(8_000));
    await watcher.start();
    expect(handler).toHaveBeenCalled();
    watcher.stop();
  });

  it('emits drift event when allocation diverges', async () => {
    const handler = vi.fn();
    watcher.onDrift(handler);
    await watcher.start();
    expect(handler).toHaveBeenCalled();
    watcher.stop();
  });

  it('handles API errors without crashing', async () => {
    (zerion.getPortfolio as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('API down'));
    await expect(watcher.start()).resolves.not.toThrow();
    watcher.stop();
  });
});
