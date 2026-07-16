# Intent: Pump.fun Filter-Based Auto Trader Bot

This document outlines the confirmed intent, scope, and objectives for the pump.fun auto trading bot.

## Core Scope

- **Outcome**: A TypeScript CLI bot that monitors pump.fun tokens in real-time, filters them based on custom parameters, and executes simulated (dry-run) or real (live-run) buy and sell orders.
- **User**: Independent trader seeking to automate and test trading strategies without constant manual chart monitoring.
- **Why Now**: To systematically filter for potentially safer/more active tokens on pump.fun and enforce disciplined risk management (TP/SL).
- **Success Criteria**:
  - The bot runs stably as a TypeScript command-line interface.
  - Successfully tracks and filters tokens based on transaction volume, bonding curve progress, and holder count.
  - Implements **dry-run** mode to simulate positions, tracking virtual profit/loss without spending real SOL.
  - Implements **live-run** mode using local wallet configuration (`.env` file) with a fixed trade size of 0.05 SOL.
  - Exit strategy works correctly: automatically triggers sell on +100% Take Profit, -40% Stop Loss, or 10-15 minutes inactive timeout.
- **Constraints**:
  - Runs on standard/free Solana RPC nodes (optimized polling/websocket rate limits to avoid bans).
  - CLI-only (no graphical interface).
- **Out of Scope**:
  - Millisecond-level block-sniping (front-running).
  - Web or desktop user interface (GUI).
  - Telegram bot integration (except potentially basic console logs/alerts).
  - Multi-wallet rotation/management.

## Technical Details

- **Language**: TypeScript
- **Target Platform**: Node.js CLI
- **Key APIs**: Solana Web3.js, Pump.fun program interface/SDK, RPC Connection
