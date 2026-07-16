import { getConfig } from '../src/config/config';

async function main() {
  const config = getConfig();
  if (!config.heliusApiKey) {
    console.error('HELIUS_API_KEY is not set in .env');
    process.exit(1);
  }

  // Use a well-known active token mint to verify
  const mint = 'JUPyiwrTLwsNs7oG234g6EEJ1wpJmoFiKb476ec1tY1'; // JUP token
  const url = `https://mainnet.helius-rpc.com/?api-key=${config.heliusApiKey}`;

  console.log(`Querying Helius DAS getTokenAccounts for JUP mint: ${mint}`);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'get-holders-count',
      method: 'getTokenAccounts',
      params: {
        mint: mint,
        page: 1,
        limit: 100
      }
    })
  });

  if (response.ok) {
    const json: any = await response.json();
    console.log(`Status: ${response.status}`);
    console.log(`Result total field: ${json.result?.total}`);
    console.log(`Result token_accounts array length: ${json.result?.token_accounts?.length}`);
    if (json.result?.token_accounts?.length > 0) {
      console.log('First token account sample:', json.result.token_accounts[0]);
    }
  } else {
    const text = await response.text();
    console.error(`Error response: ${text}`);
  }
}

main().catch(console.error);
