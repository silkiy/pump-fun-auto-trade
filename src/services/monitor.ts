import { Connection, PublicKey } from '@solana/web3.js';
import { getConfig } from '../config/config';
import { getBondingCurvePDAs, decodeBondingCurve, getProgressPct, getPriceSol } from '../utils/math';
import { getHolderCount } from './holders';

export interface TrackedToken {
  mint: PublicKey;
  bondingCurve: PublicKey;
  name: string;
  symbol: string;
  creatorAddress: string;
  createdAt: number; // timestamp in ms
  initialSolReserves: bigint;
  currentSolReserves: bigint;
  volumeSol: number; // accumulated absolute changes in SOL reserves
  holderCount: number;
  lastPolledAt: number;
  passedFilters: boolean;
  priceSol: number;
}

export type FilterMatchCallback = (token: TrackedToken) => void;

export class TokenMonitor {
  private connection: Connection;
  private trackedTokens: Map<string, TrackedToken> = new Map();
  private onFilterMatch: FilterMatchCallback;
  private intervalId: NodeJS.Timeout | null = null;
  private isPolling: boolean = false;
  
  // Declared public to allow test overrides without using "as any" cast
  public pollIntervalMs: number = 15000; // Poll every 15 seconds

  constructor(connection: Connection, onFilterMatch: FilterMatchCallback) {
    this.connection = connection;
    this.onFilterMatch = onFilterMatch;
  }

  /**
   * Adds a newly created token to the tracking list.
   */
  public addToken(mintStr: string, name: string, symbol: string, creatorAddress: string) {
    const mint = new PublicKey(mintStr);
    const { bondingCurve } = getBondingCurvePDAs(mint);
    
    if (this.trackedTokens.has(mintStr)) return;

    const now = Date.now();
    const token: TrackedToken = {
      mint,
      bondingCurve,
      name,
      symbol,
      creatorAddress,
      createdAt: now,
      initialSolReserves: 0n,
      currentSolReserves: 0n,
      volumeSol: 0,
      holderCount: 0,
      lastPolledAt: now,
      passedFilters: false,
      priceSol: 0,
    };

    this.trackedTokens.set(mintStr, token);
    console.log(`[Monitor] Added to tracking list: ${name} (${symbol})\n   * Mint:    ${mintStr}\n   * Creator: ${creatorAddress}`);
  }

  /**
   * Starts the polling loop.
   */
  public start() {
    if (this.intervalId) return;
    
    console.log(`[Monitor] Starting batch polling loop. Interval: ${this.pollIntervalMs / 1000}s`);
    this.intervalId = setInterval(() => this.poll(), this.pollIntervalMs);
    // Run immediately
    this.poll();
  }

