import { WebSocketServer, WebSocket as MockWS } from 'ws';
import { PumpPortalWebSocket, TradeEvent } from '../src/services/websocket';

async function main() {
  console.log('--- TESTING WEBSOCKET TRADE SUBSCRIPTION & CALLBACKS ---');

  const PORT = 9998;
  const wss = new WebSocketServer({ port: PORT });
  let serverReceivedSubscribe = false;
  let serverReceivedUnsubscribe = false;
  let clientReceivedTrade = false;
  let activeConnection: MockWS | null = null;

  wss.on('connection', (ws) => {
    activeConnection = ws;
    console.log('[Mock Server] Client connected.');

    ws.on('message', (message) => {
      const payload = JSON.parse(message.toString());
      console.log(`[Mock Server] Received:`, payload);
      
      if (payload.method === 'subscribeTokenTrade' && payload.keys.includes('testMint123')) {
        serverReceivedSubscribe = true;
        console.log('✅ Server: Client successfully requested trade subscription for testMint123');
      } else if (payload.method === 'unsubscribeTokenTrade' && payload.keys.includes('testMint123')) {
        serverReceivedUnsubscribe = true;
        console.log('✅ Server: Client successfully requested trade unsubscription for testMint123');
      }
    });
  });

  const client = new PumpPortalWebSocket();
  (client as any).url = `ws://localhost:${PORT}`;

  client.connect(
    (event) => {
      console.log('[Client] New token event:', event);
    },
    (event: TradeEvent) => {
      clientReceivedTrade = true;
      console.log('✅ Client: Successfully received trade event callback!', event);
    }
  );

  // Wait for open
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Subscribe to trades
  console.log('\n[Test] Subscribing client to trades for testMint123...');
  client.subscribeToTokenTrades('testMint123');
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Simulate server sending trade event
  console.log('\n[Test] Server sending trade event to client...');
  if (activeConnection) {
    const tradeEvent = {
      signature: 'testSignature123',
      mint: 'testMint123',
      traderPublicKey: 'devWalletAddress456',
      txType: 'sell',
      tokenAmount: 50000000,
      solAmount: 0.75,
      bondingCurveKey: 'bondingKey',
      vTokensInBondingCurve: 100000000,
      vSolInBondingCurve: 450000000,
      marketCapSol: 15.5
    };
    (activeConnection as MockWS).send(JSON.stringify(tradeEvent));
  }
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Unsubscribe
  console.log('\n[Test] Unsubscribing client from trades...');
  client.unsubscribeFromTokenTrades('testMint123');
  await new Promise(resolve => setTimeout(resolve, 1000));

  console.log('\n--- VERIFICATION STATUS ---');
  console.log(`Server received subscribe  : ${serverReceivedSubscribe}`);
  console.log(`Client received trade event: ${clientReceivedTrade}`);
  console.log(`Server received unsubscribe: ${serverReceivedUnsubscribe}`);

  const allPassed = serverReceivedSubscribe && clientReceivedTrade && serverReceivedUnsubscribe;
  if (allPassed) {
    console.log('\n🎉 SUCCESS: All trade subscription and event callback tests passed successfully!');
  } else {
    console.error('\n❌ FAILURE: Some trade subscription test steps failed.');
  }

  client.disconnect();
  wss.close();
  process.exit(allPassed ? 0 : 1);
}

main().catch(err => {
  console.error('Test crashed:', err);
  process.exit(1);
});
