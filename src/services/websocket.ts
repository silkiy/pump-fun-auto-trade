import WebSocket from 'ws';
import { z } from 'zod';
import { getConfig } from '../config/config';

// Define Zod runtime validation schema for PumpPortal WebSocket token creation events
export const NewTokenEventSchema = z.object({
  signature: z.string(),
  mint: z.string(),
  traderPublicKey: z.string(),
  txType: z.literal('create'),
  initialBuy: z.number().nonnegative(),
  bondingCurveKey: z.string(),
  vTokensInBondingCurve: z.number().nonnegative(),
  vSolInBondingCurve: z.number().nonnegative(),
  marketCapSol: z.number().nonnegative(),
  name: z.string().optional().default('Unknown'),
  symbol: z.string().optional().default('UNK'),
  uri: z.string().optional().default(''),
  solAmount: z.number().nonnegative().optional(),
  pool: z.string().optional(),
  is_mayhem_mode: z.boolean().optional(),
});

// Define Zod runtime validation schema for PumpPortal WebSocket buy/sell trade events
export const TradeEventSchema = z.object({
  signature: z.string(),
  mint: z.string(),
  traderPublicKey: z.string(),
  txType: z.union([z.literal('buy'), z.literal('sell')]),
  tokenAmount: z.number().nonnegative(),
  solAmount: z.number().nonnegative(),
  bondingCurveKey: z.string(),
  vTokensInBondingCurve: z.number().nonnegative(),
  vSolInBondingCurve: z.number().nonnegative(),
  marketCapSol: z.number().nonnegative(),
  pool: z.string().optional(),
});

export type NewTokenEvent = z.infer<typeof NewTokenEventSchema>;
export type TradeEvent = z.infer<typeof TradeEventSchema>;
export type NewTokenCallback = (event: NewTokenEvent) => void;
export type TradeCallback = (event: TradeEvent) => void;

export class PumpPortalWebSocket {
  private ws: WebSocket | null = null;
  private url: string;
  private onNewTokenCallback: NewTokenCallback | null = null;
  private onTradeCallback: TradeCallback | null = null;
  private isClosedIntentional: boolean = false;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 10;
  private baseDelayMs: number = 1000;
  private lastMessageTime: number = Date.now();
  private watchdogIntervalId: NodeJS.Timeout | null = null;
  private watchdogThresholdMs: number = 5 * 60 * 1000;
  private watchdogCheckIntervalMs: number = 30000;
  private subscribedTokens: Set<string> = new Set();

  constructor() {
    this.url = 'wss://pumpportal.fun/api/data';
  }

  public connect(onNewToken: NewTokenCallback, onTrade?: TradeCallback) {
    this.onNewTokenCallback = onNewToken;
    if (onTrade) {
      this.onTradeCallback = onTrade;
    }
    this.isClosedIntentional = false;
    this.reconnectAttempts = 0;
    this.startWatchdog();
    this.establishConnection();
  }

