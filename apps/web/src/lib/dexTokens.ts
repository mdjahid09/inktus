import { isHiddenToken } from "@/config/tokenBadges";
import type { SpotMarket } from "./showcaseMarkets";

export type DexFeedSource = "geckoterminal" | "dexscreener" | "fallback";
export type DexTokenSourceTag = "Sentry" | "Hookit" | "Krakt" | "Ink DEX";
export type DexTokenVenueTag = "Uniswap" | "InkyPump";

/** Official Sentry Launchpad token ($SENTRY) on Ink Mainnet (57073). */
export const SENTRY_TOKEN_ADDRESS = "0x33Fff28D963ecD1aF7BFcfFD271B688a137D46B8";
/** Canonical Hookit ecosystem token ($HKT) on Ink Mainnet (57073). */
export const HOOKIT_TOKEN_ADDRESS = "0xcf010BA185Fd6ee6027b141e2C32614D673f8258";
/** Canonical Krakt ecosystem token ($KRAKT) on Ink Mainnet (57073). */
export const KRAKT_TOKEN_ADDRESS = "0xeBAdB0eC09651afc67dB9038393fC7d3FCbA9668";
/** Canonical Ink ecosystem token ($ANITA) on Ink Mainnet (57073). */
export const ANITA_TOKEN_ADDRESS = "0x0606fc632ee812ba970af72f8489baaa443c4b98";

export interface CuratedInkSeed {
  symbol: string;
  address?: string;
  queryHint?: string;
  sourceTagHint?: DexTokenSourceTag;
  venueTagHint?: DexTokenVenueTag;
}

/**
 * Curated server-side Ink Mainnet (57073) graduated ecosystem seed list.
 * Every seed is hydrated dynamically with live price/liquidity/volume from DexScreener/GeckoTerminal/RPC
 * (zero fabricated prices; dead or ungraduated pools are never forced into the default list).
 */
export const CURATED_INK_ECOSYSTEM_SEEDS: readonly CuratedInkSeed[] = [
  {
    symbol: "SENTRY",
    address: SENTRY_TOKEN_ADDRESS,
    queryHint: "sentry",
    sourceTagHint: "Sentry",
    venueTagHint: "Uniswap",
  },
  {
    symbol: "HKT",
    address: HOOKIT_TOKEN_ADDRESS,
    queryHint: "hookit",
    sourceTagHint: "Hookit",
    venueTagHint: "Uniswap",
  },
  {
    symbol: "KRAKT",
    address: KRAKT_TOKEN_ADDRESS,
    queryHint: "krakt",
    sourceTagHint: "Krakt",
    venueTagHint: "Uniswap",
  },
  {
    symbol: "ANITA",
    address: ANITA_TOKEN_ADDRESS,
    queryHint: "anita",
    sourceTagHint: "Ink DEX",
    venueTagHint: "InkyPump",
  },
  { symbol: "INKYPUMP", queryHint: "inkypump", venueTagHint: "InkyPump" },
  { symbol: "INKYSWAP", queryHint: "inkyswap", venueTagHint: "InkyPump" },
  { symbol: "PURPLE", queryHint: "purple" },
  { symbol: "SHROOMY", queryHint: "shroomy" },
] as const;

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
  /** Optional launchpad / origin tag when reliably identifiable (defaults to "Ink DEX"). */
  sourceTag?: DexTokenSourceTag;
  /** Optional settlement / graduation venue tag ("Uniswap" or "InkyPump") preserved alongside sourceTag. */
  venueTag?: DexTokenVenueTag;
  /** On-chain base token decimals when known. */
  baseDecimals?: number;
  /** True when discovered via Ink newly created/graduated pool feeds. */
  isNewPool?: boolean;
  /** ISO timestamp when the pool was created on-chain, if reported by the indexer. */
  poolCreatedAt?: string;
  priceUsd: number;
  change5m?: number;
  change1h?: number;
  change6h?: number;
  change24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  /** Circulating market cap USD when reported by GeckoTerminal / DexScreener. */
  marketCapUsd?: number;
  fdvUsd?: number;
  buys24h?: number;
  sells24h?: number;
  txns24h?: number;
  /** True when returned by GeckoTerminal Ink trending_pools feed. */
  isTrending?: boolean;
  /** True for curated pinned Ink ecosystem coins. */
  isPinned?: boolean;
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

