import { describe, it, expect } from 'vitest';
import { PortfolioAnalyzer } from '../../src/services/portfolio-analyzer.js';
import type { PortfolioSnapshot, PortfolioPosition } from '../../src/types/index.js';
import { vi } from 'vitest';

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const analyzer = new PortfolioAnalyzer(silentLogger);

const makePosition = (overrides: Partial<PortfolioPosition> = {}): PortfolioPosition => ({
  symbol: 'ETH',
  name: 'Ethereum',
  chain: 'ethereum',
  balanceUsd: 5000,
  balance: 2,
  priceUsd: 2500,
  priceDelta24h: 0,
  allocationPct: 50,
  ...overrides,
});

const makeSnapshot = (overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot => ({
  wallet: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  totalValueUsd: 10_000,
  positions: [makePosition(), makePosition({ symbol: 'USDC', balanceUsd: 5000, allocationPct: 50 })],
  timestamp: Date.now(),
  ...overrides,
});

describe('PortfolioAnalyzer', () => {
  describe('detectDrawdown', () => {
    it('returns null when no drawdown', () => {
      expect(analyzer.detectDrawdown(makeSnapshot(), 10_000)).toBeNull();
    });

    it('returns null when peak is zero', () => {
      expect(analyzer.detectDrawdown(makeSnapshot(), 0)).toBeNull();
    });

    it('detects drawdown correctly', () => {
      const signal = analyzer.detectDrawdown(makeSnapshot({ totalValueUsd: 8000 }), 10_000);
      expect(signal).not.toBeNull();
      expect(signal!.drawdownPct).toBeCloseTo(20);
    });
  });

  describe('detectDrift', () => {
    it('returns empty when no drift', () => {
      const result = analyzer.detectDrift(makeSnapshot(), { ETH: 0.5 });
      expect(result).toHaveLength(0);
    });

    it('detects drift beyond 5% threshold', () => {
      const result = analyzer.detectDrift(makeSnapshot(), { ETH: 0.3 });
      expect(result.length).toBeGreaterThan(0);
      expect(result[0]!.driftPct).toBeGreaterThan(5);
    });

    it('handles missing positions gracefully', () => {
      const result = analyzer.detectDrift(makeSnapshot(), { DOGE: 0.5 });
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('generateRoast', () => {
    it('generates at least one roast line', () => {
      const roast = analyzer.generateRoast(makeSnapshot());
      expect(roast.roastLines.length).toBeGreaterThan(0);
    });

    it('roasts low-value portfolios', () => {
      const roast = analyzer.generateRoast(makeSnapshot({ totalValueUsd: 10 }));
      expect(roast.roastLines.some((l) => l.includes('$'))).toBe(true);
    });

    it('produces a shareable card', () => {
      const roast = analyzer.generateRoast(makeSnapshot());
      expect(roast.shareableCard).toContain('GuardSquad');
    });

    it('includes portfolio summary', () => {
      const roast = analyzer.generateRoast(makeSnapshot());
      expect(roast.portfolioSummary).toContain('Portfolio Value');
    });
  });
});
