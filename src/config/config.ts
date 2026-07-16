import * as dotenv from 'dotenv';
import { Connection, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

dotenv.config();

export interface BotConfig {
  solanaRpcUrl: string;
  solanaWssUrl: string;
  heliusApiKey: string | null;
  tradingMode: 'dry-run' | 'live';
  walletKeypair: Keypair | null;
  minVolumeSol: number;
  minBondingCurveProgressPct: number;
  minHolders: number;
  buyAmountSol: number;
  maxOpenPositions: number;
  takeProfitPct: number;
  stopLossPct: number;
  timeoutMinutes: number;
  mongodbUri: string | null;
  minTokenAgeSec: number;
}

function parseConfig(): BotConfig {
  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const wssUrl = process.env.SOLANA_WSS_URL || 'wss://api.mainnet-beta.solana.com';
  const heliusApiKey = process.env.HELIUS_API_KEY || null;
  const mongodbUri = process.env.MONGODB_URI || null;

  const modeRaw = process.env.TRADING_MODE || 'dry-run';
  if (modeRaw !== 'dry-run' && modeRaw !== 'live') {
    throw new Error(`Invalid TRADING_MODE: ${modeRaw}. Must be 'dry-run' or 'live'.`);
  }
  const tradingMode = modeRaw as 'dry-run' | 'live';

  const privateKeyRaw = process.env.WALLET_PRIVATE_KEY;
  let walletKeypair: Keypair | null = null;

  if (tradingMode === 'live') {
    if (!privateKeyRaw) {
      throw new Error('WALLET_PRIVATE_KEY is required in live trading mode.');
    }
    try {
      if (privateKeyRaw.trim().startsWith('[')) {
        const bytes = JSON.parse(privateKeyRaw);
        walletKeypair = Keypair.fromSecretKey(new Uint8Array(bytes));
      } else {
        walletKeypair = Keypair.fromSecretKey(bs58.decode(privateKeyRaw.trim()));
      }
    } catch (err) {
      throw new Error(`Failed to parse WALLET_PRIVATE_KEY: ${(err as Error).message}`);
    }
  } else {
    if (privateKeyRaw) {
      try {
        if (privateKeyRaw.trim().startsWith('[')) {
          const bytes = JSON.parse(privateKeyRaw);
          walletKeypair = Keypair.fromSecretKey(new Uint8Array(bytes));
        } else {
          walletKeypair = Keypair.fromSecretKey(bs58.decode(privateKeyRaw.trim()));
        }
      } catch (err) {
        console.warn(`[WARN] Provided WALLET_PRIVATE_KEY failed to parse: ${(err as Error).message}. Using dummy key for dry-run.`);
        walletKeypair = Keypair.generate();
      }
    } else {
      console.log(`[INFO] No WALLET_PRIVATE_KEY provided. Using a generated dummy key for dry-run.`);
      walletKeypair = Keypair.generate();
    }
  }

  const minVolumeSol = parseFloat(process.env.MIN_VOLUME_SOL || '5.0');
  const minBondingCurveProgressPct = parseFloat(process.env.MIN_BONDING_CURVE_PROGRESS_PCT || '10.0');
  const minHolders = parseInt(process.env.MIN_HOLDERS || '20', 10);
  const buyAmountSol = parseFloat(process.env.BUY_AMOUNT_SOL || '0.05');
  const maxOpenPositions = parseInt(process.env.MAX_OPEN_POSITIONS || '5', 10);
  const takeProfitPct = parseFloat(process.env.TAKE_PROFIT_PCT || '100');
  const stopLossPct = parseFloat(process.env.STOP_LOSS_PCT || '40');
  const timeoutMinutes = parseFloat(process.env.TIMEOUT_MINUTES || '15');
  const minTokenAgeSec = parseInt(process.env.MIN_TOKEN_AGE_SEC || '60', 10);

  return {
    solanaRpcUrl: rpcUrl,
    solanaWssUrl: wssUrl,
    heliusApiKey,
    tradingMode,
    walletKeypair,
    minVolumeSol,
    minBondingCurveProgressPct,
    minHolders,
    buyAmountSol,
    takeProfitPct,
    stopLossPct,
    timeoutMinutes,
    mongodbUri,
    maxOpenPositions,
    minTokenAgeSec,
  };
}

let cachedConfig: BotConfig | null = null;

export function getConfig(): BotConfig {
  if (!cachedConfig) {
    cachedConfig = parseConfig();
  }
  return cachedConfig;
}

export function getConnection(): Connection {
  const config = getConfig();
  return new Connection(config.solanaRpcUrl, {
    commitment: 'confirmed',
    wsEndpoint: config.solanaWssUrl,
  });
}
