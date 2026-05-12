# 🛡️ GuardSquad

> **"Your squad sets the rules. The agent executes."**

Autonomous onchain DeFi guardian with a social approval layer — built for the **Zerion Frontier Hackathon** (Autonomous Onchain Agent track).

---

## What is GuardSquad?

GuardSquad is an autonomous DeFi agent that watches your portfolio 24/7, detects threats (drawdowns, allocation drift), and proposes corrective trades — but **never acts alone**. Every action goes through:

1. **Policy Engine** — Configurable rules (chain lock, spend limits, circuit breaker, time windows)
2. **Squad Approval** — Your trusted guardians vote via Telegram (2-of-3 multisig UX)
3. **Zerion Execution** — Trades route through the Zerion API for best pricing

### Key Features

- 🔥 **Wallet Roast** — Savage AI-powered portfolio analysis via `/roast`
- 🛡️ **4 Pluggable Policies** — ChainLock, SpendLimit, DrawdownCircuitBreaker, ExpiryWindow
- 👥 **Squad Approval** — Telegram inline buttons, auto-expire, threshold voting
- 🤖 **Autonomous Watcher** — Polls every 60s, detects drawdown & drift
- 💳 **x402 Self-Funding** — Agent pays for its own intelligence with USDC on Base
- 📋 **Shareable Cards** — Post-roast and post-execution share cards

---

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌──────────────────┐
│  Telegram    │────▶│  PolicyEngine │────▶│  ExecutorAgent   │
│  Bot (UI)    │     │  (4 policies) │     │  (CLI wrapper)   │
└─────────────┘     └──────────────┘     └──────────────────┘
       ▲                    ▲                       │
       │                    │                       ▼
┌─────────────┐     ┌──────────────┐     ┌──────────────────┐
│  Squad       │     │  WatcherAgent │     │  Zerion API      │
│  Guardians   │     │  (Observer)   │     │  (x402 paid)     │
└─────────────┘     └──────────────┘     └──────────────────┘
```

### Design Patterns

| Pattern | Usage |
|---------|-------|
| **Strategy** | PolicyEngine evaluates interchangeable BasePolicy strategies |
| **Observer** | WatcherAgent emits events → ExecutorAgent listens |
| **Command** | Each CLI action (swap, bridge) is an encapsulated Command |
| **Circuit Breaker** | DrawdownCircuitBreaker halts all execution on major drops |

### SOLID Principles

- **S** — Each policy does ONE thing (validate chain, check spend, etc.)
- **O** — PolicyEngine accepts new policies without modification
- **L** — All policies extend BasePolicy and are interchangeable
- **I** — WatcherAgent (read) and ExecutorAgent (write) have separate interfaces
- **D** — Components depend on IX402Client/IZerionIntelClient interfaces

---

## Quick Start

### 1. Install

```bash
git clone https://github.com/your-org/guardsquad
cd guardsquad
npm install
```

### 2. Configure

```bash
cp .env.example .env
cp guardsquad.example.json guardsquad.json
# Edit .env with your API keys
# Edit guardsquad.json with your wallet & squad
```

### 3. Run Tests

```bash
npm test
```

### 4. Start the Bot

```bash
npm run dev
```

### 5. CLI Commands

```bash
# Start autonomous watcher
npx tsx src/cli/commands/guardsquad.ts start --wallet 0x... --config ./guardsquad.json

# Roast a wallet
npx tsx src/cli/commands/guardsquad.ts roast 0x...

# View status
npx tsx src/cli/commands/guardsquad.ts status

# Set a policy value
npx tsx src/cli/commands/guardsquad.ts policy set spendLimit.perTxUsd 200
```

---

## Telegram Commands

| Command | Description |
|---------|-------------|
| `/start` | Welcome message with available commands |
| `/roast <wallet>` | Savage portfolio analysis with shareable card |
| `/setup` | 3-step wizard: chains → spend limits → invite guardians |
| `/status` | View active policies and squad configuration |
| `/reset` | Reset the drawdown circuit breaker |

---

## Project Structure

```
guardsquad/
├── src/
│   ├── agents/          # WatcherAgent (read) + ExecutorAgent (write)
│   ├── policies/        # BasePolicy + 4 implementations + PolicyEngine
│   ├── intelligence/    # x402 self-funding client
│   ├── interfaces/      # Telegram bot
│   ├── cli/             # Zerion CLI wrapper + commands
│   ├── services/        # Zerion API, portfolio analyzer, card generator
│   ├── types/           # All types, Zod schemas, custom errors
│   └── index.ts         # Main entry point
├── tests/               # Vitest test suites
├── guardsquad.example.json
├── .env.example
└── package.json
```

---

## Security Model

- 🔐 Private keys never logged, only in `.env`
- 🛑 PolicyEngine.evaluate() **cannot be skipped** — Executor must call it
- ✅ All inputs validated with Zod (Telegram, API, config)
- 🎲 Proposal IDs are `crypto.randomUUID()` — unforgeable
- ⚡ Circuit breaker requires manual `/reset` once tripped
- 🚦 Telegram handlers rate-limited (100ms min interval)

---

## Tech Stack

- **Runtime:** Node.js 22 + TypeScript 5.5 (strict mode)
- **Telegram:** Telegraf v4
- **Wallet:** ethers.js v6
- **Validation:** Zod
- **Testing:** Vitest
- **Execution:** Zerion API + CLI fork

---

## License

MIT — Built for Zerion Frontier Hackathon 🚀
