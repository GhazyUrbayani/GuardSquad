#!/usr/bin/env node
/**
 * GuardSquad CLI commands extension for zerion-ai fork.
 * Adds: guardsquad start | roast | status | policy set/list/reset
 */

import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import 'dotenv/config';
import {
  GuardSquadConfigSchema,
  EnvSchema,
  WalletAddressSchema,
  StructuredLogger,
} from '../../types/index.js';
import { ZerionApiService } from '../../services/zerion-api.js';
import { PortfolioAnalyzer } from '../../services/portfolio-analyzer.js';
import { CardGenerator } from '../../services/card-generator.js';
import { X402Client } from '../../intelligence/x402-client.js';
import { WatcherAgent } from '../../agents/watcher.js';
import { ExecutorAgent } from '../../agents/executor.js';
import { PolicyEngine } from '../../policies/policy-engine.js';
import { ChainLockPolicy } from '../../policies/chain-lock.js';
import { SpendLimitPolicy } from '../../policies/spend-limit.js';
import { DrawdownCircuitBreaker } from '../../policies/drawdown-breaker.js';
import { ExpiryWindowPolicy } from '../../policies/expiry-window.js';
import { ZerionCLIWrapper } from '../wrapper.js';

const logger = new StructuredLogger('GuardSquadCLI');

async function loadConfig(configPath: string) {
  const raw = await readFile(resolve(configPath), 'utf-8');
  return GuardSquadConfigSchema.parse(JSON.parse(raw));
}

function buildPolicyEngine(config: Awaited<ReturnType<typeof loadConfig>>) {
  const engine = new PolicyEngine();
  engine.addPolicy(new ChainLockPolicy(config.policies.chainLock));
  engine.addPolicy(new SpendLimitPolicy(config.policies.spendLimit));
  engine.addPolicy(new DrawdownCircuitBreaker(config.policies.drawdownBreaker));
  engine.addPolicy(new ExpiryWindowPolicy(config.policies.expiryWindow));
  return engine;
}

async function cmdStart(args: string[]) {
  const walletIdx = args.indexOf('--wallet');
  const configIdx = args.indexOf('--config');

  const wallet = walletIdx !== -1 ? args[walletIdx + 1] : undefined;
  const configPath = configIdx !== -1 ? args[configIdx + 1] : './guardsquad.json';

  if (!wallet) {
    console.error('Usage: guardsquad start --wallet <address> [--config ./guardsquad.json]');
    process.exit(1);
  }

  WalletAddressSchema.parse(wallet);

  const env = EnvSchema.parse(process.env);
  const config = await loadConfig(configPath ?? './guardsquad.json');
  config.wallet = wallet;

  const x402 = new X402Client(env.AGENT_WALLET_PRIVATE_KEY);
  const zerion = new ZerionApiService(env.ZERION_API_KEY, x402);
  const analyzer = new PortfolioAnalyzer();
  const engine = buildPolicyEngine(config);
  const cli = new ZerionCLIWrapper(env.ZERION_CLI_PATH);

  const watcher = new WatcherAgent(zerion, config, analyzer);
  const executor = new ExecutorAgent(engine, cli, config);

  executor.listenTo(watcher, async (proposal) => {
    console.log('\n🚨 PROPOSAL CREATED');
    console.log(`   ID: ${proposal.proposalId}`);
    console.log(`   Action: ${proposal.action} ${proposal.fromToken} → ${proposal.toToken}`);
    console.log(`   Amount: $${proposal.amountUsd}`);
    console.log(`   Expires: ${new Date(proposal.expiresAt).toISOString()}`);
    console.log('   Awaiting squad approval...');
  });

  console.log(`🛡️  GuardSquad started for wallet ${wallet}`);
  console.log(`📋 Policies: ${engine.getPolicyNames().join(', ')}`);
  console.log(`⏱  Watch interval: ${config.watchIntervalMs}ms`);
  console.log('Press Ctrl+C to stop.\n');

  await watcher.start();

  process.on('SIGINT', () => {
    watcher.stop();
    console.log('\n👋 GuardSquad stopped.');
    process.exit(0);
  });
}

