import * as fs from 'fs';
import * as path from 'path';

interface Trade {
  mint: string;
  name: string;
  symbol: string;
  tradingMode: string;
  entryPriceSol: number;
  solSpent: number;
  tokensBought: string;
  entryTime: { $date: string } | string | number;
  exitPriceSol?: number;
  solReceived?: number;
  pnlSol?: number;
  pnlPct?: number;
  exitReason?: string;
  exitTime?: { $date: string } | string | number;
  status: string;
}

function parseDate(d: any): number {
  if (!d) return 0;
  if (typeof d === 'number') return d;
  if (typeof d === 'string') return new Date(d).getTime();
  if (d.$date) return new Date(d.$date).getTime();
  return 0;
}

function analyzeFile(filePath: string): Trade[] {
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    return [];
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Error parsing ${filePath}:`, err);
    return [];
  }
}

function main() {
  const dataDir = path.join('D:', 'Visual Studio code', 'trading', 'pump-fun-auto-trade', 'data');
  const files = [
    'meme-coin-auto-trade.positions-test1.json',
    'meme-coin-auto-trade.positions-test2.json',
    'meme-coin-auto-trade.positions-test3.json',
    'meme-coin-auto-trade.positions-test4.json',
    'meme-coin-auto-trade.positions-test5.json',
    'meme-coin-auto-trade.positions-test6.json'
  ];

  let allTrades: Trade[] = [];
  for (const file of files) {
    const filePath = path.join(dataDir, file);
    const trades = analyzeFile(filePath);
    console.log(`Loaded ${trades.length} records from ${file}`);
    allTrades = allTrades.concat(trades);
  }

  // Filter only closed trades with valid entries
  const closedTrades = allTrades.filter(t => t.status === 'closed');
  const openTrades = allTrades.filter(t => t.status === 'open');

  console.log(`\n====================================================`);
  console.log(`📊 TOTAL COMPILED DATASET ANALYTICS`);
  console.log(`====================================================`);
  console.log(`Total Trades: ${allTrades.length}`);
  console.log(`Open Trades: ${openTrades.length}`);
  console.log(`Closed Trades: ${closedTrades.length}`);

  // 1. General Metrics
  const totalSpent = closedTrades.reduce((acc, t) => acc + t.solSpent, 0);
  const totalReceived = closedTrades.reduce((acc, t) => acc + (t.solReceived || 0), 0);
  const netPnL = closedTrades.reduce((acc, t) => acc + (t.pnlSol || 0), 0);
  const roi = totalSpent > 0 ? (netPnL / totalSpent) * 100 : 0;

  const validPnLTrades = closedTrades.filter(t => t.pnlSol !== undefined && t.pnlSol !== null);
  const winningTrades = validPnLTrades.filter(t => t.pnlSol! > 0);
  const losingTrades = validPnLTrades.filter(t => t.pnlSol! <= 0);
  const winRate = validPnLTrades.length > 0 ? (winningTrades.length / validPnLTrades.length) * 100 : 0;

  console.log(`\n--- Financial Performance ---`);
  console.log(`Total SOL Capital Spent: ${totalSpent.toFixed(2)} SOL`);
  console.log(`Total SOL Capital Returned: ${totalReceived.toFixed(2)} SOL`);
  console.log(`Net Realized PnL: ${netPnL.toFixed(4)} SOL (${roi.toFixed(2)}% ROI)`);
  console.log(`Win Rate: ${winRate.toFixed(2)}% (${winningTrades.length}/${validPnLTrades.length} trades with defined PnL)`);

  // 2. Exit Reason Breakdown
  const exitReasons: { [key: string]: number } = {};
  for (const t of closedTrades) {
    const reason = t.exitReason || 'unknown';
    exitReasons[reason] = (exitReasons[reason] || 0) + 1;
  }
  console.log(`\n--- Exit Reason Breakdown ---`);
  for (const [reason, count] of Object.entries(exitReasons)) {
    const pct = (count / closedTrades.length) * 100;
    console.log(`  * ${reason.toUpperCase()}: ${count} (${pct.toFixed(1)}%)`);
  }

  // 3. Average hold time and performance per Exit Reason
  console.log(`\n--- Hold Time & PnL averages per Exit Reason ---`);
  for (const reason of Object.keys(exitReasons)) {
    const subset = closedTrades.filter(t => (t.exitReason || 'unknown') === reason);
    let totalHoldMs = 0;
    let validHoldCount = 0;
    let totalPct = 0;
    let validPctCount = 0;

    for (const t of subset) {
      const entryMs = parseDate(t.entryTime);
      const exitMs = parseDate(t.exitTime);
      if (entryMs && exitMs && exitMs >= entryMs) {
        totalHoldMs += (exitMs - entryMs);
        validHoldCount++;
      }
      if (t.pnlPct !== undefined) {
        totalPct += t.pnlPct;
        validPctCount++;
      }
    }

    const avgHoldSec = validHoldCount > 0 ? (totalHoldMs / validHoldCount) / 1000 : 0;
    const avgPnL = validPctCount > 0 ? totalPct / validPctCount : 0;
    console.log(`  * ${reason.toUpperCase()}: Count=${subset.length} | Avg Hold=${avgHoldSec.toFixed(1)}s | Avg PnL=${avgPnL.toFixed(2)}%`);
  }

  // 4. Analysis: Severity of Stop Losses (Slippage)
  console.log(`\n--- Stop Loss Severity Distribution ---`);
  const slTrades = closedTrades.filter(t => t.exitReason === 'sl' || t.exitReason === 'sl_catchup');
  if (slTrades.length > 0) {
    const totalSL = slTrades.length;
    const worseThan50 = slTrades.filter(t => (t.pnlPct || 0) <= -50).length;
    const worseThan60 = slTrades.filter(t => (t.pnlPct || 0) <= -60).length;
    const worseThan70 = slTrades.filter(t => (t.pnlPct || 0) <= -70).length;
    const worseThan80 = slTrades.filter(t => (t.pnlPct || 0) <= -80).length;

    console.log(`  * Total SL Exits: ${totalSL}`);
    console.log(`  * Loss <= -50%: ${worseThan50} (${((worseThan50/totalSL)*100).toFixed(1)}%)`);
    console.log(`  * Loss <= -60%: ${worseThan60} (${((worseThan60/totalSL)*100).toFixed(1)}%)`);
    console.log(`  * Loss <= -70%: ${worseThan70} (${((worseThan70/totalSL)*100).toFixed(1)}%)`);
    console.log(`  * Loss <= -80%: ${worseThan80} (${((worseThan80/totalSL)*100).toFixed(1)}%)`);
  }

  // 5. Analysis: Hold Time Buckets for ALL closed trades
  console.log(`\n--- Performance by Hold Time Buckets ---`);
  const buckets = [
    { label: '0s to 30s', min: 0, max: 30 },
    { label: '30s to 60s', min: 30, max: 60 },
    { label: '60s to 120s', min: 60, max: 120 },
    { label: '120s to 300s (2m-5m)', min: 120, max: 300 },
    { label: '300s to 900s (5m-15m)', min: 300, max: 900 },
    { label: '> 900s (> 15m)', min: 900, max: Infinity }
  ];

  for (const b of buckets) {
    const subset = closedTrades.filter(t => {
      const entryMs = parseDate(t.entryTime);
      const exitMs = parseDate(t.exitTime);
      if (!entryMs || !exitMs) return false;
      const diffSec = (exitMs - entryMs) / 1000;
      return diffSec >= b.min && diffSec < b.max;
    });

    const subValidPnL = subset.filter(t => t.pnlSol !== undefined && t.pnlSol !== null);
    const subWinning = subValidPnL.filter(t => t.pnlSol! > 0);
    const subWinRate = subValidPnL.length > 0 ? (subWinning.length / subValidPnL.length) * 100 : 0;
    const subTotalPnLPct = subValidPnL.reduce((acc, t) => acc + (t.pnlPct || 0), 0);
    const subAvgPnLPct = subValidPnL.length > 0 ? subTotalPnLPct / subValidPnL.length : 0;

    console.log(`  * ${b.label.padEnd(23)}: Count=${subset.length.toString().padEnd(4)} | Win Rate=${subWinRate.toFixed(1).padEnd(5)}% | Avg PnL=${(subAvgPnLPct >= 0 ? '+' : '')}${subAvgPnLPct.toFixed(2)}%`);
  }
}

main();
