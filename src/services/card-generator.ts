/**
 * CardGenerator — Generates shareable text cards for roast and execution results.
 */

import {
  type CardContent,
  type SwapResult,
  type RoastResult,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';

export class CardGenerator {
  private readonly logger: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger ?? new StructuredLogger('CardGenerator');
  }

  /**
   * Generate a shareable card after a successful execution.
   */
  generateExecutionCard(
    wallet: string,
    result: SwapResult,
    savedUsd: number
  ): CardContent {
    const shortWallet = this.shorten(wallet);
    const date = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    const shortTx = `${result.txHash.slice(0, 8)}...${result.txHash.slice(-6)}`;

    const headline = `🛡️ GuardSquad saved @${shortWallet} $${savedUsd.toFixed(2)} on ${date}`;
    const body =
      `✅ Executed: ${result.amountIn} ${result.fromToken} → ${result.amountOut} ${result.toToken}\n` +
      `⛓ Chain: ${result.chain}\n` +
      `🔗 tx: ${shortTx}\n` +
      `\n*Powered by GuardSquad — Your squad sets the rules. The agent executes.*`;

    this.logger.info('Execution card generated', { wallet, txHash: result.txHash });

    return {
      type: 'execution',
      wallet,
      headline,
      body,
      txHash: result.txHash,
      timestamp: Date.now(),
    };
  }

  /**
   * Generate a shareable card after a wallet roast.
   */
  generateRoastCard(roast: RoastResult): CardContent {
    const shortWallet = this.shorten(roast.walletAddress);
    const headline = `🔥 GuardSquad roasted ${shortWallet}`;
    const body =
      roast.roastLines.map((l) => `• ${l}`).join('\n') +
      `\n\n${roast.portfolioSummary}\n\n` +
      `*Think you can do better? /setup GuardSquad*`;

    this.logger.info('Roast card generated', { wallet: roast.walletAddress });

    return {
      type: 'roast',
      wallet: roast.walletAddress,
      headline,
      body,
      timestamp: Date.now(),
    };
  }

  /**
   * Format a CardContent for Telegram MarkdownV2.
   */
  formatForTelegram(card: CardContent): string {
    return (
      `*${this.escapeMd(card.headline)}*\n\n` +
      `${this.escapeMd(card.body)}`
    );
  }

  /** Format for plain text CLI output. */
  formatForCLI(card: CardContent): string {
    return `${card.headline}\n\n${card.body}`;
  }

  private shorten(address: string): string {
    if (address.startsWith('0x') && address.length === 42) {
      return `${address.slice(0, 6)}...${address.slice(-4)}`;
    }
    return address;
  }

  private escapeMd(text: string): string {
    // Escape Telegram MarkdownV2 special characters
    return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
  }
}
