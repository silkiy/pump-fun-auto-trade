import { PumpPortalWebSocket, NewTokenEvent } from '../src/services/websocket';

async function main() {
  console.log('=== Starting WebSocket Test (Streaming Pump.fun creations for 60 seconds) ===');
  
  const client = new PumpPortalWebSocket();
  
  client.connect((event: NewTokenEvent) => {
    console.log('\n--- New Token Created ---');
    console.log(`Name:      ${event.name} (${event.symbol})`);
    console.log(`Mint:      ${event.mint}`);
    console.log(`Creator:   ${event.traderPublicKey}`);
    console.log(`Curve Key: ${event.bondingCurveKey}`);
    console.log(`Init Buy:  ${(event.initialBuy / 1e9).toFixed(3)} SOL`);
    console.log(`MarketCap: ${event.marketCapSol.toFixed(2)} SOL`);
  });

  // Keep alive for 60 seconds, then disconnect
  setTimeout(() => {
    console.log('\nClosing WebSocket test...');
    client.disconnect();
    console.log('WebSocket Test Finished!');
    process.exit(0);
  }, 60000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
