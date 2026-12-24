import { isHiddenToken } from "@/config/tokenBadges";
import type { SpotMarket } from "./showcaseMarkets";

export type DexFeedSource = "geckoterminal" | "dexscreener" | "fallback";

export interface DexTokenPair {
  id: string;
  pair: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseName: string;
  baseAddress: string;
  quoteAddress: string;
  pairAddress: string;
  dexName: string;
  priceUsd: number;
  change24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  fdvUsd?: number;
  txns24h?: number;
  logo?: string;
  logoPadded?: boolean;
  explorerUrl: string;
  dexUrl?: string;
  source: DexFeedSource;
}

export interface DexTokensResponse {
  chain: "ink";
  chainId: 57073;
  source: DexFeedSource;
  stale: boolean;
  updatedAt: number;
  pairs: DexTokenPair[];
}

export interface ExtendedSpotMarket extends SpotMarket {
  isExternalDex?: boolean;
  dexPair?: DexTokenPair;
}

const KNOWN_SYMBOL_LOGOS: Record<string, { logo: string; padded?: boolean }> = {
  ETH: { logo: "/pairs/eth.png", padded: true },
  WETH: { logo: "/pairs/eth.png", padded: true },
  USDC: { logo: "/pairs/usdc.png" },
  "USDC.E": { logo: "/pairs/usdc.png" },
  USDT: { logo: "/pairs/usdt0.jpg" },
  USDT0: { logo: "/pairs/usdt0.jpg" },
  USDG: { logo: "/pairs/usdg.png" },
  WNVDAX: { logo: "/pairs/wnvdax.png" },
  WSPYX: { logo: "/pairs/wspyx.png" },
  WTSLAX: { logo: "/pairs/wtslax.png" },
  WAAPLX: { logo: "/pairs/waaplx.png", padded: true },
  WPLTRX: { logo: "/pairs/wpltrx.png", padded: true },
  WSPCXX: { logo: "/pairs/wspcxx.png", padded: true },
  WNFLXX: { logo: "/pairs/wnflxx.png" },
};

export function resolveDexSymbolLogo(
  symbol: string,
  remoteUrl?: string | null,
): { logo?: string; padded?: boolean } {
  const known = KNOWN_SYMBOL_LOGOS[symbol.trim().toUpperCase()];
  if (known) return known;
  if (remoteUrl && /^https:\/\//i.test(remoteUrl)) {
    return { logo: remoteUrl };
  }
  return {};
}

