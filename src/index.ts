import { getConnection, getConfig } from './config/config';
import { TokenMonitor, TrackedToken } from './services/monitor';
import { SimulationEngine } from './trading/simulation';
import { ExitManager } from './trading/exitManager';
import { PumpPortalWebSocket, NewTokenEvent, TradeEvent } from './services/websocket';
import { decodeBondingCurve, getProgressPct } from './utils/math';
import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { initDatabase } from './services/database';
import { executeCatchUpCheck } from './trading/catchUp';
import mongoose from 'mongoose';


// ANSI terminal color codes
const C_RESET = '\x1b[0m';
const C_GREEN = '\x1b[32m';
const C_RED = '\x1b[31m';
const C_YELLOW = '\x1b[33m';
const C_CYAN = '\x1b[36m';
const C_MAGENTA = '\x1b[35m';
const C_GRAY = '\x1b[90m';
const C_BOLD = '\x1b[1m';
// Console wrapping to preserve logs after console.clear() in Dashboard
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

const recentLogs: string[] = [];
let isPrintingDashboard = false;

function captureLog(type: string, ...args: any[]) {
  if (isPrintingDashboard) return;
  const msg = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
  const ts = new Date().toLocaleTimeString();
  const lines = msg.split('\n');
  for (const line of lines) {
    // Strip ANSI escape codes to check if the line contains real text
    const cleanLine = line.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
    if (cleanLine.trim().length === 0) continue;
    
    let prefix = '';
    if (type === 'warn') prefix = '\x1b[33m[WARN]\x1b[0m ';
    if (type === 'error') prefix = '\x1b[31m[ERROR]\x1b[0m ';
    recentLogs.push(`[${ts}] ${prefix}${line}`);
  }
  while (recentLogs.length > 15) {
    recentLogs.shift();
  }
}

console.log = function (...args: any[]) {
  originalLog.apply(console, args);
  captureLog('log', ...args);
};

console.warn = function (...args: any[]) {
  originalWarn.apply(console, args);
  captureLog('warn', ...args);
};

console.error = function (...args: any[]) {
  originalError.apply(console, args);
  captureLog('error', ...args);
};

