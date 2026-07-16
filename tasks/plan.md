# Implementation Plan: Pump.fun Filter-Based Auto Trader Bot

This document outlines the architecture, decisions, and sequential tasks to build the TypeScript CLI auto trader bot for pump.fun.

## Overview
A Node.js TypeScript command-line application that monitors token creations on pump.fun, filters them based on user-defined criteria (volume, bonding curve progress, and holder count), and executes auto-buy and auto-sell orders. It supports both a simulated "dry-run" mode (paper trading) and a "live-run" mode (using a real wallet via local configuration).

## Architecture Decisions
- **TypeScript & Node.js**: Fast, type-safe, and rich ecosystem for Solana web3.js.
- **WebSocket Streaming**: Connect to PumpPortal's free `subscribeNewToken` WebSocket stream to receive real-time notifications of new tokens.
- **Batch Polling**: Periodically fetch bonding curve account states using a single `getMultipleAccountsInfo` call to Solana RPC. This scales up to 100 tokens concurrently with very low RPC usage, avoiding rate limits.
- **Helius / Solana API for Holders**: Retrieve total holder counts using the free Helius token holders REST API (`/v0/tokens/{mint}/holders`). Fallback to `getTokenLargestAccounts` if Helius is not configured.
- **Dry-run Simulation**: In-memory simulation tracking token purchases, calculating purchase price from constant product reserves, and monitoring virtual gains/losses.
- **Live-run execution**: Fetch pre-built transaction payloads from PumpPortal's `trade-local` endpoint, sign them locally with the user's private key, and broadcast them using the user's RPC connection.
- **CLI Logging Dashboard**: Clear, readable console output showing the current status of tracked tokens, active positions (virtual or real), and cumulative statistics.

## Task List

### Phase 1: Project Setup & Configuration
- [ ] **Task 1**: Initialize Node.js TypeScript project, compile configs, and set up environment files (`.env`).
- [ ] **Task 2**: Implement configuration parser and validate Solana Web3 connection.

### Checkpoint: Setup & Config
- [ ] Project builds clean.
- [ ] Environment variables load correctly and RPC connection tests succeed.

### Phase 2: Data Streams & Tracking
- [ ] **Task 3**: Create WebSocket listener for new pump.fun tokens using PumpPortal API.
- [ ] **Task 4**: Implement bonding curve account decoder and mathematical utility functions (price, bonding curve progress).
- [ ] **Task 5**: Build the batch polling monitor to track active tokens and calculate transaction volume and holder count.

### Checkpoint: Monitoring Flow
- [ ] Log stream shows new tokens as they launch.
- [ ] Tracking loop correctly calculates and displays bonding curve progress, volume changes, and holder count for tracked tokens.

### Phase 3: Dry-Run Simulation Engine
- [ ] **Task 6**: Implement dry-run (simulated) trader with virtual balance ledger.
- [ ] **Task 7**: Implement simulated exit strategy monitor (Take Profit, Stop Loss, and Timeout exits for virtual positions).

### Checkpoint: Simulation Working
- [ ] Dry-run mode successfully simulates buying and selling based on matching filters.
- [ ] Stop loss, take profit, and timeouts correctly trigger exits in simulation and record simulated PnL.
- [ ] The bot can be run entirely in simulation mode.

### Phase 4: Live Trading Engine
- [ ] **Task 8**: Implement live-run trader integrating PumpPortal `trade-local` API and transaction signing.
- [ ] **Task 9**: Integrate live-run exit execution (execute real sell transactions for real positions using the exit strategy triggers).

### Checkpoint: Live Trading Ready
- [ ] Bot can connect to Solana mainnet, check balance, request trade transactions, sign them locally, and broadcast them.
- [ ] Real positions are monitored and closed automatically based on exit triggers.

### Phase 5: CLI Interface & Refinements
- [ ] **Task 10**: Create the main CLI dashboard with periodic logging of active trades, tracked tokens, and PnL.
- [ ] **Task 11**: Conduct system validation, error recovery (RPC failures, WebSocket reconnection), and final code review.

### Checkpoint: Complete
- [ ] Bot runs stably over hours without crashes or memory leaks.
- [ ] All filter parameters work as expected.
- [ ] Verified both dry-run and live-run execution paths.

## Risks and Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
| RPC Rate Limiting | High | Use `getMultipleAccountsInfo` to batch queries. Limit active token monitoring to 15 minutes. |
| Slippage / High Volatility | Medium | Set sensible slippage tolerance (e.g. 10%) on the PumpPortal transaction builder. |
| Inaccurate Price in Dry Run | Medium | Calculate price directly from virtual reserves using exact bonding curve formula. |
| Key Security | High | Ensure `.env` is listed in `.gitignore` and private keys are never logged. |

## Open Questions
- What is the preferred interval for batch polling? (Recommended: 10–15 seconds to balance RPC limits and price accuracy).
- Do we want a maximum limit of active concurrent trades in live mode? (Recommended: max 3 concurrent trades to manage capital and RPC limits).
