/**
 * GuardSquad — Main entry point.
 * Bootstraps all components with dependency injection.
 */

import 'dotenv/config';
import { readFile } from 'fs/promises';
import { resolve } from 'path';
import {
  EnvSchema,
  GuardSquadConfigSchema,
  StructuredLogger,
  ConfigurationError,
} from './types/index.js';
import { X402Client } from './intelligence/x402-client.js';
import { ZerionApiService } from './services/zerion-api.js';
import { PortfolioAnalyzer } from './services/portfolio-analyzer.js';
import { PolicyEngine } from './policies/policy-engine.js';
import { ChainLockPolicy } from './policies/chain-lock.js';
import { SpendLimitPolicy } from './policies/spend-limit.js';
import { DrawdownCircuitBreaker } from './policies/drawdown-breaker.js';
import { ExpiryWindowPolicy } from './policies/expiry-window.js';
import { WatcherAgent } from './agents/watcher.js';
import { ExecutorAgent } from './agents/executor.js';
import { ZerionCLIWrapper } from './cli/wrapper.js';
import { TelegramBot } from './interfaces/telegram-bot.js';

const logger = new StructuredLogger('Main');

async function main(): Promise<void> {
  // 1. Validate environment
  const envResult = EnvSchema.safeParse(process.env);
  if (!envResult.success) {
    throw new ConfigurationError(
      `Invalid env: ${envResult.error.issues.map((i) => i.message).join(', ')}`
    );
  }
  const env = envResult.data;

  // 2. Load config
  const configPath = process.argv[2] ?? './guardsquad.json';
  let config;
  try {
    const raw = await readFile(resolve(configPath), 'utf-8');
    config = GuardSquadConfigSchema.parse(JSON.parse(raw));
  } catch {
    logger.warn('No config found, starting bot in setup-only mode');
    const x402 = new X402Client(env.AGENT_WALLET_PRIVATE_KEY);
    const zerion = new ZerionApiService(env.ZERION_API_KEY, x402);
    const bot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, zerion, configPath);
    await bot.launch();
    return;
  }

  // 3. Build components (Dependency Injection)
  const x402 = new X402Client(env.AGENT_WALLET_PRIVATE_KEY);
  const zerion = new ZerionApiService(env.ZERION_API_KEY, x402);
  const analyzer = new PortfolioAnalyzer();
  const cliWrapper = new ZerionCLIWrapper(env.ZERION_CLI_PATH);

  // 4. Build PolicyEngine (Open/Closed — add without modifying)
  const policyEngine = new PolicyEngine();
  policyEngine.addPolicy(new ChainLockPolicy(config.policies.chainLock));
  policyEngine.addPolicy(new SpendLimitPolicy(config.policies.spendLimit));
  policyEngine.addPolicy(new DrawdownCircuitBreaker(config.policies.drawdownBreaker));
  policyEngine.addPolicy(new ExpiryWindowPolicy(config.policies.expiryWindow));

  // 5. Build agents
  const watcher = new WatcherAgent(zerion, config, analyzer);
  const executor = new ExecutorAgent(policyEngine, cliWrapper, config);

  // 6. Build Telegram bot
  const bot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, zerion);
  bot.setExecutor(executor);
  bot.setConfig(config);

  // 7. Wire Observer: executor listens to watcher
  executor.listenTo(watcher, async (proposal) => {
    const chatId = Number(process.env['TELEGRAM_CHAT_ID'] ?? 0);
    if (chatId) {
      await bot.sendApprovalRequest(chatId, proposal);
    }
  });

  // 8. Launch
  logger.info('GuardSquad starting', {
    wallet: config.wallet,
    policies: policyEngine.getPolicyNames(),
    squad: config.squad,
  });

  await bot.launch();
  await watcher.start();

  process.on('SIGINT', () => {
    watcher.stop();
    bot.stop('SIGINT');
    logger.info('GuardSquad shutdown complete');
    process.exit(0);
  });
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Unknown error';
  logger.error('Fatal startup error', { error: message });
  process.exit(1);
});
