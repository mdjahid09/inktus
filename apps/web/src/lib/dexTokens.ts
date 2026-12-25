import { isHiddenToken } from "@/config/tokenBadges";
import { isOfficialToken, OFFICIAL_INKTUS_TOKEN_ADDRESS } from "@/lib/officialTokens";
import type { SpotMarket } from "./showcaseMarkets";

export { OFFICIAL_INKTUS_TOKEN_ADDRESS };

export type DexFeedSource = "geckoterminal" | "dexscreener" | "fallback";
export type DexTokenSourceTag = "Sentry" | "Hookit" | "Krakt" | "Ink DEX";
export type DexTokenVenueTag = "Uniswap" | "InkyPump";

/** Canonical Ink Mainnet (57073) quote, stablecoin, and bridged asset addresses (lowercase). */
export const INK_ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const INK_WETH_ADDRESS = "0x4200000000000000000000000000000000000006";
export const INK_USDC_ADDRESS = "0x2d270e6886d130d724215a266106e6832161eaed";
export const INK_USDT0_ADDRESS = "0x0200c29006150606b650577bbe7b6248f58470c1";
export const INK_USDG_ADDRESS = "0xe343167631d89b6ffc58b88d6b7fb0228795491d";

export const INK_CANONICAL_ETH_ADDRESSES = new Set<string>([
  INK_ZERO_ADDRESS,
  INK_WETH_ADDRESS,
]);

export const INK_CANONICAL_STABLE_ADDRESSES = new Set<string>([
  INK_USDC_ADDRESS,
  INK_USDT0_ADDRESS,
  INK_USDG_ADDRESS,
]);

export const INK_CANONICAL_QUOTE_ADDRESSES = new Set<string>([
  INK_ZERO_ADDRESS,
  INK_WETH_ADDRESS,
  INK_USDC_ADDRESS,
  INK_USDT0_ADDRESS,
  INK_USDG_ADDRESS,
]);

export const INK_CANONICAL_BRIDGED_ADDRESSES = new Set<string>([
  INK_ZERO_ADDRESS,
  INK_WETH_ADDRESS,
  INK_USDC_ADDRESS,
  INK_USDT0_ADDRESS,
  INK_USDG_ADDRESS,
  "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98", // kBTC
  "0xad09cd20e513e4d8cb78036f77ab9afde8555929", // kHYPE
  "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", // wSPYx
  "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", // wNVDAx
  "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", // wTSLAx
  "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", // wAAPLx
  "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", // wSPCXx
  "0xb724964f0671bc623338f73f5b1581001c69c842", // wPLTRx
  "0x6010324e4c19a7d6c6d0d508194816ef4f0565d7", // wNFLXx
]);

const ETH_FALLBACK_MIN_USD = 100;
const ETH_FALLBACK_MAX_USD = 50_000;
const STABLE_PEG_MIN_USD = 0.85;
const STABLE_PEG_MAX_USD = 1.15;
const ETH_DEVIATION_TOLERANCE = 0.25;
const MAX_BRIDGED_MCAP_USD = 5_000_000_000_000; // $5T hard ceiling
const MAX_NATIVE_MCAP_USD = 2_000_000_000; // $2B ceiling for single-chain Ink DEX token
const MAX_NATIVE_MCAP_TO_LIQ = 250;
const MIN_NATIVE_MCAP_TO_LIQ = 0.25;
const ONCHAIN_SUPPLY_MCAP_TOLERANCE = 1.15; // allow 15% snapshot drift, reject inflated stale supply

export function isCanonicalInkEth(address?: string): boolean {
  return Boolean(address && INK_CANONICAL_ETH_ADDRESSES.has(address.toLowerCase()));
}

export function isCanonicalInkStable(address?: string): boolean {
  return Boolean(address && INK_CANONICAL_STABLE_ADDRESSES.has(address.toLowerCase()));
}

export function isCanonicalInkQuote(address?: string): boolean {
  return Boolean(address && INK_CANONICAL_QUOTE_ADDRESSES.has(address.toLowerCase()));
}

export function isCanonicalInkBridged(address?: string): boolean {
  return Boolean(address && INK_CANONICAL_BRIDGED_ADDRESSES.has(address.toLowerCase()));
}

function isEthPriceSane(price: number, consensusEthUsd?: number): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  if (consensusEthUsd && Number.isFinite(consensusEthUsd) && consensusEthUsd > 0) {
    return (
      price >= consensusEthUsd * (1 - ETH_DEVIATION_TOLERANCE) &&
      price <= consensusEthUsd * (1 + ETH_DEVIATION_TOLERANCE)
    );
  }
  return price >= ETH_FALLBACK_MIN_USD && price <= ETH_FALLBACK_MAX_USD;
}

/**
 * Guards against inverted pools (e.g. WETH/MEME or USDC/MEME) and corrupted/outlier quote prices
 * by verifying base/quote orientation and prices against Ink Mainnet (57073) WETH/USDC/USDT0/USDG.
 */