export interface TokenLookupResult {
  chain: "ink";
  chainId: 57073;
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  logo?: string;
  logoPadded?: boolean;
  sourceTag: DexTokenSourceTag;
  venueTag?: DexTokenVenueTag;
  hasDexPool: boolean;
  graduated: boolean;
  priceUsd: number | null;
  change5m?: number | null;
  change1h?: number | null;
  change6h?: number | null;
  change24h: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd?: number;
  fdvUsd?: number;
  buys24h?: number;
  sells24h?: number;
  dexName?: string;
  pairAddress?: string;
  quoteAddress?: string;
  quoteSymbol?: string;
  explorerUrl: string;
  dexUrl?: string;
  pair?: DexTokenPair;
  source: "dexscreener" | "geckoterminal" | "rpc";
}

export interface ExtendedSpotMarket extends SpotMarket {
  isExternalDex?: boolean;
  dexPair?: DexTokenPair;
  /** False for pasted tokens that exist on-chain but have no graduated DEX liquidity pool yet. */
  hasDexPool?: boolean;
  sourceTag?: DexTokenSourceTag;
  venueTag?: DexTokenVenueTag;
  isNewPool?: boolean;
  isTrending?: boolean;
  isPinned?: boolean;
  marketCapUsd?: number | null;
  fdvUsd?: number | null;
  change5m?: number | null;
  change1h?: number | null;
  change6h?: number | null;
  buys24h?: number | null;
  sells24h?: number | null;
  poolCreatedAt?: string;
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
  WAAPLX: { logo: "/pairs/waaplx.png" },
  WPLTRX: { logo: "/pairs/wpltrx.png" },
  WSPCXX: { logo: "/pairs/wspcxx.png" },
  WNFLXX: { logo: "/pairs/wnflxx.png" },
};

export function resolveDexSymbolLogo(
  symbol: string,
  remoteUrl?: string | null,
): { logo?: string; padded?: boolean } {
  const normalized = symbol.trim().replace(/₮/g, "T").toUpperCase();
  const known = KNOWN_SYMBOL_LOGOS[normalized];
  if (known) return known;
  if (
    remoteUrl &&
    /^https:\/\//i.test(remoteUrl) &&
    !/missing\.png|default[-_]token|placeholder/i.test(remoteUrl)
  ) {
    return { logo: remoteUrl };
  }
  return {};
}

