import { Connection, VersionedTransaction, Keypair, PublicKey } from '@solana/web3.js';
import { getConfig } from '../config/config';

/**
 * Executes a buy or sell transaction on Solana mainnet via PumpPortal's trade-local API.
 * Signs the transaction locally using the configured wallet keypair and broadcasts it.
 * 
 * @returns Transaction signature (TXID)
 */
export async function executeLiveTrade(
  connection: Connection,
  walletKeypair: Keypair,
  mint: PublicKey,
  action: 'buy' | 'sell',
  amount: number,
  denominatedInSol: boolean = true
): Promise<string> {
  const requestBody = {
    publicKey: walletKeypair.publicKey.toBase58(),
    action: action,
    mint: mint.toBase58(),
    amount: amount,
    denominatedInSol: denominatedInSol ? 'true' : 'false',
    slippage: 10,
    priorityFee: 0.003,
    pool: 'pump'
  };

  console.log(`[LiveTrade] Requesting ${action.toUpperCase()} transaction payload from PumpPortal...`);
  
  const response = await fetch('https://pumpportal.fun/api/trade-local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`PumpPortal trade-local API returned status ${response.status}: ${errorText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    throw new Error('Received empty transaction payload from PumpPortal API.');
  }

  const transactionData = new Uint8Array(arrayBuffer);
  const tx = VersionedTransaction.deserialize(transactionData);
  
  tx.sign([walletKeypair]);
  
  console.log(`[LiveTrade] Signing successful. Broadcasting transaction to Solana network...`);
  
  const signature = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    preflightCommitment: 'confirmed'
  });
  
  console.log(`[LiveTrade] Transaction broadcasted. Signature: ${signature}`);
  console.log(`[LiveTrade] Waiting for transaction confirmation...`);
  
  const latestBlockhash = await connection.getLatestBlockhash('confirmed');
  const confirmation = await connection.confirmTransaction({
    signature,
    blockhash: latestBlockhash.blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight
  }, 'confirmed');

  if (confirmation.value.err) {
    throw new Error(`Transaction failed to confirm: ${JSON.stringify(confirmation.value.err)}`);
  }

  console.log(`🎉 [LiveTrade] SUCCESS! Transaction confirmed. Signature: ${signature}`);
  return signature;
}
