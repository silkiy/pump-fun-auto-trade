import { Connection, PublicKey } from '@solana/web3.js';
import { getConfig } from '../config/config';
import { getBondingCurvePDAs, decodeBondingCurve, getPriceSol } from '../utils/math';
import { SimulationEngine } from './simulation';

/**
 * Checks all open positions resumed from the database on startup.
 * If any position met TP, SL, or timeout conditions while the bot was offline,
 * it immediately executes a sell order with a special catchup exit reason.
 */
export async function executeCatchUpCheck(connection: Connection, simulator: SimulationEngine): Promise<void> {
  const openPositions = simulator.getOpenPositions();
  if (openPositions.length === 0) {
    return;
  }

  console.log(`[Startup] Running Catch-Up Check for ${openPositions.length} open positions...`);

  const config = getConfig();
  const now = Date.now();
  const timeoutMs = config.timeoutMinutes * 60 * 1000;

  // Deriving bonding curves for all open positions
  const positionMap = new Map(openPositions.map(p => {
    const { bondingCurve } = getBondingCurvePDAs(new PublicKey(p.mint));
    return [bondingCurve.toBase58(), p];
  }));

  const publicKeys = Array.from(positionMap.keys()).map(k => new PublicKey(k));

  try {
    const accountsInfo = await connection.getMultipleAccountsInfo(publicKeys);

    for (let i = 0; i < publicKeys.length; i++) {
      const bondingCurveStr = publicKeys[i].toBase58();
      const position = positionMap.get(bondingCurveStr);
      const accountInfo = accountsInfo[i];

      if (!position) continue;

      const ageMs = now - position.entryTime;

      // 1. Timeout Check
      if (ageMs >= timeoutMs) {
        let price = position.entryPriceSol;
        let decodedState = null;
        if (accountInfo) {
          try {
            decodedState = decodeBondingCurve(accountInfo.data);
            price = getPriceSol(decodedState);
          } catch {}
        }
        console.log(`[Startup] ⚠️ Catch-up: Position ${position.symbol} exceeded timeout while bot was offline. Exiting.`);
        await simulator.sell(position.mint, price, decodedState, 'timeout_catchup', connection);
        continue;
      }

      // 2. Raydium Migration/Graduation Check
      if (!accountInfo) {
        console.log(`[Startup] ⚠️ Catch-up: Position ${position.symbol} graduated (missing bonding curve account). Exiting.`);
        await simulator.sell(position.mint, position.entryPriceSol, null, 'graduated', connection);
        continue;
      }

      try {
        const decodedState = decodeBondingCurve(accountInfo.data);
        const currentPrice = getPriceSol(decodedState);
        position.currentPriceSol = currentPrice;

        if (decodedState.complete) {
          console.log(`[Startup] ⚠️ Catch-up: Position ${position.symbol} complete/graduated to Raydium. Exiting.`);
          await simulator.sell(position.mint, currentPrice, decodedState, 'graduated', connection);
          continue;
        }

        const pnlPct = ((currentPrice - position.entryPriceSol) / position.entryPriceSol) * 100;

        // 3. Take Profit Check
        if (pnlPct >= config.takeProfitPct) {
          console.log(`[Startup] ⚠️ Catch-up: Position ${position.symbol} hit Take Profit target (+${pnlPct.toFixed(2)}%) while bot was offline. Exiting.`);
          await simulator.sell(position.mint, currentPrice, decodedState, 'tp_catchup', connection);
          continue;
        }

        // 4. Stop Loss Check
        if (pnlPct <= -config.stopLossPct) {
          console.log(`[Startup] ⚠️ Catch-up: Position ${position.symbol} hit Stop Loss target (${pnlPct.toFixed(2)}%) while bot was offline. Exiting.`);
          await simulator.sell(position.mint, currentPrice, decodedState, 'sl_catchup', connection);
          continue;
        }

      } catch (decErr) {
        console.error(`[Startup] Catch-up: Error decoding curve for ${position.mint}:`, (decErr as Error).message);
      }
    }
    console.log('[Startup] Catch-Up Check completed.');
  } catch (err) {
    console.error('[Startup] Catch-Up Check failed:', err);
  }
}
