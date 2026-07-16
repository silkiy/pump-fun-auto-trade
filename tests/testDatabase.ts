import { initDatabase, saveNewPosition, closePositionInDb, getOpenPositionsFromDb, PositionModel } from '../src/services/database';

async function main() {
  console.log('--- Database Persistence Test ---');
  
  // 1. Initialize DB (will fail gracefully to in-memory if MongoDB not running)
  const connected = await initDatabase();
  
  if (!connected) {
    console.log('Database not connected. Test running in fallback mode.');
    return;
  }

  try {
    // Clean up previous test entries for clean run
    const testMint = 'TestMintAddress111111111111111111111111111';
    await PositionModel.deleteOne({ mint: testMint });

    console.log('1. Saving simulated open position...');
    await saveNewPosition({
      mint: testMint,
      name: 'Test Token',
      symbol: 'TEST',
      tradingMode: 'dry-run',
      entryPriceSol: 0.000005,
      solSpent: 0.05,
      tokensBought: '10000000000', // 10000 tokens
    } as any);

    console.log('2. Fetching open positions...');
    const openPosList = await getOpenPositionsFromDb();
    console.log(`- Open positions count: ${openPosList.length}`);
    const found = openPosList.find(p => p.mint === testMint);
    if (found) {
      console.log(`- Success: Found created test position: ${found.symbol} (${found.name})`);
    } else {
      console.error('- Failed: Test position not found in database.');
    }

    console.log('3. Closing test position...');
    await closePositionInDb(testMint, {
      exitPriceSol: 0.000010, // 2x price
      solReceived: 0.10,
      pnlSol: 0.05,
      pnlPct: 100.0,
      exitReason: 'tp',
    });

    console.log('4. Verifying closed position...');
    const openPosAfterClose = await getOpenPositionsFromDb();
    const foundAfterClose = openPosAfterClose.find(p => p.mint === testMint);
    if (!foundAfterClose) {
      console.log('- Success: Test position is no longer in open list.');
    } else {
      console.error('- Failed: Position is still marked as open.');
    }

    const closedRecord = await PositionModel.findOne({ mint: testMint });
    if (closedRecord && closedRecord.status === 'closed') {
      console.log(`- Success: Position stored in closed state with PnL: ${closedRecord.pnlPct}% (Reason: ${closedRecord.exitReason})`);
    } else {
      console.error('- Failed: Closed position record not found or state incorrect.');
    }

    // Clean up after test
    await PositionModel.deleteOne({ mint: testMint });
    console.log('Cleanup complete.');

  } catch (err) {
    console.error('Error during database CRUD operations:', err);
  } finally {
    // Close mongoose connection
    await mongooseDisconnect();
  }
}

async function mongooseDisconnect() {
  const mongoose = require('mongoose');
  await mongoose.disconnect();
  console.log('Disconnected from MongoDB.');
}

main().catch(console.error);