export function isValidInkPoolOrientationAndPrice(params: {
  baseAddress?: string;
  quoteAddress?: string;
  priceUsd: number;
  quotePriceUsd?: number;
  consensusEthUsd?: number;
}): boolean {
  const { baseAddress, quoteAddress, priceUsd, quotePriceUsd, consensusEthUsd } = params;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0 || priceUsd > 1e9) return false;

  const baseIsQuote = isCanonicalInkQuote(baseAddress);
  const quoteIsBridgedOrQuote =
    isCanonicalInkQuote(quoteAddress) || isCanonicalInkBridged(quoteAddress);

  // Reject inverted pools where a canonical quote (WETH/ETH/USDC/USDT0/USDG) is listed as base
  // against a non-canonical token (e.g. WETH / MEME instead of MEME / WETH).
  if (baseIsQuote && quoteAddress && !quoteIsBridgedOrQuote) {
    return false;
  }

  // Stablecoin peg check when base or quote is USDC / USDT0 / USDG
  if (isCanonicalInkStable(baseAddress)) {
    if (priceUsd < STABLE_PEG_MIN_USD || priceUsd > STABLE_PEG_MAX_USD) return false;
  }
  if (isCanonicalInkStable(quoteAddress) && quotePriceUsd !== undefined && quotePriceUsd > 0) {
    if (quotePriceUsd < STABLE_PEG_MIN_USD || quotePriceUsd > STABLE_PEG_MAX_USD) return false;
  }

  // WETH / ETH price check when base or quote is ETH / WETH
  if (isCanonicalInkEth(baseAddress)) {
    if (!isEthPriceSane(priceUsd, consensusEthUsd)) return false;
  }
  if (isCanonicalInkEth(quoteAddress) && quotePriceUsd !== undefined && quotePriceUsd > 0) {
    if (!isEthPriceSane(quotePriceUsd, consensusEthUsd)) return false;
  }

  return true;
}

/**
 * Sanitizes a token's USD market cap strictly without falling back to FDV:
 * 1. Prefers verified provider `marketCap` values when sane (and <= on-chain `totalSupply * priceUsd`
 *    within tolerance for Ink-native ERC-20s so stale/inflated provider supply figures are rejected).
 * 2. If provider `marketCap` is missing/zero or rejected as inflated, computes from verified
 *    Ink RPC `totalSupply() * priceUsd` only when sane against pool liquidity.
 * 3. Returns `undefined` when no trustworthy MCAP source exists (UI displays `—`).
 */
export function sanitizeInkMarketCap(params: {
  baseAddress?: string;
  priceUsd: number;
  liquidityUsd: number;
  providerMarketCaps: Array<number | undefined | null>;
  onChainSupply?: number | null;
}): number | undefined {
  const { baseAddress, priceUsd, liquidityUsd, providerMarketCaps, onChainSupply } = params;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return undefined;

  const cleanProviders = providerMarketCaps.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  const onChainMcap =
    typeof onChainSupply === "number" &&
    Number.isFinite(onChainSupply) &&
    onChainSupply > 0 &&
    Number.isFinite(onChainSupply * priceUsd) &&
    onChainSupply * priceUsd > 0
      ? onChainSupply * priceUsd
      : undefined;

  const isBridged = isCanonicalInkBridged(baseAddress);

  if (isBridged) {
    const validProvider = cleanProviders.find(
      (mc) => mc <= MAX_BRIDGED_MCAP_USD && (liquidityUsd <= 0 || mc >= liquidityUsd * 0.1),
    );
    if (validProvider !== undefined) return validProvider;
    if (
      onChainMcap !== undefined &&
      onChainMcap <= MAX_BRIDGED_MCAP_USD &&
      (liquidityUsd <= 0 || onChainMcap >= liquidityUsd * MIN_NATIVE_MCAP_TO_LIQ)
    ) {
      return onChainMcap;
    }
    return undefined;
  }

  const isSaneNativeMcap = (mc: number): boolean => {
    if (!Number.isFinite(mc) || mc <= 0 || mc > MAX_NATIVE_MCAP_USD) return false;
    if (liquidityUsd > 0) {
      if (mc < liquidityUsd * MIN_NATIVE_MCAP_TO_LIQ) return false;
      if (mc > liquidityUsd * MAX_NATIVE_MCAP_TO_LIQ) return false;
    }
    return true;
  };

  // 1. Prefer real provider `marketCap` when sane and consistent with on-chain totalSupply ceiling
  for (const mc of cleanProviders) {
    if (!isSaneNativeMcap(mc)) continue;
    if (onChainMcap !== undefined && mc > onChainMcap * ONCHAIN_SUPPLY_MCAP_TOLERANCE) {
      // Provider marketCap exceeds 100% of verified on-chain totalSupply * priceUsd -> stale/inflated
      continue;
    }
    return mc;
  }

  // 2. Fallback strictly to verified on-chain totalSupply * priceUsd when sane
  if (onChainMcap !== undefined && isSaneNativeMcap(onChainMcap)) {
    return onChainMcap;
  }

  // 3. No trustworthy MCAP source -> return undefined so UI renders `—`
  return undefined;
}

/** Returns strictly the sanitized `marketCapUsd` (never falls back to `fdvUsd`). */
export function getSanitizedMarketCapUsd(
  market: Pick<ExtendedSpotMarket, "marketCapUsd" | "dexPair">,
): number | null {
  const v = market.marketCapUsd ?? market.dexPair?.marketCapUsd ?? null;
  return v !== null && Number.isFinite(v) && v > 0 ? v : null;
}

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
    symbol: "INKTUS",
    address: OFFICIAL_INKTUS_TOKEN_ADDRESS,
    venueTagHint: "Uniswap",
  },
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
  tokenAddress?: string | null,
): { logo?: string; padded?: boolean } {
  if (isOfficialToken(tokenAddress)) {
    if (
      remoteUrl &&
      /^https:\/\//i.test(remoteUrl) &&
      !/missing\.png|default[-_]token|placeholder/i.test(remoteUrl)
    ) {
      return { logo: remoteUrl };
    }
    return { logo: "/favicon-dark.png" };
  }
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

export function filterHiddenDexPairs<T extends DexTokenPair>(pairs: T[]): T[] {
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
