import mongoose from 'mongoose';
import { getConfig } from '../src/config/config';
import { PositionModel } from '../src/services/database';

async function main() {
  const config = getConfig();
  if (!config.mongodbUri) {
    console.error('MONGODB_URI is not set in .env');
    return;
  }

  console.log('Connecting to MongoDB...');
  await mongoose.connect(config.mongodbUri);
  console.log('Connected.');

  // Clean up any old test tokens
  console.log('Deleting any old test positions...');
  await PositionModel.deleteMany({ symbol: 'coin' });

  // Insert a dummy open position with high entry price to trigger SL Catch-Up
  const dummyPosition = new PositionModel({
    mint: 'HvBZrSFKcadTtFEnUPmdcsoA2BNwfwJWZRdQXSdopump', // just a coin (active)
    name: 'just a coin',
    symbol: 'coin',
    tradingMode: 'dry-run',
    entryPriceSol: 1.0e-7, // set high, current market is around 2.8e-8 SOL
    solSpent: 0.05,
    tokensBought: '500000000000', // 500,000 tokens
    entryTime: new Date(Date.now() - 5 * 60 * 1000), // 5 minutes ago (no timeout yet)
    status: 'open',
  });

  await dummyPosition.save();
  console.log('Successfully inserted dummy open position for coin (SL Catch-Up candidate).');

  await mongoose.disconnect();
  console.log('Disconnected.');
}

main().catch(err => {
  console.error('Error:', err);
});
