import {
  ExchangeClient,
  HttpTransport,
  InfoClient,
  SubscriptionClient,
  WebSocketTransport,
} from "@nktkas/hyperliquid";
import type { AbstractViemJsonRpcAccount } from "@nktkas/hyperliquid/signing";
import { getAddress, isAddress, zeroAddress, type Address, type Hex, type WalletClient } from "viem";
import { PERP_MARKETS, type MarketTimeframe } from "./showcaseMarkets";

export interface HlAssetMeta {
  coin: string;
  dex: string;
  assetId: number;
  szDecimals: number;
  maxLeverage: number;
}

export type PerpTimeframe = "1m" | MarketTimeframe;
export type HlCandleInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export const PERP_TIMEFRAMES: readonly PerpTimeframe[] = [
  "1m",
  "5m",
  "15m",
  "1H",
  "4H",
  "1D",
] as const;

export const TIMEFRAME_TO_HL_INTERVAL: Record<
  PerpTimeframe,
  { interval: HlCandleInterval; lookbackMs: number; defaultVisibleBars: number }
> = {
  "1m": { interval: "1m", lookbackMs: 360 * 60_000, defaultVisibleBars: 90 },
  "5m": { interval: "5m", lookbackMs: 360 * 5 * 60_000, defaultVisibleBars: 90 },
  "15m": { interval: "15m", lookbackMs: 360 * 15 * 60_000, defaultVisibleBars: 90 },
  "1H": { interval: "1h", lookbackMs: 360 * 60 * 60_000, defaultVisibleBars: 85 },
  "4H": { interval: "4h", lookbackMs: 360 * 4 * 60 * 60_000, defaultVisibleBars: 80 },
  "1D": { interval: "1d", lookbackMs: 365 * 24 * 60 * 60_000, defaultVisibleBars: 90 },
};

export interface LiveHyperliquidAssetCtx {
  coin: string;
  markPx: number;
  oraclePx: number | null;
  midPx: number | null;
  prevDayPx: number | null;
  change24h: number | null;
  /** 1-hour funding rate as a percentage (e.g. +0.00125 => +0.00125%). */
  funding1h: number | null;
  /** 8-hour equivalent funding rate as a percentage (e.g. +0.0100 => +0.0100%). */
  funding8h: number | null;
  openInterestBase: number | null;
  openInterestUsd: number | null;
  volume24hUsd: number | null;
  updatedAt: number;
}

/**
 * Optional Hyperliquid builder fee address (configurable via `NEXT_PUBLIC_HL_BUILDER_ADDRESS`).
 * Disabled (`null`) by default when unset or invalid.
 */
const RAW_BUILDER_ADDR = (process.env.NEXT_PUBLIC_HL_BUILDER_ADDRESS ?? "").trim();
export const HL_BUILDER_ADDRESS: Address | null =
  isAddress(RAW_BUILDER_ADDR) && RAW_BUILDER_ADDR.toLowerCase() !== zeroAddress
    ? getAddress(RAW_BUILDER_ADDR)
    : null;

/** Builder fee in tenths of a basis point (10 = 1 bp = 0.01%). Only used when `HL_BUILDER_ADDRESS` is set. */
export const HL_BUILDER_FEE_TENTHS_BPS = 10;
export const HL_BUILDER_MAX_FEE_RATE = "0.01%";

const SESSION_AGENT_PREFIX = "kortex:hl-session-agent:v1:";
const LEGACY_SESSION_AGENT_PREFIX = "inktus:hl-session-agent:v1:";

let httpTransportSingleton: HttpTransport | null = null;
let infoClientSingleton: InfoClient | null = null;
let wsTransportSingleton: WebSocketTransport | null = null;
let subClientSingleton: SubscriptionClient | null = null;
let assetCatalogPromise: Promise<Map<string, HlAssetMeta>> | null = null;

export function getHlHttpTransport(): HttpTransport {
  if (!httpTransportSingleton) {
    httpTransportSingleton = new HttpTransport({ timeout: 12_000 });
  }
  return httpTransportSingleton;
}

export function getHlInfoClient(): InfoClient {
  if (!infoClientSingleton) {
    infoClientSingleton = new InfoClient({ transport: getHlHttpTransport() });
  }
  return infoClientSingleton;
}

export function getHlWebSocketTransport(): WebSocketTransport | null {
  if (typeof window === "undefined") return null;
  if (!wsTransportSingleton) {
    wsTransportSingleton = new WebSocketTransport({
      timeout: 12_000,
      resubscribe: true,
    });
  }
  return wsTransportSingleton;
}

export function getHlSubscriptionClient(): SubscriptionClient | null {
  const transport = getHlWebSocketTransport();
  if (!transport) return null;
  if (!subClientSingleton) {
    subClientSingleton = new SubscriptionClient({ transport });
  }
  return subClientSingleton;
}

function toFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export interface HlPerpAssetCtxInput {
  markPx?: string | null;
  oraclePx?: string | null;
  midPx?: string | null;
  prevDayPx?: string | null;
  funding?: string | null;
  openInterest?: string | null;
  dayNtlVlm?: string | null;
}

/** Parses a live Hyperliquid `PerpAssetCtx` into normalized telemetry fields. */
export function parseHlPerpAssetCtx(
  coin: string,
  ctx: HlPerpAssetCtxInput,
): LiveHyperliquidAssetCtx | null {
  const markPx = toFiniteNumber(ctx.markPx) ?? toFiniteNumber(ctx.midPx) ?? toFiniteNumber(ctx.oraclePx);
  if (markPx === null || markPx <= 0) return null;

  const oraclePx = toFiniteNumber(ctx.oraclePx);
  const midPx = toFiniteNumber(ctx.midPx);
  const prevDayPx = toFiniteNumber(ctx.prevDayPx);
  const change24h =
    prevDayPx !== null && prevDayPx > 0
      ? ((markPx - prevDayPx) / prevDayPx) * 100
      : null;

  // Hyperliquid `funding` is a 1-hour decimal rate (e.g. "0.0000125" = +0.00125%/h = +0.0100%/8h)
  const rawFunding = toFiniteNumber(ctx.funding);
  const funding1h = rawFunding !== null ? rawFunding * 100 : null;
  const funding8h = rawFunding !== null ? rawFunding * 8 * 100 : null;

  const openInterestBase = toFiniteNumber(ctx.openInterest);
  const openInterestUsd =
    openInterestBase !== null && openInterestBase >= 0 ? openInterestBase * markPx : null;
  const rawVol = toFiniteNumber(ctx.dayNtlVlm);
  const volume24hUsd = rawVol !== null && rawVol >= 0 ? rawVol : null;

  return {
    coin,
    markPx,
    oraclePx: oraclePx !== null && oraclePx > 0 ? oraclePx : null,
    midPx: midPx !== null && midPx > 0 ? midPx : null,
    prevDayPx: prevDayPx !== null && prevDayPx > 0 ? prevDayPx : null,
    change24h,
    funding1h,
    funding8h,
    openInterestBase,
    openInterestUsd,
    volume24hUsd,
    updatedAt: Date.now(),
  };
}

/**
 * Fetches live `metaAndAssetCtxs` directly from Hyperliquid Info API for both
 * main crypto perps and HIP-3 `xyz` equity perps.
 */
export async function fetchHlAllPerpAssetCtxs(
  signal?: AbortSignal,
): Promise<Record<string, LiveHyperliquidAssetCtx>> {
  const info = getHlInfoClient();
  const [mainRes, xyzRes] = await Promise.allSettled([
    info.metaAndAssetCtxs(undefined, signal),
    info.metaAndAssetCtxs({ dex: "xyz" }, signal),
  ]);

  const result: Record<string, LiveHyperliquidAssetCtx> = {};

  if (mainRes.status === "fulfilled") {
    const [meta, ctxs] = mainRes.value;
    meta.universe.forEach((asset, idx) => {
      const ctx = ctxs[idx];
      if (!ctx) return;
      const parsed = parseHlPerpAssetCtx(asset.name, ctx);
      if (parsed) result[asset.name] = parsed;
    });
  }

  if (xyzRes.status === "fulfilled") {
    const [meta, ctxs] = xyzRes.value;
    meta.universe.forEach((asset, idx) => {
      const ctx = ctxs[idx];
      if (!ctx) return;
      const parsed = parseHlPerpAssetCtx(asset.name, ctx);
      if (parsed) result[asset.name] = parsed;
    });
  }

  return result;
}

/**
 * Loads Hyperliquid perpetual asset metadata (`assetId`, `szDecimals`, `maxLeverage`)
 * for main crypto perps and HIP-3 `xyz` equity perps. Cached in-memory for the session.
 */
export function loadHlAssetCatalog(): Promise<Map<string, HlAssetMeta>> {
  if (assetCatalogPromise) return assetCatalogPromise;

  assetCatalogPromise = (async () => {
    const info = getHlInfoClient();
    const map = new Map<string, HlAssetMeta>();

    const [mainMetaRes, perpDexsRes] = await Promise.allSettled([
      info.meta(),
      info.perpDexs(),
    ]);

    if (mainMetaRes.status === "fulfilled") {
      mainMetaRes.value.universe.forEach((asset, index) => {
        map.set(asset.name, {
          coin: asset.name,
          dex: "",
          assetId: index,
          szDecimals: asset.szDecimals,
          maxLeverage: asset.maxLeverage,
        });
      });
    }

    if (perpDexsRes.status === "fulfilled") {
      const xyzIndex = perpDexsRes.value.findIndex(
        (dex, idx) => idx > 0 && dex !== null && dex.name === "xyz",
      );
      if (xyzIndex > 0) {
        try {
          const xyzMeta = await info.meta({ dex: "xyz" });
          const offset = 100_000 + xyzIndex * 10_000;
          xyzMeta.universe.forEach((asset, index) => {
            map.set(asset.name, {
              coin: asset.name,
              dex: "xyz",
              assetId: offset + index,
              szDecimals: asset.szDecimals,
              maxLeverage: asset.maxLeverage,
            });
          });
        } catch {
          // HIP-3 xyz dex optional; main crypto perps remain operational
        }
      }
    }

    if (map.size === 0) {
      assetCatalogPromise = null;
    }

    return map;
  })();

  return assetCatalogPromise;
}