  /**
   * Stops the polling loop.
   */
  public stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    console.log('[Monitor] Stopped polling loop.');
  }

  /**
   * The polling execution logic.
   */
  private async poll() {
    if (this.isPolling) return; // Prevent overlapping runs
    this.isPolling = true;

    try {
      const config = getConfig();
      const now = Date.now();
      const timeoutMs = config.timeoutMinutes * 60 * 1000;

      // 1. Clean up expired and inactive tokens
      for (const [mintStr, token] of this.trackedTokens.entries()) {
        const ageMs = now - token.createdAt;
        if (ageMs > timeoutMs) {
          this.trackedTokens.delete(mintStr);
          console.log(`[Monitor] Removed expired token: ${token.name} (${token.symbol})`);
          continue;
        }

        // Optimization: Prune dead/inactive tokens early (older than 180s, volume < 0.1 SOL, progress < 1.0%)
        const progressPct = (Number(token.currentSolReserves) / 85e9) * 100;
        if (ageMs > 180 * 1000 && token.volumeSol < 0.1 && progressPct < 1.0) {
          this.trackedTokens.delete(mintStr);
          console.log(`[Monitor] Pruned inactive token early: ${token.name} (${token.symbol}) | Vol: ${token.volumeSol.toFixed(2)} SOL | Progress: ${progressPct.toFixed(2)}%`);
        }
      }

      // 2. Identify tokens to poll
      const tokensToPoll: TrackedToken[] = [];
      for (const token of this.trackedTokens.values()) {
        if (!token.passedFilters) {
          tokensToPoll.push(token);
        }
      }

      if (tokensToPoll.length === 0) {
        this.isPolling = false;
        return;
      }

      console.log(`[Monitor] Polling bonding curves for ${tokensToPoll.length} active tokens...`);

      // 3. Batch query account info in chunks of 100
      const chunkSize = 100;
      for (let i = 0; i < tokensToPoll.length; i += chunkSize) {
        const chunk = tokensToPoll.slice(i, i + chunkSize);
        const publicKeys = chunk.map(t => t.bondingCurve);

        try {
          const accountsInfo = await this.connection.getMultipleAccountsInfo(publicKeys);
          
          for (let j = 0; j < chunk.length; j++) {
            const token = chunk[j];
            const accountInfo = accountsInfo[j];

            if (!accountInfo) continue;

            try {
              const decodedState = decodeBondingCurve(accountInfo.data);
              const progressPct = getProgressPct(decodedState);
              const priceSol = getPriceSol(decodedState);
              
              const lastReserves = token.currentSolReserves;
              const currentReserves = decodedState.realSolReserves;
              
              if (token.currentSolReserves === 0n && token.initialSolReserves === 0n) {
                token.initialSolReserves = currentReserves;
                token.currentSolReserves = currentReserves;
              } else {
                const delta = currentReserves - lastReserves;
                if (delta !== 0n) {
                  token.volumeSol += Math.abs(Number(delta)) / 1e9;
                }
                token.currentSolReserves = currentReserves;
              }

              token.priceSol = priceSol;
              token.lastPolledAt = now;

              const volumeMatched = token.volumeSol >= config.minVolumeSol;
              const progressMatched = progressPct >= config.minBondingCurveProgressPct;

              if (volumeMatched && progressMatched) {
                const ageSec = (now - token.createdAt) / 1000;
                if (ageSec < config.minTokenAgeSec) {
                  console.log(`[Monitor] Candidate ${token.name} (${token.symbol}) matches volume/progress, but is too young (${ageSec.toFixed(0)}s < ${config.minTokenAgeSec}s). Postponing filter check.`);
                  continue;
                }

                console.log(`[Monitor] Filter candidate found: ${token.name} | Volume: ${token.volumeSol.toFixed(2)} SOL | Progress: ${progressPct.toFixed(2)}% | Age: ${ageSec.toFixed(0)}s`);
                
                const holders = await getHolderCount(this.connection, token.mint);
                token.holderCount = holders;

                if (holders >= config.minHolders) {
                  token.passedFilters = true;
                  console.log(`[Monitor] FILTER PASSED! ${token.name} (${token.symbol}) matches all filters. Holders: ${holders}`);
                  this.onFilterMatch(token);
                } else {
                  console.log(`[Monitor] Token ${token.name} failed holder filter. Got ${holders}/${config.minHolders} holders.`);
                }
              }
            } catch (decErr) {
              console.error(`[Monitor] Error decoding bonding curve for ${token.mint.toBase58()}:`, (decErr as Error).message);
            }
          }
        } catch (batchErr) {
          console.error('[Monitor] Batch polling chunk failed:', (batchErr as Error).message);
        }
      }
    } catch (err) {
      console.error('[Monitor] Critical error in polling loop:', err);
    } finally {
      this.isPolling = false;
    }
  }

  public getTrackedToken(mintStr: string): TrackedToken | undefined {
    return this.trackedTokens.get(mintStr);
  }

  public getTrackedTokensList(): TrackedToken[] {
    return Array.from(this.trackedTokens.values());
  }
}
