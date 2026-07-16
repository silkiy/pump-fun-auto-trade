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

function main() {
  const filePath = path.join('D:', 'Visual Studio code', 'trading', 'pump-fun-auto-trade', 'data', 'meme-coin-auto-trade.positions-test6.json');
  
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    return;
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const trades: Trade[] = JSON.parse(raw);

  const closed = trades.filter(t => t.status === 'closed');
  const open = trades.filter(t => t.status === 'open');

  console.log(`=== ANALYZING TEST6 BATCH (BATCH 6) ===`);
  console.log(`Total Trades: ${trades.length}`);
  console.log(`Open Trades: ${open.length}`);
  console.log(`Closed Trades: ${closed.length}`);

  const totalSpent = closed.reduce((acc, t) => acc + t.solSpent, 0);
  const totalReceived = closed.reduce((acc, t) => acc + (t.solReceived || 0), 0);
  const netPnL = closed.reduce((acc, t) => acc + (t.pnlSol || 0), 0);
  const roi = totalSpent > 0 ? (netPnL / totalSpent) * 100 : 0;

  const validPnL = closed.filter(t => t.pnlSol !== undefined && t.pnlSol !== null);
  const wins = validPnL.filter(t => t.pnlSol! > 0);
  const winRate = validPnL.length > 0 ? (wins.length / validPnL.length) * 100 : 0;

  console.log(`\n- Financial Metrics:`);
  console.log(`  * Total Spent SOL: ${totalSpent.toFixed(4)} SOL`);
  console.log(`  * Total Received SOL: ${totalReceived.toFixed(4)} SOL`);
  console.log(`  * Net Realized PnL: ${netPnL.toFixed(6)} SOL (${roi.toFixed(2)}% ROI)`);
  console.log(`  * Win Rate: ${winRate.toFixed(1)}% (${wins.length}/${validPnL.length} trades with defined PnL)`);

  const exitReasons: { [key: string]: number } = {};
  for (const t of closed) {
    const reason = t.exitReason || 'unknown';
    exitReasons[reason] = (exitReasons[reason] || 0) + 1;
  }

  console.log(`\n- Exit Reasons Breakdown:`);
  for (const [reason, count] of Object.entries(exitReasons)) {
    const pct = (count / closed.length) * 100;
    console.log(`  * ${reason.toUpperCase()}: ${count} (${pct.toFixed(1)}%)`);
  }

  console.log(`\n- Performance by Hold Time Buckets:`);
  const buckets = [
    { label: '0s to 30s', min: 0, max: 30 },
    { label: '30s to 60s', min: 30, max: 60 },
    { label: '60s to 120s', min: 60, max: 120 },
    { label: '120s to 300s (2m-5m)', min: 120, max: 300 },
    { label: '300s to 900s (5m-15m)', min: 300, max: 900 },
    { label: '> 900s (> 15m)', min: 900, max: Infinity }
  ];

  for (const b of buckets) {
    const subset = closed.filter(t => {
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
