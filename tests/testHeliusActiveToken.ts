import { getConfig } from '../src/config/config';

async function main() {
  const config = getConfig();
  if (!config.heliusApiKey) {
    console.error('HELIUS_API_KEY is not set in .env');
    process.exit(1);
  }

  const mint = 'Cj9GzJXq4PvBTFHX3WpiZwvXahRuCJCLuBqSK8BLpump'; // Boost Coin
  const url = `https://mainnet.helius-rpc.com/?api-key=${config.heliusApiKey}`;

  console.log(`Querying Helius DAS getTokenAccounts for active mint: ${mint}`);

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
    console.dir(json, { depth: null });
  } else {
    const text = await response.text();
    console.error(`Error response: ${text}`);
  }
}

main().catch(console.error);
