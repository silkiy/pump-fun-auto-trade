import { getConnection, getConfig } from '../src/config/config';
import { LAMPORTS_PER_SOL } from '@solana/web3.js';

async function main() {
  console.log('=== Solana Connection Test ===');
  
  try {
    const config = getConfig();
    const connection = getConnection();
    
    console.log(`Trading Mode: ${config.tradingMode.toUpperCase()}`);
    console.log(`RPC Endpoint: ${config.solanaRpcUrl}`);
    console.log(`WSS Endpoint: ${config.solanaWssUrl}`);
    console.log(`Helius API Key: ${config.heliusApiKey ? 'Configured' : 'Not configured'}`);
    
    if (config.walletKeypair) {
      const pubkey = config.walletKeypair.publicKey;
      console.log(`Wallet Address: ${pubkey.toBase58()}`);
      
      console.log('Fetching SOL balance...');
      const balanceLamports = await connection.getBalance(pubkey);
      const balanceSol = balanceLamports / LAMPORTS_PER_SOL;
      console.log(`Wallet Balance: ${balanceSol.toFixed(4)} SOL`);
    } else {
      console.log('No wallet keypair configured.');
    }
    
    console.log('Testing blockhash retrieval...');
    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    console.log(`Latest Blockhash: ${blockhash}`);
    console.log('Connection Test SUCCESSFUL!');
  } catch (err) {
    console.error('Connection Test FAILED!');
    console.error(err);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
