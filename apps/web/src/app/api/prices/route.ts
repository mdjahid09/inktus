import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export type PriceDataSource = "hyperliquid" | "pyth";

export interface LiveAssetPrice {
  price: number;
  change24h: number;
  funding?: number;
  openInterest?: number;
  volume24h?: number;
  source: PriceDataSource;
}

export interface LivePricesResponse {
  prices: Record<string, LiveAssetPrice>;
  source: "live" | "partial" | "fallback";
  updatedAt: string;
}

const CACHE_TTL_MS = 8_000;
const STALE_FALLBACK_MAX_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 8_000;

const HYPERLIQUID_INFO_URL = "https://api.hyperliquid.xyz/info";
const PYTH_HERMES_LATEST_URL = "https://hermes.pyth.network/v2/updates/price/latest";

const CRYPTO_SYMBOLS = [
  "ETH",
  "BTC",
  "SOL",
  "HYPE",
  "ZEC",
  "SUI",
  "BNB",
  "AVAX",
  "DOGE",
  "ARB",
  "OP",
] as const;

const REQUIRED_PERP_SYMBOLS = [
  ...CRYPTO_SYMBOLS,
  "NVDA",
  "TSLA",
  "SPY",
] as const;

/** Verified Pyth Hermes price feed IDs (equities/ETFs + crypto fallback). */
const PYTH_EQUITY_FEEDS: Record<string, string> = {
  NVDA: "b1073854ed24cbc755dc527418f52b7d271f6cc967bbf8d8129112b18860a593",
  TSLA: "16dad506d7db8da01c87581c87ca897a012a153557d4d578c3b9c9e1bc0632f1",
  SPY: "19e09bb805456ada3979a7d1cbb4b6d63babc3a0f8e8a9509f68afa5c4c11cd5",
  AAPL: "49f6b65cb1de6b10eaf75e7c03ca029c306d0357e91b5311b175084a5ad55688",
  PLTR: "11a70634863ddffb71f2b11f2cff29f73f3db8f6d0b78c49f2b5f4ad36e885f0",
  SPCX: "8a593d6edde7a3095213c88116d8840d01e93c2ddeb800bc891772eb8b93bb94",
};

const PYTH_CRYPTO_FEEDS: Record<string, string> = {
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  HYPE: "4279e31cc369bbcc2faf022b382b080e32a8e689ff20fbc530d2a603eb6cd98b",
  ZEC: "be9b59d178f0d6a97ab4c343bff2aa69caa1eaae3e9048a65788c529b125bb24",
  SUI: "23d7315113f5b1d3ba7a83604c44b94d79f4fd69af77f804fc7f920a6dc65744",
  BNB: "2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f",
  AVAX: "93da3352f9f1d105fdfe4971cfa80e9dd777bfc5d0f683ebb6e1294b92137bb7",
  DOGE: "dcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c",
  ARB: "3fa4252848f9f0a1480be62745a4629d9eb1322aebab8a791e344b3b9c1adcf5",
  OP: "385f64d993f7b77d8182ed5003d97c60aa3361f3cecfe711544d2d59165e9bdf",
};

/** Hyperliquid HIP-3 (`dex: "xyz"`) live 24/7 equity/index perpetual mappings. */
const HL_XYZ_EQUITY_MAP: Array<{ hlName: string; symbol: string; priceDivisor?: number }> = [
  { hlName: "xyz:NVDA", symbol: "NVDA" },
  { hlName: "xyz:TSLA", symbol: "TSLA" },
  { hlName: "xyz:SP500", symbol: "SPY", priceDivisor: 10 },
  { hlName: "xyz:AAPL", symbol: "AAPL" },
  { hlName: "xyz:PLTR", symbol: "PLTR" },
  { hlName: "xyz:SPCX", symbol: "SPCX" },
];

interface HlUniverseItem {
  name?: string;
}

interface HlAssetCtx {
  markPx?: string;
  oraclePx?: string;
  prevDayPx?: string;
  funding?: string;
  openInterest?: string;
  dayNtlVlm?: string;
}

interface PythParsedEntry {
  id?: string;
  price?: {
    price?: string;
    expo?: number;
  };
}

let cachedData: LivePricesResponse | null = null;
let cachedAt = 0;

