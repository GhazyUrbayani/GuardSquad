/**
 * PortfolioAnalyzer — Detects drawdown and allocation drift signals.
 * Stateless analysis functions + AI-powered roast generation.
 */

import {
  type PortfolioSnapshot,
  type PortfolioPosition,
  type DriftSignal,
  type DrawdownSignal,
  type RoastResult,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';

const DRIFT_THRESHOLD_PCT = 5;

/** Roast templates keyed by pattern — fully implemented, no AI call needed */
const ROAST_TEMPLATES = {
  highConcentration: (symbol: string, pct: number) =>
    `${pct.toFixed(0)}% of your portfolio in ${symbol}? Bold strategy. Most people diversify AFTER they lose everything, not before. 🎲`,
  zeroGrowth: (symbol: string) =>
    `${symbol} hasn't moved in 90 days. Your money is literally taking a nap. A very long, very unprofitable nap. 💤`,
  heavyLoss: (symbol: string, pct: number) =>
    `${symbol} is down ${Math.abs(pct).toFixed(1)}% today. Your entry price called — it wants to know why you hate it. 📉`,
  memeHeavy: () =>
    `You're holding more meme coins than a crypto twitter influencer in 2021. How's that working out? 🐸`,
  tinyBalance: (symbol: string, usd: number) =>
    `$${usd.toFixed(2)} in ${symbol}? You're not investing, you're donating to market makers. 💸`,
  noDiversification: (count: number) =>
    `${count} position${count === 1 ? '' : 's'} total? A professional dartboard has more diversification. 🎯`,
  topHeavy: (symbol: string, pct: number) =>
    `Top holding: ${symbol} at ${pct.toFixed(0)}%. Bold of you to put all your dreams in one basket. 🧺`,
  lowValue: (usd: number) =>
    `Total portfolio value: $${usd.toFixed(2)}. Your lunch tomorrow costs more than your DeFi empire. 🥪`,
};

export class PortfolioAnalyzer {
  private readonly logger: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger ?? new StructuredLogger('PortfolioAnalyzer');
  }

  /**
   * Detect drawdown from peak to current value.
   */
  detectDrawdown(
    current: PortfolioSnapshot,
    peakValueUsd: number
  ): DrawdownSignal | null {
    if (peakValueUsd === 0) return null;

    const drawdownPct =
      ((peakValueUsd - current.totalValueUsd) / peakValueUsd) * 100;

    if (drawdownPct <= 0) return null;

    this.logger.info('Drawdown detected', {
      currentValueUsd: current.totalValueUsd,
      peakValueUsd,
      drawdownPct,
    });

    return {
      currentValueUsd: current.totalValueUsd,
      peakValueUsd,
      drawdownPct,
    };
  }

  /**
   * Detect allocation drift from target weights.
   * @param snapshot Current portfolio snapshot
   * @param targets Symbol → target allocation (0–1)
   */
  detectDrift(
    snapshot: PortfolioSnapshot,
    targets: Record<string, number>
  ): DriftSignal[] {
    const driftSignals: DriftSignal[] = [];

    for (const [symbol, targetPct] of Object.entries(targets)) {
      const targetPctScaled = targetPct * 100;
      const position = snapshot.positions.find(
        (p) => p.symbol.toUpperCase() === symbol.toUpperCase()
      );
      const currentPct = position?.allocationPct ?? 0;
      const driftPct = Math.abs(currentPct - targetPctScaled);

      if (driftPct > DRIFT_THRESHOLD_PCT) {
        driftSignals.push({
          symbol,
          currentPct,
          targetPct: targetPctScaled,
          driftPct,
        });

        this.logger.info('Drift detected', {
          symbol,
          currentPct,
          targetPct: targetPctScaled,
          driftPct,
        });
      }
    }

    return driftSignals;
  }

  /**
   * Generate a savage-but-informative roast of a wallet portfolio.
   */
  generateRoast(snapshot: PortfolioSnapshot): RoastResult {
    const lines: string[] = [];
    const { positions, totalValueUsd, wallet } = snapshot;

    // Low total value roast
    if (totalValueUsd < 100) {
      lines.push(ROAST_TEMPLATES.lowValue(totalValueUsd));
    }

    // Concentration roast
    const topPosition = positions.sort((a, b) => b.balanceUsd - a.balanceUsd)[0];
    if (topPosition) {
      lines.push(ROAST_TEMPLATES.topHeavy(topPosition.symbol, topPosition.allocationPct));

      if (topPosition.allocationPct > 70) {
        lines.push(ROAST_TEMPLATES.highConcentration(topPosition.symbol, topPosition.allocationPct));
      }
    }

    // Loss positions roast
    const bigLosers = positions.filter((p) => p.priceDelta24h < -10);
    for (const loser of bigLosers.slice(0, 2)) {
      lines.push(ROAST_TEMPLATES.heavyLoss(loser.symbol, loser.priceDelta24h));
    }

    // Tiny balances roast
    const dustPositions = positions.filter((p) => p.balanceUsd < 5 && p.balanceUsd > 0);
    for (const dust of dustPositions.slice(0, 2)) {
      lines.push(ROAST_TEMPLATES.tinyBalance(dust.symbol, dust.balanceUsd));
    }

    // Low diversification
    if (positions.length < 3) {
      lines.push(ROAST_TEMPLATES.noDiversification(positions.length));
    }

    // Ensure at least one roast line
    if (lines.length === 0) {
      lines.push(
        `Actually... your portfolio is surprisingly decent. Don't let it go to your head. 🤷`
      );
    }

    const topRoastLine = lines[0] ?? 'No roast available.';
    const summary = this.buildSummary(snapshot);
    const shortWallet = `${wallet.slice(0, 6)}...${wallet.slice(-4)}`;

    return {
      walletAddress: wallet,
      roastLines: lines,
      topRoastLine,
      portfolioSummary: summary,
      shareableCard:
        `🔥 GuardSquad roasted ${shortWallet} — "${topRoastLine}"\n` +
        `Portfolio: $${totalValueUsd.toFixed(2)} | ${positions.length} positions\n` +
        `Want a guardian? /setup`,
    };
  }

  private buildSummary(snapshot: PortfolioSnapshot): string {
    const { totalValueUsd, positions } = snapshot;
    const top3 = positions
      .sort((a, b) => b.balanceUsd - a.balanceUsd)
      .slice(0, 3)
      .map((p) => `${p.symbol} (${p.allocationPct.toFixed(1)}%)`)
      .join(', ');

    return (
      `💼 Portfolio Value: $${totalValueUsd.toFixed(2)}\n` +
      `📊 Top Holdings: ${top3 || 'None'}\n` +
      `🔢 Total Positions: ${positions.length}`
    );
  }
}
