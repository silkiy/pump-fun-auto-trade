import mongoose, { Document, Schema } from 'mongoose';
import { getConfig } from '../config/config';

export interface IPosition extends Document {
  mint: string;
  name: string;
  symbol: string;
  tradingMode: 'dry-run' | 'live';
  entryPriceSol: number;
  solSpent: number;
  tokensBought: string; // Store as string to prevent BigInt/precision issues in MongoDB
  entryTime: Date;
  entryVolumeSol?: number;
  entryHolders?: number;
  entryProgressPct?: number;
  tokenAgeAtEntrySec?: number;
  developerAddress?: string;
  exitPriceSol?: number;
  solReceived?: number;
  pnlSol?: number;
  pnlPct?: number;
  exitReason?: 'tp' | 'sl' | 'timeout' | 'manual' | 'tp_catchup' | 'sl_catchup' | 'timeout_catchup' | 'graduated' | 'sl_emergency' | 'dev_dump';
  exitTime?: Date;
  status: 'open' | 'closed';
}

const PositionSchema: Schema = new Schema(
  {
    mint: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    symbol: { type: String, required: true },
    tradingMode: { type: String, required: true, enum: ['dry-run', 'live'] },
    entryPriceSol: { type: Number, required: true },
    solSpent: { type: Number, required: true },
    tokensBought: { type: String, required: true },
    entryTime: { type: Date, required: true, default: Date.now },
    entryVolumeSol: { type: Number },
    entryHolders: { type: Number },
    entryProgressPct: { type: Number },
    tokenAgeAtEntrySec: { type: Number },
    developerAddress: { type: String },
    exitPriceSol: { type: Number },
    solReceived: { type: Number },
    pnlSol: { type: Number },
    pnlPct: { type: Number },
    exitReason: { type: String, enum: ['tp', 'sl', 'timeout', 'manual', 'tp_catchup', 'sl_catchup', 'timeout_catchup', 'graduated', 'sl_emergency', 'dev_dump'] },
    exitTime: { type: Date },
    status: { type: String, required: true, enum: ['open', 'closed'], default: 'open', index: true },
  },
  {
    timestamps: true,
  }
);

export const PositionModel = mongoose.model<IPosition>('Position', PositionSchema);

let isConnected = false;

/**
 * Initializes the connection to MongoDB.
 * Does not throw if MONGODB_URI is not set; runs in-memory mode instead.
 */
function maskMongoUri(uri: string): string {
  return uri.replace(/^(mongodb(?:\+srv)?:\/\/)([^:]+):([^@]+)@/, '$1***:***@');
}

export async function initDatabase(): Promise<boolean> {
  const config = getConfig();
  if (!config.mongodbUri) {
    console.warn('\x1b[33m%s\x1b[0m', '[Database] ⚠️ WARNING: MONGODB_URI tidak dikonfigurasi di .env.');
    console.warn('\x1b[33m%s\x1b[0m', '[Database] ⚠️ Statistik dimulai dari nol (10 SOL), histori transaksi sebelumnya TIDAK dimuat!');
    return false;
  }

  try {
    console.log(`[Database] Connecting to MongoDB...`);
    await mongoose.connect(config.mongodbUri);
    isConnected = true;
    console.log('[Database] MongoDB connected successfully.');
    return true;
  } catch (err) {
    console.warn('\x1b[31m%s\x1b[0m', `[Database] ❌ ERROR: Gagal terhubung ke MongoDB: ${(err as Error).message}`);
    console.warn('\x1b[31m%s\x1b[0m', '[Database] ⚠️ Statistik dimulai dari nol (10 SOL), histori transaksi sebelumnya TIDAK dimuat!');
    return false;
  }
}

/**
 * Saves a newly opened position to the database.
 */
export async function saveNewPosition(data: Omit<IPosition, keyof Document | 'entryTime' | 'status'>): Promise<void> {
  if (!isConnected) return;

  try {
    const position = new PositionModel({
      ...data,
      entryTime: new Date(),
      status: 'open',
    });
    await position.save();
    console.log(`[Database] Persistent log: Saved new open position for ${data.symbol} (${data.mint})`);
  } catch (err) {
    console.error(`[Database] Error saving new position for ${data.mint}: ${(err as Error).message}`);
  }
}

/**
 * Updates a position as closed when the trade is sold.
 */
export async function closePositionInDb(
  mint: string,
  exitData: {
    exitPriceSol: number;
    solReceived: number;
    pnlSol?: number;
    pnlPct?: number;
    exitReason: 'tp' | 'sl' | 'timeout' | 'manual' | 'tp_catchup' | 'sl_catchup' | 'timeout_catchup' | 'graduated' | 'sl_emergency' | 'dev_dump';
  }
): Promise<void> {
  if (!isConnected) return;

  try {
    const result = await PositionModel.findOneAndUpdate(
      { mint, status: 'open' },
      {
        $set: {
          ...exitData,
          exitTime: new Date(),
          status: 'closed',
        },
      },
      { returnDocument: 'after' }
    );

    if (result) {
      const pnlPctStr = exitData.pnlPct !== undefined ? `${exitData.pnlPct.toFixed(2)}%` : 'N/A (Graduated)';
      console.log(`[Database] Persistent log: Closed position for ${result.symbol} (${mint}). PnL: ${pnlPctStr}`);
    } else {
      console.warn(`[Database] Could not find open position to close for mint: ${mint}`);
    }
  } catch (err) {
    console.error(`[Database] Error closing position for ${mint}: ${(err as Error).message}`);
  }
}

export async function getOpenPositionsFromDb(): Promise<IPosition[]> {
  if (!isConnected) return [];

  try {
    return await PositionModel.find({ status: 'open' });
  } catch (err) {
    console.error(`[Database] Error fetching open positions: ${(err as Error).message}`);
    return [];
  }
}

/**
 * Retrieves all closed positions from the database.
 * Used on startup to restore trade history.
 */
export async function getClosedPositionsFromDb(): Promise<IPosition[]> {
  if (!isConnected) return [];

  try {
    return await PositionModel.find({ status: 'closed' });
  } catch (err) {
    console.error(`[Database] Error fetching closed positions: ${(err as Error).message}`);
    return [];
  }
}

