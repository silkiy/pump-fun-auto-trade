import { Connection, PublicKey } from '@solana/web3.js';
import { getConfig } from '../config/config';
import { SimulationEngine } from './simulation';
import { getBondingCurvePDAs, decodeBondingCurve, getPriceSol } from '../utils/math';

export class ExitManager {
  private connection: Connection;
  private simulator: SimulationEngine;
  private intervalId: NodeJS.Timeout | null = null;
  private isChecking: boolean = false;
  
  public checkIntervalMs: number = 3000; // Check positions every 3 seconds

  constructor(connection: Connection, simulator: SimulationEngine) {
    this.connection = connection;
    this.simulator = simulator;
  }

  /**
   * Starts the exit strategy monitoring loop.
   */
  public start() {
    if (this.intervalId) return;

    console.log(`[ExitManager] Starting exit strategy monitor loop. Interval: ${this.checkIntervalMs / 1000}s`);
    this.intervalId = setInterval(() => this.checkPositions(), this.checkIntervalMs);
  }

  /**
   * Stops the exit strategy monitoring loop.
   */
  public stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    console.log('[ExitManager] Stopped exit strategy monitor loop.');
  }

  /**
   * Evaluates all open positions against exit criteria.
   */
  private async checkPositions() {
    if (this.isChecking) return;
    this.isChecking = true;

    try {
      const openPositions = this.simulator.getOpenPositions();
      if (openPositions.length === 0) {
        this.isChecking = false;
        return;
      }

      const config = getConfig();
      const now = Date.now();
      const timeoutMs = config.timeoutMinutes * 60 * 1000;

      const positionMap = new Map(openPositions.map(p => {
        const { bondingCurve } = getBondingCurvePDAs(new PublicKey(p.mint));
        return [bondingCurve.toBase58(), p];
      }));

      const publicKeys = Array.from(positionMap.keys()).map(k => new PublicKey(k));
      const accountsInfo = await this.connection.getMultipleAccountsInfo(publicKeys);

      for (let i = 0; i < publicKeys.length; i++) {
        const bondingCurveStr = publicKeys[i].toBase58();
        const position = positionMap.get(bondingCurveStr);
        const accountInfo = accountsInfo[i];

        if (!position) continue;

        const ageMs = now - position.entryTime;
        if (ageMs >= timeoutMs) {
          let price = position.entryPriceSol;
          let decodedState = null;
          if (accountInfo) {
            try {
              decodedState = decodeBondingCurve(accountInfo.data);
              price = getPriceSol(decodedState);
            } catch {}
          }
          this.simulator.sell(position.mint, price, decodedState, 'timeout', this.connection);
          continue;
        }

        if (!accountInfo) {
          console.log(`[ExitManager] Position ${position.name} (${position.symbol}) account info missing. Assuming graduation/Raydium migration. Closing position.`);
          this.simulator.sell(position.mint, position.entryPriceSol, null, 'graduated', this.connection);
          continue;
        }

        try {
          const decodedState = decodeBondingCurve(accountInfo.data);
          const currentPrice = getPriceSol(decodedState);
          position.currentPriceSol = currentPrice;

          if (decodedState.complete) {
            console.log(`[ExitManager] Position ${position.name} (${position.symbol}) graduated to Raydium! Executing exit.`);
            this.simulator.sell(position.mint, currentPrice, decodedState, 'graduated', this.connection);
            continue;
          }

          const pnlPct = ((currentPrice - position.entryPriceSol) / position.entryPriceSol) * 100;

          if (pnlPct >= config.takeProfitPct) {
            console.log(`[ExitManager] Take Profit target hit for ${position.name} (${position.symbol})! Current: +${pnlPct.toFixed(2)}% (Target: +${config.takeProfitPct}%)`);
            this.simulator.sell(position.mint, currentPrice, decodedState, 'tp', this.connection);
            continue;
          }

          if (pnlPct <= -60.0) {
            console.log(`🚨 [ExitManager] EMERGENCY STOP LOSS HIT for ${position.name} (${position.symbol})! Extreme drop: ${pnlPct.toFixed(2)}% (Hard Cap: -60.0%)`);
            this.simulator.sell(position.mint, currentPrice, decodedState, 'sl_emergency', this.connection);
            continue;
          }

          if (pnlPct <= -config.stopLossPct) {
            console.log(`[ExitManager] Stop Loss hit for ${position.name} (${position.symbol})! Current: ${pnlPct.toFixed(2)}% (Target: -${config.stopLossPct}%)`);
            this.simulator.sell(position.mint, currentPrice, decodedState, 'sl', this.connection);
            continue;
          }

        } catch (decErr) {
          console.error(`[ExitManager] Error decoding curve for ${position.mint}:`, (decErr as Error).message);
        }
      }
    } catch (err) {
      console.error('[ExitManager] Error in checkPositions loop:', err);
    } finally {
      this.isChecking = false;
    }
  }
}
