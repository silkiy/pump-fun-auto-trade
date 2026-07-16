import { PublicKey } from '@solana/web3.js';
import { getConnection } from '../src/config/config';
import { getBondingCurvePDAs, decodeBondingCurve, getPriceSol, getProgressPct } from '../src/utils/math';

async function main() {
  console.log('=== Starting Math & Decoding Test ===');
  
  const connection = getConnection();
  
  // Example token mint on mainnet (replace with a recent token if this is graduated/deleted)
  const mintStr = '39t1sVAyFF5ErZh7JJq6PUVvJST7nKQxkj952mZxpump'; 
  const mint = new PublicKey(mintStr);
  
  console.log(`Token Mint: ${mint.toBase58()}`);
  
  const { bondingCurve, associatedTokenAccount } = getBondingCurvePDAs(mint);
  console.log(`Derived Bonding Curve PDA: ${bondingCurve.toBase58()}`);
  console.log(`Derived Associated Token Account: ${associatedTokenAccount.toBase58()}`);
  
  console.log('Fetching account info from Solana mainnet...');
  const accountInfo = await connection.getAccountInfo(bondingCurve);
  
  if (!accountInfo) {
    console.log('[INFO] Bonding curve account not found (might have graduated or not exists).');
    return;
  }
  
  console.log(`Account Data Length: ${accountInfo.data.length} bytes`);
  
  const decoded = decodeBondingCurve(accountInfo.data);
  console.log('\n--- Decoded Bonding Curve State ---');
  console.log(`Virtual Token Reserves: ${decoded.virtualTokenReserves.toString()}`);
  console.log(`Virtual SOL Reserves:   ${decoded.virtualSolReserves.toString()}`);
  console.log(`Real Token Reserves:    ${decoded.realTokenReserves.toString()}`);
  console.log(`Real SOL Reserves:      ${decoded.realSolReserves.toString()}`);
  console.log(`Token Total Supply:     ${decoded.tokenTotalSupply.toString()}`);
  console.log(`Is Complete:            ${decoded.complete}`);
  
  const price = getPriceSol(decoded);
  const progress = getProgressPct(decoded);
  
  console.log('\n--- Calculated Metrics ---');
  console.log(`Current Price:          ${price.toFixed(9)} SOL per token`);
  console.log(`Estimated Market Cap:   ${(price * Number(decoded.tokenTotalSupply) / 1e6).toFixed(2)} SOL`);
  console.log(`Bonding Curve Progress: ${progress.toFixed(2)}%`);
}

main().catch((err) => {
  console.error('Math & Decoding Test FAILED!');
  console.error(err);
  process.exit(1);
});
