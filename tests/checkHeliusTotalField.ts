import { getConfig } from '../src/config/config';

async function main() {
  const config = getConfig();
  if (!config.heliusApiKey) {
    console.error('HELIUS_API_KEY is not set');
    process.exit(1);
  }

  const mint = 'Cj9GzJXq4PvBTFHX3WpiZwvXahRuCJCLuBqSK8BLpump';
  const url = `https://mainnet.helius-rpc.com/?api-key=${config.heliusApiKey}`;

  // Query 1: limit 1
  const res1 = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: '1',
      method: 'getTokenAccounts',
      params: { mint, page: 1, limit: 1 }
    })
  });
  const json1: any = await res1.json();
  console.log('Query with limit 1:');
  console.log(`- total: ${json1.result?.total}`);
  console.log(`- array length: ${json1.result?.token_accounts?.length}`);

  // Query 2: limit 100
  const res2 = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: '2',
      method: 'getTokenAccounts',
      params: { mint, page: 1, limit: 100 }
    })
  });
  const json2: any = await res2.json();
  console.log('Query with limit 100:');
  console.log(`- total: ${json2.result?.total}`);
  console.log(`- array length: ${json2.result?.token_accounts?.length}`);
}

main().catch(console.error);
