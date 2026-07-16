import { getConnection, getConfig } from '../src/config/config';
import { TokenMonitor, TrackedToken } from '../src/services/monitor';
import { SimulationEngine } from '../src/trading/simulation';
import { ExitManager } from '../src/trading/exitManager';
import { PumpPortalWebSocket, NewTokenEvent } from '../src/services/websocket';
import { decodeBondingCurve } from '../src/utils/math';

async function main() {
  console.log('=== Starting End-to-End Dry-Run Simulation Test ===');
  
  // 1. Configure test overrides to trigger buys and exits quickly
  const config = getConfig();
  config.minVolumeSol = 0.0;
  config.minBondingCurveProgressPct = 0.0;
  config.minHolders = 1;
  
  config.buyAmountSol = 0.05;
  config.takeProfitPct = 0.2;
  config.stopLossPct = 0.2;
  config.timeoutMinutes = 0.25; // 15 seconds
  
  console.log('Test parameters configured:');
  console.log(`- Position size: ${config.buyAmountSol} SOL`);
  console.log(`- Take Profit: +${config.takeProfitPct}%`);
  console.log(`- Stop Loss: -${config.stopLossPct}%`);
  console.log(`- Timeout: ${config.timeoutMinutes * 60} seconds`);

  const connection = getConnection();
  
  // 2. Initialize core modules
  const simulator = new SimulationEngine();
  const exitManager = new ExitManager(connection, simulator);
  
  // Configure polling speeds (public properties!)
  exitManager.checkIntervalMs = 3000;
  
  const monitor = new TokenMonitor(connection, async (token: TrackedToken) => {
    try {
      const accountInfo = await connection.getAccountInfo(token.bondingCurve);
      if (accountInfo) {
        const state = decodeBondingCurve(accountInfo.data);
        simulator.buy(token.mint, token.name, token.symbol, token.priceSol, state, connection);
      }
    } catch (err) {
      console.error(`[Test] Failed to execute simulated buy for ${token.symbol}:`, err);
    }
  });
  
  monitor.pollIntervalMs = 3000;

  // 3. Start loops
  monitor.start();
  exitManager.start();

  // 4. Connect WebSocket
  const wsClient = new PumpPortalWebSocket();
  wsClient.connect((event: NewTokenEvent) => {
    monitor.addToken(event.mint, event.name, event.symbol);
  });

  // Run test for 90 seconds, then print final stats
  setTimeout(() => {
    console.log('\n=======================================');
    console.log('Stopping test and displaying stats...');
    console.log('=======================================');
    
    wsClient.disconnect();
    monitor.stop();
    exitManager.stop();
    
    const stats = simulator.getStats();
    console.log('\n--- Final Simulation Stats ---');
    console.log(`Initial Balance: ${stats.initialBalance.toFixed(4)} SOL`);
    console.log(`Current Balance: ${stats.currentBalance.toFixed(4)} SOL`);
    console.log(`Total PnL:       ${stats.totalPnL.toFixed(6)} SOL`);
    console.log(`Total Trades:    ${stats.totalTrades}`);
    console.log(`Win Rate:        ${stats.winRate.toFixed(1)}% (${stats.winningTrades}/${stats.totalTrades} trades)`);
    console.log(`Remaining Open:  ${stats.openCount}`);
    
    const open = simulator.getOpenPositions();
    if (open.length > 0) {
      console.log('\nRemaining Open Positions:');
      open.forEach(p => console.log(`- ${p.name} (${p.symbol}) bought at ${p.entryPriceSol.toFixed(9)} SOL`));
    }
    
    console.log('\nDry-Run Simulation Test Completed Successfully!');
    process.exit(0);
  }, 90000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
