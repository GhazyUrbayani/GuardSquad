# 🎬 GuardSquad — Demo Script (2 Minutes)

> For Zerion Frontier Hackathon judges.

---

## Pre-requisites

```bash
cp .env.example .env
# Fill in: TELEGRAM_BOT_TOKEN, ZERION_API_KEY, AGENT_WALLET_PRIVATE_KEY, AGENT_WALLET_ADDRESS
cp guardsquad.example.json guardsquad.json
npm install
```

---

## Step 1: Run Tests (15 seconds)

```bash
npm test
```

**Expected output:**
```
✓ tests/policies/chain-lock.test.ts (6 tests)
✓ tests/policies/spend-limit.test.ts (9 tests)
✓ tests/policies/drawdown-breaker.test.ts (11 tests)
✓ tests/policies/expiry-window.test.ts (8 tests)
✓ tests/agents/watcher.test.ts (6 tests)
✓ tests/agents/executor.test.ts (5 tests)
✓ tests/services/portfolio-analyzer.test.ts (7 tests)

Test Files  7 passed
Tests       52 passed
```

> 📸 **Screenshot 1:** Terminal showing all green test results.

---

## Step 2: Wallet Roast via CLI (20 seconds)

```bash
npx tsx src/cli/commands/guardsquad.ts roast 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
```

**Expected output:**
```
🔍 Fetching portfolio for 0xd8dA...6045...

🔥 ROAST RESULT

🔥 GuardSquad roasted 0xd8dA...6045
• Top holding: ETH at 72%. Bold of you to put all your dreams in one basket. 🧺
• 72% of your portfolio in ETH? Bold strategy. Most people diversify AFTER they lose everything. 🎲
• $2.34 in SHIB? You're not investing, you're donating to market makers. 💸

📋 Shareable Card:
────────────────────────────────────────────────────
🔥 GuardSquad roasted 0xd8dA...6045 — "Top holding: ETH at 72%..."
Portfolio: $12,345.67 | 8 positions
Want a guardian? /setup
```

> 📸 **Screenshot 2:** Roast output with savage portfolio analysis.

---

## Step 3: Setup Wizard via Telegram (30 seconds)

1. Open Telegram, find your bot
2. Send `/start` → See welcome message
3. Send `/roast 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045`
4. See the roast + "Fix this? /setup" CTA
5. Send `/setup`
6. Enter wallet address → See chain selection keyboard
7. Tap chains (base, ethereum) → Tap ✅ Done
8. Type `100` for max per-tx USD
9. Type `@alice @bob @charlie` for guardians
10. See final config summary

> 📸 **Screenshot 3:** Telegram showing the 3-step setup wizard with inline keyboards.
> 📸 **Screenshot 4:** Final "🎉 GuardSquad configured!" message.

---

## Step 4: Start Autonomous Watcher (20 seconds)

```bash
npx tsx src/cli/commands/guardsquad.ts start \
  --wallet 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 \
  --config ./guardsquad.json
```

**Expected output:**
```
🛡️  GuardSquad started for wallet 0xd8dA...6045
📋 Policies: ChainLockPolicy, SpendLimitPolicy, DrawdownCircuitBreaker, ExpiryWindowPolicy
⏱  Watch interval: 60000ms
Press Ctrl+C to stop.

{"level":"info","context":"WatcherAgent","message":"Portfolio polled","totalValueUsd":12345.67}
```

> 📸 **Screenshot 5:** Terminal showing active watcher with policy list.

---

## Step 5: Squad Approval Flow (30 seconds)

When the watcher detects a drawdown or drift:

1. **Telegram notification** appears for all squad members:
   ```
   🚨 New Proposal

   Action: swap
   From: VOLATILE → USDC
   Amount: $50.00
   Chain: base
   ID: a1b2c3d4
   Expires: 3:45:00 PM

   Approvals needed: 2
   [✅ Approve] [❌ Reject]
   ```

2. Guardian 1 taps **✅ Approve** → "Vote recorded (1/2)"
3. Guardian 2 taps **✅ Approve** → "✅ 2/2 approved — executing swap now..."
4. Execution result card appears:
   ```
   🛡️ GuardSquad saved @0xd8dA...6045 $23.50 on May 12, 2026
   ✅ Executed: 50 USDC → 0.02 ETH
   ⛓ Chain: base
   🔗 tx: 0xa1b2...c3d4
   ```

> 📸 **Screenshot 6:** Telegram showing approval buttons.
> 📸 **Screenshot 7:** "2/2 approved — executing swap now..." message.

---

## Step 6: View Status (5 seconds)

```bash
npx tsx src/cli/commands/guardsquad.ts status
```

**Expected output:**
```
🛡️  GuardSquad Status

Wallet: 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
Squad: @alice, @bob, @charlie
Threshold: 2/3

Active Policies:
  ✅ ChainLockPolicy
  ✅ SpendLimitPolicy
  ✅ DrawdownCircuitBreaker
  ✅ ExpiryWindowPolicy

Rebalance Targets:
  ETH: 50%
  USDC: 30%
```

> 📸 **Screenshot 8:** CLI status output showing all active policies.

---

## Key Talking Points for Judges

1. **No god-mode** — Agent NEVER executes without policy validation + squad approval
2. **x402 self-funding** — Agent pays for its own intelligence with USDC on Base
3. **Circuit breaker** — Once tripped by 15% drawdown, requires manual `/reset`
4. **Production patterns** — Strategy, Observer, Command, Circuit Breaker patterns
5. **TDD** — Tests written first, all passing
6. **Zerion-native** — All swaps route through Zerion API, extends zerion-ai CLI

---

## Architecture Summary (for verbal explanation)

```
User → Telegram Bot → PolicyEngine (4 policies) → Squad Approval (2/3) → Zerion CLI → Onchain
         ↑                                                                      ↓
    WatcherAgent ←── x402-paid Zerion API ←── Portfolio data ←── Blockchain state
```

> Total demo time: ~2 minutes
