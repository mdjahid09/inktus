import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";

export const dynamic = "force-dynamic";

export type DexChartTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export type DexPoolTelemetryStatus =
  | "ok"
  | "rate_limited"
  | "not_found"
  | "empty"
  | "error";

export interface DexOhlcvCandle {
  index: number;
  timestamp: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DexPoolTradeItem {
  id: string;
  side: "buy" | "sell";
  priceUsd: number;
  volumeUsd: number;
  baseAmount: number;
  maker: string;
  txHash: string;
  timestamp: number;
  timeLabel: string;
}

export interface DexPoolTelemetryResponse {
  pool: string;
  requestedPool?: string;
  token?: string;
  timeframe: DexChartTimeframe;
  candles: DexOhlcvCandle[];
  trades: DexPoolTradeItem[];
  /** Cumulative all-time USD trading volume summed from GeckoTerminal daily OHLCV history (null if unavailable). */
  lifetimeVolumeUsd: number | null;
  source: "geckoterminal" | "empty";
  status: DexPoolTelemetryStatus;
  reason?: string;
  upstreamStatus?: number;
  retryAfterSec?: number;
  stale?: boolean;
  updatedAt: number;
}

const FETCH_TIMEOUT_MS = 8_000;
const STALE_CACHE_MAX_MS = 10 * 60_000;
const TRADES_CACHE_TTL_MS = 25_000;
const LIFETIME_VOL_CACHE_TTL_MS = 5 * 60_000;
const LIFETIME_VOL_STALE_MAX_MS = 30 * 60_000;
const TOKEN_POOL_CACHE_TTL_MS = 5 * 60_000;
const DEFAULT_RATE_LIMIT_COOLDOWN_SEC = 18;
const MAX_CACHE = 180;

const TF_CONFIG: Record<
  DexChartTimeframe,
  { path: "minute" | "hour" | "day"; aggregate: number; cacheTtlMs: number }
> = {
  "1m": { path: "minute", aggregate: 1, cacheTtlMs: 30_000 },
  "5m": { path: "minute", aggregate: 5, cacheTtlMs: 30_000 },
  "15m": { path: "minute", aggregate: 15, cacheTtlMs: 50_000 },
  "1h": { path: "hour", aggregate: 1, cacheTtlMs: 60_000 },
  "4h": { path: "hour", aggregate: 4, cacheTtlMs: 60_000 },
  "1d": { path: "day", aggregate: 1, cacheTtlMs: 90_000 },
};

interface OhlcvCacheEntry {
  candles: DexOhlcvCandle[];
  at: number;
}

interface TradesCacheEntry {
  trades: DexPoolTradeItem[];
  at: number;
}

interface LifetimeVolCacheEntry {
  volumeUsd: number | null;
  at: number;
}

interface TokenPoolCacheEntry {
  pool: string | null;
  source: "dexscreener" | "geckoterminal" | "none";
  at: number;
}

interface OhlcvAttemptResult {
  candles: DexOhlcvCandle[];
  status: DexPoolTelemetryStatus;
  upstreamStatus?: number;
  retryAfterSec?: number;
  reason?: string;
  stale?: boolean;
}

const ohlcvCache = new Map<string, OhlcvCacheEntry>();
const tradesCache = new Map<string, TradesCacheEntry>();
const lifetimeVolCache = new Map<string, LifetimeVolCacheEntry>();
const tokenPoolCache = new Map<string, TokenPoolCacheEntry>();
const ohlcvInFlight = new Map<string, Promise<OhlcvAttemptResult>>();
const tradesInFlight = new Map<string, Promise<DexPoolTradeItem[]>>();
const lifetimeVolInFlight = new Map<string, Promise<number | null>>();
const tokenPoolInFlight = new Map<string, Promise<TokenPoolCacheEntry>>();

let geckoCooldownUntil = 0;

function pruneMap<T>(map: Map<string, { at: number } & T>, maxAgeMs: number) {
  if (map.size <= MAX_CACHE) return;
  const now = Date.now();
  for (const [k, v] of map) {
    if (now - v.at >= maxAgeMs) map.delete(k);
  }
  while (map.size > MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
    else break;
  }
}

/**
 * Accepts 20-byte EVM pool addresses (v2/v3/Slipstream) AND 32-byte Uniswap v4 pool IDs.
 * GeckoTerminal and DexScreener strip leading zeroes from v4 PoolIds (e.g. 63 hex chars).
 */
function isValidPoolIdentifier(raw: string): boolean {
  const s = raw.trim();
  return isAddress(s) || /^0x[0-9a-fA-F]{41,64}$/.test(s);
}

/**
 * Computes the alternate leading-zero representation of a Uniswap v4 pool ID
 * (64-char zero-padded <-> leading-zero-stripped) when retrying a GeckoTerminal 404.
 */
function alternateV4PoolId(pool: string): string | null {
  const lower = pool.trim().toLowerCase();
  if (!/^0x[0-9a-fA-F]{41,64}$/.test(lower)) return null;
  const hex = lower.slice(2);
  if (hex.length === 64 && hex.startsWith("0")) {
    const stripped = hex.replace(/^0+/, "");
    return stripped.length > 40 ? `0x${stripped}` : null;
  }
  if (hex.length < 64) {
    return `0x${hex.padStart(64, "0")}`;
  }
  return null;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCooldownRemainingSec(): number {
  const diff = geckoCooldownUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

function recordRateLimit(res?: Response): number {
  const rawRetry = res?.headers.get("retry-after");
  const parsed = rawRetry ? Number(rawRetry) : NaN;
  const sec = Number.isFinite(parsed) && parsed > 0
    ? Math.min(60, Math.max(10, Math.ceil(parsed)))
    : DEFAULT_RATE_LIMIT_COOLDOWN_SEC;
  geckoCooldownUntil = Math.max(geckoCooldownUntil, Date.now() + sec * 1000);
  return sec;
}

function formatCandleLabel(tsSec: number, tf: DexChartTimeframe): string {
  const d = new Date(tsSec * 1000);
  if (tf === "1d") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  if (tf === "4h") {
    return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${String(
      d.getUTCHours(),
    ).padStart(2, "0")}:00`;
  }
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatTradeTime(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86_400)}d ago`;
}

interface GeckoOhlcvPayload {
  data?: {
    attributes?: {
      ohlcv_list?: Array<[number, number, number, number, number, number]>;
    };
  };
}

interface GeckoTradeRecord {
  id?: string;
  attributes?: {
    kind?: string;
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    volume_in_usd?: string;
    from_token_amount?: string;
    to_token_amount?: string;
    price_from_in_usd?: string;
    price_to_in_usd?: string;
  };
}

interface GeckoTradesPayload {
  data?: GeckoTradeRecord[];
}

interface DexScreenerPairLite {
  chainId?: string;
  dexId?: string;
  labels?: string[];
  pairAddress?: string;
  baseToken?: { address?: string };
  quoteToken?: { address?: string };
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceUsd?: string;
}

interface GeckoTokenPoolsPayload {
  data?: Array<{
    attributes?: {
      address?: string;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
    };
  }>;
}

const GECKO_HEADERS = {
  Accept: "application/json;version=20230203",
  "User-Agent": "InktusTerminal/1.0",
};

const DS_HEADERS = {
  Accept: "application/json",
  "User-Agent": "InktusTerminal/1.0",
};

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isBondingCurveVenue(dexId?: string, labels?: string[]): boolean {
  const combined = `${dexId ?? ""} ${(labels ?? []).join(" ")}`.toLowerCase();
  return /bonding|curve|pre[-_ ]?grad/i.test(combined);
}

/**
 * Resolves the highest-liquidity Ink Mainnet (57073) DEX pool identifier for a given token contract.
 * Queries DexScreener first (generous rate limit, preserves GeckoTerminal quota) and falls back
 * to GeckoTerminal's `/networks/ink/tokens/{token}/pools` endpoint.
 */
async function resolveInkPoolForToken(tokenAddress: string): Promise<TokenPoolCacheEntry> {
  const checksum = getAddress(tokenAddress);
  const key = checksum.toLowerCase();
  const hit = tokenPoolCache.get(key);
  if (hit && Date.now() - hit.at < TOKEN_POOL_CACHE_TTL_MS) {
    return hit;
  }

  const inflight = tokenPoolInFlight.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<TokenPoolCacheEntry> => {
    // 1. DexScreener token pairs lookup on Ink
    try {
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/ink/${checksum}`, {
        headers: DS_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.ok) {
        const list = (await res.json()) as DexScreenerPairLite[];
        if (Array.isArray(list)) {
          const candidates = list
            .filter(
              (p) =>
                p.chainId?.toLowerCase() === "ink" &&
                !isBondingCurveVenue(p.dexId, p.labels) &&
                typeof p.pairAddress === "string" &&
                isValidPoolIdentifier(p.pairAddress) &&
                p.pairAddress.toLowerCase() !== key &&
                toNum(p.priceUsd) > 0,
            )
            .sort((a, b) => {
              const aIsBase = a.baseToken?.address?.toLowerCase() === key ? 1 : 0;
              const bIsBase = b.baseToken?.address?.toLowerCase() === key ? 1 : 0;
              if (aIsBase !== bIsBase) return bIsBase - aIsBase;
              return (
                toNum(b.liquidity?.usd) - toNum(a.liquidity?.usd) ||
                toNum(b.volume?.h24) - toNum(a.volume?.h24)
              );
            });

          const best = candidates[0];
          if (best?.pairAddress) {
            const entry: TokenPoolCacheEntry = {
              pool: best.pairAddress.trim().toLowerCase(),
              source: "dexscreener",
              at: Date.now(),
            };
            pruneMap(tokenPoolCache, TOKEN_POOL_CACHE_TTL_MS);
            tokenPoolCache.set(key, entry);
            return entry;
          }
        }
      }
    } catch {
      // fall through to GeckoTerminal token pools
    }

    // 2. GeckoTerminal Ink token pools fallback (skip if currently rate-limited)
    if (getCooldownRemainingSec() === 0) {
      try {
        const res = await fetch(
          `https://api.geckoterminal.com/api/v2/networks/ink/tokens/${key}/pools?page=1`,
          {
            headers: GECKO_HEADERS,
            cache: "no-store",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          },
        );
        if (res.status === 429) {
          recordRateLimit(res);
        } else if (res.ok) {
          const payload = (await res.json()) as GeckoTokenPoolsPayload;
          const pools = Array.isArray(payload.data) ? payload.data : [];
          const best = pools
            .filter(
              (p) =>
                typeof p.attributes?.address === "string" &&
                isValidPoolIdentifier(p.attributes.address) &&
                p.attributes.address.toLowerCase() !== key,
            )
            .sort(
              (a, b) =>
                toNum(b.attributes?.reserve_in_usd) - toNum(a.attributes?.reserve_in_usd) ||
                toNum(b.attributes?.volume_usd?.h24) - toNum(a.attributes?.volume_usd?.h24),
            )[0];

          if (best?.attributes?.address) {
            const entry: TokenPoolCacheEntry = {
              pool: best.attributes.address.trim().toLowerCase(),
              source: "geckoterminal",
              at: Date.now(),
            };
            pruneMap(tokenPoolCache, TOKEN_POOL_CACHE_TTL_MS);
            tokenPoolCache.set(key, entry);
            return entry;
          }
        }
      } catch {
        // fall through
      }
    }

    return { pool: null, source: "none", at: Date.now() };
  })();

  tokenPoolInFlight.set(key, task);
  try {
    return await task;
  } finally {
    tokenPoolInFlight.delete(key);
  }
}

async function fetchOhlcvSingle(pool: string, tf: DexChartTimeframe): Promise<OhlcvAttemptResult> {
  const poolLower = pool.toLowerCase();
  const cacheKey = `${poolLower}:${tf}`;
  const cfg = TF_CONFIG[tf];
  const hit = ohlcvCache.get(cacheKey);
  const now = Date.now();

  if (hit && now - hit.at < cfg.cacheTtlMs) {
    return { candles: hit.candles, status: "ok", upstreamStatus: 200 };
  }

  // Respect active GeckoTerminal 429 cooldown without wasting another doomed request
  const cooldownSec = getCooldownRemainingSec();
  if (cooldownSec > 0) {
    if (hit && hit.candles.length > 0 && now - hit.at < STALE_CACHE_MAX_MS) {
      return {
        candles: hit.candles,
        status: "ok",
        upstreamStatus: 429,
        retryAfterSec: cooldownSec,
        stale: true,
        reason: `Serving cached candles while GeckoTerminal rate limit resets (${cooldownSec}s).`,
      };
    }
    return {
      candles: [],
      status: "rate_limited",
      upstreamStatus: 429,
      retryAfterSec: cooldownSec,
      reason: `GeckoTerminal rate-limited (429). Retrying automatically in ~${cooldownSec}s.`,
    };
  }

  const inflight = ohlcvInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<OhlcvAttemptResult> => {
    const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools/${encodeURIComponent(
      poolLower,
    )}/ohlcv/${cfg.path}?aggregate=${cfg.aggregate}&limit=80&currency=usd`;

    try {
      let res = await fetch(url, {
        headers: GECKO_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      // Single polite backoff retry on a burst 429 before triggering cooldown
      if (res.status === 429) {
        const rawRetry = Number(res.headers.get("retry-after"));
        const quickWaitMs =
          Number.isFinite(rawRetry) && rawRetry > 0 && rawRetry <= 3
            ? Math.ceil(rawRetry * 1000)
            : 1_500;
        await sleepMs(quickWaitMs);
        res = await fetch(url, {
          headers: GECKO_HEADERS,
          cache: "no-store",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
      }

      if (res.status === 429) {
        const retrySec = recordRateLimit(res);
        if (hit && hit.candles.length > 0 && Date.now() - hit.at < STALE_CACHE_MAX_MS) {
          return {
            candles: hit.candles,
            status: "ok",
            upstreamStatus: 429,
            retryAfterSec: retrySec,
            stale: true,
            reason: `Serving cached candles while GeckoTerminal rate limit resets (${retrySec}s).`,
          };
        }
        return {
          candles: [],
          status: "rate_limited",
          upstreamStatus: 429,
          retryAfterSec: retrySec,
          reason: `GeckoTerminal rate-limited (429). Retrying automatically in ~${retrySec}s.`,
        };
      }

      if (res.status === 404) {
        return {
          candles: [],
          status: "not_found",
          upstreamStatus: 404,
          reason: "Pool is not indexed on GeckoTerminal Ink Mainnet.",
        };
      }

      if (!res.ok) {
        if (hit && hit.candles.length > 0 && Date.now() - hit.at < STALE_CACHE_MAX_MS) {
          return {
            candles: hit.candles,
            status: "ok",
            upstreamStatus: res.status,
            stale: true,
            reason: `Serving cached candles (upstream HTTP ${res.status}).`,
          };
        }
        return {
          candles: [],
          status: "error",
          upstreamStatus: res.status,
          reason: `GeckoTerminal OHLCV request failed (HTTP ${res.status}).`,
        };
      }

      const payload = (await res.json()) as GeckoOhlcvPayload;
      const rawList = payload.data?.attributes?.ohlcv_list;
      if (!Array.isArray(rawList) || rawList.length === 0) {
        return {
          candles: [],
          status: "empty",
          upstreamStatus: 200,
          reason: `No on-chain OHLCV activity recorded in the ${tf} window yet. Try 1h or 1d.`,
        };
      }

      // GeckoTerminal returns newest-first -> sort ascending chronologically
      const sorted = [...rawList]
        .filter(
          (row) =>
            Array.isArray(row) &&
            row.length >= 6 &&
            Number.isFinite(row[0]) &&
            Number.isFinite(row[1]) &&
            Number.isFinite(row[4]) &&
            row[4] > 0,
        )
        .sort((a, b) => a[0] - b[0]);

      const candles: DexOhlcvCandle[] = sorted.map((row, idx) => ({
        index: idx,
        timestamp: row[0],
        label: formatCandleLabel(row[0], tf),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Math.max(0, Number(row[5]) || 0),
      }));

      if (candles.length === 0) {
        return {
          candles: [],
          status: "empty",
          upstreamStatus: 200,
          reason: `No valid OHLCV bars in the ${tf} window yet. Try another timeframe.`,
        };
      }

      pruneMap(ohlcvCache, STALE_CACHE_MAX_MS);
      ohlcvCache.set(cacheKey, { candles, at: Date.now() });
      return { candles, status: "ok", upstreamStatus: 200 };
    } catch {
      if (hit && hit.candles.length > 0 && Date.now() - hit.at < STALE_CACHE_MAX_MS) {
        return {
          candles: hit.candles,
          status: "ok",
          stale: true,
          reason: "Serving cached candles while reconnecting to GeckoTerminal.",
        };
      }
      return {
        candles: [],
        status: "error",
        reason: "Timed out fetching live Ink OHLCV candles from GeckoTerminal.",
      };
    }
  })();

  ohlcvInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    ohlcvInFlight.delete(cacheKey);
  }
}

async function fetchOhlcvWithFallback(
  initialPool: string,
  tf: DexChartTimeframe,
  tokenAddress?: string,
): Promise<{ resolvedPool: string; result: OhlcvAttemptResult }> {
  let activePool = initialPool.toLowerCase();
  let result = await fetchOhlcvSingle(activePool, tf);

  if (result.status !== "not_found" && result.status !== "empty") {
    return { resolvedPool: activePool, result };
  }

  // Fallback 1: If a 32-byte Uniswap v4 pool ID returned 404, retry alternate zero-padding
  // (e.g. 64-char 0x0dc2... <-> 63-char 0xdc2... expected by GeckoTerminal).
  const altPool = result.status === "not_found" ? alternateV4PoolId(activePool) : null;
  if (altPool && altPool !== activePool) {
    const altResult = await fetchOhlcvSingle(altPool, tf);
    if (altResult.candles.length > 0 || altResult.status !== "not_found") {
      return { resolvedPool: altPool, result: altResult };
    }
  }

  // Fallback 2: Resolve the primary highest-liquidity Ink pool from DexScreener / GeckoTerminal
  // using the token address whenever the requested pool returned 404 OR empty candles.
  if (tokenAddress && isAddress(tokenAddress)) {
    const resolved = await resolveInkPoolForToken(tokenAddress);
    if (resolved.pool && resolved.pool !== activePool && resolved.pool !== altPool) {
      activePool = resolved.pool;
      result = await fetchOhlcvSingle(activePool, tf);
      if (result.status === "not_found") {
        const altResolved = alternateV4PoolId(activePool);
        if (altResolved && altResolved !== activePool) {
          const altRes = await fetchOhlcvSingle(altResolved, tf);
          if (altRes.candles.length > 0 || altRes.status !== "not_found") {
            return { resolvedPool: altResolved, result: altRes };
          }
        }
      }
    }
  }

  return { resolvedPool: activePool, result };
}

async function fetchTrades(pool: string): Promise<DexPoolTradeItem[]> {
  const cacheKey = pool.toLowerCase();
  const hit = tradesCache.get(cacheKey);
  const now = Date.now();
  if (hit && now - hit.at < TRADES_CACHE_TTL_MS) {
    return hit.trades;
  }

  // Skip upstream trades call while GeckoTerminal is in 429 cooldown; serve stale if available
  if (getCooldownRemainingSec() > 0) {
    return hit && now - hit.at < STALE_CACHE_MAX_MS ? hit.trades : [];
  }

  const inflight = tradesInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<DexPoolTradeItem[]> => {
    const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools/${encodeURIComponent(
      cacheKey,
    )}/trades?trade_volume_in_usd_greater_than=0`;

    try {
      const res = await fetch(url, {
        headers: GECKO_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 429) {
        recordRateLimit(res);
        return hit && Date.now() - hit.at < STALE_CACHE_MAX_MS ? hit.trades : [];
      }
      if (!res.ok) {
        return hit && Date.now() - hit.at < STALE_CACHE_MAX_MS ? hit.trades : [];
      }
      const payload = (await res.json()) as GeckoTradesPayload;
      if (!Array.isArray(payload.data) || payload.data.length === 0) return [];

      const trades: DexPoolTradeItem[] = [];
      for (const item of payload.data.slice(0, 40)) {
        const a = item.attributes;
        if (!a) continue;
        const side: "buy" | "sell" = a.kind === "sell" ? "sell" : "buy";
        const volumeUsd = Number(a.volume_in_usd);
        const priceUsd = side === "buy" ? Number(a.price_to_in_usd) : Number(a.price_from_in_usd);
        const baseAmount = side === "buy" ? Number(a.to_token_amount) : Number(a.from_token_amount);
        const tsMs = a.block_timestamp ? Date.parse(a.block_timestamp) : Date.now();
        const txHash =
          typeof a.tx_hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(a.tx_hash) ? a.tx_hash : "";
        const maker =
          typeof a.tx_from_address === "string" && isAddress(a.tx_from_address)
            ? a.tx_from_address
            : "";
        if (!Number.isFinite(volumeUsd) || !Number.isFinite(priceUsd) || priceUsd <= 0) continue;

        trades.push({
          id: item.id || `${txHash}-${trades.length}`,
          side,
          priceUsd,
          volumeUsd: Math.max(0, volumeUsd),
          baseAmount: Number.isFinite(baseAmount) ? Math.max(0, baseAmount) : 0,
          maker,
          txHash,
          timestamp: Number.isFinite(tsMs) ? tsMs : Date.now(),
          timeLabel: Number.isFinite(tsMs) ? formatTradeTime(tsMs) : "—",
        });
      }

      pruneMap(tradesCache, STALE_CACHE_MAX_MS);
      tradesCache.set(cacheKey, { trades, at: Date.now() });
      return trades;
    } catch {
      return hit && Date.now() - hit.at < STALE_CACHE_MAX_MS ? hit.trades : [];
    }
  })();

  tradesInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    tradesInFlight.delete(cacheKey);
  }
}

