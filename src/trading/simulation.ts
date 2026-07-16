import { Connection, PublicKey } from '@solana/web3.js';
import { getConfig } from '../config/config';
import { BondingCurveState, getTokensReceived, getSolReceived, getBondingCurvePDAs } from '../utils/math';
import { executeLiveTrade } from './liveTrade';
import { saveNewPosition, closePositionInDb, getOpenPositionsFromDb, getClosedPositionsFromDb } from '../services/database';



export interface SimulatedPosition {
  mint: string;
  name: string;
  symbol: string;
  entryTime: number; // timestamp in ms
  entryPriceSol: number; // price of 1 token in SOL
  solSpent: number;
  tokensBought: bigint; // raw unit (with 6 decimals)
  entryVolumeSol?: number;
  entryHolders?: number;
  entryProgressPct?: number;
  tokenAgeAtEntrySec?: number;
  developerAddress?: string;
  exitTime?: number;
  exitPriceSol?: number;
  exitReason?: 'tp' | 'sl' | 'timeout' | 'manual' | 'tp_catchup' | 'sl_catchup' | 'timeout_catchup' | 'graduated' | 'sl_emergency' | 'dev_dump';
  status: 'open' | 'closed';
  pnlSol?: number;
  pnlPct?: number;
  solReceived?: number;
  currentPriceSol?: number;
}

export class SimulationEngine {
  private openPositions: Map<string, SimulatedPosition> = new Map();
  private closedPositions: SimulatedPosition[] = [];
  private virtualBalance: number = 10.0; // Start with 10.0 SOL virtual balance
  private initialBalance: number = 10.0;
  private wsClient: any = null;

  constructor() {
    const config = getConfig();
    console.log(`[TRADER] Engine initialized in ${config.tradingMode.toUpperCase()} mode.`);
    if (config.tradingMode === 'dry-run') {
      console.log(`[TRADER] Starting Dry-Run Balance: ${this.virtualBalance} SOL`);
    }
  }

  public setWebSocketClient(wsClient: any) {
    this.wsClient = wsClient;
  }

