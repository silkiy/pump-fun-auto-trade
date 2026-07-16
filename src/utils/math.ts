import { PublicKey } from '@solana/web3.js';

export const PUMP_PROGRAM_ID = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');

export interface BondingCurveState {
  virtualTokenReserves: bigint;
  virtualSolReserves: bigint;
  realTokenReserves: bigint;
  realSolReserves: bigint;
  tokenTotalSupply: bigint;
  complete: boolean;
}

/**
 * Derives the bonding curve PDA and its associated token account PDA.
 */
export function getBondingCurvePDAs(mint: PublicKey): {
  bondingCurve: PublicKey;
  associatedTokenAccount: PublicKey;
} {
  const [bondingCurve] = PublicKey.findProgramAddressSync(
    [Buffer.from('bonding-curve'), mint.toBuffer()],
    PUMP_PROGRAM_ID
  );

  const ATOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
  const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
  
  const [associatedTokenAccount] = PublicKey.findProgramAddressSync(
    [
      bondingCurve.toBuffer(),
      TOKEN_PROGRAM_ID.toBuffer(),
      mint.toBuffer(),
    ],
    ATOKEN_PROGRAM_ID
  );

  return {
    bondingCurve,
    associatedTokenAccount,
  };
}

/**
 * Decodes raw bonding curve account buffer.
 */
export function decodeBondingCurve(buffer: Buffer): BondingCurveState {
  if (buffer.length < 49) {
    throw new Error(`Buffer too small to decode BondingCurve. Expected at least 49 bytes, got ${buffer.length}`);
  }

  const virtualTokenReserves = buffer.readBigUInt64LE(8);
  const virtualSolReserves = buffer.readBigUInt64LE(16);
  const realTokenReserves = buffer.readBigUInt64LE(24);
  const realSolReserves = buffer.readBigUInt64LE(32);
  const tokenTotalSupply = buffer.readBigUInt64LE(40);
  const complete = buffer.readUInt8(48) !== 0;

  return {
    virtualTokenReserves,
    virtualSolReserves,
    realTokenReserves,
    realSolReserves,
    tokenTotalSupply,
    complete,
  };
}

/**
 * Calculates current price of 1 token in SOL.
 */
export function getPriceSol(state: BondingCurveState): number {
  if (state.virtualTokenReserves === 0n) return 0;
  
  const virtualSol = Number(state.virtualSolReserves);
  const virtualTokens = Number(state.virtualTokenReserves);
  
  return (virtualSol / virtualTokens) * 0.001;
}

/**
 * Calculates bonding curve progress percentage (0% to 100%).
 * Graduates when realSolReserves reaches 85 SOL.
 */
export function getProgressPct(state: BondingCurveState): number {
  const TARGET_SOL_LAMPORTS = 85_000_000_000n; // 85 SOL
  if (state.complete) return 100;
  
  const progress = (Number(state.realSolReserves) / Number(TARGET_SOL_LAMPORTS)) * 100;
  return Math.min(Math.max(progress, 0), 100);
}

/**
 * Calculates how many tokens you get for a given amount of SOL, factoring in constant product formula.
 */
export function getTokensReceived(state: BondingCurveState, solAmount: number): bigint {
  const solLamports = BigInt(Math.floor(solAmount * 1e9));
  const k = state.virtualSolReserves * state.virtualTokenReserves;
  const newVirtualSolReserves = state.virtualSolReserves + solLamports;
  const newVirtualTokenReserves = k / newVirtualSolReserves;
  
  const tokensBought = state.virtualTokenReserves - newVirtualTokenReserves;
  return tokensBought > state.realTokenReserves ? state.realTokenReserves : tokensBought;
}

/**
 * Calculates how much SOL you get back when selling a given amount of tokens, factoring in constant product formula.
 */
export function getSolReceived(state: BondingCurveState, tokenAmount: bigint): bigint {
  const k = state.virtualSolReserves * state.virtualTokenReserves;
  const newVirtualTokenReserves = state.virtualTokenReserves + tokenAmount;
  const newVirtualSolReserves = k / newVirtualTokenReserves;
  
  return state.virtualSolReserves - newVirtualSolReserves;
}
