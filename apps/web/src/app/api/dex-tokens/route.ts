import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  fallback,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  type Address,
} from "viem";
import { isHiddenToken, isOfficialToken } from "@/config/tokenBadges";
import { inkMainnet } from "@/lib/chains";
import {
  CURATED_INK_ECOSYSTEM_SEEDS,
  detectDexSourceTag,
  detectDexVenueTag,
  FALLBACK_INK_DEX_PAIRS,
  filterHiddenDexPairs,
  formatDexName,
  INK_WETH_ADDRESS,
  INK_ZERO_ADDRESS,
  isCanonicalInkEth,
  isCanonicalInkStable,
  isValidInkPoolOrientationAndPrice,
  resolveDexSymbolLogo,
  sanitizeInkMarketCap,
  type DexTokenPair,
  type DexTokensResponse,
  type TokenLookupResult,
} from "@/lib/dexTokens";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 90_000;
const ADDRESS_CACHE_TTL_MS = 60_000;
const MAX_ADDRESS_CACHE_ENTRIES = 200;
const MIN_REFRESH_COOLDOWN_MS = 20_000;
const STALE_MAX_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_PAIRS = 65;
const MIN_LIQUIDITY_USD = 1_500;
const MIN_VOLUME_24H_USD = 50;
const MIN_ACTIVE_TXNS_24H = 3;
const MIN_PASSIVE_LIQ_USD = 10_000;
const MIN_GRADUATED_LOOKUP_LIQ_USD = 100;

const ZERO_ADDRESS = INK_ZERO_ADDRESS;
const WETH_INK_ADDRESS = INK_WETH_ADDRESS;
const SUPPLY_CACHE_TTL_MS = 10 * 60_000;
const MAX_SUPPLY_CACHE_ENTRIES = 400;

const CURATED_ADDRESS_SEEDS = CURATED_INK_ECOSYSTEM_SEEDS.map((s) => s.address).filter(
  (a): a is string => Boolean(a && isAddress(a)),
);
const CURATED_SEED_BY_ADDR = new Map(
  CURATED_INK_ECOSYSTEM_SEEDS.filter((s) => s.address && isAddress(s.address)).map((s) => [
    s.address!.toLowerCase(),
    s,
  ]),
);
const DEXSCREENER_INK_SEARCH_QUERIES = Array.from(
  new Set(
    CURATED_INK_ECOSYSTEM_SEEDS.map((s) => s.queryHint).filter(
      (q): q is string => Boolean(q && q.trim()),
    ),
  ),
);

// Canonical Ink Mainnet (57073) base/quote & curated ecosystem seed addresses for DexScreener batches
const INK_SEED_TOKENS = Array.from(
  new Set([
    "0x4200000000000000000000000000000000000006", // WETH
    "0x2D270e6886d130D724215A266106e6832161EAEd", // USDC
    "0x0200C29006150606B650577BBE7B6248F58470c1", // USDT0
    "0xe343167631d89B6Ffc58B88d6b7fB0228795491D", // USDG
    "0x73E0C0d45E048D25Fc26Fa3159b0aA04Bfa4Db98", // kBTC
    "0xaD09CD20E513e4D8cB78036f77AB9afde8555929", // kHYPE
    "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540", // wSPYx
    "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5", // wNVDAx
    "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171", // wTSLAx
    "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f", // wAAPLx
    ...CURATED_ADDRESS_SEEDS,
  ]),
);

const NEW_POOL_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

// Keep GeckoTerminal fan-out to 2 endpoints (DexScreener handles the rest of Ink discovery)
// so we never exhaust GeckoTerminal's burst bucket needed by `/api/dex-pool` OHLCV charts.
const GECKO_POOL_ENDPOINTS = [
  "https://api.geckoterminal.com/api/v2/networks/ink/trending_pools?include=base_token,quote_token,dex&page=1",
  "https://api.geckoterminal.com/api/v2/networks/ink/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_desc&page=1",
] as const;

const ERC20_META_ABI = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
]);

const ERC20_SUPPLY_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
]);

const inkPublicClient = createPublicClient({
  chain: inkMainnet,
  transport: fallback([
    http("https://rpc-gel.inkonchain.com", { timeout: 6_000 }),
    http("https://rpc-qnd.inkonchain.com", { timeout: 6_000 }),
  ]),
});

let cachedResponse: DexTokensResponse | null = null;
let cachedAt = 0;
let feedInFlight: Promise<DexTokensResponse> | null = null;

const addressCache = new Map<string, { data: TokenLookupResult; at: number }>();
const onChainSupplyCache = new Map<
  string,
  { decimals: number; supply: number; at: number }
>();

function pruneSupplyCache() {
  if (onChainSupplyCache.size <= MAX_SUPPLY_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of onChainSupplyCache) {
    if (now - v.at >= SUPPLY_CACHE_TTL_MS) onChainSupplyCache.delete(k);
  }
  while (onChainSupplyCache.size > MAX_SUPPLY_CACHE_ENTRIES) {
    const oldest = onChainSupplyCache.keys().next().value;
    if (oldest) onChainSupplyCache.delete(oldest);
    else break;
  }
}

function pruneAddressCache() {
  if (addressCache.size <= MAX_ADDRESS_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of addressCache) {
    if (now - v.at >= ADDRESS_CACHE_TTL_MS) addressCache.delete(k);
  }
  while (addressCache.size > MAX_ADDRESS_CACHE_ENTRIES) {
    const oldest = addressCache.keys().next().value;
    if (oldest) addressCache.delete(oldest);
    else break;
  }
}

