import * as fs from 'fs';
import * as path from 'path';

interface Trade {
  mint: string;
  name: string;
  symbol: string;
  solSpent: number;
  solReceived?: number;
  pnlSol?: number;
  pnlPct?: number;
  exitReason?: string;
  status: string;
  tokenAgeAtEntrySec?: number;
}

function main() {
  const filePath = path.join('D:', 'Visual Studio code', 'trading', 'pump-fun-auto-trade', 'data', 'meme-coin-auto-trade.positions-test6.json');
  if (!fs.existsSync(filePath)) {
    console.error('File not found');
    return;
  }
  const trades: Trade[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const closed = trades.filter(t => t.status === 'closed');
  
  console.log(`=== CHECKING AGE AT ENTRY EFFECT ON BATCH 6 ===`);
  const withAge = closed.filter(t => t.tokenAgeAtEntrySec !== undefined);
  console.log(`Trades with tokenAgeAtEntrySec defined: ${withAge.length} / ${closed.length}`);
  
  if (withAge.length === 0) {
    console.log('No trades have tokenAgeAtEntrySec defined in this file.');
    return;
  }

  const buckets = [
    { label: '0s to 60s', min: 0, max: 60 },
    { label: '60s to 120s', min: 60, max: 120 },
    { label: '120s to 180s', min: 120, max: 180 },
    { label: '180s to 300s', min: 180, max: 300 },
    { label: '> 300s', min: 300, max: Infinity }
  ];

  for (const b of buckets) {
    const subset = withAge.filter(t => t.tokenAgeAtEntrySec! >= b.min && t.tokenAgeAtEntrySec! < b.max);
    console.log(`\n--- Bucket: ${b.label} ---`);
    console.log(`Count: ${subset.length}`);
    if (subset.length > 0) {
      const wins = subset.filter(t => (t.pnlSol || 0) > 0);
      const winRate = (wins.length / subset.length) * 100;
      const spent = subset.reduce((acc, t) => acc + t.solSpent, 0);
      const pnl = subset.reduce((acc, t) => acc + (t.pnlSol || 0), 0);
      console.log(`  * Win Rate: ${winRate.toFixed(1)}% (${wins.length}/${subset.length})`);
      console.log(`  * Net PnL: ${pnl.toFixed(4)} SOL (ROI: ${((pnl/spent)*100).toFixed(2)}%)`);
      
      const slEmergency = subset.filter(t => t.exitReason === 'sl_emergency').length;
      const slNormal = subset.filter(t => t.exitReason === 'sl').length;
      console.log(`  * Exits: SL_EMERGENCY=${slEmergency} (${((slEmergency/subset.length)*100).toFixed(1)}%) | SL=${slNormal} (${((slNormal/subset.length)*100).toFixed(1)}%)`);
    }
  }
}
main();
