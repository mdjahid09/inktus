import { NextRequest, NextResponse } from "next/server";
import {
  FALLBACK_INK_DEX_PAIRS,
  filterHiddenDexPairs,
  formatDexName,
  resolveDexSymbolLogo,
  type DexTokenPair,
  type DexTokensResponse,
} from "@/lib/dexTokens";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 60_000;
const STALE_MAX_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 6_000;
const MAX_PAIRS = 14;

// Canonical Ink Mainnet (57073) base/quote addresses for DexScreener fallback
const INK_SEED_TOKENS = [
  "0x4200000000000000000000000000000000000006", // WETH
  "0x2D270e6886d130D724215A266106e6832161EAEd", // USDC
  "0x0200C29006150606B650577BBE7B6248F58470c1", // USDT0
  "0xe343167631d89B6Ffc58B88d6b7fB0228795491D", // USDG
];

let cachedResponse: DexTokensResponse | null = null;
let cachedAt = 0;

async function fetchJsonWithTimeout<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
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

async function fetchFromGeckoTerminal(): Promise<DexTokenPair[]> {
  const payload = await fetchJsonWithTimeout<GeckoPoolsPayload>(
    "https://api.geckoterminal.com/api/v2/networks/ink/pools?include=base_token,quote_token,dex&page=1",
    {
      Accept: "application/json;version=20230203",
      "User-Agent": "InktusTerminal/1.0",
    },
  );
  if (!payload || !Array.isArray(payload.data) || payload.data.length === 0) return [];

  const tokensById = new Map<string, GeckoIncludedItem["attributes"]>();
  const dexById = new Map<string, string>();

  for (const item of payload.included ?? []) {
    if (item.type === "token" && item.attributes) {
      tokensById.set(item.id, item.attributes);
    } else if (item.type === "dex" && item.attributes?.name) {
      dexById.set(item.id, item.attributes.name);
    }
  }

  const seenPairs = new Set<string>();
  const out: DexTokenPair[] = [];

  for (const pool of payload.data) {
    const attrs = pool.attributes;
    if (!attrs?.address) continue;
    const pairAddress = attrs.address;
    const pairKey = pairAddress.toLowerCase();
    if (seenPairs.has(pairKey)) continue;

    const priceUsd = toNum(attrs.base_token_price_usd);
    const liquidityUsd = toNum(attrs.reserve_in_usd);
    const volume24hUsd = toNum(attrs.volume_usd?.h24);
    if (priceUsd <= 0 || (liquidityUsd < 1_000 && volume24hUsd < 500)) continue;

    const baseId = pool.relationships?.base_token?.data?.id ?? "";
    const quoteId = pool.relationships?.quote_token?.data?.id ?? "";
    const dexId = pool.relationships?.dex?.data?.id ?? "";

    const baseMeta = tokensById.get(baseId);
    const quoteMeta = tokensById.get(quoteId);
    const rawNameParts = (attrs.name ?? "").split("/").map((s) => s.trim());

    const baseSymbol = (baseMeta?.symbol || rawNameParts[0] || "").replace(/\s+\d+(\.\d+)?%$/, "").trim();
    const quoteSymbol = (quoteMeta?.symbol || rawNameParts[1] || "USDC").replace(/\s+\d+(\.\d+)?%$/, "").trim();
    if (!baseSymbol || !quoteSymbol) continue;

    const baseAddress = baseMeta?.address || baseId.replace(/^ink_/i, "");
    const quoteAddress = quoteMeta?.address || quoteId.replace(/^ink_/i, "");
    const dexName = formatDexName(dexById.get(dexId) || dexId);
    const logoMeta = resolveDexSymbolLogo(baseSymbol, baseMeta?.image_url);
    const buys = attrs.transactions?.h24?.buys ?? 0;
    const sells = attrs.transactions?.h24?.sells ?? 0;

    seenPairs.add(pairKey);
    out.push({
      id: `dex-${pairKey}`,
      pair: `${baseSymbol} / ${quoteSymbol}`,
      baseSymbol,
      quoteSymbol,
      baseName: baseMeta?.name || baseSymbol,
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
      explorerUrl: `https://explorer.inkonchain.com/address/${pairAddress}`,
      dexUrl: `https://www.geckoterminal.com/ink/pools/${pairAddress}`,
      source: "geckoterminal",
    });
  }

  return filterHiddenDexPairs(out)
    .sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd)
    .slice(0, MAX_PAIRS);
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

  const seenPairs = new Set<string>();
  const out: DexTokenPair[] = [];

  for (const item of payload) {
    if (item.chainId?.toLowerCase() !== "ink") continue;
    const pairAddress = item.pairAddress;
    if (!pairAddress) continue;
    const pairKey = pairAddress.toLowerCase();
    if (seenPairs.has(pairKey)) continue;

    const priceUsd = toNum(item.priceUsd);
    const liquidityUsd = toNum(item.liquidity?.usd);
    const volume24hUsd = toNum(item.volume?.h24);
    const baseSymbol = item.baseToken?.symbol?.trim() ?? "";
    const quoteSymbol = item.quoteToken?.symbol?.trim() ?? "";
    if (priceUsd <= 0 || !baseSymbol || !quoteSymbol || (liquidityUsd < 1_000 && volume24hUsd < 500)) {
      continue;
    }

    const logoMeta = resolveDexSymbolLogo(baseSymbol, item.info?.imageUrl);
    const buys = item.txns?.h24?.buys ?? 0;
    const sells = item.txns?.h24?.sells ?? 0;

    seenPairs.add(pairKey);
    out.push({
      id: `dex-${pairKey}`,
      pair: `${baseSymbol} / ${quoteSymbol}`,
      baseSymbol,
      quoteSymbol,
      baseName: item.baseToken?.name || baseSymbol,
      baseAddress: item.baseToken?.address || "",
      quoteAddress: item.quoteToken?.address || "",
      pairAddress,
      dexName: formatDexName(item.dexId || "Ink DEX"),
      priceUsd,
      change24h: toNum(item.priceChange?.h24),
      volume24hUsd,
      liquidityUsd,
      fdvUsd: toNum(item.fdv) || undefined,
      txns24h: buys + sells > 0 ? buys + sells : undefined,
      logo: logoMeta.logo,
      logoPadded: logoMeta.padded,
      explorerUrl: `https://explorer.inkonchain.com/address/${pairAddress}`,
      dexUrl: item.url,
      source: "dexscreener",
    });
  }

  return filterHiddenDexPairs(out)
    .sort((a, b) => b.volume24hUsd - a.volume24hUsd || b.liquidityUsd - a.liquidityUsd)
    .slice(0, MAX_PAIRS);
}

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const now = Date.now();

  if (!forceRefresh && cachedResponse && now - cachedAt < CACHE_TTL_MS) {
    return NextResponse.json(cachedResponse, {
      headers: { "Cache-Control": "public, s-maxage=45, stale-while-revalidate=120" },
    });
  }

  // Primary: GeckoTerminal Ink pools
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

  // Deterministic Ink DEX fallback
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