export function formatDexName(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "Ink DEX";
  const lower = clean.toLowerCase();
  if (lower.includes("velodrome") || lower.includes("slipstream")) return "Velodrome";
  if (lower.includes("uniswap-v4") || lower.includes("uniswap_v4")) return "Uniswap v4";
  if (lower.includes("uniswap-v3") || lower.includes("uniswap_v3")) return "Uniswap v3";
  if (lower.includes("uniswap")) return "Uniswap";
  if (lower.includes("reservoir")) return "Reservoir";
  if (lower.includes("inkyswap")) return "InkySwap";
  if (lower.includes("dyorswap")) return "DyorSwap";
  if (lower.includes("squid")) return "Squid";
  return clean
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Deterministic Ink Mainnet DEX fallback pairs used if GeckoTerminal/DexScreener are unreachable or rate-limited. */
export const FALLBACK_INK_DEX_PAIRS: DexTokenPair[] = [
  {
    id: "dex-0x7f4c9a12b38e6d1c4a9e0f5b2c1d3e4f5a6b7c8d",
    pair: "WETH / USDC",
    baseSymbol: "WETH",
    quoteSymbol: "USDC",
    baseName: "Wrapped Ether",
    baseAddress: "0x4200000000000000000000000000000000000006",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0x7f4c9a12b38e6d1c4a9e0f5b2c1d3e4f5a6b7c8d",
    dexName: "Velodrome",
    priceUsd: 2642.85,
    change24h: 4.16,
    volume24hUsd: 18_420_000,
    liquidityUsd: 12_650_000,
    txns24h: 8_420,
    logo: "/pairs/eth.png",
    logoPadded: true,
    explorerUrl: "https://explorer.inkonchain.com/address/0x4200000000000000000000000000000000000006",
    source: "fallback",
  },
  {
    id: "dex-0x5a1d9e3f7b2c8e4d1a6f3c5b8e9a2d4c6f1e3b5a",
    pair: "WETH / USDT0",
    baseSymbol: "WETH",
    quoteSymbol: "USDT0",
    baseName: "Wrapped Ether",
    baseAddress: "0x4200000000000000000000000000000000000006",
    quoteAddress: "0x0200C29006150606B650577BBE7B6248F58470c1",
    pairAddress: "0x5a1d9e3f7b2c8e4d1a6f3c5b8e9a2d4c6f1e3b5a",
    dexName: "Uniswap v3",
    priceUsd: 2643.2,
    change24h: 4.19,
    volume24hUsd: 11_280_000,
    liquidityUsd: 8_940_000,
    txns24h: 5_310,
    logo: "/pairs/eth.png",
    logoPadded: true,
    explorerUrl: "https://explorer.inkonchain.com/address/0x0200C29006150606B650577BBE7B6248F58470c1",
    source: "fallback",
  },
  {
    id: "dex-0x9b2e4c6d8f1a3b5c7d9e0f2a4b6c8d1e3f5a7b9c",
    pair: "kBTC / WETH",
    baseSymbol: "kBTC",
    quoteSymbol: "WETH",
    baseName: "Kraken Wrapped BTC",
    baseAddress: "0x73E0C0d45E048D25Fc26Fa3157b0aA08724920f5",
    quoteAddress: "0x4200000000000000000000000000000000000006",
    pairAddress: "0x9b2e4c6d8f1a3b5c7d9e0f2a4b6c8d1e3f5a7b9c",
    dexName: "Velodrome",
    priceUsd: 91_412.4,
    change24h: 2.81,
    volume24hUsd: 9_640_000,
    liquidityUsd: 7_820_000,
    txns24h: 2_980,
    explorerUrl: "https://explorer.inkonchain.com/address/0x73E0C0d45E048D25Fc26Fa3157b0aA08724920f5",
    source: "fallback",
  },
  {
    id: "dex-0x3c8f1a4b6d9e2f5a7c0b3d6e8f1a4c7b9d2e5f8a",
    pair: "USDC / USDG",
    baseSymbol: "USDG",
    quoteSymbol: "USDC",
    baseName: "Global Dollar",
    baseAddress: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0x3c8f1a4b6d9e2f5a7c0b3d6e8f1a4c7b9d2e5f8a",
    dexName: "Velodrome",
    priceUsd: 1.0002,
    change24h: 0.02,
    volume24hUsd: 7_310_000,
    liquidityUsd: 14_200_000,
    txns24h: 3_640,
    logo: "/pairs/usdg.png",
    explorerUrl: "https://explorer.inkonchain.com/address/0xe343167631d89B6Ffc58B88d6b7fB0228795491D",
    source: "fallback",
  },
  {
    id: "dex-0x4d7e2a9c5b1f8d3e6a0c4b7f9d2e5a8c1b4f7d0e",
    pair: "wNVDAx / USDC",
    baseSymbol: "wNVDAx",
    quoteSymbol: "USDC",
    baseName: "Wrapped NVIDIA xStock",
    baseAddress: "0x5f3c8d4a2b7e1c9f6a0d3b5e8c1f4a7b2d6e9c3a",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0x4d7e2a9c5b1f8d3e6a0c4b7f9d2e5a8c1b4f7d0e",
    dexName: "Uniswap v3",
    priceUsd: 144.65,
    change24h: 3.44,
    volume24hUsd: 4_850_000,
    liquidityUsd: 3_920_000,
    txns24h: 1_940,
    logo: "/pairs/wnvdax.png",
    explorerUrl: "https://explorer.inkonchain.com/address/0x2D270e6886d130D724215A266106e6832161EAEd",
    source: "fallback",
  },
  {
    id: "dex-0x6e1b3c5d7f9a2b4c6d8e0f1a3b5c7d9e1f3a5b7c",
    pair: "VELO / WETH",
    baseSymbol: "VELO",
    quoteSymbol: "WETH",
    baseName: "Velodrome Finance",
    baseAddress: "0x7f9ADfBD38b669F03d1d11000Bc76b9AaEA28A81",
    quoteAddress: "0x4200000000000000000000000000000000000006",
    pairAddress: "0x6e1b3c5d7f9a2b4c6d8e0f1a3b5c7d9e1f3a5b7c",
    dexName: "Velodrome",
    priceUsd: 0.1482,
    change24h: 7.35,
    volume24hUsd: 3_190_000,
    liquidityUsd: 2_680_000,
    txns24h: 2_415,
    explorerUrl: "https://explorer.inkonchain.com/address/0x7f9ADfBD38b669F03d1d11000Bc76b9AaEA28A81",
    source: "fallback",
  },
  {
    id: "dex-0x8f2a4c6e8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a",
    pair: "ANITA / WETH",
    baseSymbol: "ANITA",
    quoteSymbol: "WETH",
    baseName: "Anita AI",
    baseAddress: "0x0606FC632ee812bA970af72F8489baAa443C4B98",
    quoteAddress: "0x4200000000000000000000000000000000000006",
    pairAddress: "0x8f2a4c6e8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a",
    dexName: "InkySwap",
    priceUsd: 0.01842,
    change24h: 11.4,
    volume24hUsd: 1_840_000,
    liquidityUsd: 920_000,
    txns24h: 3_120,
    explorerUrl: "https://explorer.inkonchain.com/address/0x0606FC632ee812bA970af72F8489baAa443C4B98",
    source: "fallback",
  },
  {
    id: "dex-0x2a5c8e1b4d7f0a3c6e9b2d5f8a1c4e7b0d3f6a9c",
    pair: "PURPLE / WETH",
    baseSymbol: "PURPLE",
    quoteSymbol: "WETH",
    baseName: "Purple Ink",
    baseAddress: "0xD642B49d10cc6e1BC1c6945725667c35e0875f22",
    quoteAddress: "0x4200000000000000000000000000000000000006",
    pairAddress: "0x2a5c8e1b4d7f0a3c6e9b2d5f8a1c4e7b0d3f6a9c",
    dexName: "Reservoir",
    priceUsd: 0.00468,
    change24h: -2.45,
    volume24hUsd: 1_120_000,
    liquidityUsd: 640_000,
    txns24h: 1_580,
    explorerUrl: "https://explorer.inkonchain.com/address/0xD642B49d10cc6e1BC1c6945725667c35e0875f22",
    source: "fallback",
  },
];

export function computePricePrecision(priceUsd: number): {
  priceDecimals: number;
  tickSize: number;
  sizeDecimals: number;
} {
  if (priceUsd >= 10_000) return { priceDecimals: 1, tickSize: 5, sizeDecimals: 4 };
  if (priceUsd >= 1_000) return { priceDecimals: 2, tickSize: 0.25, sizeDecimals: 4 };
  if (priceUsd >= 50) return { priceDecimals: 2, tickSize: 0.02, sizeDecimals: 2 };
  if (priceUsd >= 1) return { priceDecimals: 4, tickSize: 0.001, sizeDecimals: 2 };
  if (priceUsd >= 0.05) return { priceDecimals: 4, tickSize: 0.0002, sizeDecimals: 1 };
  if (priceUsd >= 0.001) return { priceDecimals: 5, tickSize: 0.00002, sizeDecimals: 0 };
  if (priceUsd >= 0.00005) return { priceDecimals: 6, tickSize: 0.000002, sizeDecimals: 0 };
  return { priceDecimals: 8, tickSize: Math.max(priceUsd * 0.001, 1e-8), sizeDecimals: 0 };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % 90_000) + 1000;
}

