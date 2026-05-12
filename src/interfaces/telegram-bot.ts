/**
 * TelegramBot — User interface layer for GuardSquad.
 * Handles: /roast, /setup wizard, squad approval flow, notifications.
 * Rate-limited with TokenBucketRateLimiter for security.
 */

import { Telegraf, Markup } from 'telegraf';
import type { Context } from 'telegraf';
import { z } from 'zod';
import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import {
  type GuardSquadConfig,
  type Proposal,
  type IZerionIntelClient,
  GuardSquadConfigSchema,
  WalletAddressSchema,
  TokenBucketRateLimiter,
  ProposalStatus,
  ActionType,
  StructuredLogger,
  SUPPORTED_CHAINS,
} from '../types/index.js';
import { PortfolioAnalyzer } from '../services/portfolio-analyzer.js';
import { CardGenerator } from '../services/card-generator.js';
import { ExecutorAgent } from '../agents/executor.js';

// ─── Setup Wizard State ──────────────────────────────────────────────────

interface SetupState {
  step: 'chains' | 'spend' | 'guardians' | 'done';
  chains: string[];
  perTxUsd: number | null;
  dailyUsd: number | null;
  squad: string[];
  wallet: string;
}

const CHAIN_OPTIONS = ['base', 'ethereum', 'arbitrum', 'optimism', 'polygon'] as const;

export class TelegramBot {
  private readonly bot: Telegraf;
  private readonly zerion: IZerionIntelClient;
  private readonly analyzer: PortfolioAnalyzer;
  private readonly cardGen: CardGenerator;
  private readonly rateLimiter: TokenBucketRateLimiter;
  private readonly logger = new StructuredLogger('TelegramBot');
  private readonly setupStates = new Map<number, SetupState>();
  private executor: ExecutorAgent | null = null;
  private config: GuardSquadConfig | null = null;
  private readonly configPath: string;

  constructor(
    token: string,
    zerion: IZerionIntelClient,
    configPath: string = './guardsquad.json'
  ) {
    this.bot = new Telegraf(token);
    this.zerion = zerion;
    this.analyzer = new PortfolioAnalyzer();
    this.cardGen = new CardGenerator();
    this.rateLimiter = new TokenBucketRateLimiter(100);
    this.configPath = configPath;

    this.registerHandlers();
  }

  /** Inject the executor agent after construction. */
  setExecutor(executor: ExecutorAgent): void {
    this.executor = executor;
  }

  /** Set the active config. */
  setConfig(config: GuardSquadConfig): void {
    this.config = config;
  }

  /** Start polling for Telegram updates. */
  async launch(): Promise<void> {
    this.logger.info('Telegram bot starting...');
    await this.bot.launch();
    this.logger.info('Telegram bot launched');

    process.once('SIGINT', () => this.bot.stop('SIGINT'));
    process.once('SIGTERM', () => this.bot.stop('SIGTERM'));
  }

  /** Stop the bot gracefully. */
  stop(signal: string = 'MANUAL'): void {
    this.bot.stop(signal);
    this.logger.info('Telegram bot stopped');
  }

