import { getConnection, getConfig } from '../src/config/config';
import { TokenMonitor, TrackedToken } from '../src/services/monitor';
import { PumpPortalWebSocket, NewTokenEvent } from '../src/services/websocket';

async function main() {
  console.log('=== Starting Filter Monitor Test ===');
  
  // Temporarily override the configuration values for testing filters
  const config = getConfig();
  console.log('Original Config Thresholds:');
  console.log(`- Min Volume: ${config.minVolumeSol} SOL`);
  console.log(`- Min Progress: ${config.minBondingCurveProgressPct}%`);
  console.log(`- Min Holders: ${config.minHolders}`);
  
  // Set test overrides to trigger matches easily
  config.minVolumeSol = 0.0;
  config.minBondingCurveProgressPct = 0.0;
  config.minHolders = 1;
  
  console.log('\nTest Overrides Applied (should match any new token immediately):');
  console.log(`- Min Volume: ${config.minVolumeSol} SOL`);
  console.log(`- Min Progress: ${config.minBondingCurveProgressPct}%`);
  console.log(`- Min Holders: ${config.minHolders}`);

  const connection = getConnection();
  
  // Initialize monitor with a match callback
  const monitor = new TokenMonitor(connection, (token: TrackedToken) => {
    console.log('\n=======================================');
    console.log('🎉 FILTER MATCHED EVENT RECEIVED!');
    console.log(`Token:      ${token.name} (${token.symbol})`);
    console.log(`Mint:       ${token.mint.toBase58()}`);
    console.log(`Price:      ${token.priceSol.toFixed(9)} SOL`);
    console.log(`Volume:     ${token.volumeSol.toFixed(3)} SOL`);
    console.log(`Holders:    ${token.holderCount}`);
    console.log('=======================================');
  });

  // Set interval (public property, no cast needed!)
  monitor.pollIntervalMs = 5000;
  monitor.start();

  // Connect WebSocket to stream tokens into monitor
  const wsClient = new PumpPortalWebSocket();
  wsClient.connect((event: NewTokenEvent) => {
    monitor.addToken(event.mint, event.name, event.symbol);
  });

  // Run test for 45 seconds, then clean up
  setTimeout(() => {
    console.log('\nStopping test and disconnecting WebSocket...');
    wsClient.disconnect();
    monitor.stop();
    console.log('Test Finished!');
    process.exit(0);
  }, 45000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
