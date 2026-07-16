import * as fs from 'fs';
import * as path from 'path';

function main() {
  const filePath = path.join('D:', 'Visual Studio code', 'trading', 'pump-fun-auto-trade', 'data', 'meme-coin-auto-trade.positions-test1.json');
  
  if (!fs.existsSync(filePath)) {
    console.error(`File not found at: ${filePath}`);
    return;
  }

  const rawData = fs.readFileSync(filePath, 'utf-8');
  const positions: any[] = JSON.parse(rawData);

  console.log(`=== ANALYZING ${positions.length} POSITIONS ===\n`);

  const openPositions = positions.filter(p => p.status === 'open');
  const closedPositions = positions.filter(p => p.status === 'closed');

  console.log(`Open Positions: ${openPositions.length}`);
  openPositions.forEach(p => {
    console.log(`- ${p.symbol} (${p.name}) | Mint: ${p.mint} | Spent: ${p.solSpent} SOL | Entry Time: ${p.entryTime?.$date}`);
  });
  console.log();

  console.log(`Closed Positions: ${closedPositions.length}`);

  const tpCount = closedPositions.filter(p => p.exitReason === 'tp').length;
  const slCount = closedPositions.filter(p => p.exitReason === 'sl').length;
  const timeoutCount = closedPositions.filter(p => p.exitReason === 'timeout').length;
  const manualCount = closedPositions.filter(p => p.exitReason === 'manual').length;

  console.log(`- Exit Reasons:`);
  console.log(`  * Take Profit (TP): ${tpCount}`);
  console.log(`  * Stop Loss (SL): ${slCount}`);
  console.log(`  * Timeout: ${timeoutCount}`);
  console.log(`  * Manual: ${manualCount}`);
  console.log();

  const totalSpent = closedPositions.reduce((acc, p) => acc + p.solSpent, 0);
  const totalReceived = closedPositions.reduce((acc, p) => acc + (p.solReceived || 0), 0);
  const totalPnL = closedPositions.reduce((acc, p) => acc + (p.pnlSol || 0), 0);

  const winningTrades = closedPositions.filter(p => p.pnlSol !== undefined && p.pnlSol !== null && p.pnlSol > 0);
  const losingTrades = closedPositions.filter(p => p.pnlSol !== undefined && p.pnlSol !== null && p.pnlSol <= 0);
  const validClosed = closedPositions.filter(p => p.pnlSol !== undefined && p.pnlSol !== null);

  const winRate = validClosed.length > 0 ? (winningTrades.length / validClosed.length) * 100 : 0;
  const roi = totalSpent > 0 ? (totalPnL / totalSpent) * 100 : 0;

  console.log(`- Financial Metrics:`);
  console.log(`  * Total Spent SOL: ${totalSpent.toFixed(4)} SOL`);
  console.log(`  * Total Received SOL: ${totalReceived.toFixed(4)} SOL`);
  console.log(`  * Net Realized PnL: ${totalPnL.toFixed(6)} SOL`);
  console.log(`  * ROI on closed positions: ${roi.toFixed(2)}%`);
  console.log(`  * Win Rate: ${winRate.toFixed(1)}% (${winningTrades.length}/${validClosed.length} trades with defined PnL)`);
  console.log();

  const avgWinPnlSol = winningTrades.reduce((acc, p) => acc + p.pnlSol, 0) / (winningTrades.length || 1);
  const avgWinPnlPct = winningTrades.reduce((acc, p) => acc + p.pnlPct, 0) / (winningTrades.length || 1);

  const avgLossPnlSol = losingTrades.reduce((acc, p) => acc + p.pnlSol, 0) / (losingTrades.length || 1);
  const avgLossPnlPct = losingTrades.reduce((acc, p) => acc + p.pnlPct, 0) / (losingTrades.length || 1);

  console.log(`- Performance Averages:`);
  console.log(`  * Avg Win PnL: +${avgWinPnlSol.toFixed(6)} SOL (+${avgWinPnlPct.toFixed(2)}%)`);
  console.log(`  * Avg Loss PnL: ${avgLossPnlSol.toFixed(6)} SOL (${avgLossPnlPct.toFixed(2)}%)`);
  
  const rrRatio = Math.abs(avgLossPnlSol) > 0 ? avgWinPnlSol / Math.abs(avgLossPnlSol) : 0;
  console.log(`  * Risk-to-Reward Ratio: 1 : ${rrRatio.toFixed(2)}`);
  console.log();

  // Calculate average hold time for Wins vs Losses
  const getHoldTimeMs = (p: any) => {
    if (!p.entryTime?.$date || !p.exitTime?.$date) return 0;
    return new Date(p.exitTime.$date).getTime() - new Date(p.entryTime.$date).getTime();
  };

  const avgWinHoldMs = winningTrades.reduce((acc, p) => acc + getHoldTimeMs(p), 0) / (winningTrades.length || 1);
  const avgLossHoldMs = losingTrades.reduce((acc, p) => acc + getHoldTimeMs(p), 0) / (losingTrades.length || 1);

  console.log(`- Average Hold Times:`);
  console.log(`  * Avg Win Hold Time: ${(avgWinHoldMs / 1000).toFixed(1)}s (${(avgWinHoldMs / 60000).toFixed(2)}m)`);
  console.log(`  * Avg Loss Hold Time: ${(avgLossHoldMs / 1000).toFixed(1)}s (${(avgLossHoldMs / 60000).toFixed(2)}m)`);
  console.log();

  // Print top 3 best and worst trades
  const sortedClosed = [...validClosed].sort((a, b) => b.pnlPct! - a.pnlPct!);
  console.log(`- Top 3 Best Trades:`);
  sortedClosed.slice(0, 3).forEach((p, idx) => {
    console.log(`  ${idx+1}. ${p.symbol} (${p.name}) | PnL: +${p.pnlPct.toFixed(2)}% | +${p.pnlSol.toFixed(4)} SOL | Exit: ${p.exitReason.toUpperCase()}`);
  });
  console.log();

  console.log(`- Top 3 Worst Trades:`);
  sortedClosed.slice(-3).reverse().forEach((p, idx) => {
    console.log(`  ${idx+1}. ${p.symbol} (${p.name}) | PnL: ${p.pnlPct.toFixed(2)}% | ${p.pnlSol.toFixed(4)} SOL | Exit: ${p.exitReason.toUpperCase()}`);
  });
}

main();
