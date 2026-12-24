import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import {
  FALLBACK_INK_DEX_PAIRS,
  filterHiddenDexPairs,
  formatDexName,
  resolveDexSymbolLogo,
  type DexTokenPair,
  type DexTokensResponse,
} from "@/lib/dexTokens";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 45_000;
const MIN_REFRESH_COOLDOWN_MS = 10_000;
const STALE_MAX_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_PAIRS = 30;
const MIN_LIQUIDITY_USD = 2_500;
const MIN_VOLUME_24H_USD = 250;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const WETH_INK_ADDRESS = "0x4200000000000000000000000000000000000006";

// Canonical Ink Mainnet (57073) base/quote addresses for DexScreener fallback
const INK_SEED_TOKENS = [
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
];

const GECKO_POOL_ENDPOINTS = [
  "https://api.geckoterminal.com/api/v2/networks/ink/trending_pools?include=base_token,quote_token,dex&page=1",
  "https://api.geckoterminal.com/api/v2/networks/ink/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_desc&page=1",
  "https://api.geckoterminal.com/api/v2/networks/ink/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_desc&page=2",
] as const;

let cachedResponse: DexTokensResponse | null = null;
let cachedAt = 0;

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
    image_url?: string | null;
  };
}

interface GeckoPoolItem {
  id: string;
  attributes?: {
    address?: string;
    name?: string;
    base_token_price_usd?: string | null;
    fdv_usd?: string | null;
    reserve_in_usd?: string | null;
    price_change_percentage?: { h24?: string | null };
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

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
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

/** Accepts either a 20-byte pool address (v2/v3/Slipstream) or a 32-byte Uniswap v4 pool ID. */
function normalizePoolIdOrAddress(v: unknown): { id: string; isPoolId: boolean } | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (isAddress(trimmed)) return { id: getAddress(trimmed), isPoolId: false };
  if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return { id: trimmed.toLowerCase(), isPoolId: true };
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

/** Filters dead/dust pools, sorts by 24h USD volume, and deduplicates by pool ID and canonical base token. */
function rankAndDeduplicatePools(candidates: DexTokenPair[]): DexTokenPair[] {
  const active = filterHiddenDexPairs(candidates).filter(
    (p) =>
      p.priceUsd > 0 &&
      p.liquidityUsd >= MIN_LIQUIDITY_USD &&
      (p.volume24hUsd >= MIN_VOLUME_24H_USD || p.liquidityUsd >= 25_000),
  );

  active.sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd);

  const seenPoolIds = new Set<string>();
  const seenBaseTokens = new Set<string>();
  const deduped: DexTokenPair[] = [];

  for (const pool of active) {
    const poolKey = pool.pairAddress.toLowerCase();
    const baseKey = canonicalBaseKey(pool.baseAddress, pool.baseSymbol);
    if (seenPoolIds.has(poolKey) || seenBaseTokens.has(baseKey)) continue;

    seenPoolIds.add(poolKey);
    seenBaseTokens.add(baseKey);
    deduped.push(pool);
    if (deduped.length >= MAX_PAIRS) break;
  }

  return deduped;
}

async function fetchFromGeckoTerminal(): Promise<DexTokenPair[]> {
  const headers = {
    Accept: "application/json;version=20230203",
    "User-Agent": "InktusTerminal/1.0",
  };

  const payloads = await Promise.all(
    GECKO_POOL_ENDPOINTS.map((url) => fetchJsonWithTimeout<GeckoPoolsPayload>(url, headers)),
  );

  const tokensById = new Map<string, GeckoIncludedItem["attributes"]>();
  const dexById = new Map<string, string>();
  const rawPools: GeckoPoolItem[] = [];

  for (const payload of payloads) {
    if (!payload) continue;
    for (const item of payload.included ?? []) {
      if (item.type === "token" && item.attributes) {
        tokensById.set(item.id, item.attributes);
      } else if (item.type === "dex" && item.attributes?.name) {
        dexById.set(item.id, item.attributes.name);
      }
    }
    if (Array.isArray(payload.data)) {
      rawPools.push(...payload.data);
    }
  }

  if (rawPools.length === 0) return [];

  const seenPoolIds = new Set<string>();
  const candidates: DexTokenPair[] = [];

  for (const pool of rawPools) {
    const attrs = pool.attributes;
    const poolIdent = normalizePoolIdOrAddress(attrs?.address);
    if (!attrs || !poolIdent) continue;
    const pairAddress = poolIdent.id;
    const pairKey = pairAddress.toLowerCase();
    if (seenPoolIds.has(pairKey)) continue;

    const priceUsd = toNum(attrs.base_token_price_usd);
    const liquidityUsd = toNum(attrs.reserve_in_usd);
    const volume24hUsd = toNum(attrs.volume_usd?.h24);
    if (priceUsd <= 0 || liquidityUsd < MIN_LIQUIDITY_USD) continue;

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
    const quoteAddress = normalizeEvmAddress(quoteMeta?.address || quoteId.replace(/^ink_/i, ""));
    const dexName = cleanText(formatDexName(dexById.get(dexId) || dexId), 32);
    const logoMeta = resolveDexSymbolLogo(baseSymbol, baseMeta?.image_url);
    const buys = Math.max(0, Math.floor(toNum(attrs.transactions?.h24?.buys)));
    const sells = Math.max(0, Math.floor(toNum(attrs.transactions?.h24?.sells)));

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
      priceUsd,
      change24h: toNum(attrs.price_change_percentage?.h24),
      volume24hUsd,
      liquidityUsd,
      fdvUsd: toNum(attrs.fdv_usd) || undefined,
      txns24h: buys + sells > 0 ? buys + sells : undefined,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: buildExplorerUrl(pairAddress, poolIdent.isPoolId, baseAddress, quoteAddress),
      dexUrl: `https://www.geckoterminal.com/ink/pools/${pairKey}`,
      source: "geckoterminal",
    });
  }

  return rankAndDeduplicatePools(candidates);
}

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: { h24?: { buys?: number; sells?: number } };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  info?: { imageUrl?: string };
}