  public subscribeToTokenTrades(mint: string) {
    this.subscribedTokens.add(mint);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      console.log(`[WS] Subscribing to trades for token: ${mint}`);
      const payload = {
        method: 'subscribeTokenTrade',
        keys: [mint],
      };
      this.ws.send(JSON.stringify(payload));
    }
  }

  public unsubscribeFromTokenTrades(mint: string) {
    this.subscribedTokens.delete(mint);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      console.log(`[WS] Unsubscribing from trades for token: ${mint}`);
      const payload = {
        method: 'unsubscribeTokenTrade',
        keys: [mint],
      };
      this.ws.send(JSON.stringify(payload));
    }
  }

  private establishConnection() {
    console.log(`[WS] Connecting to PumpPortal WebSocket: ${this.url}`);
    
    this.ws = new WebSocket(this.url);

    this.ws.on('open', () => {
      console.log('[WS] Connected to PumpPortal WebSocket server.');
      this.reconnectAttempts = 0;
      this.lastMessageTime = Date.now();
      this.subscribe();
    });

    this.ws.on('message', (data: WebSocket.Data) => {
      this.lastMessageTime = Date.now(); // Keepalive watermark update
      try {
        const payload = JSON.parse(data.toString());
        
        if (payload && typeof payload.txType === 'string') {
          // Discriminate events by txType before schema validation
          if (payload.txType === 'create') {
            const parseResult = NewTokenEventSchema.safeParse(payload);
            if (parseResult.success) {
              if (this.onNewTokenCallback) {
                this.onNewTokenCallback(parseResult.data);
              }
            } else {
              console.warn('[WS] Invalid create event schema:', parseResult.error.format());
            }
          } else if (payload.txType === 'buy' || payload.txType === 'sell') {
            const parseResult = TradeEventSchema.safeParse(payload);
            if (parseResult.success) {
              if (this.onTradeCallback) {
                this.onTradeCallback(parseResult.data);
              }
            } else {
              console.warn('[WS] Invalid trade event schema:', parseResult.error.format());
            }
          } else {
            console.log(`[WS System] Unhandled event type received: ${payload.txType}`);
          }
        } else {
          // Fallback for system or subscription confirmation messages
          if (payload && payload.message) {
            console.log(`[WS System] ${payload.message}`);
          }
        }
      } catch (err) {
        console.error('[WS] Error processing message payload:', (err as Error).message);
      }
    });

    this.ws.on('close', (code, reason) => {
      console.log(`[WS] Connection closed. Code: ${code}, Reason: ${reason}`);
      if (!this.isClosedIntentional) {
        this.reconnect();
      }
    });

    this.ws.on('error', (err) => {
      console.error('[WS] WebSocket error:', err.message);
    });
  }

  private subscribe() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    console.log('[WS] Subscribing to subscribeNewToken...');
    const payloadNewToken = {
      method: 'subscribeNewToken',
    };
    this.ws.send(JSON.stringify(payloadNewToken));

    if (this.subscribedTokens.size > 0) {
      const keys = Array.from(this.subscribedTokens);
      console.log(`[WS] Re-subscribing to trades for ${keys.length} active tokens...`);
      const payloadTrades = {
        method: 'subscribeTokenTrade',
        keys: keys,
      };
      this.ws.send(JSON.stringify(payloadTrades));
    }
  }

  private startWatchdog() {
    this.stopWatchdog();
    this.lastMessageTime = Date.now();
    this.watchdogIntervalId = setInterval(() => {
      if (this.isClosedIntentional) return;

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const inactiveDuration = Date.now() - this.lastMessageTime;
        if (inactiveDuration > this.watchdogThresholdMs) {
          console.error(`\n\x1b[41m\x1b[37m⚠️ [WS Watchdog] SILENT DROP DETECTED! No activity received for ${Math.floor(inactiveDuration / 1000)}s (Threshold: ${Math.floor(this.watchdogThresholdMs / 1000)}s). Reconnecting... \x1b[0m\n`);
          this.handleSilentDrop();
        }
      }
    }, this.watchdogCheckIntervalMs);
  }

  private stopWatchdog() {
    if (this.watchdogIntervalId) {
      clearInterval(this.watchdogIntervalId);
      this.watchdogIntervalId = null;
    }
  }

  private handleSilentDrop() {
    if (this.ws) {
      try {
        console.log('[WS Watchdog] Terminating dead socket...');
        this.ws.terminate();
      } catch (err) {
        console.error('[WS Watchdog] Error terminating socket:', (err as Error).message);
        this.reconnect();
      }
    } else {
      this.reconnect();
    }
  }

  private reconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[WS] Max reconnect attempts reached. Stopping reconnects.');
      return;
    }

    this.reconnectAttempts++;
    const delay = Math.min(this.baseDelayMs * Math.pow(2, this.reconnectAttempts), 30000);
    console.log(`[WS] Reconnecting in ${(delay / 1000).toFixed(1)} seconds... (Attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
    
    setTimeout(() => {
      this.establishConnection();
    }, delay);
  }

  public disconnect() {
    console.log('[WS] Disconnecting intentionally...');
    this.isClosedIntentional = true;
    this.stopWatchdog();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