  /**
   * Executes a buy order (simulated or live depending on config).
   */
  public async buy(
    mint: PublicKey,
    name: string,
    symbol: string,
    currentPriceSol: number,
    state: BondingCurveState,
    entryVolumeSol: number,
    entryHolders: number,
    entryProgressPct: number,
    tokenAgeAtEntrySec: number,
    developerAddress: string,
    connection?: Connection
  ) {
    const mintStr = mint.toBase58();
    
    if (this.openPositions.has(mintStr)) {
      return; // Already holding this token
    }

    const config = getConfig();
    const buyAmount = config.buyAmountSol;

    if (config.tradingMode === 'dry-run') {
      // Dry-Run Mode
      if (this.virtualBalance < buyAmount) {
        console.warn(`[SIMULATOR] Cannot buy ${name} (${symbol}): Insufficient virtual balance. Balance: ${this.virtualBalance.toFixed(4)} SOL`);
        return;
      }

      const tokensBought = getTokensReceived(state, buyAmount);
      if (tokensBought === 0n) return;

      this.virtualBalance -= buyAmount;

      const position: SimulatedPosition = {
        mint: mintStr,
        name,
        symbol,
        entryTime: Date.now(),
        entryPriceSol: currentPriceSol,
        solSpent: buyAmount,
        tokensBought,
        status: 'open',
        entryVolumeSol,
        entryHolders,
        entryProgressPct,
        tokenAgeAtEntrySec,
        developerAddress,
      };

      this.openPositions.set(mintStr, position);
      this.wsClient?.subscribeToTokenTrades(mintStr);
      
      const tokenDisplayAmount = (Number(tokensBought) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });
      console.log(`\n🟩 [SIMULATOR] Simulated BUY: ${buyAmount} SOL -> ${tokenDisplayAmount} ${symbol}`);
      console.log(`   Entry Price: ${currentPriceSol.toFixed(9)} SOL | Virtual Balance: ${this.virtualBalance.toFixed(4)} SOL`);
    } else {
      // Live-Run Mode
      if (!config.walletKeypair || !connection) {
        console.error('[TRADER] Missing wallet keypair or connection for live trade.');
        return;
      }

      try {
        console.log(`\n🚨 [TRADER] Initiating LIVE BUY for ${name} (${symbol}) of ${buyAmount} SOL...`);
        const signature = await executeLiveTrade(connection, config.walletKeypair, mint, 'buy', buyAmount, true);
        
        console.log('[TRADER] Waiting for token balance update on-chain...');
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        let tokensBought = 0n;
        try {
          const ATOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
          const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
          const [userAta] = PublicKey.findProgramAddressSync(
            [
              config.walletKeypair.publicKey.toBuffer(),
              TOKEN_PROGRAM_ID.toBuffer(),
              mint.toBuffer(),
            ],
            ATOKEN_PROGRAM_ID
          );
          
          const balance = await connection.getTokenAccountBalance(userAta);
          tokensBought = BigInt(balance.value.amount);
        } catch (balErr) {
          console.warn(`[TRADER] Could not fetch on-chain token balance: ${(balErr as Error).message}. Falling back to estimate.`);
          tokensBought = getTokensReceived(state, buyAmount);
        }

        const position: SimulatedPosition = {
          mint: mintStr,
          name,
          symbol,
          entryTime: Date.now(),
          entryPriceSol: currentPriceSol,
          solSpent: buyAmount,
          tokensBought,
          status: 'open',
          entryVolumeSol,
          entryHolders,
          entryProgressPct,
          tokenAgeAtEntrySec,
          developerAddress,
        };

        this.openPositions.set(mintStr, position);
        this.wsClient?.subscribeToTokenTrades(mintStr);
        
        const tokenDisplayAmount = (Number(tokensBought) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });
        console.log(`🟩 [TRADER] LIVE BUY CONFIRMED: Bought ${tokenDisplayAmount} ${symbol}`);
        console.log(`   Entry Price: ${currentPriceSol.toFixed(9)} SOL | Tx Signature: ${signature}`);
      } catch (err) {
        console.error(`❌ [TRADER] LIVE BUY FAILED for ${name}: ${(err as Error).message}`);
      }
    }

    const savedPos = this.openPositions.get(mintStr);
    if (savedPos) {
      saveNewPosition({
        mint: mintStr,
        name: savedPos.name,
        symbol: savedPos.symbol,
        tradingMode: config.tradingMode,
        entryPriceSol: savedPos.entryPriceSol,
        solSpent: savedPos.solSpent,
        tokensBought: savedPos.tokensBought.toString(),
        entryVolumeSol: savedPos.entryVolumeSol,
        entryHolders: savedPos.entryHolders,
        entryProgressPct: savedPos.entryProgressPct,
        tokenAgeAtEntrySec: savedPos.tokenAgeAtEntrySec,
        developerAddress: savedPos.developerAddress,
      } as any).catch(err => console.error(`[Database] saveNewPosition failed: ${err.message}`));
    }
  }

  /**
   * Executes a sell order (simulated or live depending on config).
   */
  public async sell(
    mintStr: string,
    currentPriceSol: number,
    state: BondingCurveState | null,
    reason: 'tp' | 'sl' | 'timeout' | 'tp_catchup' | 'sl_catchup' | 'timeout_catchup' | 'graduated' | 'sl_emergency' | 'dev_dump',
    connection?: Connection
  ) {
    const position = this.openPositions.get(mintStr);
    
    if (!position || position.status !== 'open') {
      return;
    }

    const config = getConfig();
    let solReceived = 0;
    let pnlSol: number | undefined = 0;
    let pnlPct: number | undefined = 0;
    let sellSuccess = false;

    if (config.tradingMode === 'dry-run') {
      // Dry-Run Mode
      if (reason === 'graduated') {
        solReceived = position.solSpent; // Refund cost representation
        pnlSol = undefined;
        pnlPct = undefined;
      } else {
        if (state && !state.complete) {
          const solReceivedLamports = getSolReceived(state, position.tokensBought);
          solReceived = Number(solReceivedLamports) / 1e9;
        } else {
          const tokensAmount = Number(position.tokensBought) / 1e6;
          solReceived = tokensAmount * currentPriceSol;
        }
        pnlSol = solReceived - position.solSpent;
        pnlPct = (pnlSol / position.solSpent) * 100;
      }

      this.virtualBalance += solReceived;

      const closedPosition: SimulatedPosition = {
        ...position,
        status: 'closed',
        exitTime: Date.now(),
        exitPriceSol: currentPriceSol,
        exitReason: reason,
        pnlSol,
        pnlPct,
        solReceived,
      };

      this.openPositions.delete(mintStr);
      this.closedPositions.push(closedPosition);
      sellSuccess = true;

      const tokenDisplayAmount = (Number(position.tokensBought) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });

      if (reason === 'graduated') {
        console.log(`\n🟨 [SIMULATOR] Simulated EXIT (GRADUATED): Position ${position.symbol} graduated to Raydium (Needs Manual Check).`);
        console.log(`   Cost: ${position.solSpent.toFixed(4)} SOL refunded to Virtual Balance representation | Current Balance: ${this.virtualBalance.toFixed(4)} SOL`);
      } else {
        const isProfit = (pnlSol || 0) >= 0;
        const pnlSign = isProfit ? '+' : '';
        const colorEmoji = isProfit ? '🎉' : '🔻';
        const sellColorEmoji = isProfit ? '🟩' : '🟥';
        console.log(`\n${sellColorEmoji} [SIMULATOR] Simulated SELL (${reason.toUpperCase()}): Sold ${tokenDisplayAmount} ${position.symbol} for ${solReceived.toFixed(4)} SOL`);
        console.log(`   ${colorEmoji} PnL: ${pnlSign}${(pnlSol || 0).toFixed(4)} SOL (${pnlSign}${(pnlPct || 0).toFixed(2)}%) | Virtual Balance: ${this.virtualBalance.toFixed(4)} SOL`);
      }
    } else {
      // Live-Run Mode
      if (reason === 'graduated') {
        solReceived = position.solSpent; // Refund cost representation
        pnlSol = undefined;
        pnlPct = undefined;

        const closedPosition: SimulatedPosition = {
          ...position,
          status: 'closed',
          exitTime: Date.now(),
          exitPriceSol: currentPriceSol,
          exitReason: reason,
          pnlSol,
          pnlPct,
          solReceived,
        };

        this.openPositions.delete(mintStr);
        this.closedPositions.push(closedPosition);
        sellSuccess = true;

        console.log(`\n\x1b[41m\x1b[37m%s\x1b[0m`, `⚠️  CRITICAL WARNING: POSITION ${position.symbol} GRADUATED TO RAYDIUM!  ⚠️`);
        console.log(`\x1b[31m%s\x1b[0m`, `⚠️  TOKEN INI MASIH ADA DI WALLET REAL ANDA! BOT TIDAK BISA MENJUAL DI RAYDIUM.`);
        console.log(`\x1b[31m%s\x1b[0m`, `⚠️  ANDA HARUS MENJUAL TOKEN INI SECARA MANUAL (MISAL VIA JUPITER ATAU RAYDIUM).`);
        console.log(`\x1b[33m%s\x1b[0m`, `   * Token Symbol: ${position.symbol} (${position.name})`);
        console.log(`\x1b[33m%s\x1b[0m`, `   * Mint Address: ${mintStr}`);
        console.log(`\x1b[33m%s\x1b[0m`, `   * Jumlah Token: ${(Number(position.tokensBought) / 1e6).toLocaleString()} tokens`);
        console.log(`----------------------------------------------------`);
      } else {
        if (!config.walletKeypair || !connection) {
          console.error('[TRADER] Missing wallet keypair or connection for live trade.');
          return;
        }

        try {
          const tokensAmount = Number(position.tokensBought) / 1e6;
          console.log(`\n🚨 [TRADER] Initiating LIVE SELL (${reason.toUpperCase()}) of ${tokensAmount.toLocaleString()} ${position.symbol}...`);
          
          const signature = await executeLiveTrade(connection, config.walletKeypair, new PublicKey(mintStr), 'sell', tokensAmount, false);
          
          if (state && !state.complete) {
            const solReceivedLamports = getSolReceived(state, position.tokensBought);
            solReceived = Number(solReceivedLamports) / 1e9;
          } else {
            solReceived = tokensAmount * currentPriceSol;
          }

          pnlSol = solReceived - position.solSpent;
          pnlPct = (pnlSol / position.solSpent) * 100;

          const closedPosition: SimulatedPosition = {
            ...position,
            status: 'closed',
            exitTime: Date.now(),
            exitPriceSol: currentPriceSol,
            exitReason: reason,
            pnlSol,
            pnlPct,
            solReceived,
          };

          this.openPositions.delete(mintStr);
          this.closedPositions.push(closedPosition);
          sellSuccess = true;

          const sellColorEmoji = pnlSol >= 0 ? '🟩' : '🟥';
          console.log(`\n${sellColorEmoji} [TRADER] LIVE SELL CONFIRMED: Sold ${tokensAmount.toLocaleString()} ${position.symbol} for ${solReceived.toFixed(4)} SOL`);
          console.log(`   PnL: ${pnlSol.toFixed(4)} SOL (${pnlPct.toFixed(2)}%) | Tx Signature: ${signature}`);
        } catch (err) {
          console.error(`❌ [TRADER] LIVE SELL FAILED for ${position.symbol}: ${(err as Error).message}`);
        }
      }
    }

    if (sellSuccess) {
      this.wsClient?.unsubscribeFromTokenTrades(mintStr);
      closePositionInDb(mintStr, {
        exitPriceSol: currentPriceSol,
        solReceived,
        pnlSol,
        pnlPct,
        exitReason: reason,
      }).catch(err => console.error(`[Database] closePositionInDb failed: ${err.message}`));
    }
  }

  public async loadOpenPositionsFromDb() {
    const dbPositions = await getOpenPositionsFromDb();
    for (const pos of dbPositions) {
      if (!this.openPositions.has(pos.mint)) {
        this.openPositions.set(pos.mint, {
          mint: pos.mint,
          name: pos.name,
          symbol: pos.symbol,
          entryTime: pos.entryTime.getTime(),
          entryPriceSol: pos.entryPriceSol,
          solSpent: pos.solSpent,
          tokensBought: BigInt(pos.tokensBought),
          status: 'open',
          entryVolumeSol: pos.entryVolumeSol,
          entryHolders: pos.entryHolders,
          entryProgressPct: pos.entryProgressPct,
          tokenAgeAtEntrySec: pos.tokenAgeAtEntrySec,
          developerAddress: pos.developerAddress,
        });
        this.wsClient?.subscribeToTokenTrades(pos.mint);
        console.log(`[TRADER] Restored open position for ${pos.symbol} (${pos.mint}) from database.`);
      }
    }
  }

  public async loadClosedPositionsFromDb() {
    const dbPositions = await getClosedPositionsFromDb();
    this.closedPositions = [];
    let accumulatedPnL = 0;

    for (const pos of dbPositions) {
      const pnlSol = pos.pnlSol || 0;
      accumulatedPnL += pnlSol;

      this.closedPositions.push({
        mint: pos.mint,
        name: pos.name,
        symbol: pos.symbol,
        entryTime: pos.entryTime.getTime(),
        entryPriceSol: pos.entryPriceSol,
        solSpent: pos.solSpent,
        tokensBought: BigInt(pos.tokensBought),
        entryVolumeSol: pos.entryVolumeSol,
        entryHolders: pos.entryHolders,
        entryProgressPct: pos.entryProgressPct,
        tokenAgeAtEntrySec: pos.tokenAgeAtEntrySec,
        developerAddress: pos.developerAddress,
        exitTime: pos.exitTime ? pos.exitTime.getTime() : undefined,
        exitPriceSol: pos.exitPriceSol,
        exitReason: pos.exitReason as any,
        status: 'closed',
        pnlSol,
        pnlPct: pos.pnlPct,
        solReceived: pos.solReceived,
      });
    }

    // Calculate virtual balance based on realized PnL of all closed positions
    this.virtualBalance = this.initialBalance + accumulatedPnL;
    
    // Subtract the cost of all open positions currently in memory to represent locked funds
    let openPositionsSpent = 0;
    for (const openPos of this.openPositions.values()) {
      openPositionsSpent += openPos.solSpent;
    }
    this.virtualBalance -= openPositionsSpent;

    console.log(`[TRADER] Restored ${this.closedPositions.length} closed positions from database. Cumulative Realized PnL: ${accumulatedPnL.toFixed(6)} SOL. Adjusted Virtual Balance: ${this.virtualBalance.toFixed(4)} SOL.`);
  }


  public getOpenPositions(): SimulatedPosition[] {
    return Array.from(this.openPositions.values());
  }

  public getOpenPosition(mint: string): SimulatedPosition | undefined {
    return this.openPositions.get(mint);
  }

  public getClosedPositions(): SimulatedPosition[] {
    return this.closedPositions;
  }

  public getStats() {
    const totalTrades = this.closedPositions.length;
    const validClosedTrades = this.closedPositions.filter(p => p.pnlSol !== undefined && p.pnlSol !== null);
    const winningTrades = validClosedTrades.filter(p => p.pnlSol! > 0).length;
    const winRate = validClosedTrades.length > 0 ? (winningTrades / validClosedTrades.length) * 100 : 0;
    const totalPnL = this.closedPositions.reduce((acc, p) => acc + (p.pnlSol || 0), 0);

    return {
      currentBalance: this.virtualBalance,
      initialBalance: this.initialBalance,
      totalPnL,
      totalTrades,
      winningTrades,
      validClosedCount: validClosedTrades.length,
      winRate,
      openCount: this.openPositions.size,
    };
  }
}