async function cmdRoast(args: string[]) {
  const wallet = args[0];
  if (!wallet) {
    console.error('Usage: guardsquad roast <wallet_address>');
    process.exit(1);
  }

  WalletAddressSchema.parse(wallet);
  const env = EnvSchema.parse(process.env);

  const x402 = new X402Client(env.AGENT_WALLET_PRIVATE_KEY);
  const zerion = new ZerionApiService(env.ZERION_API_KEY, x402);
  const analyzer = new PortfolioAnalyzer();
  const cardGen = new CardGenerator();

  console.log(`🔍 Fetching portfolio for ${wallet}...`);
  const snapshot = await zerion.getPortfolio(wallet);
  const roast = analyzer.generateRoast(snapshot);
  const card = cardGen.generateRoastCard(roast);

  console.log('\n🔥 ROAST RESULT\n');
  console.log(cardGen.formatForCLI(card));
  console.log('\n📋 Shareable Card:');
  console.log('─'.repeat(60));
  console.log(roast.shareableCard);
}

async function cmdStatus(args: string[]) {
  const configIdx = args.indexOf('--config');
  const configPath = configIdx !== -1 ? args[configIdx + 1] : './guardsquad.json';

  const config = await loadConfig(configPath ?? './guardsquad.json');
  const engine = buildPolicyEngine(config);

  console.log('🛡️  GuardSquad Status\n');
  console.log(`Wallet: ${config.wallet}`);
  console.log(`Squad: ${config.squad.join(', ')}`);
  console.log(`Threshold: ${config.approvalThreshold}/${config.squad.length}`);
  console.log(`\nActive Policies:`);
  for (const name of engine.getPolicyNames()) {
    console.log(`  ✅ ${name}`);
  }
  console.log(`\nRebalance Targets:`);
  for (const [symbol, weight] of Object.entries(config.rebalanceTargets)) {
    console.log(`  ${symbol}: ${(weight * 100).toFixed(0)}%`);
  }
}

async function cmdPolicySet(args: string[]) {
  const [key, value, configFlag, configPath] = args;
  if (!key || !value) {
    console.error('Usage: guardsquad policy set <key> <value> [--config path]');
    process.exit(1);
  }

  const path = configFlag === '--config' && configPath ? configPath : './guardsquad.json';
  const raw = await readFile(resolve(path), 'utf-8');
  const config: Record<string, unknown> = JSON.parse(raw);

  const parts = key.split('.');
  let obj: Record<string, unknown> = config;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (part && typeof obj[part] === 'object' && obj[part] !== null) {
      obj = obj[part] as Record<string, unknown>;
    }
  }
  const lastKey = parts[parts.length - 1];
  if (lastKey) {
    obj[lastKey] = isNaN(Number(value)) ? value : Number(value);
  }

  await writeFile(resolve(path), JSON.stringify(config, null, 2));
  console.log(`✅ Set ${key} = ${value} in ${path}`);
}

// ─── CLI Router ───────────────────────────────────────────────────────

const [, , command, ...rest] = process.argv;

(async () => {
  try {
    switch (command) {
      case 'start':
        await cmdStart(rest);
        break;
      case 'roast':
        await cmdRoast(rest);
        break;
      case 'status':
        await cmdStatus(rest);
        break;
      case 'policy':
        if (rest[0] === 'set') {
          await cmdPolicySet(rest.slice(1));
        } else if (rest[0] === 'list') {
          await cmdStatus(rest.slice(1));
        } else {
          console.error('Usage: guardsquad policy set <key> <value>');
          process.exit(1);
        }
        break;
      default:
        console.log('GuardSquad CLI\n');
        console.log('Commands:');
        console.log('  guardsquad start --wallet <addr> [--config path]');
        console.log('  guardsquad roast <wallet>');
        console.log('  guardsquad status [--config path]');
        console.log('  guardsquad policy set <key> <value>');
        console.log('  guardsquad policy list');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('CLI error', { error: message });
    console.error(`\n❌ Error: ${message}`);
    process.exit(1);
  }
})();
