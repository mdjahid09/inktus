import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";

export const dynamic = "force-dynamic";

export type DexChartTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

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
  timeframe: DexChartTimeframe;
  candles: DexOhlcvCandle[];
  trades: DexPoolTradeItem[];
  source: "geckoterminal" | "empty";
  updatedAt: number;
}

const FETCH_TIMEOUT_MS = 8_000;
const OHLCV_CACHE_TTL_MS = 20_000;
const TRADES_CACHE_TTL_MS = 12_000;
const MAX_CACHE = 150;

const TF_CONFIG: Record<DexChartTimeframe, { path: "minute" | "hour" | "day"; aggregate: number }> = {
  "1m": { path: "minute", aggregate: 1 },
  "5m": { path: "minute", aggregate: 5 },
  "15m": { path: "minute", aggregate: 15 },
  "1h": { path: "hour", aggregate: 1 },
  "4h": { path: "hour", aggregate: 4 },
  "1d": { path: "day", aggregate: 1 },
};

const ohlcvCache = new Map<string, { candles: DexOhlcvCandle[]; at: number }>();
const tradesCache = new Map<string, { trades: DexPoolTradeItem[]; at: number }>();

function pruneMap<T>(map: Map<string, { at: number } & T>, ttl: number) {
  if (map.size <= MAX_CACHE) return;
  const now = Date.now();
  for (const [k, v] of map) {
    if (now - v.at >= ttl) map.delete(k);
  }
  while (map.size > MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
    else break;
  }
}

function isValidPoolIdentifier(raw: string): boolean {
  const s = raw.trim();
  return isAddress(s) || /^0x[0-9a-fA-F]{64}$/.test(s);
}

function formatCandleLabel(tsSec: number, tf: DexChartTimeframe): string {
  const d = new Date(tsSec * 1000);
  if (tf === "1d") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  if (tf === "4h") {
    return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${String(d.getUTCHours()).padStart(2, "0")}:00`;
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

const GECKO_HEADERS = {
  Accept: "application/json;version=20230203",
  "User-Agent": "InktusTerminal/1.0",
};

async function fetchOhlcv(pool: string, tf: DexChartTimeframe): Promise<DexOhlcvCandle[]> {
  const cacheKey = `${pool.toLowerCase()}:${tf}`;
  const hit = ohlcvCache.get(cacheKey);
  if (hit && Date.now() - hit.at < OHLCV_CACHE_TTL_MS) {
    return hit.candles;
  }

  const cfg = TF_CONFIG[tf];
  const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools/${encodeURIComponent(
    pool.toLowerCase(),
  )}/ohlcv/${cfg.path}?aggregate=${cfg.aggregate}&limit=80&currency=usd`;

  try {
    const res = await fetch(url, {
      headers: GECKO_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as GeckoOhlcvPayload;
    const rawList = payload.data?.attributes?.ohlcv_list;
    if (!Array.isArray(rawList) || rawList.length === 0) return [];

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

    pruneMap(ohlcvCache, OHLCV_CACHE_TTL_MS);
    ohlcvCache.set(cacheKey, { candles, at: Date.now() });
    return candles;
  } catch {
    return [];
  }
}

async function fetchTrades(pool: string): Promise<DexPoolTradeItem[]> {
  const cacheKey = pool.toLowerCase();
  const hit = tradesCache.get(cacheKey);
  if (hit && Date.now() - hit.at < TRADES_CACHE_TTL_MS) {
    return hit.trades;
  }

  const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools/${encodeURIComponent(
    cacheKey,
  )}/trades?trade_volume_in_usd_greater_than=0`;

  try {
    const res = await fetch(url, {
      headers: GECKO_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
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
      const txHash = typeof a.tx_hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(a.tx_hash) ? a.tx_hash : "";
      const maker = typeof a.tx_from_address === "string" && isAddress(a.tx_from_address) ? a.tx_from_address : "";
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

    pruneMap(tradesCache, TRADES_CACHE_TTL_MS);
    tradesCache.set(cacheKey, { trades, at: Date.now() });
    return trades;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const pool = (req.nextUrl.searchParams.get("pool") ?? "").trim();
  const rawTf = (req.nextUrl.searchParams.get("tf") ?? "15m").trim().toLowerCase();
  const timeframe: DexChartTimeframe =
    rawTf === "1m" || rawTf === "5m" || rawTf === "15m" || rawTf === "1h" || rawTf === "4h" || rawTf === "1d"
      ? rawTf
      : "15m";

  if (!isValidPoolIdentifier(pool)) {
    return NextResponse.json(
      { error: "Invalid Ink Mainnet pool address or pool ID." },
      { status: 400 },
    );
  }

  const [candles, trades] = await Promise.all([
    fetchOhlcv(pool, timeframe),
    fetchTrades(pool),
  ]);

  const payload: DexPoolTelemetryResponse = {
    pool: pool.toLowerCase(),
    timeframe,
    candles,
    trades,
    source: candles.length > 0 || trades.length > 0 ? "geckoterminal" : "empty",
    updatedAt: Date.now(),
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, s-maxage=12, stale-while-revalidate=30" },
  });
}