/** Converts a read-only external Ink DEX pair into a SpotMarket shape for the Spot terminal & chart. */
export function dexPairToSpotMarket(p: DexTokenPair): ExtendedSpotMarket {
  const { priceDecimals, tickSize, sizeDecimals } = computePricePrecision(p.priceUsd);
  const absDelta = Math.max(Math.abs(p.change24h) / 100, 0.015);
  const high24h = p.priceUsd * (1 + absDelta * 0.65);
  const low24h = Math.max(p.priceUsd * (1 - absDelta * 0.85), p.priceUsd * 0.5);
  const category = /^w[A-Z]{2,5}x$/i.test(p.baseSymbol) ? "xStocks" : "Crypto";

  return {
    id: p.id,
    pair: p.pair,
    base: p.baseSymbol,
    quote: p.quoteSymbol,
    name: `${p.baseName} · ${p.dexName}`,
    category,
    logo: p.logo ?? "",
    logoPadded: p.logoPadded,
    price: p.priceUsd,
    change24h: p.change24h,
    high24h,
    low24h,
    volume24hUsd: p.volume24hUsd,
    tickSize,
    priceDecimals,
    sizeDecimals,
    mockBaseBalance: p.priceUsd > 0 ? Math.min(25_000, Math.max(0.25, 1_200 / p.priceUsd)) : 0,
    seed: hashSeed(p.pairAddress || p.id),
    isExternalDex: true,
    dexPair: p,
  };
}

export function filterHiddenDexPairs(pairs: DexTokenPair[]): DexTokenPair[] {
  return pairs.filter(
    (p) =>
      !isHiddenToken({
        token: p.baseAddress,
        name: p.baseName,
        symbol: p.baseSymbol,
      }) &&
      !isHiddenToken({
        token: p.quoteAddress,
        name: p.quoteSymbol,
        symbol: p.quoteSymbol,
      }),
  );
}

/** Client-side fetch helper for `/api/dex-tokens` with deterministic fallback protection. */
export async function fetchInkDexTokens(forceRefresh = false): Promise<DexTokensResponse> {
  try {
    const url = forceRefresh ? "/api/dex-tokens?refresh=1" : "/api/dex-tokens";
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as DexTokensResponse;
    if (data && Array.isArray(data.pairs) && data.pairs.length > 0) {
      return { ...data, pairs: filterHiddenDexPairs(data.pairs) };
    }
  } catch {
    // fall through to deterministic Ink DEX fallback
  }
  return {
    chain: "ink",
    chainId: 57073,
    source: "fallback",
    stale: true,
    updatedAt: Date.now(),
    pairs: FALLBACK_INK_DEX_PAIRS,
  };
}