/** Resolves the Hyperliquid coin symbol for a `PERP_MARKETS` `priceKey`. */
export function getHlCoinForPriceKey(
  priceKey: string,
  catalog?: Map<string, HlAssetMeta> | null,
): string {
  const upper = priceKey.trim().toUpperCase();
  if (upper === "NVDA") return "xyz:NVDA";
  if (upper === "TSLA") return "xyz:TSLA";
  if (upper === "SPY") {
    if (catalog?.has("xyz:SPY")) return "xyz:SPY";
    return "xyz:SP500";
  }
  return upper;
}

export function getHlDexForCoin(coin: string): string {
  const idx = coin.indexOf(":");
  return idx > 0 ? coin.slice(0, idx) : "";
}

/** Maps a Hyperliquid coin (e.g. "ETH", "HYPE", "xyz:NVDA", "xyz:SP500") to our `*-USDC` UI label. */
export function hlCoinToDisplayPair(coin: string): { pair: string; marketId?: string; base: string } {
  const trimmed = coin.trim();
  const clean = trimmed.includes(":") ? trimmed.split(":")[1] : trimmed;
  const upper = clean.toUpperCase();
  const lookupKey = upper === "SP500" ? "SPY" : upper;
  const match = PERP_MARKETS.find((m) => m.priceKey.toUpperCase() === lookupKey);
  if (match) {
    return { pair: match.pair, marketId: match.id, base: match.base };
  }
  return { pair: `${upper}-USDC`, base: upper };
}

/**
 * Adapts a wagmi/viem `WalletClient` to `@nktkas/hyperliquid`'s `AbstractViemJsonRpcAccount`.
 * Used for user-signed EIP-712 actions (`approveAgent`, `approveBuilderFee`) on the user's active chain.
 */
export function adaptWagmiWalletClient(walletClient: WalletClient): AbstractViemJsonRpcAccount {
  return {
    signTypedData: (params) => {
      if (!walletClient.account) {
        return Promise.reject(new Error("Connected wallet has no active account."));
      }
      return walletClient.signTypedData({
        account: walletClient.account,
        domain: params.domain,
        types: params.types,
        primaryType: params.primaryType,
        message: params.message,
      });
    },
    getAddresses: () => walletClient.getAddresses(),
    getChainId: () => walletClient.getChainId(),
  };
}

export function createUserExchangeClient(walletClient: WalletClient): ExchangeClient {
  return new ExchangeClient({
    transport: getHlHttpTransport(),
    wallet: adaptWagmiWalletClient(walletClient),
  });
}

export function getStoredAgentKey(userAddress: Address): Hex | null {
  if (typeof window === "undefined") return null;
  try {
    const addr = userAddress.toLowerCase();
    const raw =
      window.sessionStorage.getItem(`${SESSION_AGENT_PREFIX}${addr}`) ??
      window.sessionStorage.getItem(`${LEGACY_SESSION_AGENT_PREFIX}${addr}`);
    if (raw && /^0x[a-fA-F0-9]{64}$/.test(raw)) return raw as Hex;
  } catch {
    // sessionStorage unavailable
  }
  return null;
}

export function saveStoredAgentKey(userAddress: Address, privateKey: Hex): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${SESSION_AGENT_PREFIX}${userAddress.toLowerCase()}`, privateKey);
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredAgentKey(userAddress: Address): void {
  if (typeof window === "undefined") return;
  try {
    const addr = userAddress.toLowerCase();
    window.sessionStorage.removeItem(`${SESSION_AGENT_PREFIX}${addr}`);
    window.sessionStorage.removeItem(`${LEGACY_SESSION_AGENT_PREFIX}${addr}`);
  } catch {
    // ignore
  }
}

export function formatHlError(err: unknown, fallback = "Hyperliquid request failed"): string {
  if (!err) return fallback;
  const e = err as { shortMessage?: string; message?: string; cause?: { message?: string } };
  const raw = e.shortMessage || e.message || e.cause?.message || fallback;
  if (/user rejected|user denied|rejected the request/i.test(raw)) {
    return "Signature rejected in wallet.";
  }
  return raw.length > 180 ? `${raw.slice(0, 180)}…` : raw;
}