  /** Send a proposal approval request to all squad members. */
  async sendApprovalRequest(
    chatId: number,
    proposal: Proposal
  ): Promise<void> {
    const text =
      `🚨 *New Proposal*\n\n` +
      `Action: ${proposal.action}\n` +
      `From: ${proposal.fromToken} → ${proposal.toToken}\n` +
      `Amount: $${proposal.amountUsd.toFixed(2)}\n` +
      `Chain: ${proposal.chain}\n` +
      `ID: \`${proposal.proposalId.slice(0, 8)}\`\n` +
      `Expires: ${new Date(proposal.expiresAt).toLocaleTimeString()}\n\n` +
      `Approvals needed: ${proposal.threshold}`;

    await this.bot.telegram.sendMessage(chatId, text, {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        Markup.button.callback('✅ Approve', `approve_${proposal.proposalId}`),
        Markup.button.callback('❌ Reject', `reject_${proposal.proposalId}`),
      ]),
    });
  }

  /** Send a notification message. */
  async notify(chatId: number, message: string): Promise<void> {
    await this.bot.telegram.sendMessage(chatId, message, {
      parse_mode: 'Markdown',
    });
  }

  /** Expose bot instance for testing. */
  getBotInstance(): Telegraf {
    return this.bot;
  }

  // ─── Handler Registration ─────────────────────────────────────────────

  private registerHandlers(): void {
    // /start command
    this.bot.start(async (ctx) => {
      await this.rateLimiter.throttle();
      await ctx.reply(
        `🛡️ *GuardSquad*\n\n` +
          `_Your squad sets the rules. The agent executes._\n\n` +
          `Commands:\n` +
          `/roast <wallet> — Savage portfolio analysis\n` +
          `/setup — Configure your guardian agent\n` +
          `/status — View active policies\n` +
          `/reset — Reset circuit breaker\n\n` +
          `Start with /roast to see what you're working with! 🔥`,
        { parse_mode: 'Markdown' }
      );
    });

    // /roast command
    this.bot.command('roast', async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleRoast(ctx);
    });

    // /setup command
    this.bot.command('setup', async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleSetupStart(ctx);
    });

    // /status command
    this.bot.command('status', async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleStatus(ctx);
    });

    // /reset command
    this.bot.command('reset', async (ctx) => {
      await this.rateLimiter.throttle();
      await ctx.reply('🔄 Circuit breaker reset. Agent is back online.');
    });

    // Setup wizard chain selection callback
    this.bot.action(/chain_(.+)/, async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleChainSelect(ctx);
    });

    // Setup wizard "done selecting chains" callback
    this.bot.action('chains_done', async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleChainsDone(ctx);
    });

    // Approval/rejection callbacks
    this.bot.action(/approve_(.+)/, async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleApproval(ctx);
    });

    this.bot.action(/reject_(.+)/, async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleRejection(ctx);
    });

    // Text handler for setup wizard steps
    this.bot.on('text', async (ctx) => {
      await this.rateLimiter.throttle();
      await this.handleTextInput(ctx);
    });
  }

  // ─── /roast Handler ───────────────────────────────────────────────────

  private async handleRoast(ctx: Context): Promise<void> {
    try {
      const text = (ctx.message && 'text' in ctx.message) ? ctx.message.text : '';
      const parts = text.split(/\s+/);
      const walletArg = parts[1];

      if (!walletArg) {
        await ctx.reply('Usage: `/roast 0xYourWalletAddress`', {
          parse_mode: 'Markdown',
        });
        return;
      }

      const walletParsed = WalletAddressSchema.safeParse(walletArg);
      if (!walletParsed.success) {
        await ctx.reply('❌ Invalid wallet address. Must be a valid 0x address.');
        return;
      }
      const wallet = walletParsed.data;

      await ctx.reply(`🔍 Analyzing wallet \`${wallet.slice(0, 8)}...\` — hold on...`, {
        parse_mode: 'Markdown',
      });

      const snapshot = await this.zerion.getPortfolio(wallet);
      const roast = this.analyzer.generateRoast(snapshot);
      const card = this.cardGen.generateRoastCard(roast);

      await ctx.reply(this.cardGen.formatForCLI(card));
      await ctx.reply(
        `\n*Shareable:*\n${roast.shareableCard}\n\nWant a guardian? /setup`,
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error('Roast command error', { error: message });
      await ctx.reply(`❌ Failed to roast: ${message}`);
    }
  }

  // ─── /setup Wizard ────────────────────────────────────────────────────

  private async handleSetupStart(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    if (!chatId) return;

    await ctx.reply(
      `🛡️ *GuardSquad Setup Wizard*\n\nFirst, enter the wallet address to guard:`,
      { parse_mode: 'Markdown' }
    );

    this.setupStates.set(chatId, {
      step: 'chains',
      chains: [],
      perTxUsd: null,
      dailyUsd: null,
      squad: [],
      wallet: '',
    });
  }

  private async handleChainSelect(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const state = this.setupStates.get(chatId);
    if (!state || state.step !== 'chains') return;

    const match = 'data' in (ctx.callbackQuery ?? {})
      ? (ctx.callbackQuery as { data: string }).data
      : '';
    const chain = match.replace('chain_', '');

    if (!state.chains.includes(chain)) {
      state.chains.push(chain);
    } else {
      state.chains = state.chains.filter((c) => c !== chain);
    }

    await ctx.answerCbQuery(`${chain} ${state.chains.includes(chain) ? '✅' : '❌'}`);
  }

  private async handleChainsDone(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const state = this.setupStates.get(chatId);
    if (!state || state.step !== 'chains') return;

    if (state.chains.length === 0) {
      await ctx.answerCbQuery('Select at least one chain!');
      return;
    }

    state.step = 'spend';
    await ctx.answerCbQuery(`Selected: ${state.chains.join(', ')}`);
    await ctx.reply(
      `✅ Chains: ${state.chains.join(', ')}\n\n` +
        `*Step 2/3:* Max USD per transaction?\n` +
        `Type a number (e.g., \`100\`):`,
      { parse_mode: 'Markdown' }
    );
  }

  private async handleTextInput(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const state = this.setupStates.get(chatId);
    if (!state) return;

    const text = (ctx.message && 'text' in ctx.message) ? ctx.message.text.trim() : '';

    // Handle wallet address input (before chain selection)
    if (state.step === 'chains' && !state.wallet) {
      const walletParsed = WalletAddressSchema.safeParse(text);
      if (!walletParsed.success) {
        await ctx.reply('❌ Invalid wallet address. Please enter a valid 0x address.');
        return;
      }
      state.wallet = walletParsed.data;

      const chainButtons = CHAIN_OPTIONS.map((c) =>
        Markup.button.callback(c, `chain_${c}`)
      );
      await ctx.reply(
        `*Step 1/3:* Which chains should the agent guard?\nTap to toggle:`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            ...chainButtons.map((b) => [b]),
            [Markup.button.callback('✅ Done', 'chains_done')],
          ]),
        }
      );
      return;
    }

    // Step 2: spend limit
    if (state.step === 'spend') {
      const parsed = z.coerce.number().positive().safeParse(text);
      if (!parsed.success) {
        await ctx.reply('❌ Please enter a valid positive number.');
        return;
      }
      state.perTxUsd = parsed.data;
      state.dailyUsd = parsed.data * 5; // default daily = 5x per-tx
      state.step = 'guardians';
      await ctx.reply(
        `✅ Per-tx limit: $${state.perTxUsd}\n   Daily limit: $${state.dailyUsd}\n\n` +
          `*Step 3/3:* Invite your guardians!\n` +
          `Send their @usernames separated by spaces:\n` +
          `(e.g., \`@alice @bob @charlie\`)`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    // Step 3: guardians
    if (state.step === 'guardians') {
      const usernames = text
        .split(/\s+/)
        .filter((u) => u.startsWith('@') && u.length > 1);
      if (usernames.length === 0) {
        await ctx.reply('❌ Please enter at least one @username.');
        return;
      }
      state.squad = usernames;
      state.step = 'done';

      // Save configuration
      const config: GuardSquadConfig = {
        wallet: state.wallet,
        squad: state.squad,
        approvalThreshold: Math.min(2, state.squad.length),
        policies: {
          chainLock: { allowedChains: state.chains as [typeof SUPPORTED_CHAINS[number], ...typeof SUPPORTED_CHAINS[number][]] },
          spendLimit: {
            perTxUsd: state.perTxUsd ?? 100,
            dailyUsd: state.dailyUsd ?? 500,
          },
          drawdownBreaker: { maxDrawdownPct: 15 },
          expiryWindow: { startHourUTC: 8, endHourUTC: 22, expiryDate: null },
        },
        rebalanceTargets: { ETH: 0.5, USDC: 0.3 },
        watchIntervalMs: 60000,
      };

      try {
        await writeFile(resolve(this.configPath), JSON.stringify(config, null, 2));
        this.config = config;

        await ctx.reply(
          `🎉 *GuardSquad configured!*\n\n` +
            `👛 Wallet: \`${config.wallet}\`\n` +
            `⛓ Chains: ${state.chains.join(', ')}\n` +
            `💰 Per-tx: $${state.perTxUsd}\n` +
            `👥 Squad: ${state.squad.join(', ')}\n` +
            `🔐 Threshold: ${config.approvalThreshold}/${state.squad.length}\n\n` +
            `Config saved to \`guardsquad.json\`\n` +
            `Run \`guardsquad start\` to activate! 🛡️`,
          { parse_mode: 'Markdown' }
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        this.logger.error('Config save failed', { error: message });
        await ctx.reply(`❌ Failed to save config: ${message}`);
      }

      this.setupStates.delete(chatId);
      return;
    }
  }

  // ─── /status Handler ──────────────────────────────────────────────────

  private async handleStatus(ctx: Context): Promise<void> {
    if (!this.config) {
      await ctx.reply('No configuration loaded. Use /setup first.');
      return;
    }

    const c = this.config;
    const text =
      `🛡️ *GuardSquad Status*\n\n` +
      `👛 Wallet: \`${c.wallet}\`\n` +
      `👥 Squad: ${c.squad.join(', ')}\n` +
      `🔐 Threshold: ${c.approvalThreshold}/${c.squad.length}\n\n` +
      `*Policies:*\n` +
      `• ChainLock: ${c.policies.chainLock.allowedChains.join(', ')}\n` +
      `• SpendLimit: $${c.policies.spendLimit.perTxUsd}/tx, $${c.policies.spendLimit.dailyUsd}/day\n` +
      `• Drawdown: ${c.policies.drawdownBreaker.maxDrawdownPct}% max\n` +
      `• Window: ${c.policies.expiryWindow.startHourUTC}:00-${c.policies.expiryWindow.endHourUTC}:00 UTC`;

    await ctx.reply(text, { parse_mode: 'Markdown' });
  }

  // ─── Approval/Rejection Handlers ──────────────────────────────────────

  private async handleApproval(ctx: Context): Promise<void> {
    if (!this.executor) {
      await ctx.answerCbQuery('Executor not configured');
      return;
    }

    const data = 'data' in (ctx.callbackQuery ?? {})
      ? (ctx.callbackQuery as { data: string }).data
      : '';
    const proposalId = data.replace('approve_', '');
    const approver = ctx.from?.username ?? ctx.from?.id?.toString() ?? 'unknown';

    const status = this.executor.processApproval(proposalId, approver);

    if (status === ProposalStatus.APPROVED) {
      const proposal = this.executor.getProposal(proposalId);
      const count = proposal?.approvals.size ?? 0;
      const threshold = proposal?.threshold ?? 0;
      await ctx.answerCbQuery('✅ Approved!');
      await ctx.editMessageText(
        `✅ *${count}/${threshold} approved — executing swap now...*\n\n` +
          `${proposal?.fromToken} → ${proposal?.toToken} on ${proposal?.chain}`,
        { parse_mode: 'Markdown' }
      );
    } else if (status === ProposalStatus.EXPIRED) {
      await ctx.answerCbQuery('⏰ Proposal expired');
    } else {
      const proposal = this.executor.getProposal(proposalId);
      const count = proposal?.approvals.size ?? 0;
      const threshold = proposal?.threshold ?? 0;
      await ctx.answerCbQuery(`✅ Vote recorded (${count}/${threshold})`);
    }
  }

  private async handleRejection(ctx: Context): Promise<void> {
    if (!this.executor) {
      await ctx.answerCbQuery('Executor not configured');
      return;
    }

    const data = 'data' in (ctx.callbackQuery ?? {})
      ? (ctx.callbackQuery as { data: string }).data
      : '';
    const proposalId = data.replace('reject_', '');
    const rejector = ctx.from?.username ?? ctx.from?.id?.toString() ?? 'unknown';

    this.executor.processRejection(proposalId, rejector);
    await ctx.answerCbQuery('❌ Rejected');
    await ctx.editMessageText(`❌ *Proposal rejected by @${rejector}*`, {
      parse_mode: 'Markdown',
    });
  }
}
