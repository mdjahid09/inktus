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

export type HlCandleInterval = "5m" | "15m" | "1h" | "4h" | "1d";

export const TIMEFRAME_TO_HL_INTERVAL: Record<
  MarketTimeframe,
  { interval: HlCandleInterval; lookbackMs: number }
> = {
  "5m": { interval: "5m", lookbackMs: 60 * 5 * 60_000 },
  "15m": { interval: "15m", lookbackMs: 60 * 15 * 60_000 },
  "1H": { interval: "1h", lookbackMs: 60 * 60 * 60_000 },
  "4H": { interval: "4h", lookbackMs: 60 * 4 * 60 * 60_000 },
  "1D": { interval: "1d", lookbackMs: 60 * 24 * 60 * 60_000 },
};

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

const SESSION_AGENT_PREFIX = "inktus:hl-session-agent:v1:";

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

export function getHlSubscriptionClient(): SubscriptionClient | null {
  if (typeof window === "undefined") return null;
  if (!wsTransportSingleton) {
    wsTransportSingleton = new WebSocketTransport({
      timeout: 12_000,
      resubscribe: true,
    });
  }
  if (!subClientSingleton) {
    subClientSingleton = new SubscriptionClient({ transport: wsTransportSingleton });
  }
  return subClientSingleton;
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

/** Resolves the Hyperliquid coin symbol for an Inktus `PERP_MARKETS` `priceKey`. */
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
    const raw = window.sessionStorage.getItem(`${SESSION_AGENT_PREFIX}${userAddress.toLowerCase()}`);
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
    window.sessionStorage.removeItem(`${SESSION_AGENT_PREFIX}${userAddress.toLowerCase()}`);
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