export function formatDexName(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "Ink DEX";
  const lower = clean.toLowerCase();
  if (lower.includes("sentry")) return "Sentry";
  if (lower.includes("hookit")) return "Hookit";
  if (lower.includes("krakt")) return "Krakt";
  if (lower.includes("aero") && lower.includes("slipstream")) return "Aero Slipstream";
  if (lower.includes("velodrome") || lower.includes("slipstream")) return "Velodrome";
  if (lower.includes("uniswap-v4") || lower.includes("uniswap_v4") || lower.includes("uniswap v4")) {
    return "Uniswap v4";
  }
  if (lower.includes("uniswap-v3") || lower.includes("uniswap_v3") || lower.includes("uniswap v3")) {
    return "Uniswap v3";
  }
  if (lower.includes("uniswap-v2") || lower.includes("uniswap_v2") || lower.includes("uniswap v2")) {
    return "Uniswap v2";
  }
  if (lower.includes("uniswap")) return "Uniswap";
  if (lower.includes("calamari")) return "Calamari";
  if (lower.includes("reservoir")) return "Reservoir";
  if (lower.includes("inkypump")) return "InkyPump";
  if (lower.includes("inkyswap")) return "InkySwap";
  if (lower.includes("dyorswap")) return "DyorSwap";
  if (lower.includes("squid")) return "Squid";
  return clean
    .replace(/\s*\(ink\)\s*/gi, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export interface DexTagHints {
  dexId?: string;
  dexName?: string;
  labels?: string[];
  websites?: string[];
  socials?: string[];
  dexUrl?: string;
  baseAddress?: string;
  quoteAddress?: string;
  baseSymbol?: string;
  baseName?: string;
}

/**
 * Classifies an Ink Mainnet token's origin tag (`Sentry`, `Hookit`, `Krakt`, or `Ink DEX`)
 * strictly from verified DEX/launchpad metadata, socials/websites, and canonical addresses.
 */
export function detectDexSourceTag(hints: DexTagHints): DexTokenSourceTag {
  const baseLower = hints.baseAddress?.toLowerCase();
  const quoteLower = hints.quoteAddress?.toLowerCase();

  if (baseLower === SENTRY_TOKEN_ADDRESS.toLowerCase() || quoteLower === SENTRY_TOKEN_ADDRESS.toLowerCase()) {
    return "Sentry";
  }
  if (baseLower === HOOKIT_TOKEN_ADDRESS.toLowerCase() || quoteLower === HOOKIT_TOKEN_ADDRESS.toLowerCase()) {
    return "Hookit";
  }
  if (baseLower === KRAKT_TOKEN_ADDRESS.toLowerCase() || quoteLower === KRAKT_TOKEN_ADDRESS.toLowerCase()) {
    return "Krakt";
  }

  const haystack = [
    hints.dexId ?? "",
    hints.dexName ?? "",
    ...(hints.labels ?? []),
    ...(hints.websites ?? []),
    ...(hints.socials ?? []),
    hints.dexUrl ?? "",
    hints.baseName ?? "",
    hints.baseSymbol ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (/\bsentry\b|sentrylauncher|sentry\.|calamari/.test(haystack)) return "Sentry";
  if (/\bhookit\b|hookit\.|hookitfun/.test(haystack)) return "Hookit";
  if (/\bkrakt\b|krakt\./.test(haystack)) return "Krakt";
  return "Ink DEX";
}

/**
 * Classifies an Ink Mainnet graduated pool's secondary settlement/graduation venue tag
 * (`"Uniswap"` or `"InkyPump"`) without overwriting its launchpad `sourceTag`.
 */
export function detectDexVenueTag(hints: DexTagHints): DexTokenVenueTag | undefined {
  const baseLower = hints.baseAddress?.toLowerCase();
  const haystack = [
    hints.dexId ?? "",
    hints.dexName ?? "",
    ...(hints.labels ?? []),
    ...(hints.websites ?? []),
    ...(hints.socials ?? []),
    hints.dexUrl ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (/inkypump|inkyswap/.test(haystack) || baseLower === ANITA_TOKEN_ADDRESS.toLowerCase()) {
    return "InkyPump";
  }
  if (/uniswap|calamari/.test(haystack)) {
    return "Uniswap";
  }
  return undefined;
}

/**
 * Verified Ink Mainnet (57073) DEX fallback pools used strictly if GeckoTerminal & DexScreener
 * are temporarily unreachable or rate-limited. All token & pool addresses are real Ink Mainnet pools.
 */
export const FALLBACK_INK_DEX_PAIRS: DexTokenPair[] = [
  {
    id: "dex-0x63469b9532e95c3a269d3070a31cf9f5c23204e7",
    pair: "WETH / USDT0",
    baseSymbol: "WETH",
    quoteSymbol: "USDT0",
    baseName: "Wrapped Ether",
    baseAddress: "0x4200000000000000000000000000000000000006",
    quoteAddress: "0x0200C29006150606B650577BBE7B6248F58470c1",
    pairAddress: "0x63469b9532e95C3A269D3070A31Cf9f5C23204E7",
    dexName: "Aero Slipstream",
    priceUsd: 0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    logo: "/pairs/eth.png",
    logoPadded: true,
    explorerUrl: "https://explorer.inkonchain.com/address/0x63469b9532e95C3A269D3070A31Cf9f5C23204E7",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0x63469b9532e95c3a269d3070a31cf9f5c23204e7",
    source: "fallback",
  },
  {
    id: "dex-0xa7b947ffe3b14e71be2c60e316ea315a24ccc73c",
    pair: "USDC / USDT0",
    baseSymbol: "USDC",
    quoteSymbol: "USDT0",
    baseName: "USD Coin",
    baseAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    quoteAddress: "0x0200C29006150606B650577BBE7B6248F58470c1",
    pairAddress: "0xA7b947Ffe3b14e71bE2C60E316Ea315a24CcC73c",
    dexName: "Aero Slipstream",
    priceUsd: 1.0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    logo: "/pairs/usdc.png",
    explorerUrl: "https://explorer.inkonchain.com/address/0xA7b947Ffe3b14e71bE2C60E316Ea315a24CcC73c",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0xa7b947ffe3b14e71be2c60e316ea315a24ccc73c",
    source: "fallback",
  },
  {
    id: "dex-0xa440c7fd3cf42fdb083109ee84da8ac6bf05aa3e736a587a6d1c0855a2f8350a",
    pair: "WETH / USDC",
    baseSymbol: "WETH",
    quoteSymbol: "USDC",
    baseName: "Wrapped Ether",
    baseAddress: "0x4200000000000000000000000000000000000006",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0xa440c7fd3cf42fdb083109ee84da8ac6bf05aa3e736a587a6d1c0855a2f8350a",
    dexName: "Uniswap v4",
    priceUsd: 0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    logo: "/pairs/eth.png",
    logoPadded: true,
    explorerUrl: "https://explorer.inkonchain.com/address/0x4200000000000000000000000000000000000006",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0xa440c7fd3cf42fdb083109ee84da8ac6bf05aa3e736a587a6d1c0855a2f8350a",
    source: "fallback",
  },
  {
    id: "dex-0x5697efeb250053d9ed30169545c9ac3807c4641cfcce25112709a552351b5ed3",
    pair: "kBTC / WETH",
    baseSymbol: "kBTC",
    quoteSymbol: "WETH",
    baseName: "Kraken Wrapped Bitcoin",
    baseAddress: "0x73E0C0d45E048D25Fc26Fa3159b0aA04Bfa4Db98",
    quoteAddress: "0x4200000000000000000000000000000000000006",
    pairAddress: "0x5697efeb250053d9ed30169545c9ac3807c4641cfcce25112709a552351b5ed3",
    dexName: "Uniswap v4",
    priceUsd: 0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    explorerUrl: "https://explorer.inkonchain.com/address/0x73E0C0d45E048D25Fc26Fa3159b0aA04Bfa4Db98",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0x5697efeb250053d9ed30169545c9ac3807c4641cfcce25112709a552351b5ed3",
    source: "fallback",
  },
  {
    id: "dex-0xf58608d5185583091b9724b7fd77a5b64b64ff84d9b69367b7edebf3bf07eb06",
    pair: "USDG / USDC",
    baseSymbol: "USDG",
    quoteSymbol: "USDC",
    baseName: "Global Dollar",
    baseAddress: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0xf58608d5185583091b9724b7fd77a5b64b64ff84d9b69367b7edebf3bf07eb06",
    dexName: "Uniswap v4",
    priceUsd: 1.0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    logo: "/pairs/usdg.png",
    explorerUrl: "https://explorer.inkonchain.com/address/0xe343167631d89B6Ffc58B88d6b7fB0228795491D",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0xf58608d5185583091b9724b7fd77a5b64b64ff84d9b69367b7edebf3bf07eb06",
    source: "fallback",
  },
  {
    id: "dex-0xdeb0e93e49b1fed5cc76a10c5e86033223161e48ca2ce4b68a530f2274348200",
    pair: "kHYPE / USDC",
    baseSymbol: "kHYPE",
    quoteSymbol: "USDC",
    baseName: "Kraken Wrapped HYPE",
    baseAddress: "0xaD09CD20E513e4D8cB78036f77AB9afde8555929",
    quoteAddress: "0x2D270e6886d130D724215A266106e6832161EAEd",
    pairAddress: "0xdeb0e93e49b1fed5cc76a10c5e86033223161e48ca2ce4b68a530f2274348200",
    dexName: "Uniswap v4",
    priceUsd: 0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    explorerUrl: "https://explorer.inkonchain.com/address/0xaD09CD20E513e4D8cB78036f77AB9afde8555929",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0xdeb0e93e49b1fed5cc76a10c5e86033223161e48ca2ce4b68a530f2274348200",
    source: "fallback",
  },
  {
    id: "dex-0x06fb000fe9c6505eb3b2cdf52445d8c7d5690f47",
    pair: "wSPYx / USDG",
    baseSymbol: "wSPYx",
    quoteSymbol: "USDG",
    baseName: "Wrapped S&P 500 xStock",
    baseAddress: "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540",
    quoteAddress: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D",
    pairAddress: "0x06FB000fE9c6505eb3b2CdF52445D8c7D5690F47",
    dexName: "Uniswap v3",
    priceUsd: 0,
    change24h: 0,
    volume24hUsd: 0,
    liquidityUsd: 0,
    logo: "/pairs/wspyx.png",
    explorerUrl: "https://explorer.inkonchain.com/address/0x06FB000fE9c6505eb3b2CdF52445D8c7D5690F47",
    dexUrl: "https://www.geckoterminal.com/ink/pools/0x06fb000fe9c6505eb3b2cdf52445d8c7d5690f47",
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
  const hasPrice = Number.isFinite(p.priceUsd) && p.priceUsd > 0;
  const { priceDecimals, tickSize, sizeDecimals } = computePricePrecision(hasPrice ? p.priceUsd : 1);
  const absDelta = Math.max(Math.abs(p.change24h) / 100, 0.015);
  const high24h = hasPrice ? p.priceUsd * (1 + absDelta * 0.65) : null;
  const low24h = hasPrice ? Math.max(p.priceUsd * (1 - absDelta * 0.85), p.priceUsd * 0.5) : null;
  const category = /^w[A-Z]{2,5}x$/i.test(p.baseSymbol) ? "xStocks" : "Crypto";
  const normalizedBase = p.baseSymbol.trim().replace(/₮/g, "T").toUpperCase();

  return {
    id: p.id,
    pair: p.pair,
    base: p.baseSymbol,
    quote: p.quoteSymbol,
    priceKey: normalizedBase,
    name: `${p.baseName} · ${p.dexName}`,
    category,
    logo: p.logo ?? "",
    logoPadded: p.logoPadded,
    price: hasPrice ? p.priceUsd : null,
    change24h: hasPrice ? p.change24h : null,
    high24h,
    low24h,
    volume24hUsd: p.volume24hUsd > 0 ? p.volume24hUsd : null,
    tickSize,
    priceDecimals,
    sizeDecimals,
    seed: hashSeed(p.pairAddress || p.id),
    isExternalDex: true,
    dexPair: p,
    hasDexPool: true,
    sourceTag: p.sourceTag ?? "Ink DEX",
    venueTag: p.venueTag,
    isNewPool: p.isNewPool,
    isTrending: p.isTrending,
    isPinned: p.isPinned,
    marketCapUsd: p.marketCapUsd ?? null,
    fdvUsd: p.fdvUsd ?? null,
    change5m: p.change5m ?? null,
    change1h: p.change1h ?? null,
    change6h: p.change6h ?? null,
    buys24h: p.buys24h ?? null,
    sells24h: p.sells24h ?? null,
    poolCreatedAt: p.poolCreatedAt,
  };
}

/** Converts an ungraduated/on-chain-only pasted Ink token into a read-only SpotMarket entry. */
export function lookupToSpotMarket(lookup: TokenLookupResult): ExtendedSpotMarket {
  if (lookup.pair && lookup.hasDexPool) {
    return dexPairToSpotMarket(lookup.pair);
  }
  const hasPrice = lookup.priceUsd !== null && Number.isFinite(lookup.priceUsd) && lookup.priceUsd > 0;
  const { priceDecimals, tickSize, sizeDecimals } = computePricePrecision(hasPrice ? lookup.priceUsd! : 1);
  const quoteSym = lookup.quoteSymbol || "USDC";
  const quoteAddr = lookup.quoteAddress || "0x2D270e6886d130D724215A266106e6832161EAEd";

  return {
    id: `custom-${lookup.address.toLowerCase()}`,
    pair: `${lookup.symbol} / ${quoteSym}`,
    base: lookup.symbol,
    quote: quoteSym,
    priceKey: lookup.symbol.toUpperCase(),
    name: `${lookup.name} · ${lookup.sourceTag}`,
    category: "Crypto",
    logo: lookup.logo ?? "",
    logoPadded: lookup.logoPadded,
    price: hasPrice ? lookup.priceUsd : null,
    change24h: lookup.change24h,
    high24h: null,
    low24h: null,
    volume24hUsd: lookup.volume24hUsd,
    tickSize,
    priceDecimals,
    sizeDecimals,
    seed: hashSeed(lookup.address.toLowerCase()),
    isExternalDex: true,
    hasDexPool: lookup.hasDexPool,
    sourceTag: lookup.sourceTag,
    venueTag: lookup.venueTag,
    marketCapUsd: lookup.marketCapUsd ?? null,
    fdvUsd: lookup.fdvUsd ?? null,
    change5m: lookup.change5m ?? null,
    change1h: lookup.change1h ?? null,
    change6h: lookup.change6h ?? null,
    buys24h: lookup.buys24h ?? null,
    sells24h: lookup.sells24h ?? null,
    dexPair: {
      id: `custom-${lookup.address.toLowerCase()}`,
      pair: `${lookup.symbol} / ${quoteSym}`,
      baseSymbol: lookup.symbol,
      quoteSymbol: quoteSym,
      baseName: lookup.name,
      baseAddress: lookup.address,
      quoteAddress: quoteAddr,
      pairAddress: lookup.pairAddress || lookup.address,
      dexName: lookup.dexName || lookup.sourceTag,
      sourceTag: lookup.sourceTag,
      venueTag: lookup.venueTag,
      baseDecimals: lookup.decimals,
      priceUsd: lookup.priceUsd ?? 0,
      change24h: lookup.change24h ?? 0,
      volume24hUsd: lookup.volume24hUsd ?? 0,
      liquidityUsd: lookup.liquidityUsd ?? 0,
      logo: lookup.logo,
      logoPadded: lookup.logoPadded,
      explorerUrl: lookup.explorerUrl,
      dexUrl: lookup.dexUrl,
      source: lookup.source === "rpc" ? "fallback" : lookup.source,
    },
  };
}

/** Looks up any Ink Mainnet (57073) ERC-20 token by contract address via `/api/dex-tokens?address=0x...`. */
export async function lookupInkTokenByAddress(
  address: string,
  signal?: AbortSignal,
): Promise<{ token: TokenLookupResult | null; error?: string }> {
  try {
    const res = await fetch(
      `/api/dex-tokens?address=${encodeURIComponent(address.trim())}`,
      { cache: "no-store", signal },
    );
    const body = (await res.json().catch(() => null)) as
      | (TokenLookupResult & { error?: undefined })
      | { error?: string }
      | null;
    if (!res.ok || !body || ("error" in body && body.error)) {
      return {
        token: null,
        error: (body && "error" in body && body.error) || "Token not found on Ink Mainnet (57073).",
      };
    }
    return { token: body as TokenLookupResult };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { token: null };
    }
    return { token: null, error: "Unable to look up token right now." };
  }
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
