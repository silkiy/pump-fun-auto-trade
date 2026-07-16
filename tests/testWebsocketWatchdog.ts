import { WebSocketServer, WebSocket as MockWS } from 'ws';
import { PumpPortalWebSocket } from '../src/services/websocket';

async function main() {
  console.log('--- TESTING WEBSOCKET WATCHDOG (SILENT DROP RECOVERY) ---');

  const PORT = 9999;
  const wss = new WebSocketServer({ port: PORT });
  let activeConnection: MockWS | null = null;
  let connectionCount = 0;

  wss.on('connection', (ws) => {
    connectionCount++;
    activeConnection = ws;
    console.log(`[Mock Server] Client connected. (Total connections: ${connectionCount})`);

    ws.on('message', (message) => {
      console.log(`[Mock Server] Received message: ${message}`);
      // Send confirmation back
      ws.send(JSON.stringify({ message: 'Subscribed to new tokens successfully' }));
    });
  });

  console.log(`[Mock Server] Running on ws://localhost:${PORT}`);

  const client = new PumpPortalWebSocket();
  
  // Override settings to make test run fast
  (client as any).url = `ws://localhost:${PORT}`;
  (client as any).watchdogThresholdMs = 2000;      // 2 seconds of inactivity triggers watchdog
  (client as any).watchdogCheckIntervalMs = 500;   // Check every 500ms
  (client as any).baseDelayMs = 500;               // Reconnect in 500ms * 2^attempts

  console.log('[Test] Connecting client...');
  client.connect((event) => {
    console.log('[Test] Callback received event:', event);
  });

  // Wait 1.5 seconds (connection active, no drop yet)
  await new Promise(resolve => setTimeout(resolve, 1500));
  
  console.log('\n[Test] Sending active keepalive event from server...');
  if (activeConnection) {
    (activeConnection as MockWS).send(JSON.stringify({ message: 'keepalive event' }));
  }

  // Wait another 1.5 seconds (still shouldn't trigger watchdog because of the keepalive)
  await new Promise(resolve => setTimeout(resolve, 1500));
  console.log('[Test] Client should still be connected (watchdog not triggered yet).');

  console.log('\n[Test] Simulating silent drop (server stops sending data, TCP stays open)...');
  
  // Wait 3.5 seconds (no data sent, exceeding 2000ms threshold)
  // Watchdog should trigger, terminate the socket, and attempt reconnection!
  await new Promise(resolve => setTimeout(resolve, 4000));

  console.log(`\n[Test] Checking connection counts. Expected > 1 connection due to watchdog reconnection. Actual: ${connectionCount}`);
  
  if (connectionCount > 1) {
    console.log('\n✅ SUCCESS: WebSocket watchdog detected silent drop, terminated the socket, and successfully reconnected!');
  } else {
    console.error('\n❌ FAILURE: WebSocket watchdog did not trigger reconnection.');
  }

  // Cleanup
  console.log('[Test] Cleaning up...');
  client.disconnect();
  wss.close();
  console.log('Test finished.');
  process.exit(connectionCount > 1 ? 0 : 1);
}

main().catch((err) => {
  console.error('Test crashed:', err);
  process.exit(1);
});