/**
 * Computes real all-time (lifetime) USD trading volume for an Ink Mainnet pool by summing
 * GeckoTerminal's daily USD OHLCV bars (`day?aggregate=1&limit=1000&currency=usd`).
 * Since Ink Mainnet launched in Dec 2024 (< 1,000 days ago), 1,000 daily bars cover every pool's
 * full on-chain lifetime in a single request, cached for 5 minutes per pool.
 */
async function fetchLifetimeVolumeUsd(
  pool: string,
  prefetchedDailyCandles?: DexOhlcvCandle[],
): Promise<number | null> {
  const cacheKey = pool.toLowerCase();
  const now = Date.now();

  // If the current request already loaded complete daily candles (< 80 bars), reuse them with 0 extra calls
  if (
    prefetchedDailyCandles &&
    prefetchedDailyCandles.length > 0 &&
    prefetchedDailyCandles.length < 80
  ) {
    const sum = prefetchedDailyCandles.reduce(
      (acc, c) => acc + (Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0),
      0,
    );
    pruneMap(lifetimeVolCache, LIFETIME_VOL_STALE_MAX_MS);
    lifetimeVolCache.set(cacheKey, { volumeUsd: sum, at: now });
    return sum;
  }

  const hit = lifetimeVolCache.get(cacheKey);
  if (hit && now - hit.at < LIFETIME_VOL_CACHE_TTL_MS) {
    return hit.volumeUsd;
  }

  if (getCooldownRemainingSec() > 0) {
    return hit && now - hit.at < LIFETIME_VOL_STALE_MAX_MS ? hit.volumeUsd : null;
  }

  const inflight = lifetimeVolInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<number | null> => {
    const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools/${encodeURIComponent(
      cacheKey,
    )}/ohlcv/day?aggregate=1&limit=1000&currency=usd`;

    try {
      const res = await fetch(url, {
        headers: GECKO_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (res.status === 429) {
        recordRateLimit(res);
        return hit && Date.now() - hit.at < LIFETIME_VOL_STALE_MAX_MS ? hit.volumeUsd : null;
      }

      if (!res.ok) {
        return hit && Date.now() - hit.at < LIFETIME_VOL_STALE_MAX_MS ? hit.volumeUsd : null;
      }

      const payload = (await res.json()) as GeckoOhlcvPayload;
      const rawList = payload.data?.attributes?.ohlcv_list;
      if (!Array.isArray(rawList) || rawList.length === 0) {
        return hit && Date.now() - hit.at < LIFETIME_VOL_STALE_MAX_MS ? hit.volumeUsd : null;
      }

      let sum = 0;
      for (const row of rawList) {
        if (!Array.isArray(row) || row.length < 6) continue;
        const vol = Number(row[5]);
        if (Number.isFinite(vol) && vol > 0) sum += vol;
      }

      pruneMap(lifetimeVolCache, LIFETIME_VOL_STALE_MAX_MS);
      lifetimeVolCache.set(cacheKey, { volumeUsd: sum, at: Date.now() });
      return sum;
    } catch {
      return hit && Date.now() - hit.at < LIFETIME_VOL_STALE_MAX_MS ? hit.volumeUsd : null;
    }
  })();

  lifetimeVolInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    lifetimeVolInFlight.delete(cacheKey);
  }
}

export async function GET(req: NextRequest) {
  const rawPool = (req.nextUrl.searchParams.get("pool") ?? "").trim();
  const rawToken = (req.nextUrl.searchParams.get("token") ?? "").trim();
  const rawTf = (req.nextUrl.searchParams.get("tf") ?? "15m").trim().toLowerCase();
  const timeframe: DexChartTimeframe =
    rawTf === "1m" ||
    rawTf === "5m" ||
    rawTf === "15m" ||
    rawTf === "1h" ||
    rawTf === "4h" ||
    rawTf === "1d"
      ? rawTf
      : "15m";

  const validPool = isValidPoolIdentifier(rawPool) ? rawPool.toLowerCase() : "";
  const validToken = isAddress(rawToken) ? getAddress(rawToken) : "";

  if (!validPool && !validToken) {
    return NextResponse.json(
      { error: "Provide a valid Ink Mainnet pool address/ID (?pool=) or token address (?token=)." },
      { status: 400 },
    );
  }

  // If `pool` was omitted or mistakenly equals the token address, resolve the true Ink DEX pool first
  let targetPool = validPool;
  if (!targetPool || (validToken && targetPool === validToken.toLowerCase())) {
    const resolved = validToken ? await resolveInkPoolForToken(validToken) : null;
    if (!resolved?.pool) {
      const payload: DexPoolTelemetryResponse = {
        pool: targetPool,
        requestedPool: validPool || undefined,
        token: validToken || undefined,
        timeframe,
        candles: [],
        trades: [],
        lifetimeVolumeUsd: null,
        source: "empty",
        status: "not_found",
        reason: "No indexed Ink Mainnet DEX pool found for this token on DexScreener or GeckoTerminal.",
        updatedAt: Date.now(),
      };
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" },
      });
    }
    targetPool = resolved.pool;
  }

  // Prioritize OHLCV resolution first so trades & lifetime volume automatically use the resolved pool ID
  // and never burn extra GeckoTerminal calls if OHLCV hits 429 or 404.
  const { resolvedPool, result: ohlcv } = await fetchOhlcvWithFallback(
    targetPool,
    timeframe,
    validToken || undefined,
  );
  const trades =
    ohlcv.status === "not_found" ? [] : await fetchTrades(resolvedPool);
  const lifetimeVolumeUsd =
    ohlcv.status === "not_found"
      ? null
      : await fetchLifetimeVolumeUsd(
          resolvedPool,
          timeframe === "1d" ? ohlcv.candles : undefined,
        );

  const payload: DexPoolTelemetryResponse = {
    pool: resolvedPool,
    requestedPool: validPool && validPool !== resolvedPool ? validPool : undefined,
    token: validToken || undefined,
    timeframe,
    candles: ohlcv.candles,
    trades,
    lifetimeVolumeUsd,
    source: ohlcv.candles.length > 0 || trades.length > 0 ? "geckoterminal" : "empty",
    status: ohlcv.candles.length > 0 ? "ok" : ohlcv.status,
    reason: ohlcv.reason,
    upstreamStatus: ohlcv.upstreamStatus,
    retryAfterSec: ohlcv.retryAfterSec,
    stale: ohlcv.stale,
    updatedAt: Date.now(),
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=45" },
  });
}