async function fetchJsonWithTimeout<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface GeckoIncludedItem {
  id: string;
  type: string;
  attributes?: {
    name?: string;
    symbol?: string;
    address?: string;
    decimals?: number;
    image_url?: string | null;
    price_usd?: string | null;
    market_cap_usd?: string | null;
    fdv_usd?: string | null;
    total_reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
    reserve_in_usd?: string | null;
    price_change_percentage?: {
      m5?: string | null;
      h1?: string | null;
      h6?: string | null;
      h24?: string | null;
    };
    transactions?: { h24?: { buys?: number; sells?: number } };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface GeckoPoolItem {
  id: string;
  attributes?: {
    address?: string;
    name?: string;
    pool_created_at?: string | null;
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
    market_cap_usd?: string | null;
    fdv_usd?: string | null;
    reserve_in_usd?: string | null;
    price_change_percentage?: {
      m5?: string | null;
      h1?: string | null;
      h6?: string | null;
      h24?: string | null;
    };
    volume_usd?: { h24?: string | null };
    transactions?: { h24?: { buys?: number; sells?: number } };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface GeckoPoolsPayload {
  data?: GeckoPoolItem[];
  included?: GeckoIncludedItem[];
}

interface GeckoTokenDetailPayload {
  data?: GeckoIncludedItem;
  included?: GeckoIncludedItem[];
}

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  labels?: string[];
  url?: string;
  pairAddress?: string;
  pairCreatedAt?: number;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceNative?: string;
  priceUsd?: string;
  txns?: { h24?: { buys?: number; sells?: number } };
  volume?: { h24?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
  info?: {
    imageUrl?: string;
    websites?: Array<{ url?: string; label?: string }>;
    socials?: Array<{ url?: string; type?: string; handle?: string }>;
  };
}

interface DexScreenerSearchPayload {
  pairs?: DexScreenerPair[];
}

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toOptNum(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function cleanText(v: unknown, maxLen: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

function safeHttpsUrl(v: unknown): string | undefined {
  if (typeof v !== "string" || !v.trim()) return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function normalizeEvmAddress(v: unknown): string {
  if (typeof v !== "string") return "";
  const trimmed = v.trim();
  if (!isAddress(trimmed)) return "";
  return getAddress(trimmed);
}

/**
 * Accepts either a 20-byte pool address (v2/v3/Slipstream) or a 32-byte Uniswap v4 pool ID.
 * GeckoTerminal and DexScreener strip leading zeroes from v4 PoolIds (e.g. 0x0dc2... -> 0xdc2...,
 * 63 hex chars), so any 41..64 hex-char 0x identifier is preserved verbatim in lowercase.
 */
function normalizePoolIdOrAddress(v: unknown): { id: string; isPoolId: boolean } | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (isAddress(trimmed)) return { id: getAddress(trimmed), isPoolId: false };
  if (/^0x[0-9a-fA-F]{41,64}$/.test(trimmed)) return { id: trimmed.toLowerCase(), isPoolId: true };
  return null;
}

function normalizeDisplaySymbol(raw: string): string {
  const cleaned = cleanText(raw.replace(/\s+\d+(\.\d+)?%$/, ""), 24).replace(/₮/g, "T");
  if (cleaned.toLowerCase() === "khype") return "kHYPE";
  if (cleaned.toLowerCase() === "kbtc") return "kBTC";
  return cleaned;
}

function buildExplorerUrl(
  pairAddress: string,
  isPoolId: boolean,
  baseAddress: string,
  quoteAddress: string,
): string {
  if (!isPoolId) return `https://explorer.inkonchain.com/address/${pairAddress}`;
  const target =
    baseAddress && baseAddress.toLowerCase() !== ZERO_ADDRESS
      ? baseAddress
      : quoteAddress || pairAddress;
  return `https://explorer.inkonchain.com/address/${target}`;
}

/** Canonical base token key for deduplication (collapses native ETH & WETH so one primary ETH pool leads). */
function canonicalBaseKey(baseAddress: string, baseSymbol: string): string {
  const lower = baseAddress.toLowerCase();
  if (lower === ZERO_ADDRESS || lower === WETH_INK_ADDRESS) {
    return WETH_INK_ADDRESS;
  }
  if (lower) return lower;
  return `sym:${baseSymbol.toLowerCase()}`;
}

function isBondingCurveVenue(dexId?: string, labels?: string[]): boolean {
  const combined = `${dexId ?? ""} ${(labels ?? []).join(" ")}`.toLowerCase();
  return /bonding|curve|pre[-_ ]?grad/i.test(combined);
}

function extractDsWebsites(item?: DexScreenerPair): string[] {
  return (item?.info?.websites ?? []).map((w) => `${w.label ?? ""} ${w.url ?? ""}`.trim()).filter(Boolean);
}

function extractDsSocials(item?: DexScreenerPair): string[] {
  return (item?.info?.socials ?? [])
    .map((s) => `${s.type ?? ""} ${s.handle ?? ""} ${s.url ?? ""}`.trim())
    .filter(Boolean);
}

function isActiveGraduatedPool(p: DexTokenPair): boolean {
  if (p.priceUsd <= 0) return false;
  if (isOfficialToken(p.baseAddress)) return p.liquidityUsd > 0;
  if (p.liquidityUsd < MIN_LIQUIDITY_USD) return false;
  return (
    p.volume24hUsd >= MIN_VOLUME_24H_USD ||
    (p.txns24h ?? 0) >= MIN_ACTIVE_TXNS_24H ||
    p.liquidityUsd >= MIN_PASSIVE_LIQ_USD
  );
}

interface CandidateDexPair extends DexTokenPair {
  /** Quote token USD price (from GeckoTerminal or implied via DexScreener priceUsd / priceNative). */
  _quotePriceUsd?: number;
  /** Distinct provider-reported marketCap values (never includes FDV) collected across merged pools. */
  _providerMarketCaps?: number[];
}

function computeConsensusInkEthUsd(candidates: CandidateDexPair[]): number | undefined {
  const ethPrices: number[] = [];
  for (const c of candidates) {
    if (
      isCanonicalInkEth(c.baseAddress) &&
      isCanonicalInkStable(c.quoteAddress) &&
      c.liquidityUsd >= 5_000 &&
      c.priceUsd >= 100 &&
      c.priceUsd <= 50_000
    ) {
      ethPrices.push(c.priceUsd);
    } else if (
      isCanonicalInkEth(c.quoteAddress) &&
      c._quotePriceUsd !== undefined &&
      c._quotePriceUsd >= 100 &&
      c._quotePriceUsd <= 50_000 &&
      c.liquidityUsd >= 5_000
    ) {
      ethPrices.push(c._quotePriceUsd);
    }
  }
  if (ethPrices.length === 0) return undefined;
  ethPrices.sort((a, b) => a - b);
  return ethPrices[Math.floor(ethPrices.length / 2)];
}

/**
 * Batch-reads verified on-chain `decimals()` + `totalSupply()` on Ink Mainnet (57073)
 * with a 10-minute per-address cache so MCAP verification stays fast and accurate.
 */
async function batchReadOnChainSupplies(
  addresses: string[],
): Promise<Map<string, { decimals: number; supply: number }>> {
  const result = new Map<string, { decimals: number; supply: number }>();
  const now = Date.now();
  const toQuery: Address[] = [];
  const seen = new Set<string>();

  for (const raw of addresses) {
    if (!isAddress(raw)) continue;
    const low = raw.toLowerCase();
    if (low === ZERO_ADDRESS || seen.has(low)) continue;
    seen.add(low);

    const hit = onChainSupplyCache.get(low);
    if (hit && now - hit.at < SUPPLY_CACHE_TTL_MS) {
      result.set(low, { decimals: hit.decimals, supply: hit.supply });
    } else {
      toQuery.push(getAddress(raw));
    }
  }

  if (toQuery.length === 0) return result;

  // Query in chunks of 35 tokens (70 multicall sub-calls per chunk) to avoid RPC gas/payload caps
  const CHUNK_SIZE = 35;
  for (let i = 0; i < toQuery.length; i += CHUNK_SIZE) {
    const chunk = toQuery.slice(i, i + CHUNK_SIZE);
    try {
      const calls = chunk.flatMap((address) => [
        { address, abi: ERC20_SUPPLY_ABI, functionName: "decimals" as const },
        { address, abi: ERC20_SUPPLY_ABI, functionName: "totalSupply" as const },
      ]);
      const responses = await inkPublicClient.multicall({
        allowFailure: true,
        contracts: calls,
      });

      for (let idx = 0; idx < chunk.length; idx++) {
        const decRes = responses[idx * 2];
        const supRes = responses[idx * 2 + 1];
        if (
          decRes?.status === "success" &&
          supRes?.status === "success" &&
          typeof decRes.result === "number" &&
          Number.isInteger(decRes.result) &&
          decRes.result >= 0 &&
          decRes.result <= 36 &&
          typeof supRes.result === "bigint" &&
          supRes.result > 0n
        ) {
          const supplyNum = Number(formatUnits(supRes.result, decRes.result));
          if (Number.isFinite(supplyNum) && supplyNum > 0) {
            const low = chunk[idx].toLowerCase();
            const entry = { decimals: decRes.result, supply: supplyNum };
            result.set(low, entry);
            onChainSupplyCache.set(low, { ...entry, at: Date.now() });
          }
        }
      }
    } catch {
      // RPC chunk failure is non-fatal; tokens without supply rely strictly on verified provider MCAP or `—`
    }
  }

  pruneSupplyCache();
  return result;
}

/**
 * Guards against inverted/outlier pools, merges duplicate pools across GeckoTerminal & DexScreener,
 * and preserves provider `marketCap` candidates separately from `fdv` for on-chain supply verification.
 */
function rankAndDeduplicatePools(candidates: CandidateDexPair[]): CandidateDexPair[] {
  const consensusEthUsd = computeConsensusInkEthUsd(candidates);
  const active = filterHiddenDexPairs(candidates).filter(
    (p) =>
      isActiveGraduatedPool(p) &&
      isValidInkPoolOrientationAndPrice({
        baseAddress: p.baseAddress,
        quoteAddress: p.quoteAddress,
        priceUsd: p.priceUsd,
        quotePriceUsd: p._quotePriceUsd,
        consensusEthUsd,
      }),
  );

  // Merge metadata across duplicate pool IDs or canonical base tokens so Uniswap-routed
  // GeckoTerminal pools inherit DexScreener launchpad/social tags (`Hookit`, `Krakt`, `Sentry`, `InkyPump`).
  const mergedByBase = new Map<string, CandidateDexPair>();

  // Sort richest volume/liquidity first so the primary pool wins prices/reserves
  active.sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd);

  for (const pool of active) {
    const baseKey = canonicalBaseKey(pool.baseAddress, pool.baseSymbol);
    const existing = mergedByBase.get(baseKey);
    if (!existing) {
      mergedByBase.set(baseKey, {
        ...pool,
        _providerMarketCaps: pool.marketCapUsd ? [pool.marketCapUsd] : [],
      });
      continue;
    }

    // Preserve more specific launchpad origin tag & venue tag from secondary match
    if ((!existing.sourceTag || existing.sourceTag === "Ink DEX") && pool.sourceTag && pool.sourceTag !== "Ink DEX") {
      existing.sourceTag = pool.sourceTag;
    }
    if (!existing.venueTag && pool.venueTag) {
      existing.venueTag = pool.venueTag;
    } else if (existing.venueTag === "Uniswap" && pool.venueTag === "InkyPump") {
      existing.venueTag = "InkyPump";
    }
    if (!existing.logo && pool.logo) {
      existing.logo = pool.logo;
      existing.logoPadded = pool.logoPadded;
    }
    if (!existing.isNewPool && pool.isNewPool) {
      existing.isNewPool = true;
    }
    if (!existing.isTrending && pool.isTrending) {
      existing.isTrending = true;
    }
    if (!existing.isPinned && pool.isPinned) {
      existing.isPinned = true;
    }

    // Only accept marketCap / FDV from secondary pools whose price agrees within 2x of the primary pool
    const priceRatio =
      existing.priceUsd > 0 && pool.priceUsd > 0
        ? Math.max(existing.priceUsd / pool.priceUsd, pool.priceUsd / existing.priceUsd)
        : Infinity;
    if (priceRatio <= 2) {
      if (pool.marketCapUsd && pool.marketCapUsd > 0) {
        existing._providerMarketCaps = existing._providerMarketCaps ?? [];
        existing._providerMarketCaps.push(pool.marketCapUsd);
        if (!existing.marketCapUsd) {
          existing.marketCapUsd = pool.marketCapUsd;
        }
      }
      if (!existing.fdvUsd && pool.fdvUsd) {
        existing.fdvUsd = pool.fdvUsd;
      }
    }
    if (existing.change5m === undefined && pool.change5m !== undefined) {
      existing.change5m = pool.change5m;
    }
    if (existing.change1h === undefined && pool.change1h !== undefined) {
      existing.change1h = pool.change1h;
    }
    if (existing.change6h === undefined && pool.change6h !== undefined) {
      existing.change6h = pool.change6h;
    }
    if (existing.buys24h === undefined && pool.buys24h !== undefined) {
      existing.buys24h = pool.buys24h;
    }
    if (existing.sells24h === undefined && pool.sells24h !== undefined) {
      existing.sells24h = pool.sells24h;
    }
    if (!existing.txns24h && pool.txns24h) {
      existing.txns24h = pool.txns24h;
    }
    if (!existing.poolCreatedAt && pool.poolCreatedAt) {
      existing.poolCreatedAt = pool.poolCreatedAt;
    }
    if (!existing.baseDecimals && pool.baseDecimals) {
      existing.baseDecimals = pool.baseDecimals;
    }
  }

  const allMerged = Array.from(mergedByBase.values());
  allMerged.sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd);

  const primary = allMerged.slice(0, MAX_PAIRS);
  const includedBases = new Set(primary.map((p) => canonicalBaseKey(p.baseAddress, p.baseSymbol)));

  // Keep any active graduated curated ecosystem / launchpad tokens visible even if ranked past MAX_PAIRS
  for (const pool of allMerged.slice(MAX_PAIRS)) {
    const baseKey = canonicalBaseKey(pool.baseAddress, pool.baseSymbol);
    if (includedBases.has(baseKey)) continue;
    const isPinned =
      CURATED_SEED_BY_ADDR.has(pool.baseAddress.toLowerCase()) ||
      (pool.sourceTag !== undefined && pool.sourceTag !== "Ink DEX") ||
      pool.venueTag === "InkyPump";
    if (isPinned) {
      primary.push(pool);
      includedBases.add(baseKey);
    }
  }

  return primary;
}

/**
 * Verifies every merged pool's `marketCapUsd` against Ink Mainnet RPC `decimals()` + `totalSupply()`,
 * strips internal metadata, and keeps `fdvUsd` strictly separate from `marketCapUsd`.
 */
async function sanitizeRankedPairsWithOnChainSupply(
  ranked: CandidateDexPair[],
): Promise<DexTokenPair[]> {
  const supplyMap = await batchReadOnChainSupplies(ranked.map((p) => p.baseAddress));

  return ranked.map((candidate) => {
    const onChain = candidate.baseAddress
      ? supplyMap.get(candidate.baseAddress.toLowerCase())
      : undefined;

    const sanitizedMcap = sanitizeInkMarketCap({
      baseAddress: candidate.baseAddress,
      priceUsd: candidate.priceUsd,
      liquidityUsd: candidate.liquidityUsd,
      providerMarketCaps: candidate._providerMarketCaps ?? [candidate.marketCapUsd],
      onChainSupply: onChain?.supply,
    });

    const { _quotePriceUsd: _q, _providerMarketCaps: _mc, ...cleanPair } = candidate;
    void _q;
    void _mc;

    return {
      ...cleanPair,
      baseDecimals: cleanPair.baseDecimals ?? onChain?.decimals,
      marketCapUsd: sanitizedMcap,
      // Keep provider FDV strictly separate from MCAP (never copied into marketCapUsd)
      fdvUsd:
        cleanPair.fdvUsd !== undefined &&
        Number.isFinite(cleanPair.fdvUsd) &&
        cleanPair.fdvUsd > 0
          ? cleanPair.fdvUsd
          : undefined,
    };
  });
}

async function fetchFromGeckoTerminal(): Promise<CandidateDexPair[]> {
  const headers = {
    Accept: "application/json;version=20230203",
    "User-Agent": "InktusTerminal/1.0",
  };

  const payloads = await Promise.all(
    GECKO_POOL_ENDPOINTS.map((url) => fetchJsonWithTimeout<GeckoPoolsPayload>(url, headers)),
  );

  const tokensById = new Map<string, GeckoIncludedItem["attributes"]>();
  const dexById = new Map<string, string>();
  const rawPools: Array<{ pool: GeckoPoolItem; fromNewFeed: boolean; fromTrendingFeed: boolean }> = [];

  payloads.forEach((payload, endpointIdx) => {
    if (!payload) return;
    const isFromNewEndpoint = GECKO_POOL_ENDPOINTS[endpointIdx].includes("/new_pools");
    const isFromTrendingEndpoint = GECKO_POOL_ENDPOINTS[endpointIdx].includes("/trending_pools");
    for (const item of payload.included ?? []) {
      if (item.type === "token" && item.attributes) {
        tokensById.set(item.id, item.attributes);
      } else if (item.type === "dex" && item.attributes?.name) {
        dexById.set(item.id, item.attributes.name);
      }
    }
    if (Array.isArray(payload.data)) {
      for (const pool of payload.data) {
        rawPools.push({
          pool,
          fromNewFeed: isFromNewEndpoint,
          fromTrendingFeed: isFromTrendingEndpoint,
        });
      }
    }
  });

  if (rawPools.length === 0) return [];

  const seenPoolIds = new Set<string>();
  const candidates: CandidateDexPair[] = [];
  const nowMs = Date.now();

  for (const { pool, fromNewFeed, fromTrendingFeed } of rawPools) {
    const attrs = pool.attributes;
    const poolIdent = normalizePoolIdOrAddress(attrs?.address);
    if (!attrs || !poolIdent) continue;
    const pairAddress = poolIdent.id;
    const pairKey = pairAddress.toLowerCase();
    if (seenPoolIds.has(pairKey)) continue;

    const priceUsd = toNum(attrs.base_token_price_usd);
    const liquidityUsd = toNum(attrs.reserve_in_usd);
    const volume24hUsd = toNum(attrs.volume_usd?.h24);

    const baseId = pool.relationships?.base_token?.data?.id ?? "";
    const quoteId = pool.relationships?.quote_token?.data?.id ?? "";
    const dexId = pool.relationships?.dex?.data?.id ?? "";

    const baseMeta = tokensById.get(baseId);
    const quoteMeta = tokensById.get(quoteId);
    const rawNameParts = cleanText(attrs.name, 96)
      .split("/")
      .map((s) => s.trim());

    const baseSymbol = normalizeDisplaySymbol(baseMeta?.symbol || rawNameParts[0] || "");
    const quoteSymbol = normalizeDisplaySymbol(quoteMeta?.symbol || rawNameParts[1] || "USDC");
    if (!baseSymbol || !quoteSymbol) continue;

    const baseAddress = normalizeEvmAddress(baseMeta?.address || baseId.replace(/^ink_/i, ""));
    const isOfficial = isOfficialToken(baseAddress);
    if (priceUsd <= 0 || (!isOfficial && liquidityUsd < MIN_LIQUIDITY_USD) || (isOfficial && liquidityUsd <= 0)) {
      continue;
    }
    const quoteAddress = normalizeEvmAddress(quoteMeta?.address || quoteId.replace(/^ink_/i, ""));
    const rawDexName = dexById.get(dexId) || dexId;
    const dexName = cleanText(formatDexName(rawDexName), 32);
    const dexUrl = `https://www.geckoterminal.com/ink/pools/${pairKey}`;
    const tagHints = {
      dexId,
      dexName: rawDexName,
      dexUrl,
      baseAddress,
      quoteAddress,
      baseSymbol,
      baseName: baseMeta?.name,
    };
    const seedHint = CURATED_SEED_BY_ADDR.get(baseAddress.toLowerCase());
    const detectedSource = detectDexSourceTag(tagHints);
    const sourceTag =
      detectedSource !== "Ink DEX" ? detectedSource : (seedHint?.sourceTagHint ?? detectedSource);
    const venueTag = detectDexVenueTag(tagHints) ?? seedHint?.venueTagHint;
    const logoMeta = resolveDexSymbolLogo(baseSymbol, baseMeta?.image_url, baseAddress);
    const rawBuys = toOptNum(attrs.transactions?.h24?.buys);
    const rawSells = toOptNum(attrs.transactions?.h24?.sells);
    const buys = rawBuys !== undefined ? Math.max(0, Math.floor(rawBuys)) : undefined;
    const sells = rawSells !== undefined ? Math.max(0, Math.floor(rawSells)) : undefined;
    const createdTs = attrs.pool_created_at ? Date.parse(attrs.pool_created_at) : NaN;
    const isNewPool =
      fromNewFeed || (Number.isFinite(createdTs) && nowMs - createdTs <= NEW_POOL_MAX_AGE_MS);

    seenPoolIds.add(pairKey);
    candidates.push({
      id: `dex-${pairKey}`,
      pair: `${baseSymbol} / ${quoteSymbol}`,
      baseSymbol,
      quoteSymbol,
      baseName: cleanText(baseMeta?.name, 64) || baseSymbol,
      baseAddress,
      quoteAddress,
      pairAddress,
      dexName,
      sourceTag,
      venueTag,
      baseDecimals: typeof baseMeta?.decimals === "number" ? baseMeta.decimals : undefined,
      isNewPool,
      poolCreatedAt: Number.isFinite(createdTs) ? new Date(createdTs).toISOString() : undefined,
      priceUsd,
      change5m: toOptNum(attrs.price_change_percentage?.m5),
      change1h: toOptNum(attrs.price_change_percentage?.h1),
      change6h: toOptNum(attrs.price_change_percentage?.h6),
      change24h: toNum(attrs.price_change_percentage?.h24),
      volume24hUsd,
      liquidityUsd,
      marketCapUsd: toNum(attrs.market_cap_usd) || toNum(baseMeta?.market_cap_usd) || undefined,
      fdvUsd: toNum(attrs.fdv_usd) || toNum(baseMeta?.fdv_usd) || undefined,
      buys24h: buys,
      sells24h: sells,
      txns24h: buys !== undefined || sells !== undefined ? (buys ?? 0) + (sells ?? 0) : undefined,
      isTrending: fromTrendingFeed || undefined,
      isPinned: Boolean(seedHint) || undefined,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: buildExplorerUrl(pairAddress, poolIdent.isPoolId, baseAddress, quoteAddress),
      dexUrl,
      source: "geckoterminal",
      _quotePriceUsd: toOptNum(attrs.quote_token_price_usd),
    });
  }

  return candidates;
}

function normalizeDexScreenerPairs(payload: DexScreenerPair[] | null | undefined): CandidateDexPair[] {
  if (!Array.isArray(payload) || payload.length === 0) return [];

  const seenPoolIds = new Set<string>();
  const candidates: CandidateDexPair[] = [];
  const nowMs = Date.now();

  for (const item of payload) {
    if (item.chainId?.toLowerCase() !== "ink") continue;
    if (isBondingCurveVenue(item.dexId, item.labels)) continue;
    const poolIdent = normalizePoolIdOrAddress(item.pairAddress);
    if (!poolIdent) continue;
    const pairAddress = poolIdent.id;
    const pairKey = pairAddress.toLowerCase();
    if (seenPoolIds.has(pairKey)) continue;

    const priceUsd = toNum(item.priceUsd);
    const priceNative = toNum(item.priceNative);
    const impliedQuotePriceUsd =
      priceUsd > 0 && priceNative > 0 && Number.isFinite(priceUsd / priceNative)
        ? priceUsd / priceNative
        : undefined;
    const liquidityUsd = toNum(item.liquidity?.usd);
    const volume24hUsd = toNum(item.volume?.h24);
    const baseSymbol = normalizeDisplaySymbol(item.baseToken?.symbol || "");
    const quoteSymbol = normalizeDisplaySymbol(item.quoteToken?.symbol || "");
    const baseAddress = normalizeEvmAddress(item.baseToken?.address);
    const isOfficial = isOfficialToken(baseAddress);
    if (
      priceUsd <= 0 ||
      !baseSymbol ||
      !quoteSymbol ||
      (!isOfficial && liquidityUsd < MIN_LIQUIDITY_USD) ||
      (isOfficial && liquidityUsd <= 0)
    ) {
      continue;
    }

    const quoteAddress = normalizeEvmAddress(item.quoteToken?.address);
    const dexName = cleanText(formatDexName(item.dexId || "Ink DEX"), 32);
    const dexUrl = safeHttpsUrl(item.url);
    const tagHints = {
      dexId: item.dexId,
      dexName,
      labels: item.labels,
      websites: extractDsWebsites(item),
      socials: extractDsSocials(item),
      dexUrl,
      baseAddress,
      quoteAddress,
      baseSymbol,
      baseName: item.baseToken?.name,
    };
    const seedHint = CURATED_SEED_BY_ADDR.get(baseAddress.toLowerCase());
    const detectedSource = detectDexSourceTag(tagHints);
    const sourceTag =
      detectedSource !== "Ink DEX" ? detectedSource : (seedHint?.sourceTagHint ?? detectedSource);
    const venueTag = detectDexVenueTag(tagHints) ?? seedHint?.venueTagHint;
    const logoMeta = resolveDexSymbolLogo(baseSymbol, item.info?.imageUrl, baseAddress);
    const rawBuys = toOptNum(item.txns?.h24?.buys);
    const rawSells = toOptNum(item.txns?.h24?.sells);
    const buys = rawBuys !== undefined ? Math.max(0, Math.floor(rawBuys)) : undefined;
    const sells = rawSells !== undefined ? Math.max(0, Math.floor(rawSells)) : undefined;
    const createdMs =
      typeof item.pairCreatedAt === "number" && Number.isFinite(item.pairCreatedAt)
        ? item.pairCreatedAt
        : NaN;
    const isNewPool = Number.isFinite(createdMs) && nowMs - createdMs <= NEW_POOL_MAX_AGE_MS;

    seenPoolIds.add(pairKey);
    candidates.push({
      id: `dex-${pairKey}`,
      pair: `${baseSymbol} / ${quoteSymbol}`,
      baseSymbol,
      quoteSymbol,
      baseName: cleanText(item.baseToken?.name, 64) || baseSymbol,
      baseAddress,
      quoteAddress,
      pairAddress,
      dexName,
      sourceTag,
      venueTag,
      isNewPool,
      poolCreatedAt: Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : undefined,
      priceUsd,
      change5m: toOptNum(item.priceChange?.m5),
      change1h: toOptNum(item.priceChange?.h1),
      change6h: toOptNum(item.priceChange?.h6),
      change24h: toNum(item.priceChange?.h24),
      volume24hUsd,
      liquidityUsd,
      marketCapUsd: toNum(item.marketCap) || undefined,
      fdvUsd: toNum(item.fdv) || undefined,
      buys24h: buys,
      sells24h: sells,
      txns24h: buys !== undefined || sells !== undefined ? (buys ?? 0) + (sells ?? 0) : undefined,
      isPinned: Boolean(seedHint) || undefined,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: buildExplorerUrl(pairAddress, poolIdent.isPoolId, baseAddress, quoteAddress),
      dexUrl,
      source: "dexscreener",
      _quotePriceUsd: impliedQuotePriceUsd,
    });
  }

  return candidates;
}

async function fetchFromDexScreener(tokenAddresses: string[] = INK_SEED_TOKENS): Promise<CandidateDexPair[]> {
  if (tokenAddresses.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < tokenAddresses.length; i += 30) {
    chunks.push(tokenAddresses.slice(i, i + 30));
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      fetchJsonWithTimeout<DexScreenerPair[]>(
        `https://api.dexscreener.com/tokens/v1/ink/${chunk.join(",")}`,
        { Accept: "application/json", "User-Agent": "InktusTerminal/1.0" },
      ),
    ),
  );
  return normalizeDexScreenerPairs(results.flatMap((r) => (Array.isArray(r) ? r : [])));
}

async function fetchDexScreenerInkSearches(queries: readonly string[]): Promise<CandidateDexPair[]> {
  if (queries.length === 0) return [];
  const payloads = await Promise.all(
    queries.map((q) =>
      fetchJsonWithTimeout<DexScreenerSearchPayload>(
        `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`,
        { Accept: "application/json", "User-Agent": "InktusTerminal/1.0" },
      ),
    ),
  );
  const inkOnly = payloads.flatMap((p) =>
    Array.isArray(p?.pairs) ? p.pairs.filter((item) => item.chainId?.toLowerCase() === "ink") : [],
  );
  return normalizeDexScreenerPairs(inkOnly);
}

/** Reads on-chain ERC-20 metadata (`name`, `symbol`, `decimals`, `totalSupply`) directly from Ink Mainnet (57073) RPC. */
async function readOnChainErc20Metadata(
  address: Address,
): Promise<{ name: string; symbol: string; decimals: number; totalSupply?: number } | null> {
  try {
    const code = await inkPublicClient.getCode({ address });
    if (!code || code === "0x") return null;

    const [nameRes, symbolRes, decRes, supRes] = await inkPublicClient.multicall({
      allowFailure: true,
      contracts: [
        { address, abi: ERC20_META_ABI, functionName: "name" },
        { address, abi: ERC20_META_ABI, functionName: "symbol" },
        { address, abi: ERC20_META_ABI, functionName: "decimals" },
        { address, abi: ERC20_META_ABI, functionName: "totalSupply" },
      ],
    });

    const decimals =
      decRes.status === "success" && typeof decRes.result === "number" && Number.isInteger(decRes.result)
        ? decRes.result
        : null;
    const symbol =
      symbolRes.status === "success" && typeof symbolRes.result === "string"
        ? normalizeDisplaySymbol(symbolRes.result)
        : "";
    const name =
      nameRes.status === "success" && typeof nameRes.result === "string"
        ? cleanText(nameRes.result, 64)
        : "";
    let totalSupply: number | undefined;
    if (
      decimals !== null &&
      decimals >= 0 &&
      decimals <= 36 &&
      supRes.status === "success" &&
      typeof supRes.result === "bigint" &&
      supRes.result > 0n
    ) {
      const parsed = Number(formatUnits(supRes.result, decimals));
      if (Number.isFinite(parsed) && parsed > 0) {
        totalSupply = parsed;
        onChainSupplyCache.set(address.toLowerCase(), { decimals, supply: parsed, at: Date.now() });
        pruneSupplyCache();
      }
    }

    if (decimals === null || (!symbol && !name)) return null;

    return {
      name: name || symbol,
      symbol: symbol || name.slice(0, 12).toUpperCase(),
      decimals,
      totalSupply,
    };
  } catch {
    return null;
  }
}

/**
 * Looks up any specific Ink Mainnet (57073) ERC-20 contract address:
 * 1. DexScreener + GeckoTerminal for live price, 24h change, volume, liquidity, logo, & DEX pool.
 * 2. On-chain Ink Mainnet RPC ERC-20 metadata (`name`, `symbol`, `decimals`) for exact decimals or unindexed fallback.
 */
async function handleAddressLookup(rawAddr: string): Promise<NextResponse> {
  if (!isAddress(rawAddr)) {
    return NextResponse.json(
      { error: "Enter a valid 0x EVM token contract address." },
      { status: 400 },
    );
  }

  const checksumAddr = getAddress(rawAddr);
  const addrLower = checksumAddr.toLowerCase();

  if (addrLower === ZERO_ADDRESS) {
    return NextResponse.json(
      { error: "Native ETH is already available in the core token list." },
      { status: 400 },
    );
  }

  if (isHiddenToken(addrLower)) {
    return NextResponse.json(
      { error: "This token is not available on Inktus." },
      { status: 404 },
    );
  }

  const hit = addressCache.get(addrLower);
  if (hit && Date.now() - hit.at < ADDRESS_CACHE_TTL_MS) {
    return NextResponse.json(hit.data, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  }

  // Query DexScreener + Ink RPC first (avoids burning GeckoTerminal quota on every address lookup;
  // only fall back to GeckoTerminal when DexScreener lacks a valid graduated Ink pool).
  const [dsRes, rpcMeta] = await Promise.all([
    fetchJsonWithTimeout<DexScreenerPair[]>(
      `https://api.dexscreener.com/tokens/v1/ink/${checksumAddr}`,
      { Accept: "application/json", "User-Agent": "InktusTerminal/1.0" },
    ),
    readOnChainErc20Metadata(checksumAddr),
  ]);

  // 1. Check DexScreener Ink pairs (strictly chainId === "ink")
  const inkDsPairs = Array.isArray(dsRes)
    ? dsRes.filter(
        (p) =>
          p.chainId?.toLowerCase() === "ink" &&
          (p.baseToken?.address?.toLowerCase() === addrLower ||
            p.quoteToken?.address?.toLowerCase() === addrLower),
      )
    : [];

  // Rank graduated pools where queried token is baseToken first, then highest liquidity
  const graduatedDsPairs = inkDsPairs
    .filter(
      (p) =>
        !isBondingCurveVenue(p.dexId, p.labels) &&
        toNum(p.liquidity?.usd) >= MIN_GRADUATED_LOOKUP_LIQ_USD &&
        toNum(p.priceUsd) > 0,
    )
    .sort((a, b) => {
      const aIsBase = a.baseToken?.address?.toLowerCase() === addrLower ? 1 : 0;
      const bIsBase = b.baseToken?.address?.toLowerCase() === addrLower ? 1 : 0;
      if (aIsBase !== bIsBase) return bIsBase - aIsBase;
      return toNum(b.liquidity?.usd) - toNum(a.liquidity?.usd) || toNum(b.volume?.h24) - toNum(a.volume?.h24);
    });

  const bestDs = graduatedDsPairs[0];
  const needsGtLookup = !bestDs || !normalizePoolIdOrAddress(bestDs.pairAddress);
  const gtRes = needsGtLookup
    ? await fetchJsonWithTimeout<GeckoTokenDetailPayload>(
        `https://api.geckoterminal.com/api/v2/networks/ink/tokens/${checksumAddr}?include=top_pools`,
        { Accept: "application/json;version=20230203", "User-Agent": "InktusTerminal/1.0" },
      )
    : null;
  if (bestDs) {
    const isBase = bestDs.baseToken?.address?.toLowerCase() === addrLower;
    const tokenSide = isBase ? bestDs.baseToken : bestDs.quoteToken;
    const counterSide = isBase ? bestDs.quoteToken : bestDs.baseToken;
    const gtBackupPool = (gtRes?.included ?? [])
      .filter((item) => item.type === "pool")
      .sort((a, b) => toNum(b.attributes?.reserve_in_usd) - toNum(a.attributes?.reserve_in_usd))[0];
    const poolIdent =
      normalizePoolIdOrAddress(bestDs.pairAddress) ??
      normalizePoolIdOrAddress(gtBackupPool?.attributes?.address);
    const pairAddress = poolIdent?.id ?? "";
    const pairKeyForId = (pairAddress || checksumAddr).toLowerCase();
    const symbol = normalizeDisplaySymbol(tokenSide?.symbol || rpcMeta?.symbol || "TOKEN");
    const name = cleanText(tokenSide?.name, 64) || rpcMeta?.name || symbol;
    const quoteSymbol = normalizeDisplaySymbol(counterSide?.symbol || "USDC");
    const quoteAddress = normalizeEvmAddress(counterSide?.address) || "0x2D270e6886d130D724215A266106e6832161EAEd";

    if (isHiddenToken({ address: checksumAddr, name, symbol })) {
      return NextResponse.json({ error: "This token is not available on Inktus." }, { status: 404 });
    }

    const rawPriceUsd = isBase ? toNum(bestDs.priceUsd) : 0;
    const rawPriceNative = isBase ? toNum(bestDs.priceNative) : 0;
    const impliedQuotePriceUsd =
      rawPriceUsd > 0 && rawPriceNative > 0 && Number.isFinite(rawPriceUsd / rawPriceNative)
        ? rawPriceUsd / rawPriceNative
        : undefined;
    const priceValid =
      isBase &&
      rawPriceUsd > 0 &&
      isValidInkPoolOrientationAndPrice({
        baseAddress: checksumAddr,
        quoteAddress,
        priceUsd: rawPriceUsd,
        quotePriceUsd: impliedQuotePriceUsd,
      });
    const priceUsd = priceValid ? rawPriceUsd : null;
    const liquidityUsd = toNum(bestDs.liquidity?.usd);
    const volume24hUsd = toNum(bestDs.volume?.h24);
    const sanitizedMcap =
      priceUsd !== null
        ? sanitizeInkMarketCap({
            baseAddress: checksumAddr,
            priceUsd,
            liquidityUsd,
            providerMarketCaps: [toNum(bestDs.marketCap) || undefined],
            onChainSupply: rpcMeta?.totalSupply,
          })
        : undefined;
    const fdvUsd = priceValid ? toNum(bestDs.fdv) || undefined : undefined;
    const change5m = priceValid ? toOptNum(bestDs.priceChange?.m5) : undefined;
    const change1h = priceValid ? toOptNum(bestDs.priceChange?.h1) : undefined;
    const change6h = priceValid ? toOptNum(bestDs.priceChange?.h6) : undefined;
    const change24h = priceValid ? toNum(bestDs.priceChange?.h24) : null;
    const dsBuys = toOptNum(bestDs.txns?.h24?.buys);
    const dsSells = toOptNum(bestDs.txns?.h24?.sells);
    const buys24h = dsBuys !== undefined ? Math.max(0, Math.floor(dsBuys)) : undefined;
    const sells24h = dsSells !== undefined ? Math.max(0, Math.floor(dsSells)) : undefined;
    const dexName = cleanText(formatDexName(bestDs.dexId || "Ink DEX"), 32);
    const dexUrl = safeHttpsUrl(bestDs.url);
    const dsTagHints = {
      dexId: bestDs.dexId,
      dexName,
      labels: bestDs.labels,
      websites: extractDsWebsites(bestDs),
      socials: extractDsSocials(bestDs),
      dexUrl,
      baseAddress: checksumAddr,
      quoteAddress,
      baseSymbol: symbol,
      baseName: name,
    };
    const seedHint = CURATED_SEED_BY_ADDR.get(addrLower);
    const detectedSource = detectDexSourceTag(dsTagHints);
    const sourceTag =
      detectedSource !== "Ink DEX" ? detectedSource : (seedHint?.sourceTagHint ?? detectedSource);
    const venueTag = detectDexVenueTag(dsTagHints) ?? seedHint?.venueTagHint;
    const logoMeta = resolveDexSymbolLogo(symbol, bestDs.info?.imageUrl, checksumAddr);
    const decimals = rpcMeta?.decimals ?? 18;
    const explorerUrl = `https://explorer.inkonchain.com/address/${checksumAddr}`;

    const pair: DexTokenPair = {
      id: `dex-${pairKeyForId}`,
      pair: `${symbol} / ${quoteSymbol}`,
      baseSymbol: symbol,
      quoteSymbol,
      baseName: name,
      baseAddress: checksumAddr,
      quoteAddress,
      pairAddress,
      dexName,
      sourceTag,
      venueTag,
      baseDecimals: decimals,
      priceUsd: priceUsd ?? 0,
      change5m,
      change1h,
      change6h,
      change24h: change24h ?? 0,
      volume24hUsd,
      liquidityUsd,
      marketCapUsd: sanitizedMcap,
      fdvUsd,
      buys24h,
      sells24h,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: buildExplorerUrl(
        pairAddress || checksumAddr,
        poolIdent?.isPoolId ?? false,
        checksumAddr,
        quoteAddress,
      ),
      dexUrl,
      source: "dexscreener",
    };

    const result: TokenLookupResult = {
      chain: "ink",
      chainId: 57073,
      address: checksumAddr,
      name,
      symbol,
      decimals,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      sourceTag,
      venueTag,
      hasDexPool: true,
      graduated: true,
      priceUsd,
      change5m: change5m ?? null,
      change1h: change1h ?? null,
      change6h: change6h ?? null,
      change24h,
      volume24hUsd,
      liquidityUsd,
      marketCapUsd: sanitizedMcap,
      fdvUsd,
      buys24h,
      sells24h,
      dexName,
      pairAddress: pairAddress || undefined,
      quoteAddress,
      quoteSymbol,
      explorerUrl,
      dexUrl,
      pair,
      source: "dexscreener",
    };

    pruneAddressCache();
    addressCache.set(addrLower, { data: result, at: Date.now() });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  }

  // 2. Check GeckoTerminal token detail + top_pools
  const gtTokenAttrs = gtRes?.data?.attributes;
  if (gtTokenAttrs) {
    const symbol = normalizeDisplaySymbol(gtTokenAttrs.symbol || rpcMeta?.symbol || "TOKEN");
    const name = cleanText(gtTokenAttrs.name, 64) || rpcMeta?.name || symbol;

    if (isHiddenToken({ address: checksumAddr, name, symbol })) {
      return NextResponse.json({ error: "This token is not available on Inktus." }, { status: 404 });
    }

    const decimals =
      rpcMeta?.decimals ??
      (typeof gtTokenAttrs.decimals === "number" ? gtTokenAttrs.decimals : 18);
    const topPools = (gtRes?.included ?? []).filter((item) => item.type === "pool");
    const bestPool = topPools
      .filter((p) => toNum(p.attributes?.reserve_in_usd) >= MIN_GRADUATED_LOOKUP_LIQ_USD)
      .sort((a, b) => {
        const aIsBase = a.relationships?.base_token?.data?.id?.toLowerCase() === `ink_${addrLower}` ? 1 : 0;
        const bIsBase = b.relationships?.base_token?.data?.id?.toLowerCase() === `ink_${addrLower}` ? 1 : 0;
        if (aIsBase !== bIsBase) return bIsBase - aIsBase;
        return toNum(b.attributes?.reserve_in_usd) - toNum(a.attributes?.reserve_in_usd);
      })[0];

    const poolMatchesBase =
      bestPool?.relationships?.base_token?.data?.id?.toLowerCase() === `ink_${addrLower}`;
    const liquidityUsd = bestPool
      ? toNum(bestPool.attributes?.reserve_in_usd)
      : toNum(gtTokenAttrs.total_reserve_in_usd);
    const rawQuoteId = bestPool?.relationships?.quote_token?.data?.id ?? "";
    const quoteAddress =
      normalizeEvmAddress(rawQuoteId.replace(/^ink_/i, "")) ||
      "0x2D270e6886d130D724215A266106e6832161EAEd";
    const candidatePriceUsd = poolMatchesBase
      ? toNum(bestPool?.attributes?.base_token_price_usd) || toNum(gtTokenAttrs.price_usd)
      : toNum(gtTokenAttrs.price_usd);
    const priceValid =
      candidatePriceUsd > 0 &&
      isValidInkPoolOrientationAndPrice({
        baseAddress: checksumAddr,
        quoteAddress: poolMatchesBase ? quoteAddress : undefined,
        priceUsd: candidatePriceUsd,
        quotePriceUsd: poolMatchesBase ? toOptNum(bestPool?.attributes?.quote_token_price_usd) : undefined,
      });
    const priceUsd = priceValid ? candidatePriceUsd : 0;
    const sanitizedGtMcap =
      priceUsd > 0
        ? sanitizeInkMarketCap({
            baseAddress: checksumAddr,
            priceUsd,
            liquidityUsd,
            providerMarketCaps: [
              toNum(gtTokenAttrs.market_cap_usd) || undefined,
              poolMatchesBase ? toNum(bestPool?.attributes?.market_cap_usd) || undefined : undefined,
            ],
            onChainSupply: rpcMeta?.totalSupply,
          })
        : undefined;
    const gtFdvUsd = priceUsd > 0 ? toNum(gtTokenAttrs.fdv_usd) || undefined : undefined;
    const volume24hUsd = toNum(bestPool?.attributes?.volume_usd?.h24) || toNum(gtTokenAttrs.volume_usd?.h24);
    const change5m = poolMatchesBase ? toOptNum(bestPool?.attributes?.price_change_percentage?.m5) : undefined;
    const change1h = poolMatchesBase ? toOptNum(bestPool?.attributes?.price_change_percentage?.h1) : undefined;
    const change6h = poolMatchesBase ? toOptNum(bestPool?.attributes?.price_change_percentage?.h6) : undefined;
    const change24h = poolMatchesBase ? toNum(bestPool?.attributes?.price_change_percentage?.h24) : 0;
    const gtBuys = toOptNum(bestPool?.attributes?.transactions?.h24?.buys);
    const gtSells = toOptNum(bestPool?.attributes?.transactions?.h24?.sells);
    const buys24h = gtBuys !== undefined ? Math.max(0, Math.floor(gtBuys)) : undefined;
    const sells24h = gtSells !== undefined ? Math.max(0, Math.floor(gtSells)) : undefined;
    const poolIdent = normalizePoolIdOrAddress(bestPool?.attributes?.address);
    const hasDexPool = Boolean(bestPool && poolIdent && liquidityUsd >= MIN_GRADUATED_LOOKUP_LIQ_USD && priceUsd > 0);
    const pairAddress = poolIdent?.id ?? "";
    const rawDexId = bestPool?.relationships?.dex?.data?.id ?? "";
    const dexName = cleanText(formatDexName(rawDexId || "Ink DEX"), 32);
    const dexUrl = hasDexPool && pairAddress
      ? `https://www.geckoterminal.com/ink/pools/${pairAddress.toLowerCase()}`
      : `https://www.geckoterminal.com/ink/tokens/${addrLower}`;
    const gtTagHints = {
      dexId: rawDexId,
      dexName,
      dexUrl,
      baseAddress: checksumAddr,
      baseSymbol: symbol,
      baseName: name,
    };
    const seedHint = CURATED_SEED_BY_ADDR.get(addrLower);
    const detectedSource = detectDexSourceTag(gtTagHints);
    const sourceTag =
      detectedSource !== "Ink DEX" ? detectedSource : (seedHint?.sourceTagHint ?? detectedSource);
    const venueTag = detectDexVenueTag(gtTagHints) ?? seedHint?.venueTagHint;
    const logoMeta = resolveDexSymbolLogo(symbol, gtTokenAttrs.image_url, checksumAddr);
    const rawParts = cleanText(bestPool?.attributes?.name, 96)
      .split("/")
      .map((s) => s.trim());
    const quoteSymbol = normalizeDisplaySymbol(rawParts[1] || "USDC");

    const pair: DexTokenPair | undefined = hasDexPool
      ? {
          id: `dex-${pairAddress.toLowerCase()}`,
          pair: `${symbol} / ${quoteSymbol}`,
          baseSymbol: symbol,
          quoteSymbol,
          baseName: name,
          baseAddress: checksumAddr,
          quoteAddress,
          pairAddress,
          dexName,
          sourceTag,
          venueTag,
          baseDecimals: decimals,
          priceUsd,
          change5m,
          change1h,
          change6h,
          change24h,
          volume24hUsd,
          liquidityUsd,
          marketCapUsd: sanitizedGtMcap,
          fdvUsd: gtFdvUsd,
          buys24h,
          sells24h,
          logo: logoMeta.logo,
          logoPadded: logoMeta.padded,
          explorerUrl: buildExplorerUrl(pairAddress, poolIdent?.isPoolId ?? false, checksumAddr, quoteAddress),
          dexUrl,
          source: "geckoterminal",
        }
      : undefined;

    const result: TokenLookupResult = {
      chain: "ink",
      chainId: 57073,
      address: checksumAddr,
      name,
      symbol,
      decimals,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      sourceTag,
      venueTag,
      hasDexPool,
      graduated: hasDexPool,
      priceUsd: priceUsd > 0 ? priceUsd : null,
      change5m: hasDexPool ? (change5m ?? null) : null,
      change1h: hasDexPool ? (change1h ?? null) : null,
      change6h: hasDexPool ? (change6h ?? null) : null,
      change24h: hasDexPool ? change24h : null,
      volume24hUsd: volume24hUsd > 0 ? volume24hUsd : null,
      liquidityUsd: liquidityUsd > 0 ? liquidityUsd : null,
      marketCapUsd: sanitizedGtMcap,
      fdvUsd: gtFdvUsd,
      buys24h: hasDexPool ? buys24h : undefined,
      sells24h: hasDexPool ? sells24h : undefined,
      dexName: hasDexPool ? dexName : undefined,
      pairAddress: hasDexPool ? pairAddress : undefined,
      quoteAddress: hasDexPool ? quoteAddress : undefined,
      quoteSymbol: hasDexPool ? quoteSymbol : undefined,
      explorerUrl: `https://explorer.inkonchain.com/address/${checksumAddr}`,
      dexUrl,
      pair,
      source: "geckoterminal",
    };

    pruneAddressCache();
    addressCache.set(addrLower, { data: result, at: Date.now() });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  }

  // 3. Fallback: Direct Ink Mainnet (57073) RPC ERC-20 metadata (handles ungraduated / bonding-curve tokens)
  if (rpcMeta) {
    if (isHiddenToken({ address: checksumAddr, name: rpcMeta.name, symbol: rpcMeta.symbol })) {
      return NextResponse.json({ error: "This token is not available on Inktus." }, { status: 404 });
    }

    // Check if an ungraduated DexScreener entry exists solely to detect origin tag (e.g. Hookit/Krakt)
    const ungradDs = inkDsPairs[0];
    const rpcTagHints = {
      dexId: ungradDs?.dexId,
      labels: ungradDs?.labels,
      websites: extractDsWebsites(ungradDs),
      socials: extractDsSocials(ungradDs),
      dexUrl: safeHttpsUrl(ungradDs?.url),
      baseAddress: checksumAddr,
      baseSymbol: rpcMeta.symbol,
      baseName: rpcMeta.name,
    };
    const seedHint = CURATED_SEED_BY_ADDR.get(addrLower);
    const detectedSource = detectDexSourceTag(rpcTagHints);
    const sourceTag =
      detectedSource !== "Ink DEX" ? detectedSource : (seedHint?.sourceTagHint ?? detectedSource);
    const venueTag = detectDexVenueTag(rpcTagHints) ?? seedHint?.venueTagHint;
    const logoMeta = resolveDexSymbolLogo(rpcMeta.symbol, ungradDs?.info?.imageUrl, checksumAddr);

    const result: TokenLookupResult = {
      chain: "ink",
      chainId: 57073,
      address: checksumAddr,
      name: rpcMeta.name,
      symbol: rpcMeta.symbol,
      decimals: rpcMeta.decimals,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      sourceTag,
      venueTag,
      hasDexPool: false,
      graduated: false,
      priceUsd: null,
      change24h: null,
      volume24hUsd: null,
      liquidityUsd: null,
      explorerUrl: `https://explorer.inkonchain.com/address/${checksumAddr}`,
      source: "rpc",
    };

    pruneAddressCache();
    addressCache.set(addrLower, { data: result, at: Date.now() });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  }

  return NextResponse.json(
    { error: "No ERC-20 token contract found at this address on Ink Mainnet (57073)." },
    { status: 404 },
  );
}

export async function GET(req: NextRequest) {
  const rawAddress = req.nextUrl.searchParams.get("address")?.trim();
  if (rawAddress) {
    return handleAddressLookup(rawAddress);
  }

  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const now = Date.now();
  const cacheAge = now - cachedAt;

  // Enforce 90s TTL normally and a 20s cooldown on `?refresh=1` to protect upstream rate limits
  if (
    cachedResponse &&
    (cacheAge < MIN_REFRESH_COOLDOWN_MS || (!forceRefresh && cacheAge < CACHE_TTL_MS))
  ) {
    return NextResponse.json(cachedResponse, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
    });
  }

  // Deduplicate concurrent cold-start discovery fetches so parallel clients never double-burst GeckoTerminal
  if (!feedInFlight) {
    feedInFlight = (async (): Promise<DexTokensResponse> => {
      const fetchTime = Date.now();
      const [geckoPairs, dsSeedPairs, dsSearchPairs] = await Promise.all([
        fetchFromGeckoTerminal(),
        fetchFromDexScreener(INK_SEED_TOKENS),
        fetchDexScreenerInkSearches(DEXSCREENER_INK_SEARCH_QUERIES),
      ]);

      // Cross-enrich GeckoTerminal pools not yet seen in DexScreener so Uniswap-routed Hookit/Krakt/
      // Sentry/InkyPump tokens inherit DexScreener websites, socials, labels, and venue tags.
      const knownDsBaseAddrs = new Set(
        [...dsSeedPairs, ...dsSearchPairs].map((p) => p.baseAddress.toLowerCase()),
      );
      const geckoAddrsToEnrich = Array.from(
        new Set(
          geckoPairs
            .filter((p) => isActiveGraduatedPool(p) && isAddress(p.baseAddress))
            .map((p) => p.baseAddress)
            .filter((a) => !knownDsBaseAddrs.has(a.toLowerCase())),
        ),
      ).slice(0, 30);

      const dsEnrichedPairs =
        geckoAddrsToEnrich.length > 0 ? await fetchFromDexScreener(geckoAddrsToEnrich) : [];

      const combined = [...geckoPairs, ...dsSeedPairs, ...dsSearchPairs, ...dsEnrichedPairs];
      const ranked = rankAndDeduplicatePools(combined);
      const pairs = await sanitizeRankedPairsWithOnChainSupply(ranked);
      const source: DexTokensResponse["source"] =
        geckoPairs.length > 0 ? "geckoterminal" : "dexscreener";

      if (pairs.length > 0) {
        const response: DexTokensResponse = {
          chain: "ink",
          chainId: 57073,
          source,
          stale: false,
          updatedAt: fetchTime,
          pairs,
        };
        cachedResponse = response;
        cachedAt = fetchTime;
        return response;
      }

      if (cachedResponse && fetchTime - cachedAt < STALE_MAX_MS) {
        return { ...cachedResponse, stale: true };
      }

      return {
        chain: "ink",
        chainId: 57073,
        source: "fallback",
        stale: true,
        updatedAt: fetchTime,
        pairs: FALLBACK_INK_DEX_PAIRS,
      };
    })().finally(() => {
      feedInFlight = null;
    });
  }

  const response = await feedInFlight;
  return NextResponse.json(response, {
    headers: {
      "Cache-Control": response.stale
        ? "public, s-maxage=15, stale-while-revalidate=60"
        : "public, s-maxage=60, stale-while-revalidate=120",
    },
  });
}