async function fetchFromDexScreener(): Promise<DexTokenPair[]> {
  const url = `https://api.dexscreener.com/tokens/v1/ink/${INK_SEED_TOKENS.join(",")}`;
  const payload = await fetchJsonWithTimeout<DexScreenerPair[]>(url, {
    Accept: "application/json",
    "User-Agent": "InktusTerminal/1.0",
  });
  if (!Array.isArray(payload) || payload.length === 0) return [];

  const seenPoolIds = new Set<string>();
  const candidates: DexTokenPair[] = [];

  for (const item of payload) {
    if (item.chainId?.toLowerCase() !== "ink") continue;
    const poolIdent = normalizePoolIdOrAddress(item.pairAddress);
    if (!poolIdent) continue;
    const pairAddress = poolIdent.id;
    const pairKey = pairAddress.toLowerCase();
    if (seenPoolIds.has(pairKey)) continue;

    const priceUsd = toNum(item.priceUsd);
    const liquidityUsd = toNum(item.liquidity?.usd);
    const volume24hUsd = toNum(item.volume?.h24);
    const baseSymbol = normalizeDisplaySymbol(item.baseToken?.symbol || "");
    const quoteSymbol = normalizeDisplaySymbol(item.quoteToken?.symbol || "");
    if (priceUsd <= 0 || !baseSymbol || !quoteSymbol || liquidityUsd < MIN_LIQUIDITY_USD) {
      continue;
    }

    const baseAddress = normalizeEvmAddress(item.baseToken?.address);
    const quoteAddress = normalizeEvmAddress(item.quoteToken?.address);
    const logoMeta = resolveDexSymbolLogo(baseSymbol, item.info?.imageUrl);
    const buys = Math.max(0, Math.floor(toNum(item.txns?.h24?.buys)));
    const sells = Math.max(0, Math.floor(toNum(item.txns?.h24?.sells)));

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
      dexName: cleanText(formatDexName(item.dexId || "Ink DEX"), 32),
      priceUsd,
      change24h: toNum(item.priceChange?.h24),
      volume24hUsd,
      liquidityUsd,
      fdvUsd: toNum(item.fdv) || undefined,
      txns24h: buys + sells > 0 ? buys + sells : undefined,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: buildExplorerUrl(pairAddress, poolIdent.isPoolId, baseAddress, quoteAddress),
      dexUrl: safeHttpsUrl(item.url),
      source: "dexscreener",
    });
  }

  return rankAndDeduplicatePools(candidates);
}

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const now = Date.now();
  const cacheAge = now - cachedAt;

  // Enforce 45s TTL normally and a 10s cooldown on `?refresh=1` to protect upstream rate limits
  if (
    cachedResponse &&
    (cacheAge < MIN_REFRESH_COOLDOWN_MS || (!forceRefresh && cacheAge < CACHE_TTL_MS))
  ) {
    return NextResponse.json(cachedResponse, {
      headers: { "Cache-Control": "public, s-maxage=45, stale-while-revalidate=120" },
    });
  }

  // Primary: GeckoTerminal Ink trending + top-volume pools
  let pairs = await fetchFromGeckoTerminal();
  let source: DexTokensResponse["source"] = "geckoterminal";

  // Secondary: DexScreener Ink pairs
  if (pairs.length === 0) {
    pairs = await fetchFromDexScreener();
    source = "dexscreener";
  }

  // Live data succeeded
  if (pairs.length > 0) {
    const response: DexTokensResponse = {
      chain: "ink",
      chainId: 57073,
      source,
      stale: false,
      updatedAt: now,
      pairs,
    };
    cachedResponse = response;
    cachedAt = now;
    return NextResponse.json(response, {
      headers: { "Cache-Control": "public, s-maxage=45, stale-while-revalidate=120" },
    });
  }

  // Stale live cache if recent enough
  if (cachedResponse && now - cachedAt < STALE_MAX_MS) {
    return NextResponse.json(
      { ...cachedResponse, stale: true },
      { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" } },
    );
  }

  // Deterministic Ink DEX fallback (zero fabricated prices; stablecoins anchored at $1)
  const fallback: DexTokensResponse = {
    chain: "ink",
    chainId: 57073,
    source: "fallback",
    stale: true,
    updatedAt: now,
    pairs: FALLBACK_INK_DEX_PAIRS,
  };
  return NextResponse.json(fallback, {
    headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
  });
}