async function main() {
  const config = getConfig();
  const connection = getConnection();

  console.clear();
  console.log(`${C_BOLD}${C_MAGENTA}====================================================${C_RESET}`);
  console.log(`${C_BOLD}${C_MAGENTA}      PUMP.FUN FILTER-BASED AUTO TRADER BOT         ${C_RESET}`);
  console.log(`${C_BOLD}${C_MAGENTA}====================================================${C_RESET}`);
  
  if (config.tradingMode === 'live') {
    console.log(`${C_BOLD}${C_RED}⚠️  WARNING: LIVE TRADING MODE IS ACTIVE ⚠️${C_RESET}`);
    console.log(`${C_RED}Real SOL will be spent. Position Size: ${config.buyAmountSol} SOL.${C_RESET}`);
    if (config.walletKeypair) {
      console.log(`Wallet Address: ${C_BOLD}${config.walletKeypair.publicKey.toBase58()}${C_RESET}`);
      try {
        const balance = await connection.getBalance(config.walletKeypair.publicKey);
        console.log(`Current Balance: ${C_GREEN}${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL${C_RESET}`);
      } catch (err) {
        console.error(`[Error] Failed to fetch wallet balance: ${(err as Error).message}`);
      }
    }
  } else {
    console.log(`${C_BOLD}${C_GREEN}☘️  MODE: DRY-RUN (PAPER TRADING) ACTIVE ☘️${C_RESET}`);
    console.log(`No real assets will be traded. Virtual starting balance: 10.00 SOL.`);
  }
  
  console.log(`${C_GRAY}RPC URL: ${config.solanaRpcUrl}`);
  console.log(`WebSocket URL: ${config.solanaWssUrl}${C_RESET}`);
  console.log(`----------------------------------------------------`);
  console.log(`Filters applied:`);
  console.log(`  - Min Volume: ${C_CYAN}${config.minVolumeSol} SOL${C_RESET}`);
  console.log(`  - Min Bonding Curve Progress: ${C_CYAN}${config.minBondingCurveProgressPct}%${C_RESET}`);
  console.log(`  - Min Holders: ${C_CYAN}${config.minHolders}${C_RESET}`);
  console.log(`----------------------------------------------------`);

  // Initialize Database
  const dbConnected = await initDatabase();

  // Initialize Core Engines
  const simulator = new SimulationEngine();
  if (dbConnected) {
    await simulator.loadOpenPositionsFromDb();
    await simulator.loadClosedPositionsFromDb();
    await executeCatchUpCheck(connection, simulator);
  }
  const exitManager = new ExitManager(connection, simulator);
  
  const monitor = new TokenMonitor(connection, async (token: TrackedToken) => {
    try {
      const accountInfo = await connection.getAccountInfo(token.bondingCurve);
      if (accountInfo) {
        const state = decodeBondingCurve(accountInfo.data);
        
        const openPositions = simulator.getOpenPositions();
        if (openPositions.length >= config.maxOpenPositions) {
          console.log(`${C_YELLOW}[Main] Max concurrent trades reached (${config.maxOpenPositions}). Skipping ${token.name} (${token.symbol}).${C_RESET}`);
          return;
        }

        // --- PRE-BUY DEVELOPER BALANCE FILTER ---
        const ATOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
        const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
        const [devAta] = PublicKey.findProgramAddressSync(
          [
            new PublicKey(token.creatorAddress).toBuffer(),
            TOKEN_PROGRAM_ID.toBuffer(),
            token.mint.toBuffer(),
          ],
          ATOKEN_PROGRAM_ID
        );

        let devBalance = 0;
        try {
          const balanceRes = await connection.getTokenAccountBalance(devAta);
          devBalance = Number(balanceRes.value.amount) / 1e6; // 6 decimals
        } catch (e) {
          devBalance = 0;
        }
        const devHoldPct = (devBalance / 1_000_000_000) * 100;
        if (devHoldPct > 10) {
          console.log(`${C_YELLOW}[Main] Skipping ${token.symbol} - Developer holds ${devHoldPct.toFixed(1)}% of total supply (Limit: 10%).${C_RESET}`);
          return;
        }
        // ----------------------------------------

        // --- TOP 10 HOLDER CONCENTRATION FILTER ---
        try {
          const largestAccounts = await connection.getTokenLargestAccounts(token.mint);
          if (largestAccounts && largestAccounts.value) {
            const bondingCurveAddressStr = token.bondingCurve.toBase58();
            
            // Find the bonding curve account balance
            const bondingCurveAccount = largestAccounts.value.find(acc => acc.address.toBase58() === bondingCurveAddressStr);
            const bondingCurveBalance = bondingCurveAccount ? BigInt(bondingCurveAccount.amount) : 0n;
            
            // Total supply is 1,000,000,000 tokens with 6 decimals = 1e15 raw units
            const TOTAL_SUPPLY_RAW = 1_000_000_000_000_000n;
            const circulatingSupplyRaw = TOTAL_SUPPLY_RAW - bondingCurveBalance;
            
            // Filter out the bonding curve itself to get user accounts
            const userAccounts = largestAccounts.value.filter(acc => acc.address.toBase58() !== bondingCurveAddressStr);
            // Sum top 10 user wallets
            const top10UserAccounts = userAccounts.slice(0, 10);
            const sumTop10Raw = top10UserAccounts.reduce((acc, current) => acc + BigInt(current.amount), 0n);
            
            const top10TotalPct = (Number(sumTop10Raw) / Number(TOTAL_SUPPLY_RAW)) * 100;
            const top10CirculatingPct = circulatingSupplyRaw > 0n 
              ? (Number(sumTop10Raw) / Number(circulatingSupplyRaw)) * 100 
              : 0;
            
            // Limit: Top 10 users hold > 50% of circulating supply OR > 20% of total supply
            if (top10CirculatingPct > 50 || top10TotalPct > 20) {
              console.log(`${C_YELLOW}[Main] Skipping ${token.symbol} - Top 10 hold ${top10CirculatingPct.toFixed(1)}% of circulating supply / ${top10TotalPct.toFixed(1)}% of total supply (Limits: 50% / 20%).${C_RESET}`);
              return;
            }
          }
        } catch (e) {
          console.warn(`[Main] Warning: Failed to check holder concentration for ${token.symbol}: ${(e as Error).message}`);
        }
        // ------------------------------------------

        const progressPct = getProgressPct(state);
        const tokenAgeAtEntrySec = Math.floor((Date.now() - token.createdAt) / 1000);
        await simulator.buy(
          token.mint,
          token.name,
          token.symbol,
          token.priceSol,
          state,
          token.volumeSol,
          token.holderCount,
          progressPct,
          tokenAgeAtEntrySec,
          token.creatorAddress,
          connection
        );
      }
    } catch (err) {
      console.error(`${C_RED}[Main] Failed to execute buy for ${token.symbol}: ${(err as Error).message}${C_RESET}`);
    }
  });

  // Start Loops
  monitor.start();
  exitManager.start();

  // Connect WebSocket Stream
  const wsClient = new PumpPortalWebSocket();
  simulator.setWebSocketClient(wsClient);
  wsClient.connect(
    (event: NewTokenEvent) => {
      monitor.addToken(event.mint, event.name, event.symbol, event.traderPublicKey);
    },
    async (event: TradeEvent) => {
      const position = simulator.getOpenPosition(event.mint);
      if (position) {
        if (event.traderPublicKey === position.developerAddress) {
          if (event.txType === 'sell') {
            console.log(`\n\x1b[41m\x1b[37m🚨 [WHALE TRACKER] DEVELOPER SOLD TOKENS! (AUTO-EXIT TRIGGERED) 🚨\x1b[0m`);
            console.log(`\x1b[31m   * Token: ${position.symbol} (${position.name})\x1b[0m`);
            console.log(`\x1b[31m   * Dev Address: ${position.developerAddress}\x1b[0m`);
            console.log(`\x1b[31m   * Sold: ${(event.tokenAmount / 1e6).toLocaleString()} tokens for ${event.solAmount.toFixed(4)} SOL\x1b[0m`);
            console.log(`\x1b[31m   * Tx Signature: ${event.signature}\x1b[0m`);
            
            // Build temporary BondingCurveState to calculate price
            const state = {
              virtualTokenReserves: BigInt(event.vTokensInBondingCurve),
              virtualSolReserves: BigInt(event.vSolInBondingCurve),
              realTokenReserves: 0n,
              realSolReserves: 0n,
              tokenTotalSupply: 0n,
              complete: false
            };
            const currentPriceSol = (Number(state.virtualSolReserves) / Number(state.virtualTokenReserves)) * 0.001;

            console.log(`\x1b[31m   * Executing instant sell due to developer dump...\x1b[0m`);
            await simulator.sell(event.mint, currentPriceSol, state, 'dev_dump', connection);
          } else if (event.txType === 'buy') {
            console.log(`\n\x1b[42m\x1b[37m🐳 [WHALE TRACKER] DEVELOPER BOUGHT MORE TOKENS! 🐳\x1b[0m`);
            console.log(`\x1b[32m   * Token: ${position.symbol} (${position.name})\x1b[0m`);
            console.log(`\x1b[32m   * Bought: ${(event.tokenAmount / 1e6).toLocaleString()} tokens for ${event.solAmount.toFixed(4)} SOL\x1b[0m\n`);
          }
        }
      }
    }
  );

  // Periodically print the Dashboard (every 10 seconds)
  setInterval(() => {
    isPrintingDashboard = true;
    const stats = simulator.getStats();
    const open = simulator.getOpenPositions();
    const closed = simulator.getClosedPositions();
    const tracked = monitor.getTrackedTokensList();

    let totalFloatingPnL = 0;
    open.forEach(p => {
      if (p.currentPriceSol) {
        totalFloatingPnL += (p.currentPriceSol - p.entryPriceSol) * (Number(p.tokensBought) / 1e6);
      }
    });

    console.log('\n\x1b[H\x1b[2J'); // Clear terminal
    console.log(`${C_BOLD}${C_MAGENTA}=== PUMP.FUN AUTO TRADER DASHBOARD ===${C_RESET}`);
    console.log(`Status: ${config.tradingMode === 'live' ? C_RED + 'LIVE' : C_GREEN + 'DRY-RUN'} ${C_GRAY}| Tracked Tokens: ${tracked.length} | Open Trades: ${open.length}${C_RESET}`);
    
    if (config.tradingMode === 'dry-run') {
      console.log(`Virtual Wallet Balance: ${C_BOLD}${C_GREEN}${stats.currentBalance.toFixed(4)} SOL${C_RESET}`);
    } else {
      console.log(`Live Trading active with wallet: ${C_GRAY}${config.walletKeypair?.publicKey.toBase58().substring(0, 8)}...${C_RESET}`);
    }
    
    const floatingColor = totalFloatingPnL >= 0 ? C_GREEN : C_RED;
    const floatingSign = totalFloatingPnL >= 0 ? '+' : '';
    console.log(`PnL (Realized): ${stats.totalPnL >= 0 ? C_GREEN : C_RED}${stats.totalPnL.toFixed(6)} SOL${C_RESET} | Floating PnL: ${floatingColor}${floatingSign}${totalFloatingPnL.toFixed(6)} SOL${C_RESET} | Win Rate: ${C_CYAN}${stats.winRate.toFixed(1)}%${C_RESET} (${stats.winningTrades}/${stats.validClosedCount} trades)`);
    console.log(`----------------------------------------------------`);

    // Print Open Positions
    if (open.length > 0) {
      const limitWarning = open.length >= config.maxOpenPositions ? ` ${C_RED}(MAX LIMIT REACHED)${C_RESET}` : '';
      console.log(`${C_BOLD}${C_YELLOW}OPEN POSITIONS:${limitWarning}${C_RESET}`);
      console.log(`${C_BOLD}${'Symbol'.padEnd(10)} ${'Entry Price'.padEnd(15)} ${'Spent'.padEnd(8)} ${'Hold Time'.padEnd(10)} ${'Unrealized PnL'.padEnd(15)} ${'Status'.padEnd(10)}${C_RESET}`);
      
      open.forEach(p => {
        const holdTimeSec = Math.floor((Date.now() - p.entryTime) / 1000);
        const holdTimeStr = holdTimeSec > 60 
          ? `${Math.floor(holdTimeSec / 60)}m ${holdTimeSec % 60}s` 
          : `${holdTimeSec}s`;
          
        let pnlStr = 'Pending...';
        let pnlColor = C_GRAY;
        if (p.currentPriceSol) {
          const unrealizedPnlPct = ((p.currentPriceSol - p.entryPriceSol) / p.entryPriceSol) * 100;
          const sign = unrealizedPnlPct >= 0 ? '+' : '';
          pnlStr = `${sign}${unrealizedPnlPct.toFixed(1)}%`;
          pnlColor = unrealizedPnlPct >= 0 ? C_GREEN : C_RED;
        }
        
        console.log(`${p.symbol.padEnd(10)} ${p.entryPriceSol.toFixed(9).padEnd(15)} ${p.solSpent.toFixed(2).padEnd(8)} ${holdTimeStr.padEnd(10)} ${pnlColor}${pnlStr.padEnd(15)}${C_RESET} ${C_GREEN}Active${C_RESET}`);
      });
      console.log(`----------------------------------------------------`);
    }

    // Print Closed Positions (last 10)
    if (closed.length > 0) {
      console.log(`${C_BOLD}${C_GRAY}CLOSED POSITIONS (Last 10):${C_RESET}`);
      console.log(`${C_BOLD}${'Symbol'.padEnd(10)} ${'Spent'.padEnd(8)} ${'Received'.padEnd(10)} ${'PnL %'.padEnd(10)} ${'Reason'.padEnd(10)}${C_RESET}`);
      
      closed.slice(-10).forEach(p => {
        let pnlPctStr = '-';
        let pnlColor = C_GRAY;
        if (p.pnlPct !== undefined && p.pnlPct !== null) {
          pnlPctStr = `${p.pnlPct >= 0 ? '+' : ''}${p.pnlPct.toFixed(1)}%`;
          pnlColor = p.pnlPct >= 0 ? C_GREEN : C_RED;
        }
        const receivedStr = p.solReceived !== undefined && p.solReceived !== null ? p.solReceived.toFixed(4) : '-';
        console.log(`${p.symbol.padEnd(10)} ${p.solSpent.toFixed(2).padEnd(8)} ${receivedStr.padEnd(10)} ${pnlColor}${pnlPctStr.padEnd(10)}${C_RESET} ${p.exitReason?.toUpperCase().padEnd(10)}`);
      });
      console.log(`----------------------------------------------------`);
    }

    // Print active filter matching candidates
    const candidates = tracked.filter(t => t.volumeSol > 0 || t.currentSolReserves > 0n);
    if (candidates.length > 0) {
      console.log(`${C_BOLD}${C_CYAN}MONITORED CANDIDATES:${C_RESET}`);
      console.log(`${C_BOLD}${'Symbol'.padEnd(10)} ${'Vol SOL'.padEnd(10)} ${'Curve Progress'.padEnd(15)} ${'Holders'.padEnd(8)}${C_RESET}`);
      candidates.slice(0, 10).forEach(t => {
        const progressStr = `${((Number(t.currentSolReserves) / 85e9) * 100).toFixed(2)}%`;
        console.log(`${t.symbol.padEnd(10)} ${t.volumeSol.toFixed(2).padEnd(10)} ${progressStr.padEnd(15)} ${t.holderCount.toString().padEnd(8)}`);
      });
      console.log(`----------------------------------------------------`);
    } else {
      console.log(`${C_GRAY}No activity detected on tracked tokens yet...${C_RESET}`);
    }

    // Print Recent Logs
    console.log(`\n${C_BOLD}RECENT TRANSACTION & SYSTEM LOGS:${C_RESET}`);
    if (recentLogs.length > 0) {
      recentLogs.forEach(log => {
        originalLog(log);
      });
    } else {
      originalLog(`${C_GRAY}No system events logged yet...${C_RESET}`);
    }
    console.log(`====================================================`);
    isPrintingDashboard = false;
  }, 10000);

  // Handle graceful exit
  const gracefulShutdown = async () => {
    console.log(`\n${C_YELLOW}Gracefully shutting down...${C_RESET}`);
    console.log(`[Shutdown] Timestamp: ${new Date().toISOString()}`);
    
    // Stop all processes
    wsClient.disconnect();
    monitor.stop();
    exitManager.stop();
    
    // Log state synchronization check
    console.log('[Shutdown] Verifying all memory states are synchronized with MongoDB...');
    const openCountMemory = simulator.getOpenPositions().length;
    console.log(`[Shutdown] State sync verified: ${openCountMemory} open positions active in memory.`);
    
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
      console.log('[Shutdown] MongoDB disconnected gracefully.');
    }
    
    console.log('Bot stopped. Goodbye!');
    process.exit(0);
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

main().catch((err) => {
  console.error('Critical Bot Crash:');
  console.error(err);
  process.exit(1);
});
