import { Connection, PublicKey } from '@solana/web3.js';
import { getBondingCurvePDAs, decodeBondingCurve, getPriceSol } from '../src/utils/math';

async function main() {
  const connection = new Connection('https://api.mainnet-beta.solana.com');
  const mints = [
    'HvBZrSFKcadTtFEnUPmdcsoA2BNwfwJWZRdQXSdopump',
    '4ZgzHmvryU2Xpz5eUM2UjVVGs4DNVNyur7BEVEYGpump',
    '22r5ZVbLYayR9v8Xmr6XuBeyBqLcE8EEeXdyru3cpump'
  ];

  for (const mintStr of mints) {
    try {
      const mint = new PublicKey(mintStr);
      const { bondingCurve } = getBondingCurvePDAs(mint);
      const accountInfo = await connection.getAccountInfo(bondingCurve);
      if (accountInfo) {
        const state = decodeBondingCurve(accountInfo.data);
        const price = getPriceSol(state);
        console.log(`Mint: ${mintStr}`);
        console.log(`- Active: ${!state.complete}`);
        console.log(`- Current Price: ${price.toFixed(15)} SOL`);
        console.log(`- Progress: ${((Number(state.realSolReserves) / 85e9) * 100).toFixed(2)}%`);
      } else {
        console.log(`Mint: ${mintStr} - No account info found (Graduated or Invalid)`);
      }
    } catch (err) {
      console.log(`Mint: ${mintStr} - Error: ${(err as Error).message}`);
    }
  }
}

main();
