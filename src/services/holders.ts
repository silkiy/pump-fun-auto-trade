import { Connection, PublicKey } from '@solana/web3.js';
import { z } from 'zod';
import { getConfig } from '../config/config';

// Define Zod runtime validation schema for Helius DAS API JSON-RPC response
export const HeliusHoldersResponseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  result: z.object({
    total: z.number().int().nonnegative(),
    token_accounts: z.array(z.object({
      address: z.string(),
      amount: z.union([z.string(), z.number()]),
    })),
  }),
});

interface CacheEntry {
  holderCount: number;
  expiresAt: number;
}

const holderCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // Cache holder count for 5 minutes

/**
 * Helper to fetch with retries and exponential backoff.
 */
async function fetchWithRetry<T>(
  fn: () => Promise<T>,
  retries = 3,
  delayMs = 1500
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (retries <= 0) {
      throw err;
    }
    console.warn(`[Holders] Request failed. Retrying in ${delayMs}ms... (${retries} retries left). Error: ${(err as Error).message}`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return fetchWithRetry(fn, retries - 1, delayMs * 2);
  }
}

async function getHeliusHolderCount(mint: string, apiKey: string, limit: number): Promise<number> {
  const url = `https://mainnet.helius-rpc.com/?api-key=${apiKey}`;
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
        limit: limit
      }
    })
  });
  
  if (response.status === 429) {
    throw new Error('429 Too Many Requests from Helius API');
  }
  if (!response.ok) {
    throw new Error(`Helius HTTP error ${response.status}`);
  }
  
  const json = await response.json();
  const parseResult = HeliusHoldersResponseSchema.safeParse(json);
  if (!parseResult.success) {
    throw new Error(`Invalid Helius schema: ${JSON.stringify(parseResult.error.format())}`);
  }
  
  // Count only accounts with non-zero balance
  const activeAccounts = parseResult.data.result.token_accounts.filter(
    (acc) => BigInt(acc.amount) > 0n
  );
  
  return activeAccounts.length;
}

async function getRpcHolderCount(connection: Connection, mint: PublicKey): Promise<number> {
  const largestAccounts = await connection.getTokenLargestAccounts(mint);
  if (largestAccounts && largestAccounts.value) {
    const activeAccounts = largestAccounts.value.filter(
      (acc) => acc.amount !== '0'
    );
    return activeAccounts.length;
  }
  throw new Error('No accounts returned from RPC');
}

/**
 * Fetches the holder count for a given token mint.
 * Uses cache if available and not expired.
 * If Helius API key is available, uses the Helius API.
 * Otherwise, falls back to `connection.getTokenLargestAccounts` to estimate.
 */
export async function getHolderCount(connection: Connection, mint: PublicKey): Promise<number> {
  const mintStr = mint.toBase58();
  const now = Date.now();

  // 1. Clean expired entries from cache to prevent leaks
  for (const [key, val] of holderCache.entries()) {
    if (now > val.expiresAt) {
      holderCache.delete(key);
    }
  }

  // 2. Check if cache is hit
  const cached = holderCache.get(mintStr);
  if (cached && now < cached.expiresAt) {
    console.log(`[Holders] Source: Cache (hit) | Holders: ${cached.holderCount} for ${mintStr}`);
    return cached.holderCount;
  }

  const config = getConfig();
  let holderCount = 0;

  // 3. Query Helius with backoff retry
  if (config.heliusApiKey) {
    try {
      const limit = Math.max(100, config.minHolders * 2);
      holderCount = await fetchWithRetry(() => getHeliusHolderCount(mintStr, config.heliusApiKey!, limit));
      console.log(`[Holders] Source: Helius API | Holders: ${holderCount} for ${mintStr}`);
      
      // Save to cache
      holderCache.set(mintStr, {
        holderCount,
        expiresAt: now + CACHE_TTL_MS,
      });
      return holderCount;
    } catch (err) {
      console.warn(`[Holders] Helius lookup failed after retries: ${(err as Error).message}. Falling back to RPC.`);
    }
  }

  // 4. Fallback to RPC with backoff retry
  try {
    holderCount = await fetchWithRetry(() => getRpcHolderCount(connection, mint));
    console.log(`[Holders] Source: RPC fallback | Holders: ${holderCount} for ${mintStr}`);
    
    // Save to cache
    holderCache.set(mintStr, {
      holderCount,
      expiresAt: now + CACHE_TTL_MS,
    });
    return holderCount;
  } catch (err) {
    console.warn(`[Holders] RPC lookup failed for ${mintStr} after retries: ${(err as Error).message}`);
  }

  return 0;
}
