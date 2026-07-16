# Task List: Pump.fun Filter-Based Auto Trader Bot

## Phase 1: Project Setup & Configuration

### Task 1: Initialize Project & Env Config
**Description:** Set up the Node.js TypeScript project, install dependencies, and configure `.env` and TypeScript compiler options.

**Acceptance criteria:**
- [x] `package.json` with scripts for compiling and running the bot.
- [x] TypeScript config (`tsconfig.json`) configured for modern Node.js.
- [x] `.env.example` created with template variables.
- [x] `.gitignore` contains `.env` and `dist/`.

**Verification:**
- [x] Build succeeds: `npm run build` or `npx tsc --noEmit`.
- [x] Directory structure initialized.

**Dependencies:** None
**Estimated scope:** Small (1-3 files)

---

### Task 2: Implement Config Parser & RPC Connection Test
**Description:** Implement `config.ts` to parse environment variables and initialize the Solana RPC Connection.

**Acceptance criteria:**
- [x] `config.ts` correctly reads and validates `.env` variables (wallet, RPC endpoints, filter thresholds).
- [x] Script to test RPC connection and output current SOL balance of the configured wallet.

**Verification:**
- [x] Script runs and prints connection status and wallet balance.

**Dependencies:** Task 1
**Estimated scope:** Small (2 files)

---

## Phase 2: Data Streams & Tracking

### Task 3: WebSocket Listener for New Tokens
**Description:** Establish connection to PumpPortal's WebSocket endpoint to stream new token creations on pump.fun.

**Acceptance criteria:**
- [x] Implement robust WebSocket client with reconnection logic.
- [x] Subscribe to `subscribeNewToken` and log incoming mints.

**Verification:**
- [x] Running the script shows a live stream of newly launched token addresses, names, and bonding curve details.

**Dependencies:** Task 2
**Estimated scope:** Small (1-2 files)

---

### Task 4: Bonding Curve Account Decoder & Math Utilities
**Description:** Define the bonding curve account layout and write functions to decode account buffers and calculate bonding curve progress and prices.

**Acceptance criteria:**
- [x] Define the Anchor-based layout for decoding the `bondingCurve` account.
- [x] Function to derive the bonding curve PDA from a mint address.
- [x] Utility functions to calculate price (SOL per token) and bonding curve progress percentage.

**Verification:**
- [x] Unit tests or script outputs correct progress and price for a known active token address on Solana mainnet.

**Dependencies:** Task 3
**Estimated scope:** Small (1-2 files)

---

### Task 5: Batch Polling Monitor
**Description:** Build the tracking manager that monitors active tokens (created in the last 15 minutes), updates their stats, and identifies when a token meets all filter criteria.

**Acceptance criteria:**
- [x] Maintains an in-memory queue of tokens with creation timestamps.
- [x] Periodically polls bonding curves via `getMultipleAccountsInfo` (batching up to 100 accounts).
- [x] Tracks volume (reserves delta) and queries holder count (via Helius API or `getTokenLargestAccounts` fallback).
- [x] Emits an event or calls a trigger when a token passes all filters.

**Verification:**
- [x] Monitor logs details of tracked tokens and flags tokens that match the criteria.

**Dependencies:** Task 4
**Estimated scope:** Medium (2-3 files)

---

## Phase 3: Dry-Run Simulation Engine

### Task 6: Dry-Run (Simulated) Trader
**Description:** Implement the simulated trading engine that records virtual purchases and maintains a virtual wallet ledger.

**Acceptance criteria:**
- [x] Virtual portfolio ledger to track open simulated trades.
- [x] Logs entry price, position size, and virtual tokens bought.

**Verification:**
- [x] Simulated buy events output the correct estimated tokens bought based on bonding curve reserves.

**Dependencies:** Task 5
**Estimated scope:** Small (1-2 files)

---

### Task 7: Simulated Exit Strategy Manager
**Description:** Monitor open virtual positions and trigger virtual sell orders when Take Profit, Stop Loss, or Timeout limits are reached.

**Acceptance criteria:**
- [x] Periodically evaluates active virtual positions against the current price.
- [x] Triggers simulated exits for:
  - [x] Take Profit (+100%)
  - [x] Stop Loss (-40%)
  - [x] Inactivity timeout (10-15 minutes without significant volume/price change)
- [x] Handles simulated execution of sell transactions, updates virtual ledger, and logs PnL.

**Verification:**
- [x] In dry-run, virtual positions that reach thresholds are closed automatically and virtual PnL is tracked.

**Dependencies:** Task 6
**Estimated scope:** Medium (2 files)

---

## Phase 4: Live Trading Engine

### Task 8: Live-Run Trader with Transaction Signing
**Description:** Integrate the PumpPortal `trade-local` POST API, deserialize the transaction, sign it with the private key, and broadcast it to the Solana network.

**Acceptance criteria:**
- [x] Function to request buy/sell serialized transactions from PumpPortal.
- [x] Deserializes transaction into `VersionedTransaction`, signs with Keypair, and calls `sendAndConfirmTransaction` with appropriate fallback/retry.

**Verification:**
- [x] Can successfully construct a transaction object and verify signature format. (Execution on mainnet should be tested with minimal amounts or verified safe).

**Dependencies:** Task 5
**Estimated scope:** Medium (2 files)

---

### Task 9: Live Exit Strategy Integration
**Description:** Extend the exit strategy manager to execute real sell transactions on-chain when thresholds are reached for real positions.

**Acceptance criteria:**
- [x] Monitors real positions and triggers live-run exit execution (calling Task 8's sell transaction logic).
- [x] Confirms real transaction signatures on-chain and updates real trading logs.

**Verification:**
- [x] Real position exit triggers execute without errors and output confirmed transaction signatures.

**Dependencies:** Task 7, Task 8
**Estimated scope:** Medium (2 files)

---

## Phase 5: CLI Interface & Refinements

### Task 10: CLI Dashboard & Performance Log
**Description:** Build a clean console dashboard that displays active monitoring lists, current trades, and total profit/loss statistics.

**Acceptance criteria:**
- [x] Dashboard displays live statistics (active trades, win rate, total SOL earned/lost).
- [x] Periodically clears or prints clean console tables.

**Verification:**
- [x] CLI runs in terminal and presents a clean visual representation of the bot's state.

**Dependencies:** Task 7, Task 9
**Estimated scope:** Small (1-2 files)

---

### Task 11: Validation & Reconnection Resiliency
**Description:** Add robust error handling for API timeouts, WebSocket drops, and Solana RPC rate limits.

**Acceptance criteria:**
- [x] Automatic WebSocket reconnection with exponential backoff.
- [x] Safe fallback for Helius API limit hits.
- [x] Ensure no double-trades or duplicate purchase triggers.

**Verification:**
- [x] Simulate network drop and verify bot reconnects and resumes monitoring.

**Dependencies:** Task 10
**Estimated scope:** Small (2 files)