function toFinite(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseHlEntry(ctx: HlAssetCtx | undefined, priceDivisor = 1): LiveAssetPrice | null {
  if (!ctx) return null;
  const rawMark = toFinite(ctx.markPx) ?? toFinite(ctx.oraclePx);
  if (rawMark === null || rawMark <= 0) return null;

  const price = Number((rawMark / priceDivisor).toPrecision(8));
  const rawPrev = toFinite(ctx.prevDayPx);
  const change24h =
    rawPrev !== null && rawPrev > 0
      ? Number((((rawMark - rawPrev) / rawPrev) * 100).toFixed(3))
      : 0;

  // Hyperliquid `funding` is 1-hour decimal rate; multiply by 8 * 100 for 8h percentage
  const rawFunding = toFinite(ctx.funding);
  const funding = rawFunding !== null ? Number((rawFunding * 8 * 100).toFixed(5)) : undefined;

  // Hyperliquid `openInterest` is denominated in base units; multiply by rawMark for USD OI
  const rawOiBase = toFinite(ctx.openInterest);
  const openInterest =
    rawOiBase !== null && rawOiBase >= 0 ? Math.round(rawOiBase * rawMark) : undefined;

  const rawVol = toFinite(ctx.dayNtlVlm);
  const volume24h = rawVol !== null && rawVol >= 0 ? Math.round(rawVol) : undefined;

  return {
    price,
    change24h,
    ...(funding !== undefined ? { funding } : {}),
    ...(openInterest !== undefined ? { openInterest } : {}),
    ...(volume24h !== undefined ? { volume24h } : {}),
    source: "hyperliquid",
  };
}

async function fetchHyperliquidMain(): Promise<Record<string, LiveAssetPrice>> {
  const out: Record<string, LiveAssetPrice> = {};
  try {
    const res = await fetch(HYPERLIQUID_INFO_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs" }),
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return out;

    const payload = (await res.json()) as [{ universe?: HlUniverseItem[] }, HlAssetCtx[]];
    if (!Array.isArray(payload) || payload.length < 2) return out;
    const universe = payload[0]?.universe;
    const ctxs = payload[1];
    if (!Array.isArray(universe) || !Array.isArray(ctxs)) return out;

    const indexByName = new Map<string, number>();
    for (let i = 0; i < universe.length; i++) {
      const name = universe[i]?.name?.toUpperCase();
      if (name) indexByName.set(name, i);
    }

    for (const sym of CRYPTO_SYMBOLS) {
      const idx = indexByName.get(sym);
      if (idx === undefined) continue;
      const parsed = parseHlEntry(ctxs[idx]);
      if (parsed) out[sym] = parsed;
    }
  } catch {
    // Handled cleanly by fallback layer
  }
  return out;
}

async function fetchHyperliquidXyzEquities(): Promise<Record<string, LiveAssetPrice>> {
  const out: Record<string, LiveAssetPrice> = {};
  try {
    const res = await fetch(HYPERLIQUID_INFO_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }),
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return out;

    const payload = (await res.json()) as [{ universe?: HlUniverseItem[] }, HlAssetCtx[]];
    if (!Array.isArray(payload) || payload.length < 2) return out;
    const universe = payload[0]?.universe;
    const ctxs = payload[1];
    if (!Array.isArray(universe) || !Array.isArray(ctxs)) return out;

    const indexByName = new Map<string, number>();
    for (let i = 0; i < universe.length; i++) {
      const name = universe[i]?.name?.toLowerCase();
      if (name) indexByName.set(name, i);
    }

    for (const mapping of HL_XYZ_EQUITY_MAP) {
      const idx = indexByName.get(mapping.hlName.toLowerCase());
      if (idx === undefined) continue;
      const parsed = parseHlEntry(ctxs[idx], mapping.priceDivisor ?? 1);
      if (parsed) out[mapping.symbol] = parsed;
    }
  } catch {
    // Handled cleanly by fallback layer
  }
  return out;
}

async function fetchPythFeeds(feedMap: Record<string, string>): Promise<Record<string, LiveAssetPrice>> {
  const out: Record<string, LiveAssetPrice> = {};
  const entries = Object.entries(feedMap);
  if (entries.length === 0) return out;

  try {
    const params = entries.map(([, id]) => `ids[]=${encodeURIComponent(id)}`).join("&");
    const headers: Record<string, string> = { Accept: "application/json" };
    const apiKey = process.env.PYTH_API_KEY?.trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(`${PYTH_HERMES_LATEST_URL}?${params}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return out;

    const payload = (await res.json()) as { parsed?: PythParsedEntry[] };
    if (!Array.isArray(payload?.parsed)) return out;

    const symById = new Map<string, string>();
    for (const [sym, id] of entries) {
      symById.set(id.toLowerCase(), sym);
    }

    for (const item of payload.parsed) {
      const id = item.id?.toLowerCase();
      if (!id) continue;
      const sym = symById.get(id);
      if (!sym) continue;
      const rawPx = toFinite(item.price?.price);
      const expo = toFinite(item.price?.expo);
      if (rawPx === null || expo === null) continue;
      const price = Number((rawPx * 10 ** expo).toPrecision(8));
      if (!Number.isFinite(price) || price <= 0) continue;

      out[sym] = {
        price,
        change24h: 0,
        source: "pyth",
      };
    }
  } catch {
    // Handled cleanly by fallback layer
  }
  return out;
}

export async function GET() {
  const now = Date.now();
  if (cachedData && now - cachedAt < CACHE_TTL_MS) {
    return NextResponse.json(cachedData, {
      headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15" },
    });
  }

  // Query Hyperliquid crypto + HIP-3 equities + Pyth Hermes equities in parallel
  const [hlCrypto, hlEquities, pythEquities] = await Promise.all([
    fetchHyperliquidMain(),
    fetchHyperliquidXyzEquities(),
    fetchPythFeeds(PYTH_EQUITY_FEEDS),
  ]);

  const prices: Record<string, LiveAssetPrice> = {};

  // 1. Crypto (11 markets): Hyperliquid primary
  const missingCryptoFeeds: Record<string, string> = {};
  for (const sym of CRYPTO_SYMBOLS) {
    if (hlCrypto[sym]) {
      prices[sym] = hlCrypto[sym];
    } else if (PYTH_CRYPTO_FEEDS[sym]) {
      missingCryptoFeeds[sym] = PYTH_CRYPTO_FEEDS[sym];
    }
  }

  // 2. Crypto fallback via Pyth Hermes if any crypto symbols missed Hyperliquid
  if (Object.keys(missingCryptoFeeds).length > 0) {
    const pythCrypto = await fetchPythFeeds(missingCryptoFeeds);
    for (const [sym, entry] of Object.entries(pythCrypto)) {
      prices[sym] = entry;
    }
  }

  // 3. Equities/ETFs (NVDA, TSLA, SPY + Spot xStocks AAPL, PLTR, SPCX):
  // Prefer Pyth Hermes price when authorized & live, enriched with Hyperliquid HIP-3 24h change/funding/OI/vol;
  // otherwise use Hyperliquid HIP-3 live 24/7 perpetual market data directly.
  for (const sym of Object.keys(PYTH_EQUITY_FEEDS)) {
    const pyth = pythEquities[sym];
    const hl = hlEquities[sym];
    if (pyth && hl) {
      prices[sym] = {
        price: pyth.price,
        change24h: hl.change24h,
        funding: hl.funding,
        openInterest: hl.openInterest,
        volume24h: hl.volume24h,
        source: "pyth",
      };
    } else if (pyth) {
      prices[sym] = pyth;
    } else if (hl) {
      prices[sym] = hl;
    }
  }

  const liveCount = REQUIRED_PERP_SYMBOLS.filter((sym) => Boolean(prices[sym])).length;
  const updatedAt = new Date(now).toISOString();

  if (liveCount > 0) {
    const source: LivePricesResponse["source"] =
      liveCount === REQUIRED_PERP_SYMBOLS.length ? "live" : "partial";
    const response: LivePricesResponse = {
      prices,
      source,
      updatedAt,
    };
    cachedData = response;
    cachedAt = now;
    return NextResponse.json(response, {
      headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15" },
    });
  }

  // All upstreams failed: return recently cached snapshot flagged as "fallback" (never fabricated seed prices)
  if (cachedData && now - cachedAt < STALE_FALLBACK_MAX_MS) {
    return NextResponse.json(
      {
        prices: cachedData.prices,
        source: "fallback" as const,
        updatedAt: cachedData.updatedAt,
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  // Completely offline with no prior live cache: return empty prices map cleanly
  return NextResponse.json(
    {
      prices: {},
      source: "fallback" as const,
      updatedAt,
    } satisfies LivePricesResponse,
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
